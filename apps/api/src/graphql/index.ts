import { create_logger } from "../infrastructure/logger";
const log = create_logger("GraphQL");
/**
 * GraphQL Server — Integrates GraphQL Yoga with Fastify.
 *
 * Provides a /api/graphql endpoint with:
 * - Query, Mutation support
 * - GraphiQL playground in development
 * - Per-request auth context bridged from Fastify session
 */
import { createYoga, type Plugin } from 'graphql-yoga';
import { makeExecutableSchema } from '@graphql-tools/schema';
import { NoSchemaIntrospectionCustomRule } from 'graphql';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { config } from '../config';
import { type_defs } from './schema';
import { resolvers } from './resolvers';
import { build_graphql_context, type GraphQLContext } from './context';
import {
  MAX_GRAPHQL_BODY_BYTES,
  MAX_QUERY_ALIASES,
  MAX_QUERY_CHARS,
  MAX_QUERY_COMPLEXITY,
  MAX_QUERY_DEPTH,
  MAX_QUERY_FIELDS,
  MAX_QUERY_OPERATIONS,
  MAX_QUERY_TOKENS,
  check_query_safeguards,
  create_alias_limit_rule,
  create_complexity_limit_rule,
  create_depth_limit_rule,
  create_field_count_limit_rule,
} from './limits';

interface GraphQLServerContext {
  fastifyRequest: FastifyRequest;
  fastifyReply: FastifyReply;
}

function disable_introspection_plugin(): Plugin {
  return {
    onValidate({ addValidationRule }) {
      addValidationRule(NoSchemaIntrospectionCustomRule);
    },
  };
}

/** Enforce query depth/complexity/alias/field-count limits to mitigate abusive GraphQL operations. */
function abuse_limits_plugin(): Plugin {
  return {
    onValidate({ addValidationRule }) {
      addValidationRule(create_depth_limit_rule({ max_depth: MAX_QUERY_DEPTH }));
      addValidationRule(create_complexity_limit_rule({ max_complexity: MAX_QUERY_COMPLEXITY }));
      addValidationRule(create_alias_limit_rule({ max_aliases: MAX_QUERY_ALIASES }));
      addValidationRule(create_field_count_limit_rule({ max_fields: MAX_QUERY_FIELDS }));
    },
  };
}

export async function register_graphql(app: FastifyInstance): Promise<void> {
  const schema = makeExecutableSchema({ typeDefs: type_defs, resolvers });
  const is_production = config.NODE_ENV === 'production';

  const plugins: Plugin[] = [abuse_limits_plugin()];
  if (is_production) {
    plugins.push(disable_introspection_plugin());
  }

  const yoga = createYoga<GraphQLServerContext>({
    schema,
    graphqlEndpoint: '/api/graphql',
    // Disable landing page and GraphiQL in production to reduce attack surface.
    landingPage: !is_production,
    graphiql: !is_production,
    // Mask unexpected errors in production; validation/authz GraphQLErrors remain explicit.
    maskedErrors: is_production,
    plugins,
    context: ({ fastifyRequest, fastifyReply }): GraphQLContext =>
      build_graphql_context(fastifyRequest, fastifyReply),
  });

  /** Extract GraphQL query strings from request for pre-parse abuse safeguards. */
  function extract_graphql_queries(request: FastifyRequest): string[] | { error: string } {
    if (request.method === 'GET' || request.method === 'HEAD') {
      const query_param = (request.query as Record<string, unknown> | undefined)?.query;
      if (typeof query_param === 'string') return [query_param];
      if (query_param === undefined) return [];
      return { error: 'Invalid query parameter' };
    }

    const body = request.body;
    if (body === undefined || body === null) return [];
    if (typeof body === 'string') {
      // Support application/graphql-style bodies as a raw query document.
      return [body];
    }
    if (Array.isArray(body)) {
      // Batched operations are not supported; reject to prevent batch amplification abuse.
      return { error: 'Batched GraphQL operations are not supported' };
    }
    if (typeof body !== 'object') {
      return { error: 'Invalid GraphQL request body' };
    }

    const query = (body as Record<string, unknown>).query;
    if (query === undefined) return [];
    if (typeof query !== 'string') return { error: 'Invalid GraphQL query' };
    return [query];
  }

  // Handle all requests to /api/graphql with explicit body-size and pre-parse safeguards.
  app.all(
    '/api/graphql',
    { bodyLimit: MAX_GRAPHQL_BODY_BYTES },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const queries = extract_graphql_queries(request);
      if (!Array.isArray(queries)) {
        reply.status(400);
        return reply.send({
          errors: [
            {
              message: queries.error,
              extensions: { code: 'BAD_REQUEST', http: { status: 400 } },
            },
          ],
        });
      }

      for (const query of queries) {
        const safeguard = check_query_safeguards(query, {
          max_chars: MAX_QUERY_CHARS,
          max_tokens: MAX_QUERY_TOKENS,
          max_operations: MAX_QUERY_OPERATIONS,
        });
        if (!safeguard.ok) {
          reply.status(400);
          return reply.send({
            errors: [
              {
                message: safeguard.message ?? 'GraphQL query rejected by safeguards',
                extensions: {
                  code: safeguard.code ?? 'BAD_REQUEST',
                  http: { status: 400 },
                },
              },
            ],
          });
        }
      }

      const request_body =
        request.method === 'GET' || request.method === 'HEAD'
          ? undefined
          : typeof request.body === 'string'
            ? request.body
            : JSON.stringify(request.body);

      const response = await yoga.handle(
        new Request(`http://localhost${request.url}`, {
          method: request.method,
          headers: request.headers as Record<string, string>,
          body: request_body,
        }),
        { fastifyRequest: request, fastifyReply: reply },
      );

      const body = await response.text();
      reply.status(response.status);
      response.headers.forEach((value: string, key: string) => {
        reply.header(key, value);
      });
      return reply.send(body);
    },
  );

  log.info('Registered at /api/graphql');
}
