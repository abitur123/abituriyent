'use strict';
/* =========================================================================
   SÜPÜRGƏ 20 — CAVAB AÇARI OLMAYAN SUAL
   -------------------------------------------------------------------------
   Səbəb: idxal olunan bankda 450 sual cavab açarı olmadan gəldi.
   `examkey.releaseKey` isə açar yoxdursa `correct: 0` göndərirdi — yəni
   server A variantını «düzgün cavab» kimi elan edirdi. Nəticə:
     · cavab jurnalında A yaşıl «Düzgün cavab» nişanı alırdı,
     · A seçən tələbə DÜZGÜN sayılırdı — saxta bal.
   İndi açarsızlıq `correct: null, noKey: true` ilə açıq bildirilir.

   Bu süpürgə sualı ÖZÜ yaradır (idxal datasından asılı deyil) və
   sonunda bankı əvvəlki halına qaytarır.
   ========================================================================= */
const P = require('./probe.js');

const PW = process.env.QA_PW;
if (!PW) { console.error('QA_PW verilməyib'); process.exit(1); }

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
const idOf = (q) => [q.subj || '', q.type || 'closed', String(q.qAz || q.q || '').trim()].join('|');

(async () => {
  console.log('\n  SÜPÜRGƏ 20 — cavab açarı olmayan sual');
  console.log('  ────────────────────────────────────────────');

  const A = await P.login(process.env.QA_ADMIN_EMAIL || 'admin@abituriyent.az',
    process.env.QA_ADMIN_PW || 'Abituriyent2026');
  ok('admin girişi', A.ok);
  if (!A.ok) { P.summary && P.summary('SÜPÜRGƏ 20'); console.log('  SÜPÜRGƏ 20: ' + pass + ' keçdi, ' + fail + ' uğursuz'); process.exit(1); }

  const st = await P.raw('/api/state', { cookie: A.cookie });
  let bank = [];
  try { bank = JSON.parse(((st.body && st.body.state) || {}).abtr_qbank || '[]'); } catch (e) { bank = []; }
  const before = JSON.stringify(bank);

  const RUN = Date.now().toString(36);
  const opts = ['A variantı', 'B variantı', 'C variantı', 'D variantı', 'E variantı'];
  /* biri AÇARSIZ (correct sahəsi ÜMUMİYYƏTLƏ yoxdur), biri açarlı (C = 2) */
  const qNo = { id: 'q-nokey-' + RUN, subj: 'chem', type: 'closed', topic: '[QA]',
    qAz: '[QA] açarsız sual ' + RUN, qRu: '', opts: opts, noKey: true, author: 'QA', status: 'approved' };
  const qYes = { id: 'q-key-' + RUN, subj: 'chem', type: 'closed', topic: '[QA]',
    qAz: '[QA] açarlı sual ' + RUN, qRu: '', opts: opts, correct: 2, author: 'QA', status: 'approved' };

  const w = await P.raw('/api/state', { method: 'POST', cookie: A.cookie,
    body: { patch: { abtr_qbank: JSON.stringify(bank.concat([qNo, qYes])) } } });
  ok('QA sualları banka yazıldı', ((w.body && w.body.applied) || []).indexOf('abtr_qbank') >= 0, w.body);

  const restore = async () => {
    await P.raw('/api/state', { method: 'POST', cookie: A.cookie, body: { patch: { abtr_qbank: before } } });
  };

  const S = await P.login('qa.student@abituriyent.test', PW);
  ok('QA tələbə girişi', S.ok);
  if (!S.ok) { await restore(); console.log('  SÜPÜRGƏ 20: ' + pass + ' keçdi, ' + fail + ' uğursuz'); process.exit(1); }
  const call = (path, body) => P.raw(path, { method: 'POST', body: body, cookie: S.cookie });

  const ids = [idOf(qNo), idOf(qYes)];
  const b = await call('/api/exam/begin', { ids: ids });
  const sid = b.body && b.body.sessionId;
  ok('sessiya açılır', !!sid, b.body);

  /* Açarsız sualda A (0) seçilir — köhnə davranışda bu «düzgün» sayılırdı.
     Açarlı sualda düzgün cavab (C = 2) verilir. */
  const k = await call('/api/exam/key', { sessionId: sid, ids: ids, answers: [0, 2] });
  const key = (k.body && k.body.key) || {};
  const kNo = key[ids[0]] || {};
  const kYes = key[ids[1]] || {};

  ok('açarsız sual üçün açar 0 (A) GÖNDƏRİLMİR', kNo.correct === null, kNo);
  ok('açarsızlıq açıq bildirilir (noKey)', kNo.noKey === true, kNo);
  ok('açarlı sualın açarı düzgün gəlir', kYes.correct === 2 && !kYes.noKey, kYes);

  const s = await call('/api/exam/submit', { record: {
    stage: 'single', tc: { chem: { c: 2, k: 0, w: 0, y: 0 } }, dim: 100,
    total: 2, correct: 2, wrong: 0, answered: 2, secs: 5,
    examSid: sid, date: new Date().toISOString() } });
  const rec = (s.body && s.body.result) || {};   /* cavab sahəsi `result`-dır */

  /* ƏSAS YOXLAMA: A seçimi açarsız sualda DÜZGÜN sayılmamalıdır.
     Server öz bankı ilə hesablayır; client «2 düz» iddia edir. */
  ok('təhvil qəbul olunur', s.status === 200, { status: s.status, body: s.body });
  ok('açarsız sualda A seçimi DÜZGÜN sayılmır (server: 1 düz)',
    rec.correct === 1, { correct: rec.correct, wrong: rec.wrong, iddia: 2 });
  /* İstifadəçi qərarı: açarsız sual NƏ DÜZ, NƏ SƏHV. Əvvəl açarsız suala
     verilən cavab səhv sayılırdı və tələbə bal itirirdi. */
  ok('açarsız suala verilən cavab SƏHV sayılmır (server: 0 səhv)',
    rec.wrong === 0, { correct: rec.correct, wrong: rec.wrong });
  ok('bal server hesabındandır', rec.scoredBy === 'server', { scoredBy: rec.scoredBy });
  ok('sessiya bağlı olduğu üçün nəticə verified:true-dur',
    rec.verified === true, { verified: rec.verified });

  await restore();
  const back = await P.raw('/api/state', { cookie: A.cookie });
  let bank2 = [];
  try { bank2 = JSON.parse(((back.body && back.body.state) || {}).abtr_qbank || '[]'); } catch (e) {}
  ok('QA sualları bankdan təmizləndi',
    bank2.filter((q) => String(q.id || '').indexOf('q-nokey-' + RUN) === 0 || String(q.id || '').indexOf('q-key-' + RUN) === 0).length === 0,
    bank2.length);

  console.log('  SÜPÜRGƏ 20: ' + pass + ' keçdi, ' + fail + ' uğursuz');
  if (fail) process.exit(1);
})();
