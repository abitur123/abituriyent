'use strict';
/* =========================================================================
   Regrade — admin təsdiqli yenidən-hesablama (Stage 4, Modul 6/8)
   -------------------------------------------------------------------------
   PRİNSİP (danışıqsız): tələbənin ORİJİNAL cavabı heç vaxt dəyişmir/itmir.
   Sualın açarı dəyişəndə yalnız QİYMƏTLƏNDİRMƏ yenidən hesablanır —
   nəticənin `qd` (per-sual detal) içindəki orijinal cavabdan.

   Axın:
     scan(qid)   → cari bank açarı ilə köhnə nəticələri yoxlayır, təsirlənənləri
                   tapır, PENDING sorğu yaradır (heç nə dəyişmir).
     apply(id)   → admin təsdiqləyir: hər nəticəni orijinal cavabla + yeni açarla
                   yenidən hesablayır, köhnə balı audit-də saxlayır, idempotentdir.
     reject(id)  → sorğunu rədd edir.

   DİM balı yalnız `tc`-dən (per-fənn c/k/w/y) asılıdır — biz onu dəqiq
   gradeAnswers məntiqi ilə düzəldib scoring.verifyRecord ilə yenidən hesablayırıq.
   ========================================================================= */

const store = require('./store');
const scoring = require('./scoring');
const results = require('./results');
const billing = require('./billing');

const RKEY = 'abtr_regrade';
const low = (x) => String(x || '').trim().toLowerCase();
const rid = () => 'rg_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const r1 = (x) => Math.round((Number(x) || 0) * 10) / 10;

function all() { return store.readJSON(RKEY, [], null, false) || []; }
function save(list) { store.writeJSON(RKEY, list.slice(0, 500), null, false); }

/* qid → cari bank sualı (admin bankı + hər müəllimin tQBank-ı) */
function bankByQid() {
  const map = {};
  try {
    (store.readJSON('abtr_qbank', [], null, false) || []).forEach((q) => { if (q && q.id != null) map[String(q.id)] = q; });
    const tm = store.readJSON('abtr_teacher', {}, null, false) || {};
    if (tm && typeof tm === 'object') Object.keys(tm).forEach((em) => {
      ((tm[em] && tm[em].tQBank) || []).forEach((q) => { if (q && q.id != null && !map[String(q.id)]) map[String(q.id)] = q; });
    });
  } catch (e) {}
  return map;
}

/* Müəllim-sahibli paketlərin id çoxluğu — admin regrade onlara TOXUNMAMALIDIR.
   Spec 5.4/5.5: «Never automatically modify teacher-owned package questions or
   teacher examination results» və «Do not extend this recalculation to
   teacher-owned packages simply because they use a question from the same
   source». Cəhd hansı paketdə verilibsə (r.pkgId) ona görə süzülür. */
function teacherPkgIdSet() {
  const set = new Set();
  try {
    const tm = store.readJSON('abtr_teacher', {}, null, false) || {};
    if (tm && typeof tm === 'object') Object.keys(tm).forEach((em) => {
      (((tm[em] && tm[em].tPkgs) || [])).forEach((p) => { if (p && p.id != null) set.add(String(p.id)); });
    });
  } catch (e) {}
  return set;
}

/* Bir müəllimin ÖZ paketlərinin id çoxluğu (6.2 müəllim regrade scope). */
function teacherOwnPkgIds(email) {
  const set = new Set(); const em = low(email);
  try {
    const slot = (store.readJSON('abtr_teacher', {}, null, false) || {})[em] || {};
    (((slot && slot.tPkgs) || [])).forEach((p) => { if (p && p.id != null) set.add(String(p.id)); });
  } catch (e) {}
  return set;
}

/* Cari açarla hansı nəticələr dəyişər? rowsById: rid → tam nəticə obyekti.
   opts.teacher verilsə → MÜƏLLİM rejimi (6.2): yalnız həmin müəllimin ÖZ
   paketlərindəki və ÖZ tələbələrinin cəhdləri daxil olur. Əks halda ADMIN
   rejimi (5.4/5.5): müəllim-paket cəhdləri istisna edilir. */
