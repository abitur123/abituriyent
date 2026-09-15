'use strict';
/* =========================================================================
   SÜPÜRGƏ 16 — imtahanın SERVER tərəfində qiymətləndirilməsi
   -------------------------------------------------------------------------
   Canlıda tapılan səhv: paket imtahanlarında sessiya açılmırdı, cavab açarı
   gəlmirdi və cavabsız bankda hər qapalı sualın düzgün cavabı 0 (A)
   sayılırdı. Canlı 28 nəticədəki 492 qapalı sualın hamısı belə idi.

   İndi: cavablar açar sorğusu ilə gəlir, server öz bankı ilə hesablayır,
   təhvildə client-in sayğacları atılır.

   Bu süpürgə real bank sualları ilə yoxlayır:
     · düzgün cavabı A OLMAYAN sualda düz cavab düz sayılır
     · client-in şişirdilmiş sayğacları atılır, bal server hesabındandır
     · açar əvvəl CAVABSIZ alınıb, sonra mükəmməl cavabla təkrar
       göndərilsə — qiymətləndirmə kilidlidir (verified:false)
     · bankda olmayan sual → qiymətləndirmə yoxdur (verified:false)
   ========================================================================= */
const P = require('./probe.js');

const PW = process.env.QA_PW;
if (!PW) { console.error('QA_PW verilməyib'); process.exit(1); }

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
const r1 = (x) => Math.round(x * 10) / 10;

/* Körpü ilə EYNİ barmaq izi mətni (abtr-sync.js AbtrExamKey.fp) */
const idOf = (q) => [q.subj || '', q.type || 'closed', String(q.qAz || q.q || '').trim()].join('|');
const correctOf = (q) => {
  if (q.correct !== undefined && q.correct !== null && q.correct !== '' && !isNaN(Number(q.correct))) return Number(q.correct);
  const i = Array.isArray(q.opts) ? q.opts.findIndex((o) => o && o.correct) : -1;
  return i >= 0 ? i : null;
};
/* Buraxılışda tədris dili qapalı sualının balı: (100/40) × düz */
const azNb = (c) => r1(Math.min(100, (100 / 40) * c));

