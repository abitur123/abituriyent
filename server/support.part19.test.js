'use strict';
/* =========================================================================
   PART 19 — Dəstək: kateqoriya/prioritet/status, DAXİLİ qeyd GİZLİLİYİ, filtr.
   Ən kritik: daxili qeydlər (abtr_supportNotes) istifadəçiyə HEÇ VAXT çatmır.
   ========================================================================= */
const fs = require('fs');
const path = require('path');
const rs = require('./readscope');
const keys = require('./keys');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

console.log('\n  Dəstək — PART 19\n  ' + '─'.repeat(52));

/* === GİZLİLİK: daxili qeydlər yalnız admin === */
const SNAP = {
  abtr_supportThreads: JSON.stringify([{ id:'t1', email:'a@x.az', name:'A', msgs:[{me:false,text:'salam'}], status:'open', category:'payment', priority:'high' }]),
  abtr_supportNotes: JSON.stringify({ t1: [{ text:'DAXİLİ: şübhəli ödəniş', by:'z@x.az', at:'2026-01-01' }] })
};
const student = { role:'student', email:'a@x.az' };
const teacher = { role:'teacher', email:'b@x.az' };
const admin = { role:'admin', email:'z@x.az' };

const s = rs.scopeSnapshot(SNAP, student);
ok('tələbə öz dəstək sapını görür', s.abtr_supportThreads !== undefined && s.abtr_supportThreads.indexOf('salam') >= 0);
ok('tələbə DAXİLİ qeydləri GÖRMÜR', s.abtr_supportNotes === undefined, s.abtr_supportNotes);
ok('daxili qeyd mətni tələbə snapshot-unda heç yerdə yoxdur',
  JSON.stringify(s).indexOf('DAXİLİ') < 0);
const t = rs.scopeSnapshot(SNAP, teacher);
ok('müəllim də daxili qeydləri GÖRMÜR', t.abtr_supportNotes === undefined);
const a = rs.scopeSnapshot(SNAP, admin);
ok('admin daxili qeydləri GÖRÜR', a.abtr_supportNotes !== undefined && a.abtr_supportNotes.indexOf('DAXİLİ') >= 0);
ok('qonaq dəstək qeydlərini görmür', rs.scopeSnapshot(SNAP, null).abtr_supportNotes === undefined);

/* === İCAZƏ === */
ok('abtr_supportNotes-u yalnız admin yaza bilər',
  keys.canWrite('abtr_supportNotes', 'admin') && !keys.canWrite('abtr_supportNotes', 'student') && !keys.canWrite('abtr_supportNotes', 'teacher'));
ok('abtr_supportNotes tanınır', keys.isKnown('abtr_supportNotes'));
/* dəstək sapı ortaq (SHARED) — sahibi yaza bilir, amma daxili qeyd AYRIDIR */
ok('abtr_supportThreads ortaq siyahıdır (istifadəçi öz sapına yazır)', keys.isSharedList('abtr_supportThreads'));

/* === TƏYİNAT gizliliyi (abtr_supportAssign) === */
{
  const SNAP2 = {
    abtr_supportThreads: JSON.stringify([{ id:'t1', email:'a@x.az', name:'A', msgs:[{me:false,text:'salam'}] }]),
    abtr_supportAssign: JSON.stringify({ t1:'z@x.az' })
  };
  ok('tələbə təyinatı GÖRMÜR', rs.scopeSnapshot(SNAP2, student).abtr_supportAssign === undefined);
  ok('admin təyinatı GÖRÜR', rs.scopeSnapshot(SNAP2, admin).abtr_supportAssign !== undefined);
  ok('abtr_supportAssign yalnız admin yazır', keys.canWrite('abtr_supportAssign','admin') && !keys.canWrite('abtr_supportAssign','student'));
}

/* === Admin UI mənbəsi === */
{
  const adm = read('Admin.dc.html');
  ok('Admin: status/prioritet/kateqoriya idarəetmə (setThreadField)', /setThreadField/.test(adm) && /supportMeta/.test(adm));
  ok('Admin: daxili qeyd əlavə/sil + «istifadəçi görmür» qeydi', /addSupportNote/.test(adm) && /istifadəçi GÖRMÜR/.test(adm));
  ok('Admin: status + kateqoriya + təyinat filtri', /supportStatusFilters/.test(adm) && /supportCatFilters/.test(adm) && /supportAssignFilters/.test(adm));
  ok('Admin: təyinat (assignThread) admin siyahısından', /assignThread/.test(adm) && /assignOpts/.test(adm));
  ok('Admin: şəkil əlavəsi (attachSupportFile) + mesajda att', /attachSupportFile/.test(adm) && /msg\.att/.test(adm));
  ok('Admin: attachment data-URL kimi saxlanılır (write-through yükləyir)', /att\.dataUrl/.test(adm) || /att:\s*\{\s*url:att\.dataUrl/.test(adm));
}

/* === Filtr məntiqi === */
{
  const threads = [
    { id:'a', name:'A', status:'open', category:'payment', priority:'high' },
    { id:'b', name:'B', status:'resolved', category:'exam', priority:'normal' },
    { id:'c', name:'C', resolved:true, category:'payment', priority:'low' }
  ];
  const stOf = (t) => t.status || (t.resolved ? 'resolved' : 'open');
  const fSt = (s) => threads.filter(t => s==='all' || stOf(t)===s);
  const fCat = (c) => threads.filter(t => c==='all' || (t.category||'other')===c);
  ok('status «open» yalnız açıq sapları verir', fSt('open').length===1 && fSt('open')[0].id==='a');
  ok('status «resolved» həll olunmuşları verir (bool resolved daxil)', fSt('resolved').length===2);
  ok('kateqoriya «payment» süzür', fCat('payment').length===2 && fCat('payment').every(t=>t.category==='payment'));
}

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
