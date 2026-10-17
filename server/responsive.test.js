'use strict';
/* =========================================================================
   MOBİL ÇATILMAZLIQ — Landing
   -------------------------------------------------------------------------
   Panellər yalnız masaüstü üçündür (abtr-desktop-only.js), amma Landing
   TELEFONDA AÇIQDIR — qeydiyyat və giriş məhz oradan gedir.

   Brauzerdə ölçmə iki real problem tapdı:

   1) 375 px-də başlıq sətrində «Tema», «AZ», «RU» düymələri və TikTok
      linki ekrandan kənarda qalırdı və HEÇ CÜR çatılmırdı — sürüşdürülə
      bilən ata element yox idi. Yəni rusdilli ziyarətçi telefonda dili
      dəyişə bilmirdi.
      Düzəliş: başlıq sətrinə overflow-x:auto. Masaüstündə məzmun onsuz da
      sığır (scrollWidth == clientWidth), ona görə görünüş dəyişmir.

   2) 320 px-də «Müəllim kimi qeydiyyat» düyməsi kəsilirdi:
      repeat(auto-fit, minmax(280px,1fr)) sütunu konteyner 280 px-dən dar
      olanda KİÇİLMİR, daşır, ata kart isə overflow:hidden ilə onu kəsir.
      Düzəliş: minmax(min(280px,100%),1fr) — geniş ekranda tam eyni
      davranır (orada 100% > 280px), yalnız dar konteynerdə kiçilir.

   Bu test naxışların qalmasını yoxlayır ki, gələcək redaktə səssizcə
   geri qaytarmasın.
   ========================================================================= */

const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nMobil çatılmazlıq — Landing');
console.log('──────────────────────────────────────────────────');

const src = fs.readFileSync(path.join(__dirname, '..', 'Landing Page.dc.html'), 'utf8');

/* 1. Başlıq sətri daşma halında sürüşə bilir.
   Premium landing-də başlıq sətri `max-width:1320px ... padding:0 20px`-dir
   (köhnədə 1200px/64px idi). Hər iki formanı qəbul edirik; vacib olan
   overflow-x:auto-nun o sətirdə qalmasıdır — telefonda idarə elementləri
   (Giriş, tema) kənarda qalanda çatıla bilsin. */
const hdr = src.match(/<div style="max-width:1320px; margin:0 auto; display:flex; align-items:center; gap:16px; padding:0 20px;[^"]*"/)
  || src.match(/<div style="max-width:1200px; margin:0 auto; padding:0 24px; height:64px;[^"]*"/);
ok('başlıq sətri tapıldı', !!hdr);
ok('başlıq daşanda sürüşdürülə bilir (overflow-x:auto)',
  !!hdr && /overflow-x:auto/.test(hdr[0]), hdr && hdr[0].slice(-60));

/* 2. auto-fit gridlərinin hamısı dar konteynerdə kiçilə bilir */
const bad = src.match(/minmax\(\s*\d+px\s*,\s*1fr\s*\)/g) || [];
const good = src.match(/minmax\(min\(\d+px,\s*100%\),\s*1fr\)/g) || [];
ok('sərt minmax(Npx,1fr) qalmayıb', bad.length === 0, bad.slice(0, 4));
ok('auto-fit sütunları dar ekranda kiçilə bilir', good.length >= 6, { say: good.length });

/* 3. Panellər İNDİ mobil/planşet qatı ilə tam responsivdir — köhnə
      «masaüstü mühafizəsi» (abtr-desktop-only.js) çıxarıldı, əvəzinə
      data-mob mobil qabıq + alt tab nav gəldi. Həmin skript yenidən
      qayıtsa, mobil panel bloklanardı. */
['Student.dc.html', 'Teacher.dc.html', 'Admin.dc.html'].forEach((f) => {
  const s = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  ok(f + ': köhnə masaüstü-only bloku çıxarılıb',
    s.indexOf('abtr-desktop-only.js') === -1);
  ok(f + ': mobil qabıq (data-mnav-phone) var',
    s.indexOf('data-mnav-phone') !== -1);
  ok(f + ': mobil əsas məzmun işarəsi (data-m-main) var',
    s.indexOf('data-m-main') !== -1);
});

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
