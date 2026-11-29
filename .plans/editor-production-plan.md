# Typepress Editor — A–Z Production Plan (Revised)

**Status:** Reviewed by architecture/data, security/validation, and UX/a11y/perf subagents. Awaiting implementation approval; this document is the approved planning artifact to commit.  
**Date:** 2026-11-29  
**Scope:** Production-grade Gutenberg-class block editor for Typepress. No MVP, no cheap shortcuts.

## 0. Executive Decisions (Post-Review)

| Decision | Direction | Rationale |
|---|---|---|
| Persisted contract | Canonical `meta.builder_document: BuilderDocumentV1`. Dual-read legacy `meta.builder_data` / Puck-like shapes; canonical write removes legacy key. Never dual-write two authorities. | Avoids deploy-order breakage; current API/admin assume array; renderer already tolerant. |
| Validation boundary | Create `@typepress/builder-core` for Zod schemas, normalizer, migrations, allowlists, registry contracts, pure sanitizers. Keep `@typepress/shared-types` pure TS/leaf. | Eliminates sanitizer/validator drift across API/admin/renderer. |
| Unknown blocks | Preserve structural envelope; never silently drop. Known types strict per-block schema; unknown types bounded opaque preservation + editor “Unsupported block” placeholder. | Current enum/adapter/sanitizer behavior causes data loss. |
| Revision restore | Restore must normalize/validate/migrate snapshot through current schema before DB write. No direct unvalidated restore. | `RevisionService.restore` currently writes snapshot data directly. |
| Editor shell | Typepress owns top bar/panels/canvas/inspector/status. Puck constrained behind adapter only if chrome can be fully suppressed; otherwise custom shell and phase Puck UI out. | Puck-default chrome leakage is root cause of poor UI. |
| Save model | Explicit save state machine + autosave + optimistic concurrency (`updated_at`/ETag/version) + 409 conflict UI + local recovery. | Prevents lost updates/data loss. |

## 1. Data Model & Compatibility

### 1.1 BuilderDocumentV1 (builder-core)

```ts
interface BuilderDocumentV1 {
  version: 1;
  blocks: BuilderBlockV1[];
  meta?: { editor?: 'typepress'; updated_at?: string };
}

interface BuilderBlockV1 {
  id: string; // /^[A-Za-z0-9_-]{1,128}$/
  type: string; // known or unknown
  props: Record<string, unknown>; // strict per known block; bounded for unknown
  children?: BuilderBlockV1[]; // default slot/simple nesting
  slots?: Record<string, BuilderBlockV1[]>; // named regions, registry-defined
  block_version?: number; // optional block-level migration
}
```

Rules:
- `z.strictObject()`/explicit schemas everywhere. No writable `meta.catchall(z.unknown())`; use allowlisted meta keys + bounded extension strategy.
- `children`/`slots` allowed only per registry `supports`; not arbitrary both by default. Puck `zones` are adapter-only; persisted format is engine-agnostic.
- No raw CSS/className/on*/dangerous HTML props. Add style/locked/rich fields only with schema, sanitizer, renderer, migration, and tests.

### 1.2 Normalization Contract

Single entry: `normalize_builder_document(input, { mode: 'write' | 'read' | 'render' | 'restore' }) => { document, source, warnings }`.

- Accepts v1 doc, legacy `meta.builder_data` array, Puck-like/wrapper shapes, single block.
- Write/restore: reject invalid/dangerous known-block props; preserve unknown blocks as bounded structural envelopes.
- Read/render: defensive, never throw; unsafe/unknown render as null or preview-only placeholder.
- Used by API validators/service/restore, admin load/save, renderer, migration script.

### 1.3 Migration & Rollback

1. Deploy dual-read normalizer everywhere (API/admin/renderer/restore).
2. Deploy canonical write behind feature flag; write `meta.builder_document`, remove legacy `meta.builder_data`.
3. Revision safety: normalize on restore/read; do not bulk-rewrite revision history by default. New snapshots include version metadata.
4. Idempotent batch script: dry-run, batched, per-row savepoint, CSV/log report, backup before run. Re-runnable no-op.
5. Rollback: keep v0 reader for full release window; down-migration converts v1->v0 only for known blocks and preserves advanced/unknown in sidecar key, never drop.

## 2. Security & Validation (OWASP-Aligned)

### 2.1 API Boundary Limits (reject on write)

| Limit | Initial value |
|---|---:|
| Content write route body | 256KiB (global 1MiB remains) |
| `meta` serialized bytes | 128KiB |
| Total blocks including descendants | 200 |
| Tree depth | 4 (6 absolute max) |
| Children per container/slot | 50 |
| Props keys per block | 20 |
| Block id | `/^[A-Za-z0-9_-]{1,128}$/` |
| Short text | 256 chars |
| Rich/plain text block | 10,000 chars / 20KB |
| URL | 2048 chars, normalized |
| Title/slug/excerpt/password | 200 / 200 slug pattern / 500 / 128 |

### 2.2 Validation Rules

