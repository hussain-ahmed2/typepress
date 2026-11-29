/**
 * GraphQL abuse-control limits.
 *
 * Enforces query depth, complexity, alias, and field-count ceilings to reduce
 * expensive or abusive GraphQL operations. Implemented as lightweight GraphQL
 * validation rules (no extra dependencies).
 */
import {
  GraphQLError,
  Kind,
  type ASTNode,
  type FieldNode,
  type FragmentDefinitionNode,
  type FragmentSpreadNode,
  type InlineFragmentNode,
  type OperationDefinitionNode,
  type ValidationContext,
  type ValidationRule,
} from 'graphql';

/** Maximum allowed selection depth (root operation = depth 1). */
export const MAX_QUERY_DEPTH = 10;

/** Maximum allowed query complexity/cost score. */
export const MAX_QUERY_COMPLEXITY = 300;

/** Maximum allowed aliases in a single operation to prevent alias-amplification abuse. */
export const MAX_QUERY_ALIASES = 30;

/** Maximum allowed field selections in a single operation to cap resolver fan-out. */
export const MAX_QUERY_FIELDS = 200;

/** Maximum allowed GraphQL operation body size in bytes (defense-in-depth with route bodyLimit). */
export const MAX_GRAPHQL_BODY_BYTES = 100_000;

/**
 * Maximum allowed GraphQL query document length in characters.
 * Cheap pre-parse safeguard against oversized query payloads.
 */
export const MAX_QUERY_CHARS = 20_000;

/**
 * Maximum allowed approximate GraphQL document tokens.
 * Conservative pre-parse safeguard when graphql-js maxTokens parser option is unavailable
 * or not exposed by the current graphql-yoga version.
 */
export const MAX_QUERY_TOKENS = 1_500;

/**
 * Maximum allowed operations in a single GraphQL document.
 * Prevents batching/multi-operation abuse in a single request.
 */
export const MAX_QUERY_OPERATIONS = 1;

/** Default multiplier when a list argument is present but cannot be parsed safely. */
const DEFAULT_LIST_MULTIPLIER = 10;

/** Known list-size argument names used to estimate resolver fan-out. */
const LIST_SIZE_ARGS = new Set(['limit', 'first', 'last', 'pageSize']);

interface ComplexityOptions {
  /** Maximum allowed complexity score. */
  max_complexity: number;
}

interface DepthOptions {
  /** Maximum allowed depth. */
  max_depth: number;
}

function get_named_fragments(context: ValidationContext): Map<string, FragmentDefinitionNode> {
  const fragments = new Map<string, FragmentDefinitionNode>();
  for (const definition of context.getDocument().definitions) {
    if (definition.kind === Kind.FRAGMENT_DEFINITION) {
      fragments.set(definition.name.value, definition);
    }
  }
  return fragments;
}

/** Skip limits for introspection-only operations (GraphiQL/dev tooling). */
function is_introspection_only_operation(node: OperationDefinitionNode): boolean {
  const selections = node.selectionSet.selections;
  if (selections.length === 0) return false;
  return selections.every(
    (selection) => selection.kind === Kind.FIELD && selection.name.value.startsWith('__'),
  );
}

