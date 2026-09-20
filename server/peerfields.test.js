'use strict';
/* =========================================================================
   YAD NƏTİCƏ SƏTİRLƏRİ — nazikləşdirilmiş PEER_FIELDS (18-ci qərar)
   -------------------------------------------------------------------------
   Tələbəyə hər /api/state sorğusunda BÜTÜN nəticələr gedirdi: audit
   bazasında 539.6 KB, onun 39%-i yad sətirlər (122 KB).

   Bu, məxfilik məsələsi DEYİL — yad sətirlərin kimliyi `peerTag` ilə
   bağlıdır (e-poçt yox, «Tələbə xxxxxx»). Məsələ həcmdədir.

   Qərar: panellərin OXUMADIĞI sahələr yad sətirlərdən çıxarıldı.
   Ölçüldü: yad hissə 122.0 KB → 89.6 KB (27%).

   Bu test iki şeyi birlikdə qoruyur:
     · çıxarılanlar geri qayıtmasın (həcm),
     · SAXLANILANLAR təsadüfən çıxarılmasın (liderlik/reytinq sınmasın).
   ========================================================================= */

const fs = require('fs');
const path = require('path');
const scope = require('./readscope');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nYad nəticə sətirləri — nazikləşdirilmiş sahələr');
console.log('──────────────────────────────────────────────────');

const ME = 'mene@abituriyent.test';
const PEER = 'yad@abituriyent.test';

const ROW = {
  user: PEER, name: 'Yad Tələbə', role: 'student', dim: 250, dimMax: 400,
  date: '2026-09-17T10:00:00.000Z', group: 'I', total: 85, correct: 60,
  wrong: 25, answered: 85, secs: 3600, stage: 'main', pkg: 'Sınaq 1',
  pkgId: 'p1', subjects: { math: { c: 20, w: 5 } }, verified: true,
  qa: [{ q: 'gizli cavab jurnalı' }], topicMiss: { cebr: 3 }
};
const MINE = Object.assign({}, ROW, { user: ME, name: 'Mən' });

const snap = { abtr_results: JSON.stringify([ROW, MINE]) };
const out = scope.scopeSnapshot(snap, { role: 'student', email: ME, account: {} });
const rows = JSON.parse(out.abtr_results);
const peer = rows.find((r) => r.user !== ME);
const mine = rows.find((r) => r.user === ME);

/* ---------- saxlanılanlar (liderlik/reytinq bunlardan qurulur) ----------
   stage/dimMax əlavə olundu: peer-lərin YEKUN DİM balı (buraxılış 300 +
   blok 400 = 700) bunlarsız hesablana bilmirdi; panel fərqli şkalalı
   balları qarışıq ortalayırdı. */
const KEEP = ['role', 'name', 'dim', 'date', 'group', 'total', 'correct', 'wrong', 'pkg', 'pkgId', 'subjects', 'stage', 'dimMax'];
KEEP.forEach((k) => {
  ok('yad sətirdə SAXLANILIR: ' + k, peer[k] !== undefined, Object.keys(peer));
});

/* ---------- çıxarılanlar (heç bir panel oxumur) ---------- */
const DROP = ['verified', 'answered', 'secs'];
DROP.forEach((k) => {
  ok('yad sətirdən ÇIXARILIB: ' + k, peer[k] === undefined, peer[k]);
});

/* ---------- məxfilik pozulmayıb ---------- */
ok('yad sətirdə cavab jurnalı YOXDUR', peer.qa === undefined);
ok('yad sətirdə mövzu təhlili YOXDUR', peer.topicMiss === undefined);
ok('yad sətrin kimliyi psevdonimdir (e-poçt deyil)',
  typeof peer.user === 'string' && peer.user.indexOf('@') < 0 && /^Tələbə [0-9a-f]{6}$/.test(peer.user), peer.user);

/* ---------- öz sətri toxunulmaz ---------- */
ok('ÖZ sətri tam qalır (bütün sahələr)',
  mine.verified === true && mine.secs === 3600 && mine.stage === 'main'
  && mine.qa !== undefined && mine.topicMiss !== undefined, Object.keys(mine).length);

/* ---------- müəllim və admin təsirlənmir ---------- */
const tSnap = {
  abtr_results: JSON.stringify([ROW, MINE]),
  abtr_stuTeacher: JSON.stringify({ [PEER]: 'muellim@abituriyent.test' })
};
const teacher = scope.scopeSnapshot(tSnap, { role: 'teacher', email: 'muellim@abituriyent.test', account: {} });
const tRow = JSON.parse(teacher.abtr_results)[0];
ok('müəllim öz tələbəsinin sətrini TAM alır (nazikləşmə ona aid deyil)',
  tRow && tRow.secs === 3600 && tRow.stage === 'main' && tRow.verified === true, tRow && Object.keys(tRow));

const admin = scope.scopeSnapshot(snap, { role: 'admin', email: 'admin@x.az', account: {} });
ok('admin bütün sətirləri tam alır', JSON.parse(admin.abtr_results).length === 2
  && JSON.parse(admin.abtr_results)[0].secs === 3600);

/* ---------- mənbə qeydi ---------- */
const src = fs.readFileSync(path.join(__dirname, 'readscope.js'), 'utf8');
ok('PEER_FIELDS-də çıxarılan sahələr qalmayıb',
  !/const PEER_FIELDS = \[[^\]]*'verified'/.test(src) && !/const PEER_FIELDS = \[[^\]]*'secs'/.test(src));

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
