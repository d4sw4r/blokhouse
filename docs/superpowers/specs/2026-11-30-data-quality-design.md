# Data quality: incomplete items — design

Date: 2026-11-30. Approved in conversation.

## Intent

Blokhouse is the single source of truth; it is only as good as the completeness of its data.
Operators define what an item of each type must have and see which items fall short, so the gaps
get filled over time. Nothing is ever blocked.

## Goals

- **Rules**
  - Custom fields with `required = true` (existing flag): a field with a type applies to items of that type; a field without a type applies to all items.
  - New per-type flags for standard fields: `requireIp`, `requireMac`, `requireDescription`, `requireTag` (at least one tag). Edited on the Types page.
  - Items without a type are checked against global required custom fields only. "No type" itself is not a gap.
  - A value is missing when it is null or an empty string (custom field: no value row, or a row whose value is empty). Whitespace is not trimmed, because the database filter could not do the same.
- **Computed at query time**, never stored: changing a rule takes effect immediately for every item, whatever wrote it (UI, legacy API, v1 API, Ansible, Puppet, import, bulk).
- **Where it shows**
  - Items list: warning badge "Incomplete" next to the name, tooltip/title listing what is missing ("IP, OS"); filter "Incomplete only" (`incomplete=1` in the URL).
  - Item page: warning callout listing the missing fields; missing fields marked in the Details and Custom fields panels.
  - Dashboard: tile "Incomplete items" with the count, linking to `/items?incomplete=1`.
- **API**
  - `missing: string[]` on items from `GET /api/configuration-items`, `GET /api/configuration-items/{id}` and all `/api/v1` item responses. It holds display labels: "IP", "MAC", "Description", "Tag", and the custom field's label.
  - Filter `incomplete=true` on `GET /api/configuration-items`, on its export, and on `GET /api/v1/configuration-items`.
  - Dashboard API: `incompleteCount`.
  - Types APIs (legacy `/api/types` and `/api/types/{id}`, v1 `/api/v1/types`): return the four flags; legacy POST/PUT accept them.
- **Ansible inventory**: host variable `blokhouse_missing`.

## Non-goals and anti-goals

- No blocking of saves anywhere (anti-goal: breaking imports or automation).
- No stored completeness flag or score, and no notifications.
- No rules beyond presence, such as format checks; existing validation stays as it is.

## Constraints

- One additive migration: four boolean columns on `ItemType`, default false. Existing installs see no incomplete items until someone sets a rule. Custom fields already marked required start counting at once; the upgrade note says so.
- The incomplete filter must be a Prisma `where`, so pagination, counts and sorting stay in the database.
- Existing response fields and params are unchanged; `missing` is additive.

## Approaches

1. **Query-time rules → Prisma `where` + per-item `missing` (chosen):** always consistent, no write-path hooks.
2. A stored flag recomputed on every write and on rule changes: many write paths, rule changes would need a backfill, and it can drift.
3. A computed SQL view: hard to keep in sync with Prisma and to test.

## Left to the builder

Badge and callout styling within the existing design tokens; exact copy in sentence case; how the
Types page lays out the four checkboxes.
