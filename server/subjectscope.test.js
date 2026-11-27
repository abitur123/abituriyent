'use strict';
/* =========================================================================
   6.4 — Fənn-spesifik çoxlu müəllim-tələbə bağlantısı (geriyə uyğun).
   Tək müəllim = string (dəyişməz davranış); 2+ = array. Tələbə hər iki
   müəllimin materialını görür, müəllimlər bir-birinin datasına girmir.
   ========================================================================= */
const store = require('./store');
const billing = require('./billing');
const rs = require('./readscope');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
console.log('\n  6.4 — Fənn-spesifik müəllim-tələbə scope\n  ' + '─'.repeat(52));

/* === billing.linkStudent: bağlantı QORUNUR, tək=string / çox=array === */
store.runInContext(async () => {
  store.writeJSON('abtr_stuTeacher', {}, null, false);
  billing.linkStudent('stu@x.az', 'chem@x.az');        /* 1-ci: Kimya müəllimi */
  let m = store.readJSON('abtr_stuTeacher', {}, null, false);
  ok('tək müəllim STRING saxlanır (geriyə uyğun)', m['stu@x.az'] === 'chem@x.az', m['stu@x.az']);
  billing.linkStudent('stu@x.az', 'math@x.az');        /* 2-ci: Riyaziyyat müəllimi */
  m = store.readJSON('abtr_stuTeacher', {}, null, false);
  ok('2-ci müəllim əlavə olunur (array, üzərinə YAZMIR)', Array.isArray(m['stu@x.az']) && m['stu@x.az'].indexOf('chem@x.az') >= 0 && m['stu@x.az'].indexOf('math@x.az') >= 0, m['stu@x.az']);
  billing.linkStudent('stu@x.az', 'chem@x.az');        /* təkrar → dublikat yox */
  m = store.readJSON('abtr_stuTeacher', {}, null, false);
  ok('təkrar bağlantı DUBLİKAT yaratmır', m['stu@x.az'].length === 2, m['stu@x.az']);
  ok('billing.studentsOf: Kimya müəllimi tələbəni görür', billing.studentsOf('chem@x.az').indexOf('stu@x.az') >= 0);
  ok('billing.studentsOf: Riyaziyyat müəllimi tələbəni görür', billing.studentsOf('math@x.az').indexOf('stu@x.az') >= 0);
  ok('billing.teacherOf: ƏN SON bağlanan müəllim öndə (primary)', billing.teacherOf('stu@x.az') === 'chem@x.az', billing.teacherOf('stu@x.az'));

  /* === readscope: array-aware studentsOf + ownStuTeacher məxfiliyi === */
  const stMap = JSON.stringify({ 'stu@x.az': ['chem@x.az', 'math@x.az'], 'solo@x.az': 'chem@x.az' });
  ok('rs.studentsOf: Kimya müəllimi hər iki tələbəni görür', rs.studentsOf(stMap, 'chem@x.az').has('stu@x.az') && rs.studentsOf(stMap, 'chem@x.az').has('solo@x.az'));
  ok('rs.studentsOf: Riyaziyyat müəllimi yalnız çox-fənn tələbəsini', rs.studentsOf(stMap, 'math@x.az').has('stu@x.az') && !rs.studentsOf(stMap, 'math@x.az').has('solo@x.az'));
  const ownChem = JSON.parse(rs.ownStuTeacher(stMap, 'chem@x.az'));
  ok('rs.ownStuTeacher: Kimya müəllimi öz bağlantısını görür', ownChem['stu@x.az'] === 'chem@x.az');
  ok('rs.ownStuTeacher: DİGƏR müəllimin e-poçtunu AÇMIR (məxfilik)', JSON.stringify(ownChem).indexOf('math@x.az') < 0, ownChem);

  /* === teacherSlice: tək müəllim = tam slot; çox müəllim = birləşmiş === */
  const tmap = JSON.stringify({
    'chem@x.az': { tPkgs: [{ id: 'PC', published: true, assignAll: true }], hwList: [{ id: 'HC', subj: 'Kimya' }], tQBank: [{ id: 'q1' }] },
    'math@x.az': { tPkgs: [{ id: 'PM', published: true, assignAll: true }], hwList: [{ id: 'HM', subj: 'Riyaziyyat' }] }
  });
  /* solo tələbə (string) → yalnız Kimya slotu, tam (tQBank daxil) */
  const soloSlice = JSON.parse(rs.teacherSlice(tmap, 'student', 'solo@x.az', stMap));
  ok('tək müəllim tələbəsi: yalnız öz müəlliminin paketi (PC)', (soloSlice.tPkgs || []).some(p => p.id === 'PC') && !(soloSlice.tPkgs || []).some(p => p.id === 'PM'));
  /* çox-fənn tələbə → HƏR İKİ müəllimin paketi + HW birləşir */
  const multiSlice = JSON.parse(rs.teacherSlice(tmap, 'student', 'stu@x.az', stMap));
  ok('çox-fənn tələbə: HƏR İKİ paket görünür (PC+PM)', multiSlice.tPkgs.some(p => p.id === 'PC') && multiSlice.tPkgs.some(p => p.id === 'PM'));
  ok('çox-fənn tələbə: HƏR İKİ fənnin HW-si (HC+HM)', multiSlice.hwList.some(h => h.id === 'HC') && multiSlice.hwList.some(h => h.id === 'HM'));
  /* müəllim öz xanasını alır (süzgəcsiz, tam) */
  const tchSlice = JSON.parse(rs.teacherSlice(tmap, 'teacher', 'chem@x.az', stMap));
  ok('müəllim öz slotunu tam alır (tQBank daxil)', Array.isArray(tchSlice.tQBank) && tchSlice.tQBank.length === 1);
  ok('müəllim BAŞQA müəllimin paketini (PM) almır', !(tchSlice.tPkgs || []).some(p => p.id === 'PM'));

  console.log('  ' + '─'.repeat(52));
  console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
  process.exit(fail ? 1 : 0);
});
