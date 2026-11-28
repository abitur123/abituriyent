'use strict';
/* =========================================================================
   Modul 11.1 — Sətir səviyyəli təhlükəsizlik (backend icazə motoru).
   Bu yoxlamalar FRONTEND-ə deyil, SERVER rədd məntiqinə əsaslanır:
   keys.canWrite (admin-write qapıları) + keys.teacherSlotWrite (müəllim
   xana izolyasiyası) + readscope (görünüş scope-u).
   ========================================================================= */
const keys = require('./keys');
const rs = require('./readscope');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
console.log('\nModul 11.1 — RLS / backend icazə motoru');
console.log('──────────────────────────────────────────────────');

/* ===== Mərkəzi bank + admin məzmunu YALNIZ admin yaza bilər ===== */
ok('Teacher A mərkəzi bankı (abtr_qbank) YAZA BİLMİR', keys.canWrite('abtr_qbank', 'teacher') === false);
ok('Teacher A admin məzmununu/paketlərini (abtr_admin) YAZA BİLMİR', keys.canWrite('abtr_admin', 'teacher') === false);
ok('Admin mərkəzi bankı yaza bilir', keys.canWrite('abtr_qbank', 'admin') === true);
ok('Admin admin məzmununu yaza bilir', keys.canWrite('abtr_admin', 'admin') === true);
ok('Tələbə mərkəzi bankı YAZA BİLMİR', keys.canWrite('abtr_qbank', 'student') === false);

/* ===== Müəllim xana izolyasiyası — Teacher A ≠ Teacher B ===== */
const curMap = {
  'a@x.az': { tQBank: [{ id: 'A-Q1' }], tPkgs: [{ id: 'A-P1' }] },
  'b@x.az': { tQBank: [{ id: 'B-Q1' }], tPkgs: [{ id: 'B-P1' }] }
};
/* Teacher A B-nin xanasını SİLMƏYƏ/dəyişməyə cəhd edir (bütöv xəritə göndərir) */
const malicious = { 'a@x.az': { tQBank: [{ id: 'A-Q1' }, { id: 'A-Q2' }] }, 'b@x.az': { tQBank: [], tPkgs: [] } };
const d1 = keys.teacherSlotWrite(curMap, 'a@x.az', malicious);
ok('Teacher A yazısı qəbul olunur (öz xanası)', d1.ok === true);
ok('Teacher A ÖZ xanasını yeniləyir (A-Q2 əlavə)', (d1.map['a@x.az'].tQBank || []).some(q => q.id === 'A-Q2'));
ok('Teacher A, Teacher B-nin suallarını DƏYİŞƏ BİLMİR (B-Q1 qalır)', (d1.map['b@x.az'].tQBank || []).some(q => q.id === 'B-Q1'), d1.map['b@x.az']);
ok('Teacher A, Teacher B-nin paketlərini DƏYİŞƏ BİLMİR (B-P1 qalır)', (d1.map['b@x.az'].tPkgs || []).some(p => p.id === 'B-P1'));

/* Düz slot forması (email açarı olmadan) da yalnız öz xanaya gedir */
const d2 = keys.teacherSlotWrite(curMap, 'a@x.az', { tQBank: [{ id: 'A-Q9' }] });
ok('düz slot forması → yalnız yazıçının xanasına', d2.ok && d2.map['a@x.az'].tQBank[0].id === 'A-Q9' && d2.map['b@x.az'].tQBank[0].id === 'B-Q1');

/* Obyekt olmayan dəyər RƏDD edilir (bütün bankı silmə cəhdi) */
ok('qeyri-obyekt dəyər RƏDD (bad_shape)', keys.teacherSlotWrite(curMap, 'a@x.az', '123').ok === false);
ok('array dəyər RƏDD (bad_shape)', keys.teacherSlotWrite(curMap, 'a@x.az', [1, 2]).ok === false);
ok('auth yoxdursa RƏDD', keys.teacherSlotWrite(curMap, '', {}).ok === false);

/* ===== Görünüş scope-u (readscope) — admin hamısını, müəllim özünü ===== */
const tmap = JSON.stringify({
  'a@x.az': { tPkgs: [{ id: 'A-P1', published: true, assignAll: true }], tQBank: [{ id: 'A-Q1' }] },
  'b@x.az': { tPkgs: [{ id: 'B-P1', published: true, assignAll: true }], tQBank: [{ id: 'B-Q1' }] }
});
const stMap = JSON.stringify({ 's@x.az': 'a@x.az' });
/* Müəllim A öz xanasını alır, B-ninkini YOX */
const aSlice = JSON.parse(rs.teacherSlice(tmap, 'teacher', 'a@x.az', stMap));
ok('readscope: Müəllim A öz bankını alır (A-Q1)', (aSlice.tQBank || []).some(q => q.id === 'A-Q1'));
ok('readscope: Müəllim A, B-nin bankını ALMIR', !(aSlice.tQBank || []).some(q => q.id === 'B-Q1'), aSlice.tQBank);
ok('readscope: Müəllim A, B-nin paketini ALMIR', !(aSlice.tPkgs || []).some(p => p.id === 'B-P1'));

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
