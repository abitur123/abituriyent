'use strict';
/* =========================================================================
   PART 25 — Toplu idxal/ixrac (nüvə testi)
   Təhlükəsiz CSV (formula injection), parser, validasiya, dublikat, qismən
   uğursuzluq, böyük fayl, idempotentlik, export dəqiqliyi.
   ========================================================================= */
const C = require('./csvsafe');
const I = require('./importer');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\n  Toplu idxal/ixrac (PART 25)\n  ' + '─'.repeat(52));

/* === 1) FORMULA INJECTION qarşısı === */
{
  ok("=HYPERLINK → ' ilə qorunur", C.safeCell('=HYPERLINK("http://x")').charAt(0) === "'");
  ok("+1+1 → qorunur", C.safeCell('+1+1').charAt(0) === "'");
  ok("-2+3 → qorunur", C.safeCell('-2+3').charAt(0) === "'");
  ok("@SUM → qorunur", C.safeCell('@SUM(A1)').charAt(0) === "'");
  ok("öndəki boşluq + = → qorunur", C.safeCell('   =cmd').charAt(0) === "'");
  ok('adi mətn toxunulmur', C.safeCell('Abituriyent') === 'Abituriyent');
  ok('adi rəqəm toxunulmur', C.safeCell('42') === '42');
  ok('mənfi rəqəm də qorunur (- ilə başlayır)', C.safeCell('-5').charAt(0) === "'");
}

/* === 2) CSV escape + injection birlikdə === */
{
  const csv = C.toCSV(['Ad', 'Qeyd'], [['=cmd', 'a,b'], ['Normal', 'xətt\nsonu']], {});
  ok('injection xanası escape + prefiks', csv.indexOf('"\'=cmd"') >= 0 || csv.indexOf("'=cmd") >= 0);
  ok('vergüllü xana dırnaqlanır', csv.indexOf('"a,b"') >= 0);
  ok('BOM əlavə olunur', csv.charCodeAt(0) === 0xFEFF);
}

/* === 3) CSV parser === */
{
  const r = C.parseCSV('ad,email\n"Əli, Vəli","a@x.az"\nBəxt,"b@x.az"');
  ok('parser: 2 sətir', r.rows.length === 2);
  ok('parser: dırnaqlı vergül sahəsi', r.rows[0].ad === 'Əli, Vəli');
  ok('parser: başlıqlar', r.headers[0] === 'ad' && r.headers[1] === 'email');
  const r2 = C.parseCSV('a;b;c\n1;2;3');
  ok('parser: nöqtəli vergül avtomatik', r2.delimiter === ';' && r2.rows[0].b === '2');
  const r3 = C.parseCSV('﻿x\n"a""b"');
  ok('parser: BOM silinir + qaçırılmış dırnaq', r3.headers[0] === 'x' && r3.rows[0].x === 'a"b');
}

/* === 4) Validasiya: etibarlı suallar === */
{
  const rows = [{ subject: 'Riyaziyyat', question: '2+2=?', optionA: '3', optionB: '4', correct: 'B', topic: 'Cəbr' }];
  const v = I.validate('questions', rows, new Set());
  ok('etibarlı sual → ok', v.summary.ok === 1 && v.rows[0].status === 'ok');
  ok('correct hərf→indeks (B=1)', v.rows[0].data.correct === 1);
  ok('questions commit oluna bilər', v.canCommit === true);
}

/* === 5) Qismən uğursuzluq (bəziləri səhv, bəziləri ok) === */
{
  const rows = [
    { subject: 'Riy', question: 'Q1', optionA: 'a', optionB: 'b', correct: 'A' },  /* ok */
    { subject: '', question: 'Q2', optionA: 'a', optionB: 'b', correct: 'A' },      /* fənn boş */
    { subject: 'Riy', question: 'Q3', optionA: 'a', correct: 'A' },                 /* 1 variant */
    { subject: 'Riy', question: 'Q4', optionA: 'a', optionB: 'b', correct: 'Z' }    /* correct yanlış */
  ];
  const v = I.validate('questions', rows, new Set());
  ok('qismən: 1 ok, 3 səhv', v.summary.ok === 1 && v.summary.errors === 3);
  ok('yalnız ok sətir tətbiq olunur (üzərinə yazılmır)', I.toApply(v).length === 1);
  ok('səhv sətir xəta səbəbi verir', v.rows[1].errors.some(e => e.field === 'subject'));
}

/* === 6) Dublikat: fayl daxili + mövcud === */
{
  const rows = [
    { subject: 'Riy', question: 'Təkrar', optionA: 'a', optionB: 'b', correct: 'A' },
    { subject: 'Riy', question: 'Təkrar', optionA: 'a', optionB: 'b', correct: 'A' }, /* fayl daxili dup */
    { subject: 'Riy', question: 'Mövcud', optionA: 'a', optionB: 'b', correct: 'A' }  /* mövcud dup */
  ];
  const existing = new Set(['q|riy|mövcud']);
  const v = I.validate('questions', rows, existing);
  ok('fayl-daxili dublikat aşkarlanır', v.summary.dupInFile === 1);
  ok('mövcud dublikat aşkarlanır', v.summary.dupExisting === 1);
  ok('dublikatlar TƏTBİQ olunmur (üzərinə yazılmır)', I.toApply(v).length === 1);
}