function resolve_int_argument(node: FieldNode, name: string): number | null {
  const arg = node.arguments?.find((candidate) => candidate.name.value === name);
  if (!arg) return null;
  if (arg.value.kind === Kind.INT) {
    const parsed = Number.parseInt(arg.value.value, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function estimate_list_multiplier(node: FieldNode): number {
  for (const name of LIST_SIZE_ARGS) {
    const value = resolve_int_argument(node, name);
    if (value !== null) return value;
  }

  // If the field has a list-size arg name but non-literal value, use conservative default.
  const has_dynamic_list_arg = node.arguments?.some(
    (arg) => LIST_SIZE_ARGS.has(arg.name.value) && arg.value.kind !== Kind.INT,
  );
  return has_dynamic_list_arg ? DEFAULT_LIST_MULTIPLIER : 1;
}

function selection_depth(
  node: OperationDefinitionNode | FieldNode | InlineFragmentNode | FragmentDefinitionNode,
  fragments: Map<string, FragmentDefinitionNode>,
  seen_fragments: Set<string>,
): number {
  if (!node.selectionSet) return 0;

  let max_child_depth = 0;
  for (const selection of node.selectionSet.selections) {
    let child_depth = 0;

    if (selection.kind === Kind.FIELD) {
      const nested = selection_depth(selection, fragments, seen_fragments);
      // Named field adds one level; nested depth already includes child fields.
      child_depth = 1 + nested;
    } else if (selection.kind === Kind.INLINE_FRAGMENT) {
      child_depth = selection_depth(selection, fragments, seen_fragments);
    } else if (selection.kind === Kind.FRAGMENT_SPREAD) {
      child_depth = fragment_spread_depth(selection, fragments, seen_fragments);
    }

    if (child_depth > max_child_depth) max_child_depth = child_depth;
  }

  return max_child_depth;
}

function fragment_spread_depth(
  spread: FragmentSpreadNode,
  fragments: Map<string, FragmentDefinitionNode>,
  seen_fragments: Set<string>,
): number {
  const name = spread.name.value;
  if (seen_fragments.has(name)) return 0; // Prevent cycles; depth handled by first visit.
  const fragment = fragments.get(name);
  if (!fragment) return 0;

  seen_fragments.add(name);
  const depth = selection_depth(fragment, fragments, seen_fragments);
  seen_fragments.delete(name);
  return depth;
}

function selection_complexity(
  node: OperationDefinitionNode | FieldNode | InlineFragmentNode | FragmentDefinitionNode,
  fragments: Map<string, FragmentDefinitionNode>,
  seen_fragments: Set<string>,
): number {
  if (!node.selectionSet) return 0;

  let total = 0;
  for (const selection of node.selectionSet.selections) {
    if (selection.kind === Kind.FIELD) {
      const child_complexity = selection_complexity(selection, fragments, seen_fragments);
      const multiplier = estimate_list_multiplier(selection);
      // Base field cost + multiplied child cost (list fan-out).
      total += 1 + child_complexity * multiplier;
    } else if (selection.kind === Kind.INLINE_FRAGMENT) {
      total += selection_complexity(selection, fragments, seen_fragments);
    } else if (selection.kind === Kind.FRAGMENT_SPREAD) {
      total += fragment_spread_complexity(selection, fragments, seen_fragments);
    }
  }

  return total;
}

function fragment_spread_complexity(
  spread: FragmentSpreadNode,
  fragments: Map<string, FragmentDefinitionNode>,
  seen_fragments: Set<string>,
): number {
  const name = spread.name.value;
  if (seen_fragments.has(name)) return 0;
  const fragment = fragments.get(name);
  if (!fragment) return 0;

  seen_fragments.add(name);
  const complexity = selection_complexity(fragment, fragments, seen_fragments);
  seen_fragments.delete(name);
  return complexity;
}

/** Validation rule rejecting queries deeper than max_depth. */
export function create_depth_limit_rule(options: DepthOptions): ValidationRule {
  return function depth_limit_rule(context: ValidationContext) {
    const fragments = get_named_fragments(context);
    return {
      OperationDefinition(node: OperationDefinitionNode): void {
        if (is_introspection_only_operation(node)) return;
        const depth = selection_depth(node, fragments, new Set());
        if (depth > options.max_depth) {
          context.reportError(
            new GraphQLError(`Query depth ${depth} exceeds maximum allowed depth ${options.max_depth}.`, {
              nodes: [node as ASTNode],
              extensions: { code: 'QUERY_TOO_DEEP', http: { status: 400 } },
            }),
          );
        }
      },
    };
  };
}

/** Validation rule rejecting queries whose estimated complexity exceeds max_complexity. */
export function create_complexity_limit_rule(options: ComplexityOptions): ValidationRule {
  return function complexity_limit_rule(context: ValidationContext) {
    const fragments = get_named_fragments(context);
    return {
      OperationDefinition(node: OperationDefinitionNode): void {
        if (is_introspection_only_operation(node)) return;
        const complexity = selection_complexity(node, fragments, new Set());
        if (complexity > options.max_complexity) {
          context.reportError(
            new GraphQLError(
              `Query complexity ${complexity} exceeds maximum allowed complexity ${options.max_complexity}.`,
              {
                nodes: [node as ASTNode],
                extensions: { code: 'QUERY_TOO_COMPLEX', http: { status: 400 } },
              },
            ),
          );
        }
      },
    };
  };
}

interface AliasLimitOptions {
  /** Maximum allowed aliases per operation. */
  max_aliases: number;
}

interface FieldCountLimitOptions {
  /** Maximum allowed field selections per operation. */
  max_fields: number;
}

function count_selection_metrics(
  node: OperationDefinitionNode | FieldNode | InlineFragmentNode | FragmentDefinitionNode,
  fragments: Map<string, FragmentDefinitionNode>,
  seen_fragments: Set<string>,
): { aliases: number; fields: number } {
  if (!node.selectionSet) return { aliases: 0, fields: 0 };

  let aliases = 0;
  let fields = 0;
  for (const selection of node.selectionSet.selections) {
    if (selection.kind === Kind.FIELD) {
      fields += 1;
      if (selection.alias) aliases += 1;
      const child = count_selection_metrics(selection, fragments, seen_fragments);
      aliases += child.aliases;
      fields += child.fields;
    } else if (selection.kind === Kind.INLINE_FRAGMENT) {
      const child = count_selection_metrics(selection, fragments, seen_fragments);
      aliases += child.aliases;
      fields += child.fields;
    } else if (selection.kind === Kind.FRAGMENT_SPREAD) {
      const child = fragment_spread_metrics(selection, fragments, seen_fragments);
      aliases += child.aliases;
      fields += child.fields;
    }
  }

  return { aliases, fields };
}

function fragment_spread_metrics(
  spread: FragmentSpreadNode,
  fragments: Map<string, FragmentDefinitionNode>,
  seen_fragments: Set<string>,
): { aliases: number; fields: number } {
  const name = spread.name.value;
  if (seen_fragments.has(name)) return { aliases: 0, fields: 0 };
  const fragment = fragments.get(name);
  if (!fragment) return { aliases: 0, fields: 0 };

  seen_fragments.add(name);
  const metrics = count_selection_metrics(fragment, fragments, seen_fragments);
  seen_fragments.delete(name);
  return metrics;
}

/** Validation rule rejecting operations with excessive aliases (alias amplification abuse). */
export function create_alias_limit_rule(options: AliasLimitOptions): ValidationRule {
  return function alias_limit_rule(context: ValidationContext) {
    const fragments = get_named_fragments(context);
    return {
      OperationDefinition(node: OperationDefinitionNode): void {
        if (is_introspection_only_operation(node)) return;
        const { aliases } = count_selection_metrics(node, fragments, new Set());
        if (aliases > options.max_aliases) {
          context.reportError(
            new GraphQLError(
              `Query alias count ${aliases} exceeds maximum allowed aliases ${options.max_aliases}.`,
              {
                nodes: [node as ASTNode],
                extensions: { code: 'QUERY_TOO_MANY_ALIASES', http: { status: 400 } },
              },
            ),
          );
        }
      },
    };
  };
}

/** Validation rule rejecting operations with excessive field selections. */
export function create_field_count_limit_rule(options: FieldCountLimitOptions): ValidationRule {
  return function field_count_limit_rule(context: ValidationContext) {
    const fragments = get_named_fragments(context);
    return {
      OperationDefinition(node: OperationDefinitionNode): void {
        if (is_introspection_only_operation(node)) return;
        const { fields } = count_selection_metrics(node, fragments, new Set());
        if (fields > options.max_fields) {
          context.reportError(
            new GraphQLError(
              `Query field count ${fields} exceeds maximum allowed fields ${options.max_fields}.`,
              {
                nodes: [node as ASTNode],
                extensions: { code: 'QUERY_TOO_MANY_FIELDS', http: { status: 400 } },
              },
            ),
          );
        }
      },
    };
  };
}

/** Result of pre-parse GraphQL document safeguard checks. */
export interface QuerySafeguardResult {
  ok: boolean;
  code?: 'QUERY_TOO_LARGE' | 'QUERY_TOO_MANY_TOKENS' | 'QUERY_TOO_MANY_OPERATIONS';
  message?: string;
  tokens?: number;
  operations?: number;
}

/**
 * Estimate GraphQL token count with a conservative lexical scan.
 * This is a pre-parse safeguard (closest safe alternative when parser maxTokens is unavailable).
 * It intentionally over-counts some syntax to fail closed on abusive inputs.
 */
export function estimate_query_tokens(query: string): number {
  // Match GraphQL-relevant lexical units: spread, punctuators, strings, numbers, names/comments-ish chunks.
  // Block strings and numbers count as tokens; punctuation counts as tokens.
  const matches = query.match(/\.{3}|[_A-Za-z][_0-9A-Za-z]*|[-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|#[^\n\r]*|[!$():=@[\]{|}]/g);
  return matches ? matches.length : 0;
}

/** Count top-level GraphQL operation definitions/fragments are not operations. */
export function count_query_operations(query: string): number {
  // Cheap pre-parse heuristic: count operation keywords. Anonymous operations start with '{'.
  // This is conservative and used only as an abuse safeguard; real parsing still validates syntax.
  const operation_keywords = query.match(/\b(query|mutation|subscription)\b/g);
  const keyword_count = operation_keywords ? operation_keywords.length : 0;
  const anonymous_operation = /^\s*\{/.test(query) ? 1 : 0;
  return Math.max(keyword_count, anonymous_operation);
}

/** Validate query string size/token/operation safeguards before parsing/execution. */
export function check_query_safeguards(
  query: string,
  limits: {
    max_chars: number;
    max_tokens: number;
    max_operations: number;
  } = {
    max_chars: MAX_QUERY_CHARS,
    max_tokens: MAX_QUERY_TOKENS,
    max_operations: MAX_QUERY_OPERATIONS,
  },
): QuerySafeguardResult {
  if (query.length > limits.max_chars) {
    return {
      ok: false,
      code: 'QUERY_TOO_LARGE',
      message: `Query length ${query.length} exceeds maximum allowed length ${limits.max_chars}.`,
    };
  }

  const tokens = estimate_query_tokens(query);
  if (tokens > limits.max_tokens) {
    return {
      ok: false,
      code: 'QUERY_TOO_MANY_TOKENS',
      message: `Query token estimate ${tokens} exceeds maximum allowed tokens ${limits.max_tokens}.`,
      tokens,
    };
  }

  const operations = count_query_operations(query);
  if (operations > limits.max_operations) {
    return {
      ok: false,
      code: 'QUERY_TOO_MANY_OPERATIONS',
      message: `Query operation count ${operations} exceeds maximum allowed operations ${limits.max_operations}.`,
      operations,
    };
  }

  return { ok: true, tokens, operations };
}