async function computeAffected(qid, opts) {
  opts = opts || {};
  const q = bankByQid()[String(qid)];
  if (!q) return { ok: false, err: 'q_not_found' };
  const key = { type: q.type || 'closed', correct: q.correct, ans: q.ans };
  const calcVer = (q.ver || 1);                    /* sualın cari versiyası (PART 11) */
  const rows = await results.load(null, 5000, false);
  const teacherMode = !!opts.teacher;
  const tPkgs = teacherMode ? teacherOwnPkgIds(opts.teacher) : teacherPkgIdSet();
  let ownStudents = null;
  if (teacherMode) { try { ownStudents = new Set(billing.studentsOf(opts.teacher).map(low)); } catch (e) { ownStudents = new Set(); } }
  const affected = []; const rowsById = {}; let skippedTeacher = 0, skippedScope = 0;
  rows.forEach((r) => {
    if (!r || !Array.isArray(r.qd)) return;
    if (teacherMode) {
      /* MÜƏLLİM SCOPE: yalnız öz paketi VƏ öz tələbəsi (6.2/6.4). */
      if (!(r.pkgId != null && tPkgs.has(String(r.pkgId)))) { skippedScope++; return; }
      if (ownStudents && !ownStudents.has(low(r.user))) { skippedScope++; return; }
    } else {
      /* ADMIN SCOPE: müəllim-paket cəhdi KƏNARDA (5.4/5.5). */
      if (r.pkgId != null && tPkgs.has(String(r.pkgId))) { skippedTeacher++; return; }
    }
    const e = r.qd.find((x) => String(x.qid) === String(qid));
    if (!e || e.keyless) return;
    const answered = !(e.a === undefined || e.a === null || e.a === '');
    const newOk = answered && scoring.gradeOne({ type: e.type, correct: key.correct, ans: key.ans }, e.a);
    if (!!newOk === !!e.ok) return;      /* dəyişiklik yoxdur */
    const id = results.idOf(r);
    rowsById[id] = r;
    /* TƏKLİF OLUNAN bal — ƏSLİ nəticə DƏYİŞMİR: klon üzərində hesablanır.
       Preview admin-ə köhnə→təklif balı göstərir (hələ heç nə yazılmır). */
    let newDim = r.dim;
    try { const clone = JSON.parse(JSON.stringify(r));
      const ce = clone.qd.find((x) => String(x.qid) === String(qid));
      if (ce && _rescoreOne(clone, ce, key)) newDim = clone.dim; } catch (e2) {}
    affected.push({ rid: id, user: r.user, pkgId: (r.pkgId != null ? String(r.pkgId) : ''), date: r.date, subj: e.subj, type: e.type,
      priorCor: (e.cor !== undefined ? e.cor : null),   /* cəhdin qiymətləndirildiyi ƏVVƏLKİ açar (8.3) */
      answer: e.a, wasOk: !!e.ok, nowOk: !!newOk, oldDim: r.dim, newDim: newDim, delta: r1(newDim - r.dim) });
  });
  /* Əvvəlki düzgün cavab (8.3): təsirlənən cəhdlərin çoxunun qiymətləndirildiyi açar. */
  let prevCorrect = null;
  if (affected.length) { const cnt = {}; affected.forEach((a) => { const k = JSON.stringify(a.priorCor); cnt[k] = (cnt[k] || 0) + 1; });
    const top = Object.keys(cnt).sort((x, y) => cnt[y] - cnt[x])[0]; try { prevCorrect = JSON.parse(top); } catch (e3) { prevCorrect = null; } }
  return { ok: true, q: q, key: key, calcVer: calcVer, affected: affected, rowsById: rowsById, skippedTeacher: skippedTeacher, skippedScope: skippedScope, prevCorrect: prevCorrect };
}

/* Bir nəticədə bir sualın qiymətini dəyiş — tc/subjects/sayğacları gradeAnswers
   məntiqi ilə düzəlt, sonra DİM-i yenidən hesabla. Orijinal cavab (e.a) QALIR. */
function _rescoreOne(r, e, key) {
  const answered = !(e.a === undefined || e.a === null || e.a === '');
  const newOk = answered && scoring.gradeOne({ type: e.type, correct: key.correct, ans: key.ans }, e.a);
  if (!!newOk === !!e.ok) return false;
  const subj = e.subj;
  r.tc = r.tc || {}; r.subjects = r.subjects || {};
  const tc = r.tc[subj] = r.tc[subj] || { c: 0, k: 0, w: 0, y: 0 };
  const sj = r.subjects[subj] = r.subjects[subj] || { c: 0, w: 0, t: 0 };
  if (newOk && !e.ok) {
    r.correct = (r.correct || 0) + 1; sj.c = (sj.c || 0) + 1;
    if (e.type === 'coded') tc.k++; else if (e.type === 'written') tc.w++; else tc.c++;
    sj.w = Math.max(0, (sj.w || 0) - 1);
    if (e.type === 'closed') tc.y = Math.max(0, (tc.y || 0) - 1);
  } else {
    r.correct = Math.max(0, (r.correct || 0) - 1); sj.c = Math.max(0, (sj.c || 0) - 1);
    if (e.type === 'coded') tc.k = Math.max(0, tc.k - 1);
    else if (e.type === 'written') tc.w = Math.max(0, tc.w - 1);
    else tc.c = Math.max(0, tc.c - 1);
    sj.w = (sj.w || 0) + 1;
    if (e.type === 'closed') tc.y = (tc.y || 0) + 1;
  }
  r.wrong = Math.max(0, (r.answered || 0) - (r.correct || 0));
  e.ok = !!newOk; e.cor = key.correct;     /* qiymət yeniləndi — AMMA e.a (cavab) toxunulmadı */
  const nv = scoring.verifyRecord(r);
  r.dim = nv.dim; r.dimMax = nv.dimMax;
  return true;
}

