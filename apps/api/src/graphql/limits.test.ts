/**
 * GraphQL abuse-limit tests.
 *
 * Verifies depth and complexity validation rules reject abusive queries
 * while allowing normal operations.
 */
import { describe, expect, it } from 'vitest';
import { buildSchema, parse, specifiedRules, validate } from 'graphql';
import { type_defs } from './schema';
import {
  MAX_QUERY_ALIASES,
  MAX_QUERY_COMPLEXITY,
  MAX_QUERY_DEPTH,
  MAX_QUERY_FIELDS,
  check_query_safeguards,
  count_query_operations,
  estimate_query_tokens,
  create_alias_limit_rule,
  create_complexity_limit_rule,
  create_depth_limit_rule,
  create_field_count_limit_rule,
} from './limits';

// buildSchema keeps validation in the same graphql module instance, avoiding dual-realm issues.
const schema = buildSchema(type_defs);

function validate_query(query: string) {
  return validate(schema, parse(query), [
    ...specifiedRules,
    create_depth_limit_rule({ max_depth: MAX_QUERY_DEPTH }),
    create_complexity_limit_rule({ max_complexity: MAX_QUERY_COMPLEXITY }),
    create_alias_limit_rule({ max_aliases: MAX_QUERY_ALIASES }),
    create_field_count_limit_rule({ max_fields: MAX_QUERY_FIELDS }),
  ]);
}

describe('GraphQL abuse limits', () => {
  it('allows a normal query within limits', () => {
    const errors = validate_query(`
      query Safe {
        contents(limit: 10) {
          items {
            id
            title
            author { id name }
          }
          total
        }
      }
    `);

    expect(errors).toHaveLength(0);
  });

  it('rejects queries exceeding max depth', () => {
    // MenuItem.children is recursive in the schema, so deep nesting is a realistic attack shape.
    const depth_busting = `
      query DepthBust {
        menus {
          items {
            children {
              children {
                children {
                  children {
                    children {
                      children {
                        children {
                          children {
                            children {
                              children {
                                id
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    `;

    const errors = validate_query(depth_busting);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]?.extensions?.code).toBe('QUERY_TOO_DEEP');
  });

  it('rejects queries exceeding max complexity', () => {
    // High multiplier via large limit arg on a list field with selected children.
    const complex_query = `
      query Complex {
        contents(limit: 100) {
          items {
            id
            type
            slug
            title
            status
            meta
            created_at
            updated_at
            author {
              id
              email
              name
              role
              created_at
            }
            taxonomies {
              id
              name
              slug
              type
            }
          }
          total
          page
          limit
          total_pages
        }
      }
    `;

    const errors = validate_query(complex_query);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]?.extensions?.code).toBe('QUERY_TOO_COMPLEX');
  });

  it('rejects queries exceeding max alias count', () => {
    const aliases = Array.from({ length: MAX_QUERY_ALIASES + 1 }, (_, i) => `a${i}: health { status }`).join('\n');
    const query = `query AliasBust { ${aliases} }`;

    const errors = validate_query(query);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]?.extensions?.code).toBe('QUERY_TOO_MANY_ALIASES');
  });

  it('rejects queries exceeding max field count', () => {
    // Use a low limit to avoid alias/introspection-only edge cases in the shared schema.
    const fields = Array.from({ length: 6 }, () => 'status').join(' ');
    const query = `query FieldBust { health { ${fields} } }`;
    const errors = validate(schema, parse(query), [
      ...specifiedRules,
      create_field_count_limit_rule({ max_fields: 5 }),
    ]);

    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]?.extensions?.code).toBe('QUERY_TOO_MANY_FIELDS');
  });
});

describe('GraphQL pre-parse safeguards', () => {
  it('allows a normal query document', () => {
    const result = check_query_safeguards('query { health { status } }');
    expect(result.ok).toBe(true);
    expect(result.tokens).toBeGreaterThan(0);
    expect(result.operations).toBe(1);
  });

  it('rejects oversized query documents by character length', () => {
    const query = `query { health { status } } ${' '.repeat(25_000)}`;
    const result = check_query_safeguards(query, { max_chars: 100, max_tokens: 10_000, max_operations: 1 });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('QUERY_TOO_LARGE');
  });

  it('rejects query documents exceeding token estimate', () => {
    const query = 'query { ' + Array.from({ length: 30 }, (_, i) => `f${i}`).join(' ') + ' }';
    const result = check_query_safeguards(query, { max_chars: 10_000, max_tokens: 10, max_operations: 1 });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('QUERY_TOO_MANY_TOKENS');
  });

  it('rejects documents with multiple operations', () => {
    const query = `
      query A { health { status } }
      query B { health { uptime } }
    `;
    const result = check_query_safeguards(query, { max_chars: 10_000, max_tokens: 10_000, max_operations: 1 });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('QUERY_TOO_MANY_OPERATIONS');
  });

  it('counts anonymous operations', () => {
    expect(count_query_operations('{ health { status } }')).toBe(1);
  });

  it('estimates tokens conservatively for normal queries', () => {
    const tokens = estimate_query_tokens('query Q($id: ID!) { content(id: $id) { id title } }');
    expect(tokens).toBeGreaterThan(5);
    expect(tokens).toBeLessThan(100);
  });
});
