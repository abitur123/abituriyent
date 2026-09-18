'use strict';
/* =========================================================================
   DEMO BANK real bankı ƏVƏZLƏMƏMƏLİDİR + paket redaktəsi hazır olmalıdır
   -------------------------------------------------------------------------
   Canlıda baş verdi: panel açılışda bankda «DIM bankı v3» müəllifli sual
   görmədikdə BÜTÜN bankı 300 demo sualla əvəzləyir və geri yazırdı.
   İdxal olunmuş 550 real sual (236 AI açarı ilə) bu yolla silindi.

   Paket redaktəsində «Yadda saxla» sualları yazırdı, amma statusu heç vaxt
   dəyişmirdi — bankdan doldurulan paket əbədi «Suallar doldurulur» qalırdı.
   ========================================================================= */
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

console.log('\nDemo bank qoruması və paket redaktəsi');
console.log('──────────────────────────────────────────────────');

['Admin.dc.html', 'Student.dc.html', 'Teacher.dc.html'].forEach((f) => {
  const s = read(f);
  ok(f + ': «DIM bankı v3» yoxdursa bank ƏVƏZLƏNMİR',
    !/\.some\(q => q\.author==='DIM bankı v3'\)\) this\.setState\(\{ adminQList: this\.buildQBankList\(\) \}\)/.test(s));
  ok(f + ': demo bank yalnız BOŞ bankda və lokal rejimdə qurulur',
    /if \(\(!this\.state\.adminQList \|\| this\.state\.adminQList\.length===0\) && !\(window\.AbtrBackend && window\.AbtrBackend\.mode==='remote'\)\) this\.setState\(\{ adminQList: this\.buildQBankList\(\) \}\)/.test(s));
});

/* Qərar məntiqi (panel ifadəsinin eynisi) */
{
  const seed = (list, mode) => (!list || list.length === 0) && !(mode === 'remote');
  ok('server rejimində real bank heç vaxt demo ilə əvəzlənmir', seed([{ author: 'İmport' }], 'remote') === false);
  ok('server rejimində BOŞ bank da demo ilə doldurulmur', seed([], 'remote') === false);
  ok('lokal rejimdə dolu bank toxunulmaz qalır', seed([{ author: 'İmport' }], 'local') === false);
  ok('lokal (demo) rejimdə boş bank demo alır', seed([], 'local') === true);
}

['Admin.dc.html', 'Teacher.dc.html'].forEach((f) => {
  const s = read(f);
  ok(f + ': paket redaktəsində hədəf dolanda status ready olur',
    /status: \(p\.status==='draft' && \(p\.targetTotal\|\|0\)>0 && s\.pkgEditIds\.length>=\(p\.targetTotal\|\|0\)\) \? 'ready' : p\.status/.test(s));
});
{
  const next = (p, n) => (p.status === 'draft' && (p.targetTotal || 0) > 0 && n >= (p.targetTotal || 0)) ? 'ready' : p.status;
  ok('90/90 doldurulan qaralama → ready', next({ status: 'draft', targetTotal: 90 }, 90) === 'ready');
  ok('yarımçıq paket qaralama qalır (45/90)', next({ status: 'draft', targetTotal: 90 }, 45) === 'draft');
  ok('ləğv edilmiş paketin statusu dəyişmir', next({ status: 'cancelled', targetTotal: 90 }, 90) === 'cancelled');
  ok('hədəfsiz köhnə paketə toxunulmur', next({ status: 'draft' }, 10) === 'draft');
}

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
