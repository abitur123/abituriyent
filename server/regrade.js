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

/* Cari açarla hansı nəticələr dəyişər? rowsById: rid → tam nəticə obyekti. */
async function computeAffected(qid) {
  const q = bankByQid()[String(qid)];
  if (!q) return { ok: false, err: 'q_not_found' };
  const key = { type: q.type || 'closed', correct: q.correct, ans: q.ans };
  const rows = await results.load(null, 5000, false);
  const affected = []; const rowsById = {};
  rows.forEach((r) => {
    if (!r || !Array.isArray(r.qd)) return;
    const e = r.qd.find((x) => String(x.qid) === String(qid));
    if (!e || e.keyless) return;
    const answered = !(e.a === undefined || e.a === null || e.a === '');
    const newOk = answered && scoring.gradeOne({ type: e.type, correct: key.correct, ans: key.ans }, e.a);
    if (!!newOk === !!e.ok) return;      /* dəyişiklik yoxdur */
    const id = results.idOf(r);
    rowsById[id] = r;
    affected.push({ rid: id, user: r.user, date: r.date, subj: e.subj, type: e.type,
      answer: e.a, wasOk: !!e.ok, nowOk: !!newOk, oldDim: r.dim });
  });
  return { ok: true, q: q, key: key, affected: affected, rowsById: rowsById };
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

/* 1) SCAN — təsirlənənləri tap, pending sorğu yarat (dəyişiklik yoxdur). */
async function scan(qid, by, reason) {
  const c = await computeAffected(qid);
  if (!c.ok) return c;
  const list = all();
  const req = {
    id: rid(), qid: String(qid), key: c.key, qText: String((c.q && (c.q.qAz || c.q.q)) || '').slice(0, 120),
    reason: String(reason || ''), estCount: c.affected.length,
    affected: c.affected.slice(0, 2000).map((a) => ({ rid: a.rid, user: a.user, wasOk: a.wasOk, nowOk: a.nowOk, oldDim: a.oldDim })),
    status: 'pending', createdAt: new Date().toISOString(), createdBy: low(by)
  };
  list.unshift(req); save(list);
  try { billing.audit(by, 'all', 'regrade_scan', null, { qid: String(qid), count: c.affected.length }); } catch (e) {}
  return { ok: true, request: req };
}

/* 2) APPLY — admin təsdiqi. Idempotent (yalnız pending). */
async function apply(id, by) {
  const list = all();
  const req = list.find((x) => x.id === id);
  if (!req) return { ok: false, err: 'not_found' };
  if (req.status !== 'pending') return { ok: false, err: 'not_pending' };   /* təkrar/dublikat qoruması */
  const c = await computeAffected(req.qid);
  if (!c.ok) { req.status = 'failed'; req.error = c.err; req.doneAt = new Date().toISOString(); save(list);
    return { ok: false, err: c.err }; }
  const out = []; let failed = 0;
  for (const a of c.affected) {
    try {
      const r = c.rowsById[a.rid];
      if (!r || !Array.isArray(r.qd)) { failed++; continue; }
      const e = r.qd.find((x) => String(x.qid) === String(req.qid));
      if (!e || e.keyless) continue;
      const oldDim = r.dim;
      if (!_rescoreOne(r, e, c.key)) continue;
      r.regrade = Array.isArray(r.regrade) ? r.regrade : [];
      r.regrade.push({ qid: String(req.qid), at: new Date().toISOString(), oldDim: oldDim, newDim: r.dim, by: low(by), reqId: req.id });
      await results.update(r);
      out.push({ rid: a.rid, user: a.user, oldDim: oldDim, newDim: r.dim, delta: r1(r.dim - oldDim) });
    } catch (err) { failed++; }
  }
  req.status = 'done'; req.doneAt = new Date().toISOString(); req.approvedBy = low(by);
  req.results = out; req.failed = failed;
  save(list);
  try { billing.audit(by, 'all', 'regrade_apply', null, { qid: req.qid, changed: out.length, failed: failed }); } catch (e) {}
  return { ok: true, request: req, changed: out.length, failed: failed };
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

module.exports = { scan, apply, reject, all, computeAffected, RKEY, _rescoreOne };
