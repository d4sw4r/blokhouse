# Data quality (incomplete items) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Per-type completeness rules (standard fields + existing required custom fields), computed at query time, shown in list, item page, dashboard, APIs and the Ansible inventory. Never blocks a save.

**Architecture:** `lib/completeness.ts` loads rules once per request and derives (a) a Prisma `where` for "incomplete" and (b) the `missing` labels for a loaded item. Every read path that returns items or counts uses it. One additive migration on `ItemType`.

**Tech Stack:** Next.js 16, Prisma 7 (PostgreSQL), Vitest (unit + integration), Python unittest for the Ansible collection.

**Spec:** `docs/superpowers/specs/2026-11-30-data-quality-design.md`

## Global Constraints

- Never block or reject a save because of completeness.
- Missing = null or `""` (no trimming), identical in the Prisma `where` and in `missingFields`.
- Labels and order of `missing`: "IP", "MAC", "Description", "Tag", then required custom fields by their `label` (ascending; type-specific and global merged).
- Items without a type: only global required custom fields (custom fields with `itemTypeId = null`) apply.
- Additive only: existing params and response fields unchanged; new `missing` field, `incomplete` filter, `incompleteCount`, four type flags.
- UI copy in sentence case.
- Postgres: project cluster on 5433 (`su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D /var/tmp/bhpg -o '-p 5433 -k /tmp' -l /tmp/pg2.log start"`; never the system cluster). Dev DB `postgresql://postgres@127.0.0.1:5433/ans`, integration DB `postgresql://postgres@127.0.0.1:5433/bh_test` (`DATABASE_URL=… npx prisma migrate deploy` then `npm run test:integration`).
- Checks: `npx vitest run`, `npx tsc --noEmit`, `npm run lint` (no new warnings).
- Read `node_modules/next/dist/docs/` before using Next.js APIs.

## Review Focus

1. Consistency: for any item, `incompleteWhere` matches it exactly when `missingFields(item).length > 0` — pinned by an integration test over a seeded mix (no rules, type rules, global field, empty-string values, item without type).
2. No rules at all → `incomplete=true` returns nothing (not everything, not an error).
3. A custom field value row holding `""` counts as missing; a value of `"0"` or `"false"` does not.
4. Deleting a type or custom field, or changing the `required` flag, changes results on the next request without any backfill.
5. Performance: rules are loaded once per request (one or two queries), never per item.

---

### Task 1: Rules, migration and completeness library

**Files:**
- Modify: `prisma/schema.prisma` (ItemType: `requireIp Boolean @default(false)`, `requireMac …`, `requireDescription …`, `requireTag …`)
- Create: `prisma/migrations/20261130100000_item_type_required_fields/migration.sql`
- Create: `lib/completeness.ts`
- Test: `__tests__/completeness.test.js`, `__tests__/integration/completeness.test.ts`

**Interfaces (Produces):**
```ts
export interface RequiredField { id: string; label: string }
export interface TypeRules { ip: boolean; mac: boolean; description: boolean; tag: boolean; fields: RequiredField[] } // fields = type-specific required custom fields
export interface CompletenessRules { byType: Record<string, TypeRules>; global: RequiredField[] }
export interface CompletenessItem { itemTypeId: string | null; ip: string | null; mac: string | null; description: string | null; tags: unknown[]; customFieldValues: { customFieldId: string; value: string }[] }
export async function loadCompletenessRules(db: { itemType: …; customField: … }): Promise<CompletenessRules>; // 2 queries
export function missingFields(item: CompletenessItem, rules: CompletenessRules): string[];
/** Prisma where matching incomplete items; `{ id: { in: [] } }` when no rule exists. */
export function incompleteWhere(rules: CompletenessRules): Record<string, unknown>;
/** Prisma include fragment that loads what missingFields needs (tags ids, customFieldValues customFieldId+value). */
export const COMPLETENESS_INCLUDE: Record<string, unknown>;
```
`incompleteWhere` = `OR` of: for each type with any rule `{ itemTypeId: T, OR: [type conditions] }`; plus, if global fields exist, `{ OR: [global conditions] }`. Conditions: ip → `{ OR: [{ ip: null }, { ip: "" }] }` (same for mac, description); tag → `{ tags: { none: {} } }`; custom field F → `{ customFieldValues: { none: { customFieldId: F, value: { not: "" } } } }`.

- [ ] **Step 1: Failing unit tests** (`__tests__/completeness.test.js`, pure functions with hand-built rules): no rules → `[]` and where `{ id: { in: [] } }`; type with ip+tag rules, item with ip `""` and no tags → `["IP","Tag"]`; custom field value `""` → missing, `"0"` → present; item without type gets only global fields; label order (standard first, then custom by label, globals merged); `incompleteWhere` shape for one type + one global field.
- [ ] **Step 2: Run** `npx vitest run __tests__/completeness.test.js` → FAIL. **Step 3: Implement** schema, migration (`ALTER TABLE "ItemType" ADD COLUMN "requireIp" BOOLEAN NOT NULL DEFAULT false, …` — check existing migrations for table/column quoting), `npx prisma generate`, library.
- [ ] **Step 4: Integration test** `__tests__/integration/completeness.test.ts` (pattern: `helpers.ts`/`resetDb`): seed ≥8 items covering Review Focus 1–3 and assert `findMany({ where: incompleteWhere(rules) })` ids equal the ids where `missingFields(...)` is non-empty; after flipping a custom field's `required` to false and reloading rules, the result changes (Focus 4). Run with `DATABASE_URL=postgresql://postgres@127.0.0.1:5433/bh_test npx prisma migrate deploy && DATABASE_URL=… npm run test:integration -- completeness` → PASS.
- [ ] **Step 5:** full `npx vitest run`, tsc, lint → clean. **Commit** `feat: completeness rules for configuration items`