- Per-block `propsSchema` via discriminated union/registry map; unknown props rejected.
- URL allowlist: `https:`, `mailto:`, `tel:`, same-origin relative `/...` not `//`; reject `javascript:`, `data:`, `vbscript:`, `file:`, `blob:`, control chars, encoded traversal. Canonicalize before check.
- Colors/styles: tokens/enums or strict `#RGB/#RRGGBB`; no raw CSS/style/className/on*.
- Media: store media IDs/storage keys; resolve through media service allowlist. Validate existence/scope on write; resolve safe URL on render. Reuse hardened upload pipeline.
- Rich text: structured AST/JSON, strict node/mark allowlist, no inline styles/scripts; render by mapping to React components, no `dangerouslySetInnerHTML`. Any HTML path requires strict server-side allowlist sanitize + canonicalize; AST preferred.
- Remove/replace `content_meta_schema.catchall(z.unknown())`; enforce slug pattern/length.

### 2.3 Authz/Abuse Controls

- All writes: `require_auth` + CSRF + object-level edit/publish capability checks; autosave cannot escalate status/ownership.
- Autosave endpoint: draft-only, stricter rate limit (e.g. 30/min/user/content), smaller body, idempotent with concurrency token.
- Optimistic concurrency: require `expected_updated_at`/ETag/version; return 409 with current version.
- Preview: authenticated+authorized; no public draft by id/slug. Share links only short-lived signed scope-bound tokens; strict CSP/sandbox, no scripts.
- Revisions: `GET` requires same object-level read/edit authz (fix IDOR). Restore revalidates/migrates snapshot through current schema; checks publish capability; audits; never store plaintext passwords in snapshots/responses.
- Rate limits: Redis-backed per-route for content create/update/delete/restore/autosave/preview.

### 2.4 Threat Scenarios

| Threat | Control |
|---|---|
| Unknown prop/key injection | Strict schemas, no DOM prop spreading |
| `javascript:` / encoded URL bypass | Centralized canonical URL parser |
| Rich text script/style injection | AST allowlist + React component rendering |
| Restore bypass | Revalidate/migrate snapshot before write |
| Autosave clobber/conflict | ETag/version precondition + 409 conflict UI + local recovery |
| Preview leakage | Authz + signed scope-bound token + noindex/sandbox |
| Payload/DoS | Size/depth/count/string limits, rate limits, body limits |

## 3. Editor UX/A11y/Performance (Gutenberg-Class)

### 3.1 Shell Ownership

- Typepress-owned `EditorShell`: TopBar, LeftPanel, CanvasFrame, RightInspector. One canonical route/component for create/edit.
- Puck used only behind adapter/engine boundary; no Puck default header/drawer/palette/branding visible. If Puck override surface insufficient, custom shell over adapter and phase Puck UI out.
- No double headers, no clutter, no CDN fonts/assets. Lucide icons, shadcn semantic tokens, no custom drop-shadow overrides.

### 3.2 Layout

- **Top bar (56px)**: back, inserter toggle, undo/redo, list view, breadcrumb, title, save status, preview, publish/update, settings, more actions.
- **Left panel**: Inserter (Blocks/Patterns/Media, search/categories) and List View (tree, keyboard reorder, collapse/expand). One active mode, persisted preference.
- **Canvas**: framed document, desktop/tablet/mobile presets, block outlines hover/select/focus, empty state, drop indicators, keyboard insertion.
- **Right inspector**: Document tab (status/slug/author/publish/featured image/excerpt/SEO/template/revisions) + Block tab (schema-driven fields, advanced).
- **Block toolbar**: type icon, drag handle, move up/down, duplicate, add before/after, link, more. Keyboard/button alternatives for all drag actions.

### 3.3 Accessibility Acceptance Criteria

- Zero critical/serious axe violations (light/dark) on create/edit.
- Full keyboard flow: insert, edit, reorder, select parent/child, save/publish/preview, undo/redo, panel toggles, conflict resolution, no mouse required.
- Visible `:focus-visible` ring (3:1 contrast), focus trap/restore for dialogs/drawers, predictable tab order.
- ARIA landmarks/labels for top bar/panels/canvas/inspector; polite live region for save/status, assertive only for action-required errors.
- Screen reader pass: NVDA+Chrome/Firefox, VoiceOver+Safari.
- `prefers-reduced-motion` respected.

### 3.4 Save/Conflict/Recovery State Machine

- States: `clean | dirty | autosaving | saved | save_error | conflict | recovering`.
- Autosave: 2s idle debounce, only dirty+valid+no blocking conflict; no focus steal/layout shift; in-flight dedupe/backoff.
- Explicit save: `Ctrl/Cmd+S`, durable draft checkpoint/revision as configured.
- Conflict: 409 from stale `updated_at`/version; blocking UI with Review diff / Load server / Copy mine / Overwrite mine (permission-gated). No silent overwrite.
- Local recovery: IndexedDB snapshot keyed by `user+content+session`; restore prompt with timestamp/diff preview; never authoritative.
- Undo/redo covers document model, not network state.

### 3.5 Performance Budgets/Gates