/* 1) SCAN — təsirlənənləri tap, pending sorğu yarat (dəyişiklik yoxdur).
   opts.teacher verilsə müəllim-scope (yalnız öz paketləri + öz tələbələri). */
async function scan(qid, by, reason, opts) {
  opts = opts || {};
  const c = await computeAffected(qid, opts);
  if (!c.ok) return c;
  const list = all();
  const totalDelta = r1(c.affected.reduce((s, a) => s + (a.delta || 0), 0));
  /* Spec 5.4 (5): təsirlənən PAKET, CƏHD və TƏLƏBƏ sayı ayrıca göstərilir. */
  const stuSet = new Set(); const pkgSet = new Set();
  c.affected.forEach((a) => { if (a.user) stuSet.add(low(a.user)); if (a.pkgId) pkgSet.add(String(a.pkgId)); });
  const req = {
    id: rid(), qid: String(qid), key: c.key, qText: String((c.q && (c.q.qAz || c.q.q)) || '').slice(0, 120),
    reason: String(reason || ''), estCount: c.affected.length,
    studentCount: stuSet.size, packageCount: pkgSet.size, skippedTeacher: (c.skippedTeacher || 0),
    /* 8.3 təsdiq ekranı: Sual ID + əvvəlki/yeni düzgün cavab. */
    prevCorrect: (c.prevCorrect !== undefined ? c.prevCorrect : null),
    newCorrect: (c.key && c.key.correct !== undefined ? c.key.correct : null),
    newAns: (c.key && c.key.ans !== undefined ? c.key.ans : null),
    scopeTeacher: (opts.teacher ? low(opts.teacher) : null),   /* müəllim-scope izi (apply eyni scope-la) */
    /* Hesablama versiyası — sualın versiyası + formul nəsli (audit/izləmə) */
    calcVer: c.calcVer, scoreVer: scoring.SCORING_VERSION, totalDelta: totalDelta,
    affected: c.affected.slice(0, 2000).map((a) => ({ rid: a.rid, user: a.user, wasOk: a.wasOk, nowOk: a.nowOk, oldDim: a.oldDim, newDim: a.newDim, delta: a.delta })),
    status: 'pending', createdAt: new Date().toISOString(), createdBy: low(by)
  };
  list.unshift(req); save(list);
  try { billing.audit(by, 'all', 'regrade_scan', null, { qid: String(qid), count: c.affected.length }); } catch (e) {}
  return { ok: true, request: req };
}

/* 2) APPLY — admin təsdiqi. Idempotent (yalnız pending).
   PRODUKSİYA TƏSDİQİ: confirm !== true olarsa HEÇ NƏ dəyişmir — ayrıca açıq
   təsdiq tələb olunur (təsadüfi klik tarixi balları dəyişməsin). */
