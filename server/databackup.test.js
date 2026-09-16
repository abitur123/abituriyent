'use strict';
/* =========================================================================
   «DATA EHTİYATI» KARTI — düymələr dürüst olmalıdır (14-cü qərar)
   -------------------------------------------------------------------------
   Statik analizlə tapıldı, sonra CANLI ÖLÇÜLDÜ:

     · «Data idxal et» → `localStorage.setItem` ilə BİRBAŞA yazırdı, yəni
       AbtrDB-dən keçmirdi və SERVERƏ heç nə getmirdi.
     · «Statistikanı sıfırla» → `abtr_results` server_only olduğuna görə
       rədd olunur; panel isə şərtsiz «Statistika sıfırlandı» yazırdı.
     · «Data ixrac et» → əvvəl «işləyir» demişdim, SƏHV İDİ. Ölçüldü:
       server rejimində localStorage yalnız bu brauzerin yazdığı 9 açarı
       saxlayır (abtr_users və abtr_results orada YOXDUR), AbtrDB keşində
       isə 1083 KB data var. Yəni ixrac demək olar boş fayl verirdi.
     · Sayğaclar eyni səbəbdən SIFIR görünürdü.

   Düzəliş: mənbə hər yerdə AbtrDB-dir; sıfırlama nə etdiyini/etmədiyini
   açıq deyir. Dizayn dəyişmir — markup toxunulmur.
   ========================================================================= */

const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\n«Data ehtiyatı» kartı — dürüst düymələr');
console.log('──────────────────────────────────────────────────');

const root = path.join(__dirname, '..');
const admin = fs.readFileSync(path.join(root, 'Admin.dc.html'), 'utf8');
const bridge = fs.readFileSync(path.join(root, 'abtr-backend.js'), 'utf8');

/* ---------- körpü: keş açarlarını sadalayan API ---------- */
ok('körpü: state.keys() bütün keş açarlarını qaytarır',
  /state\.keys = function \(\) \{[\s\S]{0,300}for \(var k in cache\)/.test(bridge));
ok('körpü: ixrac diag()-a bağlanmayıb (o, 12 açarla kəsir)',
  admin.indexOf('.diag()') < 0);

/* ---------- server rejiminin aşkarlanması ---------- */
ok('dbRemote() köməkçisi var və AbtrBackend.mode-u oxuyur',
  /dbRemote = \(\) => \{[\s\S]{0,160}window\.AbtrBackend\.mode === 'remote'/.test(admin));

/* ---------- ixrac ---------- */
const exp = admin.slice(admin.indexOf('  dbExport = () =>'), admin.indexOf('  dbImport = (e) =>'));
ok('ixrac: açar siyahısı AbtrBackend.keys()-dən gəlir',
  exp.indexOf("(B && typeof B.keys === 'function') ? B.keys() : Object.keys(localStorage)") >= 0);
ok('ixrac: dəyərlər AbtrDB-dən oxunur',
  exp.indexOf('(window.AbtrDB || localStorage).getItem(k)') >= 0);
ok('ixrac: köhnə localStorage-yığımı qalmayıb',
  exp.indexOf('Object.keys(localStorage).filter(this.dbIsAppKey)') < 0);
ok('ixrac: neçə açar yazıldığı istifadəçiyə bildirilir',
  exp.indexOf("Object.keys(dump).length + ' açar") >= 0);

/* ---------- idxal ---------- */
const imp = admin.slice(admin.indexOf('  dbImport = (e) =>'), admin.indexOf('  dbReset = () =>'));
ok('idxal: AbtrDB ilə yazır (serverə çata bilsin)',
  imp.indexOf('const DB = window.AbtrDB || localStorage;') >= 0
  && imp.indexOf('DB.setItem(k, p.data[k])') >= 0);
ok('idxal: birbaşa localStorage yazısı QALMAYIB',
  imp.indexOf('localStorage.setItem(k, p.data[k])') < 0);
ok('idxal: server rejimində nə olduğunu düzgün deyir',
  imp.indexOf('yalnız icazəli açarlar serverə yazılır') >= 0);

/* ---------- sıfırlama ---------- */
const rst = admin.slice(admin.indexOf('  dbReset = () =>'), admin.indexOf('  dbVals()'));
ok('sıfırlama: təsdiq mətni server rejimində xəbərdarlıq edir',
  rst.indexOf('serverdəki imtahan nəticələri SİLİNMİR') >= 0);
ok('sıfırlama: nəticə mesajı artıq ŞƏRTSİZ «sıfırlandı» demir',
  rst.indexOf("dbMsg:'Statistika sıfırlandı — səhifə yenilənir…', dbOk:true") < 0);
ok('sıfırlama: server rejimində nəticələrə toxunulmadığı yazılır',
  rst.indexOf('Serverdəki imtahan nəticələrinə TOXUNULMADI') >= 0);
ok('sıfırlama: DATA SİLƏN server çağırışı YOXDUR (endpoint yoxdur)',
  rst.indexOf('AbtrAdmin') < 0 && rst.indexOf('/api/') < 0);

/* ---------- sayğaclar ---------- */
const vals = admin.slice(admin.indexOf('  dbVals() {'), admin.indexOf('  TJOIN_DEF'));
ok('sayğaclar: AbtrDB-dən oxunur (localStorage-dan yox)',
  vals.indexOf("(window.AbtrDB||localStorage).getItem(k)") >= 0
  && vals.indexOf("JSON.parse(localStorage.getItem(k)||'null')") < 0);
ok('sayğaclar: istifadəçi sayı TƏK MƏNBƏDƏN (abtr_users) gəlir',
  vals.indexOf("cnt('abtr_users'") >= 0);
ok('status: server rejimində «bu brauzerdə saxlanılır» DEMİR',
  vals.indexOf("this.dbRemote() ? 'Data serverdə saxlanılır' : 'Data bu brauzerdə saxlanılır'") >= 0);

/* ---------- dizayn: markup toxunulmayıb ---------- */
const binds = [...new Set(admin.match(/\{\{ db[A-Za-z]+ \}\}/g) || [])].sort();
ok('markup: kartın bağlamaları dəyişməyib (yeni element əlavə olunmayıb)',
  JSON.stringify(binds) ===
  JSON.stringify(['{{ dbExport }}', '{{ dbImport }}', '{{ dbReset }}', '{{ dbStatus }}', '{{ dbStatusColor }}', '{{ dbSummary }}']),
  binds);

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