/* === 7) İdempotentlik === */
{
  const rows = [{ subject: 'Riy', question: 'Q', optionA: 'a', optionB: 'b', correct: 'A' }];
  ok('eyni məzmun → eyni idemKey', I.validate('questions', rows, new Set()).idemKey === I.validate('questions', rows, new Set()).idemKey);
  const rows2 = [{ subject: 'Riy', question: 'DƏYİŞİK', optionA: 'a', optionB: 'b', correct: 'A' }];
  ok('fərqli məzmun → fərqli idemKey', I.validate('questions', rows, new Set()).idemKey !== I.validate('questions', rows2, new Set()).idemKey);
}

/* === 8) Hesab idxalı yalnız PREVIEW (commit yox) === */
{
  const v = I.validate('students', [{ name: 'Xəzər', email: 'x@y.az', group: 'A' }], new Set());
  ok('students validasiya işləyir', v.summary.ok === 1);
  ok('students COMMIT olunmur (təhlükəsizlik)', v.canCommit === false);
  const bad = I.validate('students', [{ name: '', email: 'yanlış' }], new Set());
  ok('yanlış e-poçt + boş ad → xəta', bad.summary.errors === 1);
  ok('naməlum entity → err', I.validate('nope', [], new Set()).ok === false);
}

/* === 9) Böyük fayl === */
{
  const big = [];
  for (let i = 0; i < 2000; i++) big.push({ subject: 'Riy', question: 'Sual ' + i, optionA: 'a', optionB: 'b', correct: 'A' });
  const v = I.validate('questions', big, new Set());
  ok('2000 sətir validasiya olunur', v.total === 2000 && v.summary.ok === 2000);
  const csv = C.toCSV(['q'], big.map(b => [b.question]), {});
  const back = C.parseCSV(csv);
  ok('2000 sətir CSV round-trip', back.rows.length === 2000);
}

/* === 10) Export dəqiqliyi (objectsToCSV) === */
{
  const objs = [{ name: 'Əli', email: 'a@x.az' }, { name: '=evil', email: 'b@x.az' }];
  const csv = C.objectsToCSV(['name', 'email'], ['Ad', 'E-poçt'], objs, {});
  const back = C.parseCSV(csv);
  ok('export başlıqları düz', back.headers[0] === 'Ad' && back.headers[1] === 'E-poçt');
  ok('export sətir sayı düz', back.rows.length === 2);
  ok('export injection-safe (=evil qorunub)', back.rows[1].Ad.charAt(0) === "'");
}

/* === 11) İnteqrasiya: endpointlər, icazə, açar, panel, client injection === */
{
  const fs = require('fs'); const path = require('path');
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const srv = read('server/server.js');
  ok('server: export reports.export ilə', /\/api\/admin\/export'[\s\S]{0,180}hasPerm\(me, 'reports\.export'\)/.test(srv));
  ok('server: import preview/commit imports.run ilə', /import\/preview'[\s\S]{0,180}hasPerm\(me, 'imports\.run'\)/.test(srv) && /import\/commit'[\s\S]{0,180}hasPerm\(me, 'imports\.run'\)/.test(srv));
  ok('server: export csvsafe.toCSV işlədir (injection-safe)', /csvsafe\.toCSV/.test(srv));
  ok('server: users export parol hash-ı YOXDUR', /parol hash-ı YOX/.test(srv) && !/a\.hash/.test(srv.slice(srv.indexOf("type === 'users'"), srv.indexOf("type === 'users'") + 400)));
  ok('server: commit idempotent + tarixçə', /idempotent: true/.test(srv) && /abtr_importLog/.test(srv));
  ok('server: hesab idxalı commit söndürülüb (commit_disabled)', /commit_disabled/.test(srv));
  const keys = require('./keys'); const rs = require('./readscope');
  ok('keys: abtr_importLog SERVER_ONLY + KNOWN', keys.isServerOnly('abtr_importLog') && keys.isKnown('abtr_importLog'));
  ok('readscope: importLog yalnız admin', rs.scopeSnapshot({ abtr_importLog: '[]' }, { role: 'student', email: 's@x.az' }).abtr_importLog === undefined);
  const adm = read('Admin.dc.html');
  ok('panel: idxal/ixrac tabı', /showAdminImpExp/.test(adm) && /_exportCSV/.test(adm) && /_importPreview/.test(adm));
  ok('client ixracları injection-safe (_csvSafe)', (adm.match(/_csvSafe/g) || []).length >= 4);
}

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
