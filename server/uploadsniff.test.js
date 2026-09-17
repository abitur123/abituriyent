'use strict';
/* =========================================================================
   YÜKLƏMƏ — audio tiplərində məzmun yoxlaması (20-ci tapıntı)
   -------------------------------------------------------------------------
   Ölçüldü (audit serveri, QA müəllim hesabı): `audio/mpeg` adı ilə HTML
   məzmun QƏBUL OLUNDU, çünki `sniffOk` audio üçün `return true` edirdi.
   Şəkil tipləri üçün magic-byte yoxlaması vardı, audio üçün yox idi.

   ZƏRƏR MƏHDUD İDİ: fayl `Content-Type: audio/mpeg` + `nosniff` ilə
   verilir (həm yerli, həm canlı Vercel cavabında ölçüldü), yəni brauzer
   onu HTML kimi İCRA ETMİR — saxlanan XSS deyil. Boşluq odur ki, server
   `.mp3` adı altında istənilən baytı qəbul edib saxlayırdı.

   İndi hər audio tipi öz imzası ilə yoxlanılır.
   ========================================================================= */

const uploads = require('./uploads');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nYükləmə — audio məzmun yoxlaması');
console.log('──────────────────────────────────────────────────');

const du = (mime, buf) => 'data:' + mime + ';base64,' + Buffer.from(buf).toString('base64');
const HTML = Buffer.from('<html><script>alert(1)</script></html>');

/* ---------- saxta audio RƏDD olunur ---------- */
[['audio/mpeg', 'mp3'], ['audio/mp3', 'mp3'], ['audio/wav', 'wav'],
 ['audio/ogg', 'ogg'], ['audio/mp4', 'm4a'], ['audio/webm', 'weba']].forEach(([mime, ad]) => {
  const r = uploads.saveDataUrl(du(mime, HTML));
  ok('HTML məzmun «' + ad + '» adı ilə QƏBUL EDİLMİR', r.ok === false && r.err === 'content_mismatch', r);
});

/* ---------- DÜZGÜN imzalı audio qəbul olunur (qanuni axın sınmasın) ---------- */
const mp3id3 = Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00]), Buffer.alloc(64)]);
const mp3frame = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(64)]);
const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.alloc(64)]);
const ogg = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(64)]);
const m4a = Buffer.concat([Buffer.alloc(4), Buffer.from('ftyp'), Buffer.alloc(64)]);
const weba = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(64)]);

[['audio/mpeg', mp3id3, 'mp3 (ID3 teqi)'], ['audio/mpeg', mp3frame, 'mp3 (frame sync)'],
 ['audio/wav', wav, 'wav (RIFF/WAVE)'], ['audio/ogg', ogg, 'ogg (OggS)'],
 ['audio/mp4', m4a, 'm4a (ftyp)'], ['audio/webm', weba, 'weba (Matroska)']].forEach(([mime, buf, ad]) => {
  const r = uploads.saveDataUrl(du(mime, buf));
  ok('düzgün imzalı ' + ad + ' qəbul olunur', r.ok === true, r);
});

/* ---------- şəkil yoxlaması pozulmayıb ---------- */
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
ok('düzgün PNG qəbul olunur', uploads.saveDataUrl(du('image/png', png)).ok === true);
ok('HTML «png» adı ilə rədd olunur',
  uploads.saveDataUrl(du('image/png', HTML)).err === 'content_mismatch');
ok('SVG ümumiyyətlə qəbul edilmir (XSS riski)',
  uploads.saveDataUrl(du('image/svg+xml', Buffer.from('<svg/>'))).err === 'unsupported_type');

/* ---------- mənbə qeydi ---------- */
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, 'uploads.js'), 'utf8');
ok('sniffOk audio üçün artıq şərtsiz `return true` etmir',
  !/audio formatları üçün yumşaq yoxlama[\s\S]{0,60}return true;/.test(src));
ok('naməlum tip üçün sniffOk false qaytarır', /\n  return false;\n\}/.test(src.replace(/\r\n/g, '\n')));

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
