import { defineConfig } from 'drizzle-kit';

/**
 * Drizzle Kit configuration for @typepress/db.
 *
 * Workflow:
 * - `pnpm db:generate` / `drizzle-kit generate`: reads schema and writes SQL migrations to `./drizzle`.
 *   No live database connection required.
 * - `pnpm db:migrate` / `drizzle-kit migrate`: applies generated migrations. Requires DATABASE_URL and a running DB.
 * - `pnpm db:push` / `drizzle-kit push`: pushes schema directly to DB (prototyping). Requires live DB.
 * - `pnpm db:studio` / `drizzle-kit studio`: opens Drizzle Studio. Requires live DB.
 *
 * Schema source of truth: ./src/schema.ts
 */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema.ts',
  out: './drizzle',
  dbCredentials: {
    // DATABASE_URL is required for migrate/push/studio; generate does not connect to the database.
    url: process.env.DATABASE_URL ?? 'postgresql://typepress:typepress_dev@localhost:5432/typepress',
  },
  strict: true,
  verbose: true,
});
