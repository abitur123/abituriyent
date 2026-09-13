'use strict';
/* =========================================================================
   MƏZMUN TƏHLÜKƏSİZLİYİ SİYASƏTİ (CSP)
   -------------------------------------------------------------------------
   Saytda CSP başlığı YOX idi. XSS sinkləri auditdə bağlandı (SVG
   təmizləyicisi, şablon bağlamalarının qaçırılması), amma CSP hücumun
   NƏTİCƏSİNİ məhdudlaşdıran ayrıca qatdır: bir sink qaçsa belə hücumçu
   nə xarici skript yükləyə, nə də oğurladığını kənara göndərə bilir.

   Brauzerdə ÖLÇÜLDÜ (yerli audit serveri, dörd panel):
     · panellərin hamısı normal render olunur, şablon qalığı yoxdur
     · xəritə iframe-i (openstreetmap) yüklənir
     · qəsdən yoxlama: xarici skript YÜKLƏNMİR
       «Loading the script 'https://cdn.jsdelivr.net/...' violates ...»
     · qəsdən yoxlama: kənara fetch BLOKLANIR
       «Connecting to 'https://example.com/steal' violates connect-src»

   'unsafe-inline' və 'unsafe-eval' məcburdur: DC runtime şablonlar üçün
   Function() qurur, panellər isə sətiriçi stil və sətiriçi <script> ilə
   yazılıb. DİZAYN DONDURULUB — nonce/hash markup dəyişikliyi tələb edərdi.
   ========================================================================= */

const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nMəzmun Təhlükəsizliyi Siyasəti');
console.log('──────────────────────────────────────────────────');

const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');

ok('HTML cavablarına CSP qoyulur', /Content-Security-Policy/.test(src));

/* Hücum yollarını bağlayan direktivlər */
[
  ["script-src 'self'", 'xarici skript yüklənə bilməz'],
  ["connect-src 'self'", 'oğurlanan məlumat kənara göndərilə bilməz'],
  ["object-src 'none'", 'plagin injeksiyası yoxdur'],
  ["base-uri 'none'", '<base> ilə nisbi ünvanları oğurlamaq yoxdur'],
  ["form-action 'self'", 'forma başqa sayta göndərilə bilməz'],
  ["frame-ancestors 'self'", 'klikləmə oğurluğu (clickjacking) yoxdur'],
  ["default-src 'self'", 'sayılmayan resurs növləri də məhduddur']
].forEach(([d, why]) => {
  ok(d + ' — ' + why, src.indexOf(d) !== -1);
});

/* Panellərin işləməsi üçün lazım olan istisnalar — SƏNƏDLİ şəkildə */
ok('xəritə iframe-i üçün frame-src açıqdır',
  src.indexOf('frame-src https://www.openstreetmap.org') !== -1);
ok('yüklənmiş şəkillər üçün img-src https: açıqdır',
  /img-src 'self' data: blob: https:/.test(src));

/* script-src-də xarici host YOXDUR (yalnız self + inline/eval) */
const m = src.match(/"script-src ([^"]+)"/);
ok('script-src-də heç bir xarici host yoxdur',
  !!m && !/https?:\/\//.test(m[1]), m && m[1]);

/* CSP yalnız HTML üçün — API cavablarını ağırlaşdırmır */
ok('CSP yalnız HTML cavablarına qoşulur',
  /if \(isHtml\) \{[\s\S]{0,200}Content-Security-Policy/.test(src));

/* Panellərdə xarici skript istinadı olmamalıdır (CSP onları bloklayardı) */
['Student.dc.html', 'Teacher.dc.html', 'Admin.dc.html', 'Landing Page.dc.html'].forEach((f) => {
  const s = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const ext = (s.match(/<script[^>]+src="https?:\/\/[^"]+"/g) || []);
  ok(f + ': xarici skript istinadı yoxdur', ext.length === 0, ext.slice(0, 2));
});

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