(async () => {
  console.log('\n  SÜPÜRGƏ 16 — server tərəfində qiymətləndirmə');
  console.log('  ────────────────────────────────────────────');

  /* Bank: admin cavablarla görür */
  const A = await P.login(process.env.QA_ADMIN_EMAIL || 'admin@abituriyent.az', process.env.QA_ADMIN_PW || 'Abituriyent2026');
  ok('admin girişi', A.ok);
  if (!A.ok) { console.log('  SÜPÜRGƏ 16: ' + pass + ' keçdi, ' + fail + ' uğursuz'); process.exit(1); }
  const st = await P.raw('/api/state', { cookie: A.cookie });
  let bank = [];
  try { bank = JSON.parse(((st.body && st.body.state) || {}).abtr_qbank || '[]'); } catch (e) { bank = []; }
  const az = bank.filter((q) => q && q.subj === 'az' && (q.type || 'closed') === 'closed'
    && String(q.qAz || q.q || '').trim() && correctOf(q) !== null && Array.isArray(q.opts) && q.opts.length >= 2);
  const nonA = az.filter((q) => correctOf(q) > 0);
  ok('bankda düzgün cavabı A OLMAYAN azərbaycan dili sualları var', nonA.length >= 5, { az: az.length, nonA: nonA.length });
  if (nonA.length < 5) { console.log('  SÜPÜRGƏ 16: ' + pass + ' keçdi, ' + fail + ' uğursuz'); process.exit(1); }

  const S = await P.login('qa.student@abituriyent.test', PW);
  ok('QA tələbə girişi', S.ok);
  if (!S.ok) { console.log('  SÜPÜRGƏ 16: ' + pass + ' keçdi, ' + fail + ' uğursuz'); process.exit(1); }
  const call = (path, body) => P.raw(path, { method: 'POST', body: body, cookie: S.cookie });
  const PERFECT_CLAIM = { az: { c: 20, k: 0, w: 10, y: 0 }, math: { c: 13, k: 5, w: 7, y: 0 }, eng: { c: 23, k: 0, w: 7, y: 0 } };

  /* ---------- 1. Normal axın: 3 düz (A olmayan), 1 səhv, 1 A seçilən səhv, 1 boş ---------- */
  const qs = nonA.slice(0, 5).concat([az.find((q) => nonA.indexOf(q) < 0) || nonA[5]]).filter(Boolean).slice(0, 6);
  const ids = qs.map(idOf);
  const answers = {};
  answers[0] = correctOf(qs[0]);                       /* düz, A deyil */
  answers[1] = correctOf(qs[1]);                       /* düz, A deyil */
  answers[2] = correctOf(qs[2]);                       /* düz, A deyil */
  answers[3] = (correctOf(qs[3]) + 1) % qs[3].opts.length; /* səhv */
  answers[4] = 0;                                      /* A seçilib — düzgün cavab A deyil → səhv */
  /* 5-ci sual boş */
  const ansArr = ids.map((_, i) => (answers[i] === undefined ? null : answers[i]));

  let b = await call('/api/exam/begin', { ids: ids });
  const sid = b.body && b.body.sessionId;
  ok('sessiya açılır', !!sid, b.body);
  let k = await call('/api/exam/key', { sessionId: sid, ids: ids, answers: ansArr });
  ok('açar cavablarla birlikdə verilir və qiymətləndirilir', k.status === 200 && k.body && k.body.graded === true, k.body && { graded: k.body.graded, err: k.body.err });
  const keyOk = qs.every((q, i) => k.body && k.body.key && k.body.key[ids[i]] && k.body.key[ids[i]].correct === correctOf(q));
  ok('açardakı düzgün cavab bankla eynidir (A-ya düşmür)', keyOk);

  let s = await call('/api/exam/submit', { record: {
    stage: 'blok', tc: PERFECT_CLAIM, dim: 300, total: ids.length, correct: ids.length, wrong: 0,
    answered: ids.length, secs: 5, examSid: sid, date: new Date().toISOString() } });
  const rec = (s.body && s.body.result) || {};
  console.log('     → iddia: 300 bal, ' + ids.length + ' düz;  server: ' + rec.dim + ' bal, ' + rec.correct + ' düz');
  ok('təhvil qəbul olunur və verified:true', s.status === 200 && rec.verified === true, { status: s.status, verified: rec.verified });
  ok('düz sayı SERVER hesabındandır (3)', rec.correct === 3, { correct: rec.correct });
  ok('səhv sayı SERVER hesabındandır (2 — biri A seçimi)', rec.wrong === 2, { wrong: rec.wrong });
  ok('bal client iddiasından yox, server sayğacından (tədris dili 3 düz)', rec.dim === azNb(3), { dim: rec.dim, gozlenilen: azNb(3) });

  /* ---------- 2. Kilid: açar əvvəl CAVABSIZ, sonra mükəmməl cavabla ---------- */
  b = await call('/api/exam/begin', { ids: ids });
  const sid2 = b.body && b.body.sessionId;
  const k1 = await call('/api/exam/key', { sessionId: sid2, ids: ids });
  ok('cavabsız açar sorğusu qiymətləndirilmir', k1.body && k1.body.graded === false, k1.body && { graded: k1.body.graded });
  const perfect = ids.map((_, i) => correctOf(qs[i]));
  const k2 = await call('/api/exam/key', { sessionId: sid2, ids: ids, answers: perfect });
  ok('açar verildikdən SONRA göndərilən mükəmməl cavablar QƏBUL OLUNMUR', k2.body && k2.body.graded === false, k2.body && { graded: k2.body.graded });
  s = await call('/api/exam/submit', { record: {
    stage: 'blok', tc: { az: { c: 6, k: 0, w: 0, y: 0 } }, dim: 999, total: ids.length, correct: ids.length, wrong: 0,
    answered: ids.length, secs: 5, examSid: sid2, date: new Date(Date.now() + 5).toISOString() } });
  const rec2 = (s.body && s.body.result) || {};
  ok('kilidli sessiyanın təhvili verified:false qalır', s.status === 200 && rec2.verified === false, { status: s.status, verified: rec2.verified });

  /* ---------- 3. Bankda olmayan sual ---------- */
  const fakeIds = ids.slice(0, 2).concat(['az|closed|BU SUAL BANKDA YOXDUR ' + Date.now()]);
  b = await call('/api/exam/begin', { ids: fakeIds });
  const sid3 = b.body && b.body.sessionId;
  const k3 = await call('/api/exam/key', { sessionId: sid3, ids: fakeIds, answers: [correctOf(qs[0]), correctOf(qs[1]), 1] });
  ok('bankda olmayan sual varsa qiymətləndirmə aparılmır', k3.body && k3.body.graded === false, k3.body && { graded: k3.body.graded });

  /* ---------- 4. Başqasının sessiyası ilə açar/qiymət alına bilməz ---------- */
  const S2 = await P.login('qa.student2@abituriyent.test', PW);
  if (S2.ok) {
    const kx = await P.raw('/api/exam/key', { method: 'POST', cookie: S2.cookie, body: { sessionId: sid, ids: ids, answers: perfect } });
    ok('başqa tələbə bu sessiyanın açarını ala bilmir', kx.status !== 200 || !(kx.body && kx.body.ok), { status: kx.status, err: kx.body && kx.body.err });
  }

  console.log('  ────────────────────────────────────────────');
  console.log('  SÜPÜRGƏ 16: ' + pass + ' keçdi, ' + fail + ' uğursuz');
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
