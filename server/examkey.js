'use strict';
/* =========================================================================
   İmtahan cavab açarı (9-cu bənd)
   -------------------------------------------------------------------------
   Problem: sual bankı `abtr_admin.adminQList` içində `correct`/`ans` ilə
   birlikdə brauzerə gedirdi → tələbə imtahan zamanı DevTools-dan
   düzgün cavabları oxuya bilərdi.

   Həll:
     • /api/state tələbəyə bankı CAVABSIZ göndərir
     • imtahan başlayanda sessiya açılır (/api/exam/begin)
     • cavab açarı YALNIZ təhvildən sonra verilir (/api/exam/key)
       — açar veriləndə sessiya "submitted" işarələnir, geri qayıtmaq yoxdur

   Sual eyniləşdirməsi: məzmun barmaq izi (subj|type|qAz) — sxem dəyişmir.
   ========================================================================= */

const crypto = require('crypto');
const store = require('./store');

const SESS_KEY = 'exam_sessions';
const MAX_AGE_MS = 12 * 60 * 60 * 1000;   /* 12 saat sonra sessiya ölür */

/* Sualın kimlik sətri — client eyni qaydada qurur (hash lazım deyil) */
function identity(q) {
  return [q.subj || '', q.type || 'closed', String(q.qAz || q.q || '').trim()].join('|');
}
/* Saxlama üçün qısa hash (sessiyada tam mətn saxlamamaq üçün) */
function fingerprint(qOrId) {
  const s = typeof qOrId === 'string' ? qOrId : identity(qOrId);
  return crypto.createHash('sha256').update(s).digest('hex').slice(0, 20);
}

/* Bankdakı bütün sualları barmaq izinə görə indeksləşdir */
function bankIndex() {
  const admin = store.readJSON('abtr_admin', {}, null, false) || {};
  const teacher = store.readJSON('abtr_teacher', {}, null, false) || {};
  /* Bank artıq ayrıca açardadır; köhnə yazılar üçün abtr_admin da oxunur. */
  const qbank = store.readJSON('abtr_qbank', [], null, false);
  const all = []
    .concat(Array.isArray(qbank) ? qbank : [])
    .concat(admin.adminQList || [])
    .concat(teacher.tQBank || []);
  const idx = {};
  all.forEach((q) => { if (q) idx[fingerprint(q)] = q; });
  return idx;
}

/* Sualdan cavabları çıxar (tələbəyə gedən variant) */
function stripQuestion(q) {
  if (!q || typeof q !== 'object') return q;
  const c = Object.assign({}, q);
  delete c.correct;
  delete c.ans;
  delete c.explain;
  delete c.explanation;
  return c;
}

/* /api/state üçün: tələbəyə gedən state-dən cavabları təmizlə */
function sanitizeStateForStudent(state) {
  const out = Object.assign({}, state);

  /* abtr_qbank massivdir (obyekt deyil) — ayrıca təmizlənir. */
  if (out.abtr_qbank) {
    try {
      const arr = JSON.parse(out.abtr_qbank);
      if (Array.isArray(arr)) out.abtr_qbank = JSON.stringify(arr.map(stripQuestion));
    } catch (e) {}
  }
  ['abtr_admin', 'abtr_teacher'].forEach((k) => {
    if (!out[k]) return;
    let o;
    try { o = JSON.parse(out[k]); } catch (e) { return; }
    if (!o || typeof o !== 'object') return;
    let touched = false;
    if (Array.isArray(o.adminQList)) { o.adminQList = o.adminQList.map(stripQuestion); touched = true; }
    if (Array.isArray(o.tQBank)) { o.tQBank = o.tQBank.map(stripQuestion); touched = true; }
    if (Array.isArray(o.qbList)) { o.qbList = o.qbList.map(stripQuestion); touched = true; }
    if (touched) out[k] = JSON.stringify(o);
  });
  return out;
}

/* ---------------- sessiyalar ---------------- */
function sessions() { return store.readJSON(SESS_KEY, {}, null, false) || {}; }
function saveSessions(s) { store.writeJSON(SESS_KEY, s, null, false); }

function prune(all) {
  const now = Date.now();
  let ch = false;
  Object.keys(all).forEach((id) => {
    if (now - (all[id].startedAt || 0) > MAX_AGE_MS) { delete all[id]; ch = true; }
  });
  return ch;
}

/* İmtahan başlayır — client sualların KİMLİK SƏTİRLƏRİNİ göndərir.
   Sessiyada yalnız hash saxlanılır (yer qənaəti + gizlilik). */
function begin(uid, ids, meta) {
  const all = sessions();
  prune(all);
  const list = Array.isArray(ids) ? ids.slice(0, 500).map(String) : [];
  const id = 'es_' + crypto.randomBytes(12).toString('hex');
  all[id] = {
    uid,
    fps: list.map((x) => fingerprint(x)),
    startedAt: Date.now(),
    status: 'open',
    meta: meta || null
  };
  saveSessions(all);
  return { ok: true, sessionId: id, count: list.length };
}

/* Cavab açarını ver — YALNIZ təhvil anında, sessiya sahibinə.
   Cavab client-in göndərdiyi KİMLİK SƏTİRLƏRİ ilə indekslənir ki,
   brauzerdə hash hesablamağa ehtiyac qalmasın. */
function releaseKey(uid, sessionId, ids) {
  const all = sessions();
  const s = all[sessionId];
  if (!s) return { ok: false, err: 'no_session' };
  if (s.uid !== uid) return { ok: false, err: 'forbidden' };

  s.status = 'submitted';
  s.submittedAt = Date.now();
  saveSessions(all);

  const allowed = new Set(s.fps);
  const idx = bankIndex();
  const key = {};
  (Array.isArray(ids) ? ids.slice(0, 500) : []).forEach((raw) => {
    const id = String(raw);
    const fp = fingerprint(id);
    if (!allowed.has(fp)) return;          /* yalnız bu sessiyanın sualları */
    const q = idx[fp];
    if (!q) return;
    key[id] = { correct: q.correct !== undefined ? q.correct : 0, ans: q.ans || '' };
  });
  return { ok: true, key, count: Object.keys(key).length };
}

module.exports = {
  fingerprint, identity, bankIndex, stripQuestion, sanitizeStateForStudent,
  begin, releaseKey, sessions, SESS_KEY
};