### Task 2: APIs

**Files:**
- Modify: `lib/configurationItemsWhere.js` (accept optional `incompleteWhere` object to AND in; keep existing callers working), `app/api/configuration-items/route.js` (GET: `incomplete=true|1` filter; each item gets `missing`), `app/api/configuration-items/export/route.ts` (same filter; CSV/JSON gain a `missing` column/field joined with ", " in CSV), `app/api/configuration-items/[id]/route.js` (GET adds `missing`), `app/api/types/route.js` + `app/api/types/[id]/route.js` (return flags; POST/PUT accept the four booleans, ignore non-booleans), `app/api/dashboard/route.ts` (`incompleteCount`), `lib/api/v1/items.ts` (`serializeItem` adds `missing`; callers pass rules), `app/api/v1/configuration-items/route.ts` (+ `incomplete` query param in `lib/api/v1/schemas.ts` ItemQuery), `app/api/v1/types/route.ts` (flags in output), `lib/api/v1/openapi.ts` (document `missing`, `incomplete`, type flags), swagger blocks of touched legacy routes.
- Test: extend `__tests__/configuration-items.test.js`, `__tests__/configuration-items-export.test.js`, `__tests__/types.test.js`, `__tests__/dashboard.test.js`, `__tests__/configuration-items-id.test.js`, `__tests__/integration/api-v1.test.ts`.

**Interfaces:** Consumes Task 1. Produces: legacy item JSON `missing: string[]`; `GET /api/configuration-items?incomplete=true`; dashboard `incompleteCount: number`; types JSON `requireIp/requireMac/requireDescription/requireTag: boolean`; v1 item `missing: string[]`, v1 list `incomplete` boolean query.

- [ ] **Step 1: Failing tests** for each bullet above (mocked prisma for legacy unit tests: assert `where` contains the incomplete clause when `incomplete=true`, and `missing` present per item; v1 integration: item with a required field unset has `missing` and appears under `incomplete=true`; types PUT persists flags; dashboard returns `incompleteCount`).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**, loading rules once per request; every place that serializes items must include what `missingFields` needs (`COMPLETENESS_INCLUDE`). Writes (POST/PUT/upsert/bulk/import) are unchanged apart from returning `missing` where they return v1 items.
- [ ] **Step 4: Run** unit + integration suites, tsc, lint → clean.
- [ ] **Step 5: Commit** `feat(api): incomplete filter and missing fields`

### Task 3: UI, docs and changelog

**Files:**
- Modify: `app/(root)/types/page.tsx` (four checkboxes in create/edit: "Require IP", "Require MAC", "Require description", "Require at least one tag"; show active rules in the list), `lib/ui/itemsQuery.ts` (+ `incomplete: boolean`, URL `incomplete=1`, default false, included in `toApiParams` as `incomplete=true`; tests in `__tests__/ui/itemsQuery.test.js`), `app/(root)/items/_components/ItemFilters.tsx` (toggle "Incomplete only" — Switch or Checkbox from components/ui), `app/(root)/items/_components/ItemsTable.tsx` (warning Badge "Incomplete" after the name with `title="Missing: IP, OS"`), `app/(root)/items/_components/types.ts` (`missing?: string[]`), `app/(root)/items/page.tsx` (wire filter; export passes it), `app/(root)/items/[id]/page.tsx` (warning Callout "This item is incomplete" listing missing labels; mark missing Details fields and required custom fields with no value), `app/(root)/dashboard/page.tsx` (StatTile "Incomplete" tone warning when > 0, linking to `/items?incomplete=1`), `CHANGELOG.md`, `docs/api.md`, `docs/upgrading.md` (v0.5 → v0.6: migration; custom fields already marked required start counting).
- Test: `__tests__/ui/itemsQuery.test.js`; Playwright check + `scripts/e2e/ui-check.mjs`.

- [ ] **Step 1:** itemsQuery tests for `incomplete` (parse `1`/`true` → true, anything else false; serialize omits when false) → FAIL → implement → PASS.
- [ ] **Step 2:** UI as listed. **Step 3: Verify** tsc, lint, vitest, `npm run build`; on dev DB `ans` (admin@example.com / graph-test-pw) set a rule, see badge, filter, callout, dashboard tile, link; both themes, 1280 and 390 px; reset the DB rules afterwards; `BASE_URL=… ADMIN_PASSWORD=graph-test-pw node scripts/e2e/ui-check.mjs` passes.
- [ ] **Step 4: Commit** `feat(ui): show incomplete items`

### Task 4: Ansible inventory

**Files:**
- Modify: `integrations/ansible/plugins/inventory/inventory.py` (`HOSTVARS["missing"] = "blokhouse_missing"`; DOCUMENTATION mentions it), `integrations/ansible/README.md` (host variables table), `integrations/ansible/tests/unit/plugins/inventory/test_inventory.py`
- [ ] **Step 1:** failing unit test: an API item with `missing: ["IP"]` yields hostvar `blokhouse_missing == ["IP"]`; an item without the key (older Blokhouse) yields no error. Run the collection's unit tests the way CI does (see `.github/workflows/ci.yml` job `ansible-collection`) → FAIL → implement → PASS.
- [ ] **Step 2: Commit** `feat(ansible): blokhouse_missing host variable`
