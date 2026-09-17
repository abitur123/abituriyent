'use strict';
/* =========================================================================
   SÜPÜRGƏ 17 — sual reportu müəllimə çatırmı (16-cı tapıntı)
   -------------------------------------------------------------------------
   Tələbə «Müəllimə göndər» basanda ekranda yazılır:
   «Göndərildi ✓ — müəllimin bildirişlər bölməsində görünəcək».

   Əvvəl server həmin qeydi yalnız SAHİBİNƏ verirdi (ownReports), yəni
   müəllim onu heç vaxt görmürdü. Vahid test (server/qreports.test.js)
   məntiqi yoxlayır; bu süpürgə isə CANLI serverdə uçdan-uca ölçür:

     · müəllim özünə ünvanlanmış reportu GÖRÜR;
     · YAD müəllim onu GÖRMÜR (məxfilik);
     · tələbə yalnız öz qeydlərini görür;
     · admin hamısını görür.

   Sınaq datası `qa_rep_` prefiksi ilə yaranır və sonda TƏMİZLƏNİR.
   ========================================================================= */
const P = require('./probe.js');

const PW = process.env.QA_PW;
if (!PW) { console.error('QA_PW verilməyib'); process.exit(1); }

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
const readReports = async (cookie) => {
  const r = await P.raw('/api/state', { cookie });
  try { return JSON.parse(((r.body && r.body.state) || {}).abtr_qReports || '[]'); }
  catch (e) { return []; }
};

(async () => {
  console.log('\n  SÜPÜRGƏ 17 — sual reportu müəllimə çatırmı');
  console.log('  ────────────────────────────────────────────');

  const T = await P.login('qa.teacher@abituriyent.test', PW);
  const T2 = await P.login('qa.teacher2@abituriyent.test', PW);
  const S = await P.login('qa.student@abituriyent.test', PW);
  const A = await P.login(process.env.QA_ADMIN_EMAIL || 'admin@abituriyent.az',
    process.env.QA_ADMIN_PW || 'Abituriyent2026');
  ok('girişlər', T.ok && T2.ok && S.ok && A.ok, { T: T.ok, T2: T2.ok, S: S.ok, A: A.ok });
  if (!(T.ok && T2.ok && S.ok && A.ok)) {
    console.log('  SÜPÜRGƏ 17: ' + pass + ' keçdi, ' + fail + ' uğursuz');
    process.exit(1);
  }

  const me = await P.raw('/api/auth/me', { cookie: T.cookie });
  const code = (me.body && me.body.user && me.body.user.teacherCode) || '';
  ok('müəllimin kodu var', !!code, code);

  const id = 'qa_rep_' + Date.now();
  const before = await readReports(S.cookie);
  const rec = {
    id, qText: '[QA] süpürgə sualı', subj: 'az', topic: 'QA', pkg: '',
    reason: 'other', note: '[QA] audit', by: 'qa.student@abituriyent.test',
    byName: '[QA] Telebe', role: 'student', target: 'teacher', tCode: code,
    kind: 'exam', status: 'open', at: new Date().toISOString()
  };
  const w = await P.raw('/api/state', { method: 'POST', cookie: S.cookie,
    body: { patch: { abtr_qReports: JSON.stringify([rec].concat(before).slice(0, 500)) } } });
  ok('tələbə reportu yaza bilir', ((w.body && w.body.applied) || []).indexOf('abtr_qReports') >= 0, w.body);

  const tRows = await readReports(T.cookie);
  ok('MÜƏLLİM özünə ünvanlanmış reportu GÖRÜR', tRows.some((r) => r.id === id),
    { say: tRows.length });

  const t2Rows = await readReports(T2.cookie);
  ok('YAD müəllim həmin reportu GÖRMÜR', !t2Rows.some((r) => r.id === id),
    { say: t2Rows.length });

  const sRows = await readReports(S.cookie);
  ok('tələbə öz reportunu görür', sRows.some((r) => r.id === id));
  ok('tələbə yalnız ÖZ qeydlərini görür',
    sRows.every((r) => String(r.by || '').toLowerCase() === 'qa.student@abituriyent.test'),
    sRows.map((r) => r.by).slice(0, 4));

  const aRows = await readReports(A.cookie);
  ok('admin reportu görür (davranış dəyişməyib)', aRows.some((r) => r.id === id));

  /* ---- təmizlik ---- */
  const cur = await readReports(S.cookie);
  const kept = cur.filter((r) => !/^qa_rep_/.test(String((r && r.id) || '')));
  await P.raw('/api/state', { method: 'POST', cookie: S.cookie,
    body: { patch: { abtr_qReports: JSON.stringify(kept) } } });
  const after = await readReports(A.cookie);
  ok('QA sınaq datası təmizləndi',
    !after.some((r) => /^qa_rep_/.test(String((r && r.id) || ''))), { qalan: after.length });

  console.log('  ────────────────────────────────────────────');
  console.log('  SÜPÜRGƏ 17: ' + pass + ' keçdi, ' + fail + ' uğursuz');
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
