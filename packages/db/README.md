# @typepress/db

Drizzle ORM database package for Typepress.

## Source of Truth

- **Schema:** `src/schema.ts`
- **Drizzle config:** `drizzle.config.ts`
- **Generated migrations:** `drizzle/` (SQL + meta journal/snapshot)

Do not hand-edit generated migration SQL unless absolutely necessary. If a manual edit is unavoidable, document the reason in the PR/commit and verify carefully.

## Workflow

| Command | Purpose | Requires live DB? |
| --- | --- | --- |
| `pnpm --filter @typepress/db generate` | Generate SQL migrations from `src/schema.ts` | No |
| `pnpm --filter @typepress/db migrate` | Apply generated migrations to `DATABASE_URL` | Yes |
| `pnpm --filter @typepress/db push` | Push schema directly to DB (prototyping only) | Yes |
| `pnpm --filter @typepress/db studio` | Open Drizzle Studio | Yes |
| `pnpm --filter @typepress/db seed` | Seed development data | Yes |

From repo root, use `pnpm db:generate`, `pnpm db:migrate`, `pnpm db:push`, `pnpm db:studio`, and `pnpm db:seed`.

## Typical Schema Change

```bash
# 1. Edit schema
# packages/db/src/schema.ts

# 2. Generate migration (no DB needed)
pnpm db:generate

# 3. Review generated SQL in packages/db/drizzle/
# 4. Apply migration to a running PostgreSQL database
pnpm db:migrate
```

## Notes

- `drizzle-kit generate` reads the schema and snapshot metadata; it does not connect to PostgreSQL.
- `drizzle-kit migrate`, `push`, and `studio` require `DATABASE_URL` and a reachable PostgreSQL database.
- Commit generated migration files in `packages/db/drizzle/` so environments share the same migration history.
