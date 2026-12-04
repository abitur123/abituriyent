'use strict';
/* =========================================================================
   PAKET KARTI DÜYMƏ SƏTRİ LAYOUT — «Sual bankında doldurun» hint-i və digər
   əməl düymələri dar/mobil kartda daşmasın (overflow/clip olmasın).
   Kök səbəb: Müəllim kartının əməl sətrində flex-wrap YOX idi; Admin-də var idi.
   Fix: Müəllim sətrini Admin-in işləyən pattern-inə uyğunlaşdır (flex-wrap:wrap +
   row-gap + qiymət min-width). Funksionallıq DƏYİŞMİR. Statik yoxlama.
   ========================================================================= */
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
console.log('\n  Paket kartı düymə sətri layout\n  ' + '─'.repeat(52));

const T = read('Teacher.dc.html');
const A = read('Admin.dc.html');

/* 1 — MÜƏLLİM: əməl sətrinə flex-wrap + row-gap əlavə olundu (overflow fix). */
ok('1: müəllim əməl sətri flex-wrap:wrap + row-gap',
  /display:flex; align-items:center; gap:8px; row-gap:9px; flex-wrap:wrap; margin-top:auto;/.test(T));
ok('1: müəllim qiymət span-ı min-width ilə (sıxılmasın)',
  /flex:1; min-width:56px; font-size:17px; font-weight:800; color:var\(--ink\);">\{\{ p\.priceLabel \}\}/.test(T));

/* 2 — ADMİN: onsuz da düzgün idi — POZULMAYIB (flex-wrap + row-gap + min-width). */
ok('2: admin əməl sətri flex-wrap:wrap + row-gap qorunub',
  /display:flex; align-items:center; gap:8px; row-gap:9px; margin-top:auto; flex-wrap:wrap;/.test(A));
ok('2: admin qiymət span-ı min-width qorunub',
  /flex:1; min-width:56px; font-size:17px; font-weight:800; color:var\(--ink\);">\{\{ p\.priceLabel \}\}/.test(A));

/* 3 — FUNKSİONALLIQ qorunub: hint + Tərkib (editComp) hər iki paneldə. */
ok('3: müəllim «Sual bankında doldurun» hint-i (yalnız qaralama)',
  /<sc-if value="\{\{ p\.isDraft \}\}"[\s\S]{0,400}Sual bankında doldurun/.test(T));
ok('3: admin «Sual bankında doldurun» hint-i (yalnız qaralama)',
  /<sc-if value="\{\{ p\.isDraft \}\}"[\s\S]{0,400}Sual bankında doldurun/.test(A));
ok('3: müəllim «Tərkib» düyməsi editComp çağırır', /onClick="\{\{ p\.editComp \}\}"[\s\S]{0,320}Tərkib/.test(T));
ok('3: admin «Tərkib» düyməsi editComp çağırır', /onClick="\{\{ p\.editComp \}\}"[\s\S]{0,320}Tərkib/.test(A));

/* 4 — Hint span nowrap qalır (mətn oxunaqlı), amma indi sətir wrap edir. */
ok('4: hint mətni nowrap (oxunaqlı qalsın)',
  /Sual bankında doldurun/.test(T) && /white-space:nowrap;">Sual bankında doldurun/.test(T));

/* 5 — DC balansı qorunur (yalnız stil atributu dəyişdi). */
const c = (S, re) => ((S.match(re)||[]).length);
ok('5: Teacher sc-if/for balanslı', c(T,/<sc-if\b/g)===c(T,/<\/sc-if>/g) && c(T,/<sc-for\b/g)===c(T,/<\/sc-for>/g));
ok('5: Admin sc-if/for balanslı', c(A,/<sc-if\b/g)===c(A,/<\/sc-if>/g) && c(A,/<sc-for\b/g)===c(A,/<\/sc-for>/g));

console.log('  ' + '─'.repeat(50));
console.log('  ' + (fail === 0 ? 'hamısı keçdi' : (pass + ' keçdi, ' + fail + ' uğursuz')));
if (fail) process.exit(1);
