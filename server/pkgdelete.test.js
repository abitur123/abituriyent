'use strict';
/* =========================================================================
   Müəllim imtahan paketi — BOŞ paketin silinməsi (auto + manual, admPkgs).
   Tələb: boş + tarixçəsiz paket təsdiqlə qalıcı silinir; dolu/tarixçəli paket
   silinmir, ARXİVƏ keçir (tarix qorunur); silmədən sonra uğur mesajı.
   Statik yoxlama (bu repo DC-ni belə test edir).
   ========================================================================= */
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
console.log('\n  İmtahan paketi — boş paketin silinməsi\n  ' + '─'.repeat(52));

const T = read('Teacher.dc.html');

/* 1 — delAdmPkg admPkgs üzərində işləyir (auto shell + manual eyni store). */
ok('1: delAdmPkg admPkgs-dən tapır', /delAdmPkg\s*=\s*\(id\)\s*=>\s*\{\s*const p = \(this\.state\.admPkgs\|\|\[\]\)\.find/.test(T));
ok('1: boşluq həm qIds həm questions/count ilə ölçülür',
  /const qN=\(p\.qIds\|\|\[\]\)\.length \|\| \(p\.questions\|\|p\.count\|\|0\)/.test(T));
ok('1: imtahan tarixçəsi yoxlanır (_pkgHasHistory)', /const hasHist=this\._pkgHasHistory\(p\)/.test(T));

/* 2 — Boş + tarixçəsiz → təsdiqli qalıcı silmə. */
ok('2: yalnız boş+tarixçəsiz qalıcı silinir', /if \(qN===0 && !hasHist\)\s*\{/.test(T));
ok('2: silmədən əvvəl təsdiq dialoqu (askConfirm)', /if \(qN===0 && !hasHist\)[\s\S]{0,200}askConfirm\(\{/.test(T));
ok('2: dialoq paketi adı ilə göstərir (target)', /if \(qN===0 && !hasHist\)[\s\S]{0,320}target:\(p\.name\|\|'Paket'\)/.test(T));
ok('2: təsdiqdə admPkgs-dən çıxarılır + _saveTeacher',
  /onOk:\(\)=>\{[\s\S]{0,220}admPkgs:\(s\.admPkgs\|\|\[\]\)\.filter\(x=>x\.id!==id\)[\s\S]{0,60}this\._saveTeacher/.test(T));

/* 3 — Silmədən sonra uğur mesajı (spec 7). */
ok('3: boş silmədə uğur toast-ı', /Boş paket silindi ✓/.test(T));

/* 4 — Dolu / tarixçəli paket SİLİNMİR → arxiv (tarix qorunur). */
ok('4: boş deyilsə arxiv axını', /delAdmPkg\s*=[\s\S]{0,900}Paketi arxivləşdirmək[\s\S]{0,420}onOk:\(\)=>this\._archiveAdmPkgNow\(id\)/.test(T));
ok('4: arxiv uğur mesajı var', /Paket arxivə köçürüldü ✓/.test(T));

/* 5 — UI: kartda «Sil» düyməsi p.remove → delAdmPkg (həmişə görünür). */
ok('5: kartda Sil düyməsi p.remove', /onClick="\{\{ p\.remove \}\}"[\s\S]{0,260}Sil<\/button>/.test(T));
ok('5: p.remove delAdmPkg-ə bağlıdır', /remove:\s*\(\)\s*=>\s*this\.delAdmPkg\(p\.id\)/.test(T));

/* 6 — DC balansı qorunur. */
const c = (re) => ((T.match(re)||[]).length);
ok('6: Teacher.dc.html sc-if balanslı', c(/<sc-if\b/g) === c(/<\/sc-if>/g), [c(/<sc-if\b/g),c(/<\/sc-if>/g)]);
ok('6: Teacher.dc.html sc-for balanslı', c(/<sc-for\b/g) === c(/<\/sc-for>/g), [c(/<sc-for\b/g),c(/<\/sc-for>/g)]);

console.log('  ' + '─'.repeat(50));
console.log('  ' + (fail === 0 ? 'hamısı keçdi' : (pass + ' keçdi, ' + fail + ' uğursuz')));
if (fail) process.exit(1);
