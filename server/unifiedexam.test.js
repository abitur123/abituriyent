'use strict';
/* =========================================================================
   PART 9 — Vahid İmtahan İdarəetməsi
   -------------------------------------------------------------------------
   Birləşmiş görünüş mövcud mənbələri (admPkgs, vSinaqs, teacherAllMap,
   abtr_results) YALNIZ OXUYUR — yeni açar/dublikat YOX. Bu test həm mənbə
   mövcudluğunu, həm də təsnifat/filtr məntiqinin dublikat/itki yaratmadığını
   yoxlayır.
   ========================================================================= */
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

console.log('\n  Vahid İmtahan İdarəetməsi (PART 9)\n  ' + '─'.repeat(52));

/* Mənbə mövcudluğu */
{
  const adm = read('Admin.dc.html');
  ok('Admin: «Bütün imtahanlar» naviqasiyası var', adm.indexOf("id:'allexams'") >= 0);
  ok('Admin: birləşmiş ekran render olunur (showAllExams)', /showAllExams/.test(adm));
  ok('Admin: _allExamsVals aqreqatoru var', /_allExamsVals\s*=/.test(adm));
  ok('Admin: hər üç mənbəni oxuyur (admPkgs, vSinaqs, teacherAllMap)',
    /this\.state\.admPkgs/.test(adm) && /this\.state\.vSinaqs/.test(adm) && /this\.state\.teacherAllMap/.test(adm));
  ok('Admin: attempt sayı abtr_results-dan (pkgId)',
    /abtr_results/.test(adm) && /pkgId/.test(adm));
  ok('Admin: tip/status filtri + axtarış var',
    /aeTypeFilters/.test(adm) && /aeStatusFilters/.test(adm) && /setAeSearch/.test(adm));
  ok('Admin: rol-aware əməliyyat mövcud redaktorlara keçir (dublikat axın yox)',
    /_aeGoAdminPkg/.test(adm) && /_aeGoVs/.test(adm) && /_aeGoTeacher/.test(adm));
  /* Dublikat DB açarı YARATMIR — görünüş yalnız oxuyur. Yeni setItem açarı olmamalı. */
  ok('Admin: birləşmiş görünüş yeni açar YAZMIR (yalnız oxuma)',
    adm.indexOf("setItem('abtr_unifiedExam") < 0 && adm.indexOf('abtr_allExams') < 0);
}

/* Təsnifat + filtr məntiqinin saf simulyasiyası (dublikat/itki yoxdur) */
{
  const admPkgs = [
    { id:'ap1', name:'Buraxılış A', group:'I', part:'blok', published:true, status:'ready', questions:85 },
    { id:'ap2', name:'Blok B', group:'II', part:'main', published:false, status:'draft', questions:0 }
  ];
  const vSinaqs = [
    { id:'vs1', name:'Vahid I', group:'I', status:'published', buraxilisPkgId:'ap1', blokPkgId:'ap2' }
  ];
  const teacherAllMap = { 'm@x.az': { tQBank:[{subj:'chem'}], qCount:12, pkgCount:1 } };
  const results = [ { pkgId:'ap1' }, { pkgId:'ap1' }, { pkgId:'vs1' }, { pkgId:'zzz' } ];

  function build() {
    const rows = [];
    admPkgs.forEach(p => rows.push({ id:p.id, kind:'admin', name:p.name,
      statusKey: p.status==='archived'||p.status==='cancelled'?'archived':(p.published?'published':'draft'),
      attempts: results.filter(r=>String(r.pkgId)===String(p.id)).length }));
    /* Vahid sınaq alt-paketləri ilə icra olunur → attempt = hissələrin cəmi */
    vSinaqs.forEach(v => rows.push({ id:v.id, kind:'dim', name:v.name,
      statusKey: v.status==='archived'?'archived':(v.status==='published'?'published':'draft'),
      attempts: results.filter(r=>String(r.pkgId)===String(v.buraxilisPkgId)).length
              + results.filter(r=>String(r.pkgId)===String(v.blokPkgId)).length }));
    Object.keys(teacherAllMap).forEach(em => { const t=teacherAllMap[em];
      const qn = t.qCount!=null?t.qCount:(Array.isArray(t.tQBank)?t.tQBank.length:0);
      if (!qn && !t.pkgCount) return;
      rows.push({ id:'t:'+em, kind:'teacher', name:em, statusKey:'published', attempts:0 }); });
    return rows;
  }
  const rows = build();

  ok('hər üç mənbə birləşir (admin+dim+teacher)',
    rows.length === 4 && rows.filter(r=>r.kind==='admin').length===2 && rows.filter(r=>r.kind==='dim').length===1 && rows.filter(r=>r.kind==='teacher').length===1,
    rows.map(r=>r.kind));

  /* DUBLİKAT YOX: hər mənbə id-si bir dəfə görünür */
  const ids = rows.map(r=>r.id);
  ok('heç bir imtahan dublikat deyil (unikal id)', new Set(ids).size === ids.length, ids);

  /* İTKİ YOX: hər mənbə elementi görünüşdə var */
  ok('admin paketlərinin hamısı var', admPkgs.every(p => rows.some(r=>r.id===p.id)));
  ok('vahid sınaqların hamısı var', vSinaqs.every(v => rows.some(r=>r.id===v.id)));
  ok('müəllim banklarının hamısı var', Object.keys(teacherAllMap).every(e => rows.some(r=>r.id==='t:'+e)));

  /* Tip filtri */
  const fType = (t) => rows.filter(r => t==='all' || r.kind===t);
  ok('tip filtri «admin» yalnız admin paketlərini verir', fType('admin').length === 2);
  ok('tip filtri «dim» yalnız vahid sınağı verir', fType('dim').length === 1);

  /* Status filtri */
  const fStat = (s) => rows.filter(r => s==='all' || r.statusKey===s);
  /* dərc olunanlar: ap1 (admin) + vs1 (dim) + müəllim bankı (həmişə aktiv) = 3 */
  ok('status «published» yalnız dərc olunanları verir',
    fStat('published').length === 3 && fStat('published').every(r=>r.statusKey==='published'));
  ok('status «draft» yalnız qaralamaları verir', fStat('draft').length === 1 && fStat('draft')[0].id==='ap2');

  /* Axtarış */
  const fSearch = (q) => rows.filter(r => !q || r.name.toLowerCase().indexOf(q.toLowerCase())>=0);
  ok('axtarış ada görə süzür', fSearch('vahid').length === 1 && fSearch('vahid')[0].kind==='dim');

  /* Attempt sayı düzgün (pkgId üzrə, yanlış id sayılmır) */
  /* vs1 → buraxilis ap1 (2 cəhd) + blok ap2 (0) = 2; v.id ilə yazılmır */
  ok('attempt sayı abtr_results-dan düzgün hesablanır (vahid = alt-paketlərin cəmi)',
    rows.find(r=>r.id==='ap1').attempts === 2 && rows.find(r=>r.id==='vs1').attempts === 2 && rows.find(r=>r.id==='ap2').attempts === 0);

  /* Yanlış təsnifat yoxdur: admin paketi müəllim kimi görünmür və əksinə */
  ok('tiplər düzgün təsnif olunur (yanlış reklassifikasiya yox)',
    rows.find(r=>r.id==='ap1').kind==='admin' && rows.find(r=>r.id==='vs1').kind==='dim' && rows.find(r=>r.id.indexOf('t:')===0).kind==='teacher');
}

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
