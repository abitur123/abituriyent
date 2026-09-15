'use strict';
/* =========================================================================
   BAL YAZISININ SƏRHƏDLƏRİ
   -------------------------------------------------------------------------
   Ölçülmüş üç real problem:

   1) TANINMAYAN `stage`. verifyRecord-un ehtiyat qolu 3 fənnə icazə verir və
      tavanı 300 edirdi. Halbuki QÜSURSUZ Buraxılış işi o vaxt cəmi 277.3 verirdi (düstur səhvi, sonradan düzəldildi)
      (tədris dili tavanı 80, xarici dil 97.3). Yəni tələbə
      `stage:'nese'` + üç uydurma fən göndərib 300 bal alır və liderlik
      cədvəlində heç bir dürüst tələbənin çata bilmədiyi yerə çıxırdı.
      İndi tanınmayan mərhələ 400 `bad_stage` ilə rədd olunur, 'single'
      isə tək fəndir (tavan 100).

   2) QEYD SAHƏLƏRİ. `Object.assign({}, src, …)` ilə client-in göndərdiyi
      İSTƏNİLƏN sahə bazaya düşürdü (ölçüldü: 5000 simvolluq sətir qəbul
      olundu) və oradan müəllim panelinə, AI prompt-una gedirdi.
      İndi yalnız tanınan sahələr saxlanılır.

   3) AD. Liderlik cədvəli ADA görə qruplaşdırır, ad isə client-dən
      gəlirdi — başqasının sətrinə bal yazmaq olurdu. İndi sessiyadandır.

   Ayrıca: liderlikdə `dimMax === 400` şərti I(Rİ)/III(TC) qruplarını
   (tavan 350) tamamilə kənarda qoyurdu.
   ========================================================================= */

const fs = require('fs');
const path = require('path');
const scoring = require('./scoring');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nBal yazısının sərhədləri');
console.log('──────────────────────────────────────────────────');

/* --- qüsursuz Buraxılış işinin həqiqi tavanı --- */
const PERFECT = {
  az: { c: 20, k: 0, w: 10, y: 0 },
  math: { c: 13, k: 5, w: 7, y: 0 },
  eng: { c: 23, k: 0, w: 7, y: 0 }
};
const perfect = scoring.verifyRecord({ stage: 'blok', tc: PERFECT, dim: 0 }).dim;
ok('qüsursuz Buraxılış işi 300 verir', Math.abs(perfect - 300) < 0.05, { dim: perfect });

/* --- 1. tanınmayan mərhələ --- */
ok('blok/main/single tanınır',
  scoring.isStage('blok') && scoring.isStage('main') && scoring.isStage('single'));
ok('uydurma mərhələ tanınmır', !scoring.isStage('nese') && !scoring.isStage(''));

/* --- 2. single tək fəndir --- */
const three = { a: { c: 22, k: 5, w: 3, y: 0 }, b: { c: 22, k: 5, w: 3, y: 0 }, d: { c: 22, k: 5, w: 3, y: 0 } };
const sing = scoring.verifyRecord({ stage: 'single', tc: three, dim: 300 });
ok('single tavanı 100-dür', sing.dimMax === 100, sing);
ok('single balı qüsursuz Buraxılışı keçmir', sing.dim <= perfect, { single: sing.dim, blok: perfect });

/* --- 3. sahə ağ siyahısı --- */
const picked = scoring.pickRecord({
  stage: 'blok', tc: PERFECT, total: 10, uydurma: 'X'.repeat(5000),
  user: 'admin@x', role: 'admin', name: 'Basqasi', scoredBy: 'client', dim: 999, dimMax: 999
});
ok('uydurma sahə süzülür', picked.uydurma === undefined);
ok('user client-dən keçmir', picked.user === undefined);
ok('role client-dən keçmir', picked.role === undefined);
ok('name client-dən keçmir', picked.name === undefined);
ok('scoredBy client-dən keçmir', picked.scoredBy === undefined);
ok('dim/dimMax client-dən keçmir', picked.dim === undefined && picked.dimMax === undefined);
ok('həqiqi sahələr qalır', picked.stage === 'blok' && picked.total === 10 && !!picked.tc);

/* --- 4. server.js həqiqətən istifadə edir --- */
const srv = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
ok('submit tanınmayan mərhələni rədd edir', /bad_stage/.test(srv));
ok('submit pickRecord işlədir', /scoring\.pickRecord\(src\)/.test(srv));
ok('submit Object.assign({}, src, …) İŞLƏTMİR', !/Object\.assign\(\{\},\s*src,/.test(srv));

/* --- 5. liderlik 350 tavanlı qrupları kənarda qoymur --- */
['Student.dc.html', 'Admin.dc.html'].forEach((f) => {
  const s = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  ok(f + ': liderlikdə sərt «=== 400» qalmayıb', s.indexOf('else if (mx === 400)') === -1);
  ok(f + ': 350 tavanlı qruplar sayılır', s.indexOf('else if (mx >= 350)') !== -1);
});

/* --- 6. qrup tavanları --- */
[['I', 400], ['I-Ri', 350], ['II', 400], ['III', 400], ['III-Tc', 350], ['IV', 400]].forEach(([g, want]) => {
  ok('qrup ' + g + ' tavanı ' + want, scoring.mainMax(g) === want, { alinan: scoring.mainMax(g) });
});

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
