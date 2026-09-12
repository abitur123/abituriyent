'use strict';
/* =========================================================================
   Bal kalkulyatoru — DİM «Yq = yalnız səhv» qaydası
   -------------------------------------------------------------------------
   Tələbə və Müəllim panellərində kalkulyatorda «səhv» xanası yox idi və
   kod `yq = 22 − dq` sayırdı, yəni CAVABSIZ buraxılan sual da səhv kimi
   cəzalandırılırdı. Admin panelində isə xana var idi — eyni məlumatla üç
   panel FƏRQLİ bal göstərirdi.

   Bu test nbMain funksiyasını üç paneldən HƏQİQƏTƏN çıxarıb işlədir.
   ========================================================================= */

const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

function extract(file) {
  const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const a = src.indexOf('  nbMain = (dq, dkod, dw, yqIn) => {');
  if (a < 0) return null;
  const b = src.indexOf('};', a);
  if (b < 0) return null;
  let body = src.slice(a, b + 2).replace('  nbMain = ', 'const nbMain = ');
  /* `this.` bağlamasını sadə obyektlə əvəz edirik */
  body = body.split('this.SCORING_MAIN.closed').join('22')
             .split('this.round1').join('r1');
  try {
    return new Function('const r1 = (x) => Math.round(x * 10) / 10;'
      + body + ' return nbMain;')();
  } catch (e) { return null; }
}

const PANELS = ['Student.dc.html', 'Teacher.dc.html', 'Admin.dc.html'];
console.log('\n  Bal kalkulyatoru — DİM Yq qaydası\n  ' + '─'.repeat(52));

/* DİM: NBq = (100/33)·(Dq − Yq/4), NBa = (100/33)·(Dkod + 2·Dyazılı) */
const r1 = (x) => Math.round(x * 10) / 10;
const dim = (dq, yq, dkod, dw) =>
  r1(Math.max(0, (dq - yq / 4) * (100 / 33)) + (dkod + 2 * dw) * (100 / 33));

const CASES = [
  { dq: 15, yq: 0, dkod: 0, dw: 0, ad: '15 düz, 7 BOŞ — cəza olmamalıdır' },
  { dq: 15, yq: 7, dkod: 0, dw: 0, ad: '15 düz, 7 SƏHV — cəza olmalıdır' },
  { dq: 22, yq: 0, dkod: 5, dw: 3, ad: 'tam bal' },
  { dq: 0, yq: 22, dkod: 0, dw: 0, ad: 'hamısı səhv — mənfi olmur' },
  { dq: 10, yq: 3, dkod: 2, dw: 1.5, ad: 'qarışıq' }
];

const got = {};
PANELS.forEach((f) => {
  const nb = extract(f);
  const short = f.replace('.dc.html', '');
  if (!nb) { ok(short + ': nbMain çıxarıla bilir', false, 'tapılmadı'); return; }
  ok(short + ': nbMain çıxarıla bilir', true);
  got[short] = CASES.map((c) => nb(c.dq, c.dkod, c.dw, c.yq));
  CASES.forEach((c, i) => {
    ok(short + ': ' + c.ad, got[short][i] === dim(c.dq, c.yq, c.dkod, c.dw),
      { alinan: got[short][i], gozlenilen: dim(c.dq, c.yq, c.dkod, c.dw) });
  });
});

/* Üç panel eyni nəticəni verməlidir */
const keys = Object.keys(got);
if (keys.length === 3) {
  ok('üç panel eyni bal verir',
    JSON.stringify(got.Student) === JSON.stringify(got.Teacher)
    && JSON.stringify(got.Student) === JSON.stringify(got.Admin), got);
}

/* Kalkulyator xanası: hər üç paneldə «Qapalı səhv» olmalıdır */
PANELS.forEach((f) => {
  const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  ok(f.replace('.dc.html', '') + ': kalkulyatorda «Qapalı səhv» xanası var',
    src.indexOf('Qapalı səhv') >= 0);
  ok(f.replace('.dc.html', '') + ': yq hesablamaya ötürülür',
    src.indexOf('inp.yq!==undefined?inp.yq:0') >= 0);
});

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
