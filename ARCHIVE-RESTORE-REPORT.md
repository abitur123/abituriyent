# Package Archiving & Restoration — Phase 6 Final Report

**Scope:** Unified Examination Package Archiving/Restoration across Admin and Teacher
panels (spec sections 1–16).
**Principle:** extend the existing EVA platform — one archiving mechanism, two separate
ownership-scoped management areas. No rebuilds, no duplicate modules, no new DB tables.

**Commit chain (local, NOT pushed):**
`a02e375`† → `6f3d347` → `0b971bd` → `95d0c5a` → `766c10c` → `692fa90`
†`a02e375` was pushed earlier at the user's explicit "push it" request, before the
"do not push" restriction was given; the five feature commits above it remain local.

**Tests:** `npm test` → **2484 ✓ / 0 ✗**, exit 0 (incl. new `archive-restore.test.js`, 48 ✓).

---

## 1. Existing functionality reused

- **`server/pkglife.js`** — shared decide/hasHistory/archived engine (empty+no-history →
  delete, else archive). Reused as the one underlying mechanism.
- **Package status model** — existing `draft`/`ready`/`published`/`cancelled` statuses;
  `archived` was already a known status with partial support.
- **Card design, confirm dialog (`askConfirm`), filter chips, subject/group drill-down** —
  reused verbatim for the archive UI in both panels.
- **Audit system** — `window.AbtrAudit` → `abtr_subAudit`, with the existing scoped
  viewers `/api/admin/audit` and `/api/teacher/audit`.
- **Backend authorization** — `keys.canWrite` + `keys.teacherSlotWrite`
  (`server.js:896/944`) and all-tables RLS (`supabase/schema.sql`).
- **History helpers** — `_pkgHasHistory` (both panels).
- **Edit modal** `openPkgEdit` — reused as the archive "View Details" action.

## 2. Existing functionality improved

- **`delAdmPkg`** (both panels) — was a hard delete; now follows the pkglife principle
  (empty+no-history → permanent delete; otherwise archive, history preserved).
- **Archive metadata** — archive now records `archivedAt` + `archivedBy` (user ID) +
  `prevStatus` (capturing the *published* flag, not just status).
- **Restore** — now shows a confirmation dialog, records `restoredAt` + `restoredBy`,
  clears `prevStatus`, and never re-publishes (exam is not auto-reopened).
- **Audit entries** — archive/restore now carry owner ID, previous status (oldValue),
  new status (newValue), action, actor, role, timestamp.

## 3. Newly implemented functionality

- **Dedicated "Archived Packages" section** in each panel (own state `pkgArchiveOpen`),
  with search, subject (Teacher) / examination-group (Admin) filter, archive-date sort,
  archive cards (ID, subject, group, questions, duration, creation date, archive date,
  previous status, participation/attempts), **Restore** + **View Details**, independent
  empty state with a "return to active packages" action.
- **"Arxiv · N" entry button** in each panel's active package header.
- Active browser now always **excludes archived** packages.
- **`_pkgAttempts`** helper (both panels) — participation count from `abtr_results`.
- **`server/archive-restore.test.js`** — 9 mandatory scenarios, 48 checks.

## 4. Admin Panel changes (`Admin.dc.html`)

- State: `pkgArchiveOpen`, `pkgArchSearch`, `pkgArchGrp`, `pkgArchSort`.
- Group builder excludes archived; new dedicated archive VM (search/group/sort).
- Card VM: `archivedAt/By`, `prevStatus`, ID, group, creation date, attempts labels.
- `archive` records full metadata + audit `exam_archive`; `restore` adds confirm dialog +
  `restoredAt/By` + audit `exam_unarchive` (new action label added).
- Archive section reuses the existing İmtahan paketləri management area (no new menu).

## 5. Teacher Panel changes (`Teacher.dc.html`)

- Same state vars and dedicated archive VM (subject filter), scoped to the teacher's own
  `admPkgs` in `abtr_teacher`.
- `_archiveAdmPkgNow`/`archiveAdmPkg` record full metadata; `restoreAdmPkg` gains confirm
  dialog + `restoredAt/By` + republish warning when previously published.
- `_pkgAudit` extended to log previous/new status + owner ID.
- Dead legacy `tPkgs`/`tpkEdit` VM left untouched (harmless, never rendered).

## 6. Database changes

- **None structural.** Archived packages live in the existing package records
  (`admPkgs` inside `abtr_admin` / `abtr_teacher`). No separate archive table, no new
  columns, no migration. New fields (`archivedAt`, `archivedBy`, `prevStatus`,
  `restoredAt`, `restoredBy`) are JSON properties on the existing package object —
  logical requirements, not schema changes. No destructive/cascading operations.

## 7. Security and permission checks

- **Ownership isolation** enforced server-side: `teacherSlotWrite` restricts a teacher's
  write to their own email slot (Teacher A cannot touch Teacher B's packages);
  `canWrite('abtr_admin', role)` is admin-only (teachers cannot write admin packages).
- **RLS**: all Supabase tables RLS-enabled with no policy → only `service_role` (backend)
  reads/writes; the backend engine is the authorization layer. Not frontend-only.
- **Audit inspection scoped**: `/api/admin/audit` (admin + `results.read`),
  `/api/teacher/audit` (filtered to the teacher's own `actorEmail`).
- Verified by `authz.test.js` and `archive-restore.test.js` scenario 9.

## 8. Tests performed

- `server/archive-restore.test.js` — **48 checks** across all 9 mandatory scenarios
  (archive, restore, separation, historical data, active exam, repeated cycles,
  unauthorized access), tying static assertions on the real DC handlers to real
  `server/keys.js` ownership logic.
- Full suite `npm test` → **2484 ✓ / 0 ✗**, exit 0 (regression-safe:
  `demobank`, `authz`, `responsive`, `pkglife`, `auditcov`, etc. all green).
- DC template integrity: sc-if/sc-for balance (Admin 579/419, Teacher 572/405),
  single x-dc script block parses in each file.

## 9. Remaining issues / notes

- **Not pushed, not deployed** — per the critical restrictions, the 5 feature commits
  stay local; no Vercel deploy. (`a02e375` was pushed earlier at the user's explicit
  request, pre-restriction.)
- **Topic field** (spec §5) — packages carry topics per *question*, not per package, so
  no package-level topic is shown; question topics remain visible via "View Details".
- **Live logged-in click-through** was not run: the dev server runs in backend-session
  mode (empty localStorage, login redirect) and the committed `server/data` cannot be
  mutated to log in without seeding; verification is static + unit-test based, matching
  this repo's established workflow.
- Dead legacy `tPkgs`/`openTpkEdit`/`tpkEdit*` VM in Teacher.dc.html remains (harmless,
  never rendered) — optional cleanup available.
