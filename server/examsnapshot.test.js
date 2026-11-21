'use strict';
/* =========================================================================
   Aktiv-imtahan açar-snapshot-u (Stage 4b) — imtahan gedərkən açar dəyişsə
   belə tələbənin balı imtahan başlayanda dondurulmuş açarla hesablanır.
   ========================================================================= */
const store = require('./store');
const examkey = require('./examkey');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nAktiv-imtahan açar-snapshot-u');
console.log('──────────────────────────────────────────────────');

const Q = { id: 'SNAP1', subj: 'math', type: 'closed', qAz: '1+1=?', correct: 1, ver: 1 };
const ID = [Q.subj, Q.type, Q.qAz].join('|');
const UID = 'u_snaptest';

store.runInContext(() => {
  /* 1) Bank: açar = 1. İmtahan başlayır (snapshot açarı dondurur). */
  store.writeJSON('abtr_qbank', [Q], null, false);
  store.writeJSON('abtr_teacher', {}, null, false);
  const b = examkey.begin(UID, [ID], {});
  ok('begin sessiya açır', b.ok && b.sessionId);

  /* 2) İMTAHAN GEDƏRKƏN admin açarı 1 → 2 dəyişir */
  store.writeJSON('abtr_qbank', [{ ...Q, correct: 2 }], null, false);

  /* 3) Tələbə cavabı 1 (köhnə açarla DÜZ) göndərir. Qiymətləndirmə sessiyada —
     verifySubmission ilə alınır (releaseKey yalnız boolean qaytarır). */
  const rel = examkey.releaseKey(UID, b.sessionId, [ID], [1]);
  ok('releaseKey qiymətləndirir', rel.ok && rel.graded === true, rel);
  const g = examkey.verifySubmission(UID, b.sessionId, 1).graded;
  ok('QORUMA: dondurulmuş açarla (1) hesablanır → DÜZ', g && g.correct === 1, g && g.correct);
  ok('detal işlənmiş açarı (cor=1) saxlayır', g && g.detail && g.detail[0].cor === 1, g && g.detail && g.detail[0]);
  ok('detal orijinal cavabı (a=1) saxlayır', g && g.detail && g.detail[0].a === 1);

  /* 4) NƏZARƏT: DƏYİŞİKLİKDƏN SONRA başlayan imtahan yeni açarı (2) işlədir */
  const b2 = examkey.begin(UID, [ID], {});
  examkey.releaseKey(UID, b2.sessionId, [ID], [1]);
  const g2 = examkey.verifySubmission(UID, b2.sessionId, 1).graded;
  ok('dəyişikdən sonra başlayan imtahan yeni açarla (2) → cavab 1 SƏHV', g2 && g2.correct === 0, g2 && g2.correct);

  console.log('──────────────────────────────────────────────────');
  console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
  if (fail) process.exit(1);
});
