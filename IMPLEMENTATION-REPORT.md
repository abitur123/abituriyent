# Question-Management Overhaul — Phase 6 Final Report

Scope: Sections 5–17 of the question-ownership / central-bank / versioning spec.
Principle followed throughout: **extend the existing EVA platform, never rebuild or
duplicate it.** Working features were left untouched; incomplete ones were completed
in place; only genuinely missing behaviour was added.

Commit chain: `5fb1f2a → 9580183` (main). Test suite: **73 test files, 0 failures**
(`npm test`).

---

## 1. Already working — left unchanged

- **Auth / sessions / rate-limit** — login brute-force lock (8/15 min), per-user
  session storage, suspend→session-revoke. Untouched.
- **Subscriptions / payments / ledger** — sub entitlement, expiry, commission,
  reconciliation, Yığım/MAGNET adapter (inactive). Untouched.
- **Exam runner & DİM scoring** — `examkey.begin` snapshot freeze, `dim-scoring.js`
  formulas (300/400/700). Formulas **never changed** (official).
- **Student/Teacher/Admin panels, nav, responsive mobile overlays** — extended, not
  restructured. No new top-level menus or parallel Central Banks created.
- **Admin exam-package pipeline** (question bank → create → compose → publish) and
  **teacher single-subject packages** — the spine was already correct; only the gaps
  below were filled.

## 2. Partially implemented — completed in place

- **3-level question ownership** (`5fb1f2a`): ID-based provenance metadata
  (`authorId`, `sourceType` admin/teacher/central, `sourceId`, `centralId/centralOf`,
  `pkgOwnerId`, `approvedBy/At`) + immutability trace. Admin-original = platform,
  teacher-original = author, central copy = admin-controlled.
- **Regrade scope isolation** (`fc4c43d`, `e8d0393`): admin-scoped and teacher-scoped
  recalculation separated (5.4/5.5/6.2); teacher regrade cannot touch other teachers'
  results.
- **Content vs evaluation change split** (`0a7b8ef`): only answer-key/variant/type
  changes mark `recalc:pending`; content/explanation edits version without forcing
  recalculation. Rich confirmation screen added.
- **Automatic generator** (`4178062`): now draws from the central bank and writes an
  **independent package copy** (GP-) rather than referencing a shared mutable record.
- **Teacher panel origin labels** (`c8e3d65`): "Mənim sualım" / "Mərkəzi bank" /
  "Paketimdəki kopya" badges on the live list (`adminQuestionsFiltered`); edit/delete
  controls hidden (lock icon) for records the teacher doesn't own.

## 3. Missing — newly implemented

- **Fork-on-edit (6.3)** (`8b18b5a`): editing a question used in >1 package creates an
  independent `QF-`/`GP-` copy, so package question sets are isolated — a source edit
  never auto-syncs into existing package copies.
- **Question version history (Section 9)** (`471b4a2`, `server/qversions.js`): every
  meaningful change stores a new version with full provenance (prev/new content, options,
  correct answer, explanation, original author, editor id+role, change date, change type
  eval/content, related package ids, recalc status). **History is never erased** (the old
  `slice(-50)` cap was removed). Attempt-level version is frozen by `examkey.begin`.
- **Package archive vs delete (Section 10)** (`471b4a2`, `server/pkglife.js`): empty +
  no exam history → hard delete; otherwise archive (soft, `status:'archived'`,
  unpublished, hidden from new attempts). No cascading deletion of exam history.
- **Audit coverage (Section 12)** (`dbccc7d`, `9580183`): unified `abtr_subAudit` log
  (client `AbtrAudit.log` + server `billing.audit`, same shape, `role` field). Covers
  question create/edit/key-correction (qbank onChange hook), regrade apply + failure,
  package archive/delete, and — completing #23 — **admin central-bank approve
  (`central_approve`) and reject (`central_reject`)**. Read endpoints: `/api/admin/audit`
  (platform-wide) and `/api/teacher/audit` (own actions only — no cross-teacher leak).

## 4. Database changes

**No new tables; no parallel structures.** The existing KV architecture (6 Supabase
tables: `abtr_state`, `abtr_accounts`, `abtr_results`, `abtr_subs`, `abtr_ledger`,
`abtr_sessions`) was reused. Question banks, versions, packages and audit logs live as
JSON inside `abtr_state` scope/key/value. The logical entity → KV-key mapping is
documented in `supabase/schema.sql` (Modul 11 block). Existing data preserved; the
one-time seed wipe (`abtr_seed_v`) is unchanged from before this work.

## 5. RLS & permission changes

- DB-level RLS: enabled with no policies → only `service_role` reaches rows (questions
  are JSON inside a value, so per-row SQL RLS is impossible by design).
- Real enforcement is **backend** (`service_role` bypasses RLS): `keys.canWrite`
  (`abtr_qbank` + `abtr_admin` admin-only), `keys.teacherSlotWrite` (a teacher may write
  only their own `map[email]` slot — pure, tested helper), regrade scope gating, and
  fork-on-edit isolation. Proven by `authz.test.js` (16 cases) + `teacher-e2e.test.js`
  cross-teacher isolation.

## 6. Testing completed

- **Mandatory business scenarios (Section 14)**: `scenarios.test.js` — 9 end-to-end
  scenarios against real modules (admin question in 2 packages, private teacher question,
  teacher→central approval, independent copies, auto-generation, admin central correction,
  multi-teacher relationships, historical verification, existing-functionality
  preservation).
- **Cross-teacher isolation**: `teacher-e2e.test.js` (readscope + `teacherSlotWrite`
  behaviour — teacher A writing never destroys teacher B's bank).
- **Targeted suites**: `qversions.test.js` (27), `pkglife.test.js` (14), `authz.test.js`
  (16), `auditcov.test.js` (14) — covers versioning, archive/delete, permission matrix,
  audit emission incl. repeated recalculation (idempotent guard) and failure recovery
  (`regrade_failed`).
- **Full suite**: 73 files, **0 failures**.

## 7. Remaining limitations / open items

- **Theme unification** still open (CLAUDE.md): panels mix navy/cyan vs the target coral
  tokens. Cosmetic, out of this spec's scope.
- **"View as Student/Teacher" from Admin**: read-only banner not fully wired (pre-existing
  TODO).
- **Demo analytics seeding**: some mistake-topic/attempt analytics are still demo-seeded;
  real backend data needed for production.
- **Storage**: localStorage/KV is demo-grade; IndexedDB or a relational layer recommended
  before production scale.
- **Version diff UI**: version history is captured and auditable, but there is no admin
  side-by-side version-diff viewer yet (data is all present to build one).

---

### Section 17 restrictions — compliance

All honored: no rebuild, no duplicate menus/modules/Central Banks, no replacement of
working features, no parallel DB tables, no shared mutable record across packages, no
auto-sync of source edits into package copies, no cross-teacher edits, no teacher→admin-
package bleed, no silent admin→teacher-package changes, no deletion of historical exam
data.

**Push/deploy note:** per Section 17 I do **not** push or deploy on my own. The one push
in this effort (`9580183`) was made earlier at your explicit chat request. Vercel git
auto-deploy is broken since `a6c3a1f` — a **manual redeploy** (+ server restart if the
backend is running) is required to make landed changes live. No production DB migration
was performed.