async function apply(id, by, confirm, role) {
  const list = all();
  const req = list.find((x) => x.id === id);
  if (!req) return { ok: false, err: 'not_found' };
  if (req.status !== 'pending') return { ok: false, err: 'not_pending' };   /* təkrar/dublikat qoruması */
  if (confirm !== true) return { ok: false, err: 'confirm_required', estCount: req.estCount };
  /* Eyni scope ilə yenidən hesabla (müəllim sorğusu müəllim-scope qalır). */
  const c = await computeAffected(req.qid, (req.scopeTeacher ? { teacher: req.scopeTeacher } : {}));
  if (!c.ok) { req.status = 'failed'; req.error = c.err; req.doneAt = new Date().toISOString(); save(list);
    /* Section 12 — yenidən-hesablama UĞURSUZLUĞU audit edilir. */
    try { billing.audit(by, 'all', 'regrade_failed', null, { qid: req.qid, error: c.err },
      { module: 'questions', role: role || null, targetType: 'question', targetId: req.qid, status: 'failed', meta: { recalc: 'failed' } }); } catch (e) {}
    return { ok: false, err: c.err }; }
  const out = []; let failed = 0;
  for (const a of c.affected) {
    try {
      const r = c.rowsById[a.rid];
      if (!r || !Array.isArray(r.qd)) { failed++; continue; }
      const e = r.qd.find((x) => String(x.qid) === String(req.qid));
      if (!e || e.keyless) continue;
      const oldDim = r.dim;
      /* ROLLBACK üçün bal-aid sahələrin TAM snapshot-u (orijinal cavab e.a
         onsuz da toxunulmur). Rollback bu snapshot-dan bərpa edir. */
      const before = { dim: r.dim, dimMax: r.dimMax, correct: r.correct, wrong: r.wrong,
        tc: JSON.parse(JSON.stringify(r.tc || {})), subjects: JSON.parse(JSON.stringify(r.subjects || {})),
        ok: !!e.ok, cor: e.cor };
      if (!_rescoreOne(r, e, c.key)) continue;
      r.regrade = Array.isArray(r.regrade) ? r.regrade : [];
      r.regrade.push({ qid: String(req.qid), at: new Date().toISOString(), oldDim: oldDim, newDim: r.dim,
        by: low(by), reqId: req.id, calcVer: c.calcVer, scoreVer: scoring.SCORING_VERSION, before: before });
      await results.update(r);
      out.push({ rid: a.rid, user: a.user, oldDim: oldDim, newDim: r.dim, delta: r1(r.dim - oldDim) });
    } catch (err) { failed++; }
  }
  req.status = 'done'; req.doneAt = new Date().toISOString(); req.approvedBy = low(by);
  req.results = out; req.failed = failed;
  save(list);
  try { billing.audit(by, 'all', 'regrade_apply', null, { qid: req.qid, changed: out.length, failed: failed, calcVer: c.calcVer, scoreVer: scoring.SCORING_VERSION },
    { module: 'questions', role: role || null, targetType: 'question', targetId: req.qid,
      meta: { recalc: 'done', changed: out.length, failed: failed, scopeTeacher: req.scopeTeacher || null } }); } catch (e) {}
  return { ok: true, request: req, changed: out.length, failed: failed };
}

/* 4) ROLLBACK — tətbiq olunmuş regrade-i geri al. Hər nəticənin bal sahələrini
   APPLY-dakı `before` snapshot-undan bərpa edir. Orijinal cavablar (qd[].a) onsuz
   da heç vaxt dəyişmirdi. Tarixçə POZULMUR — regrade[] qeydi qalır, əlavə
   rollback qeydi yazılır. confirm tələb olunur (produksiya qorunması). */
async function rollback(id, by, confirm) {
  const list = all();
  const req = list.find((x) => x.id === id);
  if (!req) return { ok: false, err: 'not_found' };
  if (req.status !== 'done') return { ok: false, err: 'not_done' };
  if (req.rolledBack) return { ok: false, err: 'already_rolled_back' };
  if (confirm !== true) return { ok: false, err: 'confirm_required' };
  const rows = await results.load(null, 5000, false);
  const byId = {}; rows.forEach((r) => { byId[results.idOf(r)] = r; });
  let restored = 0, failed = 0;
  for (const o of (req.results || [])) {
    try {
      const r = byId[o.rid];
      if (!r || !Array.isArray(r.regrade)) { failed++; continue; }
      /* bu sorğuya aid SON regrade qeydini tap (before snapshot-u orada) */
      const ent = [...r.regrade].reverse().find((x) => x.reqId === req.id && x.before && !x.rolledBack);
      if (!ent) { failed++; continue; }
      const b = ent.before;
      r.dim = b.dim; r.dimMax = b.dimMax; r.correct = b.correct; r.wrong = b.wrong;
      r.tc = b.tc; r.subjects = b.subjects;
      const e = r.qd.find((x) => String(x.qid) === String(req.qid));
      if (e) { e.ok = b.ok; e.cor = b.cor; }
      ent.rolledBack = true; ent.rolledBackAt = new Date().toISOString(); ent.rolledBackBy = low(by);
      await results.update(r);
      restored++;
    } catch (err) { failed++; }
  }
  req.rolledBack = true; req.rolledBackAt = new Date().toISOString(); req.rolledBackBy = low(by); req.restored = restored;
  save(list);
  try { billing.audit(by, 'all', 'regrade_rollback', null, { qid: req.qid, restored: restored, failed: failed }); } catch (e) {}
  return { ok: true, request: req, restored: restored, failed: failed };
}

/* 3) REJECT */
function reject(id, by) {
  const list = all();
  const req = list.find((x) => x.id === id);
  if (!req) return { ok: false, err: 'not_found' };
  if (req.status !== 'pending') return { ok: false, err: 'not_pending' };
  req.status = 'rejected'; req.approvedBy = low(by); req.doneAt = new Date().toISOString();
  save(list);
  try { billing.audit(by, 'all', 'regrade_reject', null, { qid: req.qid }); } catch (e) {}
  return { ok: true, request: req };
}

module.exports = { scan, apply, reject, rollback, all, computeAffected, RKEY, _rescoreOne };
