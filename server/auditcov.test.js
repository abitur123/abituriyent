'use strict';
/* Modul 12 — audit örtüyü: role sahəsi + sual-dəyişiklik audit təsviri. */
const store = require('./store');
const billing = require('./billing');
const qv = require('./qversions');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
console.log('\nModul 12 — audit örtüyü (role + sual dəyişikliyi)');
console.log('──────────────────────────────────────────────────');

store.runInContext(() => {
  /* === billing.audit role sahəsini saxlayır === */
  store.writeJSON('abtr_subAudit', [], null, false);
  const row = billing.audit('u:teacher@x.az', 'Q1', 'key_correction', { ver: 1 }, { ver: 2 },
    { module: 'questions', role: 'teacher', targetType: 'question', targetId: 'Q1', meta: { changeType: 'eval', recalc: 'pending' } });
  ok('audit row role sahəsi saxlanır', row.role === 'teacher', row.role);
  ok('audit row köhnə→yeni versiya saxlanır', row.oldValue.ver === 1 && row.newValue.ver === 2);
  ok('audit row targetId (sual) saxlanır', row.targetId === 'Q1');
  ok('audit row append-only jurnala düşür', (store.readJSON('abtr_subAudit', [], null, false) || []).length === 1);

  /* === captureQbank onChange → audit təsviri (server bunu yazır) === */
  store.writeJSON('abtr_qversions', {}, null, false);
  const Q = (over) => Object.assign({ id: 'AC1', subj: 'chem', type: 'closed', qAz: 'HF?', correct: 1, ans: '', opts: ['A', 'B'], explanation: 'izah', topic: 'T' }, over || {});
  const chg = [];
  /* açar dəyişikliyi → EVAL → key_correction, recalc pending */
  qv.captureQbank([Q()], [Q({ correct: 2 })], { by: 'u:admin@x.az', role: 'admin', pkgs: [{ id: 'PKG-1', qIds: ['AC1'] }], onChange: (d) => chg.push(d) });
  ok('onChange çağırılır (1 dəyişiklik)', chg.length === 1, chg.length);
  ok('EVAL dəyişikliyi → changeType=eval', chg[0] && chg[0].changeType === 'eval');
  ok('EVAL → recalc=pending (key_correction)', chg[0] && chg[0].recalc === 'pending');
  ok('onChange əlaqəli paketləri verir (PKG-1)', chg[0] && JSON.stringify(chg[0].packageIds) === JSON.stringify(['PKG-1']), chg[0] && chg[0].packageIds);
  ok('onChange köhnə→yeni versiya nömrəsi', chg[0] && chg[0].prevVer === 1 && chg[0].newVer === 2, chg[0]);

  /* məzmun (izah) dəyişikliyi → CONTENT → question_edit, recalc none */
  const chg2 = [];
  qv.captureQbank([Q({ correct: 2 })], [Q({ correct: 2, explanation: 'yeni izah' })], { by: 'u:admin@x.az', role: 'admin', onChange: (d) => chg2.push(d) });
  ok('CONTENT dəyişikliyi → changeType=content (question_edit)', chg2[0] && chg2[0].changeType === 'content', chg2[0]);
  ok('CONTENT → recalc=none', chg2[0] && chg2[0].recalc === 'none');

  /* dəyişiklik yoxdursa onChange çağırılmır (boş audit yox) */
  const chg3 = [];
  qv.captureQbank([Q({ correct: 2 })], [Q({ correct: 2 })], { onChange: (d) => chg3.push(d) });
  ok('dəyişiklik yoxdursa onChange çağırılmır', chg3.length === 0);

  /* === Admin mərkəzi-bank təsdiq/rədd audit emissiyası (mənbədə təsbit) === */
  const fs = require('fs');
  const path = require('path');
  const adm = fs.readFileSync(path.join(__dirname, '..', 'Admin.dc.html'), 'utf8');
  ok('copyTeacherQ → central_approve audit (role:admin)',
    /'central_approve',\s*'questions'[^\n]*role:\s*'admin'/.test(adm));
  ok('delTeacherQ → central_reject audit (role:admin)',
    /'central_reject',\s*'questions'[^\n]*role:\s*'admin'/.test(adm));

  console.log('──────────────────────────────────────────────────');
  console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
  process.exit(fail ? 1 : 0);
});