| Metric | Budget (p75, representative docs) |
|---|---:|
| Builder route critical JS (gzip/brotli) | <= 250KB; heavy panels lazy-loaded |
| TTI / INP | <= 2.5s warm CI baseline / <= 200ms |
| Input latency | <= 50ms |
| Block select/toolbar | <= 100ms |
| Save API typical | <= 500ms p75, 1500ms hard |
| 100-block canvas | no >200ms dropped frames on scroll/select; initial render <= 1s |

Instrumentation: Web Vitals/RUM, custom marks (`editor_mount/ready/block_insert/select/drag/autosave/save/publish/conflict`), long-task observer, React Profiler in dev, payload/409/retry telemetry, CI chunk-size regression guard. Sign-off on empty/typical/100-block fixtures.

## 4. Architecture & Package Boundaries

| Package | Owns | Must not own/depend on |
|---|---|---|
| `shared-types` | Pure TS types/interfaces/DTOs | no zod/react/fastify/db |
| `builder-core` (new) | Zod schemas, normalizer, migrations, allowlists, block contracts/registry metadata, pure sanitizers | no React/Puck/Fastify app/DB |
| `admin` | Editor shell, Puck adapter, block editor components/fields, state, media picker UI | no DB/API internals |
| `api` | Request validation, authz/capabilities, persistence, revision/restore, rate limits | no admin/renderer UI |
| `renderer` | SSR-safe normalize+render registry, safe placeholders | no Puck/admin/DB |

Block definition split: **contract** (type/version/schema/supports/migrate) in builder-core; **admin def** (editor/inspector) in admin; **render def** (SSR component) in renderer.

## 5. Phased Delivery (Production, No MVP)

| Phase | Scope | Exit gate |
|---|---|---|
| **P0 Contract & safety** | builder-core schemas/normalizer/migrations; `meta.builder_document` dual-read/canonical-write flag; strict API validation/limits; revision GET authz fix; restore revalidation; no password in snapshots; optimistic concurrency; route rate limits; fixture/contract tests. | Old docs load/save/render/restore safely; no silent data loss; security tests pass. |
| **P1 Editor shell** | Typepress-owned shell, single canonical editor route, top bar/left panel/canvas/right inspector, block toolbar, save state UI, no Puck default chrome. | Clean 3-panel UX; axe/keyboard smoke passes; no duplicate chrome. |
| **P2 Core block system** | Container/slots, Columns, Spacer, Divider, Heading/Paragraph/List/Quote/Image/Button; media picker; link controls; unknown-block placeholder. | Registered blocks round-trip API/admin/renderer; nesting persists. |
| **P3 Workflow** | Autosave, local recovery, 409 conflict resolution, preview auth guard, publish flow, revisions UI/restore with validation, audit logs. | Crash/stale-tab/concurrent-edit tests pass; no data loss. |
| **P4 Rich content/extensibility** | Rich text AST, patterns, reusable/global style tokens, block migrations, plugin block registration API/capability model. | Third-party/internal block path documented/tested. |
| **P5 Hardening & sign-off** | E2E, perf budgets/CI gates, security audit, observability dashboards, docs/runbooks, migration report on staging snapshot. | Production sign-off checklist complete. |

## 6. Required Test Matrix

- **Unit**: normalizer, migrations, per-block schemas, URL/token allowlists, adapter round-trip, unknown-block preservation, conflict/version logic.
- **Integration**: create/update/autosave/restore/preview authz, 409 conflict, 400 malformed payloads, rate limits, revision IDOR fix, payload/size/depth rejection.
- **E2E**: create/edit/add/reorder/nest/save/reload/publish/render; stale-tab conflict; crash recovery; keyboard-only flow.
- **Security**: XSS fixtures (`javascript:`, encoded URLs, rich text payloads), oversized payload/depth bombs, restore bypass attempts, preview authz.
- **A11y**: axe CI, keyboard/SR manual pass.
- **Perf**: empty/typical/100-block fixtures, chunk-size regression, long-task/INP.

## 7. Immediate Next Actions (after approval)

1. Create `builder-core` package with `BuilderDocumentV1`/envelope Zod schemas, normalizer (v0/v1/Puck-like), limits/allowlists, and fixture tests.
2. Wire API to builder-core: strict validation, remove meta catchall, add optimistic concurrency fields/check, fix revision GET authz, revalidate restore, redact password from snapshots, add per-route rate limits.
3. Wire admin/renderer to builder-core normalizer; preserve unknown blocks; stop lossy sanitizers.
4. Build Typepress-owned EditorShell (single route) with save state machine; keep Puck behind adapter only if fully chrome-suppressable.
5. Add container/columns slots + media picker + link/rich-text strategy per schema-first gates.

## 8. Review Sources

- Architecture/data migration review: `ses_dd8fa3213ffeHJKlOB2x4pnXZJ`
- Security/validation/abuse prevention review: `ses_dd8fa3212ffeOmhNEPlLWv3j1Q`
- UX/a11y/performance review: `ses_dd8fa3210ffevhjSCk1gX8L6gY`
- Builder architecture baseline: `ses_dd8feaecbffe0PtdIld7cI68pf`
