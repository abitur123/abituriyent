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

/* script-src-də yalnız icazəli xarici host (Google Sign-In) ola bilər. */
const m = src.match(/"script-src ([^"]+)"/);
{
  const hosts = (m ? m[1].match(/https?:\/\/[^\s]+/g) : []) || [];
  const bad = hosts.filter((h) => h !== 'https://accounts.google.com');
  ok('script-src-də yalnız accounts.google.com (GIS) icazəlidir',
    !!m && bad.length === 0, bad);
}

/* CSP yalnız HTML üçün — API cavablarını ağırlaşdırmır */
ok('CSP yalnız HTML cavablarına qoşulur',
  /if \(isHtml\) \{[\s\S]{0,200}Content-Security-Policy/.test(src));

/* Panellərdə xarici skript istinadı olmamalıdır (CSP onları bloklayardı) */
['Student.dc.html', 'Teacher.dc.html', 'Admin.dc.html', 'Landing Page.dc.html'].forEach((f) => {
  const s = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const ext = (s.match(/<script[^>]+src="https?:\/\/[^"]+"/g) || []);
  /* Yalnız Google Sign-In (GIS) skriptinə icazə var — CSP-də də açıqdır. */
  const bad = ext.filter((t) => !/src="https:\/\/accounts\.google\.com\/gsi\/client"/.test(t));
  ok(f + ': yalnız icazəli (GIS) xarici skript', bad.length === 0, bad.slice(0, 2));
});

/* ---------------------------------------------------------------
   VERCEL: panellər STATİK verilir, funksiyadan KEÇMİR.
   vercel.json yalnız /api/(.*) yolunu funksiyaya yönləndirir, .dc.html
   faylları isə birbaşa CDN-dən gedir. Ona görə server.js-dəki başlıqlar
   İSTEHSALATDA TƏTBİQ OLUNMUR — eyni başlıqlar vercel.json-da da
   olmalıdır. Ölçüldü: canlı saytda CSP, Permissions-Policy və COOP yox
   idi, halbuki yerli serverdə vardı. */
const vj = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'));
const rule = (vj.headers || []).find((h) => h.source === '/(.*)') || { headers: [] };
const hdr = (k) => (rule.headers.find((h) => h.key === k) || {}).value;

ok('vercel.json statik cavablara CSP qoyur', !!hdr('Content-Security-Policy'));
ok('vercel.json CSP-si serverinki ilə eyni əsasdadır',
  String(hdr('Content-Security-Policy') || '').indexOf("script-src 'self' 'unsafe-inline' 'unsafe-eval'") !== -1
  && String(hdr('Content-Security-Policy') || '').indexOf("connect-src 'self'") !== -1);
ok('vercel.json Permissions-Policy qoyur', !!hdr('Permissions-Policy'));
ok('vercel.json COOP qoyur (Google popup üçün allow-popups)',
  hdr('Cross-Origin-Opener-Policy') === 'same-origin-allow-popups');

/* Deploy-a düşməməli fayllar */
const vi = fs.readFileSync(path.join(__dirname, '..', '.vercelignore'), 'utf8');
ok('_confirm_snippets.txt deploy-dan çıxarılıb (canlı saytda 200 ilə açıq idi)',
  vi.indexOf('_confirm_snippets.txt') !== -1);

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
