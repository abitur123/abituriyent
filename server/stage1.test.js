'use strict';
/* =========================================================================
   I MƏRHƏLƏ (BURAXILIŞ) — DİM RƏSMİ DÜSTURU
   -------------------------------------------------------------------------
   Kök səbəb (sentyabr 2026 auditi): səhvsiz iş 300 yox, 277.3 bal alırdı.

   Orijinal dizayn faylında (design_handoff_abituriyent/Abituriyent App.dc.html)
   əmsallar DÜZGÜN idi: tədris dili 5/2, riyaziyyat 25/8, xarici dil 100/37
   (23 qapalı). Backend-ə köçürülərkən (ilk commit 1306951) yanlış yazıldı:
     tədris dili 100/50  → tavan 80
     riyaziyyat  100/25  → xam 25-dən sonra 100-ə kəsilir (7 bal itən də 100)
     xarici dil  qapalı 22 → 23-cü düz cavab server clampTc-də atılırdı
   Panellərin öz BLOK_COUNTS-u isə xarici dil üçün hələ də 23 deyirdi.

   DİM qaydası: NB = 100 × (Dqapalı + Dkod + 2·Dyazılı) / maksimal xam bal
     Tədris dili: 20 qapalı + 10 yazılı          → 20 + 20      = 40 → ×5/2
     Riyaziyyat:  13 qapalı + 5 kod + 7 yazılı   → 13 + 5 + 14  = 32 → ×25/8
     Xarici dil:  23 qapalı + 7 yazılı           → 23 + 14      = 37 → ×100/37
   Mənbə: azedu.az — «Buraxılış imtahanlarında balların hesablanma qaydası».

   Bu test düsturu HƏR PANELDƏN həqiqətən çıxarıb işlədir (mətn axtarmır).
   ========================================================================= */

const fs = require('fs');
const path = require('path');
const DIM = require('../dim-scoring.js');
const scoring = require('./scoring');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
const r1 = (x) => Math.round(x * 10) / 10;

/* Rəsmi istinad — koddan ASILI OLMAYAN yazılış */
const OFFICIAL = {
  az:   { closed: 20, coded: 0, written: 10, nb: (c, k, w) => (5 / 2) * (2 * w + c) },
  math: { closed: 13, coded: 5, written: 7,  nb: (c, k, w) => (25 / 8) * (2 * w + k + c) },
  eng:  { closed: 23, coded: 0, written: 7,  nb: (c, k, w) => (100 / 37) * (2 * w + c) }
};
const nbOfficial = (id, c, k, w) => r1(Math.min(100, Math.max(0, OFFICIAL[id].nb(c, k, w))));

/* Tipik və sərhəd halları */
const CASES = [
  { id: 'az', c: 20, k: 0, w: 10 }, { id: 'az', c: 10, k: 0, w: 5 }, { id: 'az', c: 0, k: 0, w: 0 },
  { id: 'az', c: 17, k: 0, w: 3 },
  { id: 'math', c: 13, k: 5, w: 7 }, { id: 'math', c: 13, k: 0, w: 0 }, { id: 'math', c: 7, k: 3, w: 4 },
  { id: 'math', c: 13, k: 5, w: 3 },   /* xam 26: köhnə düsturda 100-ə kəsilirdi */
  { id: 'eng', c: 23, k: 0, w: 7 }, { id: 'eng', c: 22, k: 0, w: 7 }, { id: 'eng', c: 11, k: 0, w: 2 }
];

console.log('\nI mərhələ — DİM rəsmi düsturu');
console.log('──────────────────────────────────────────────────');

/* 1. Ortaq modul (server də bunu işlədir) */
let sum = 0;
Object.keys(OFFICIAL).forEach((id) => {
  const o = OFFICIAL[id]; const f = DIM.STAGE1[id];
  ok('dim-scoring: ' + id + ' sual quruluşu rəsmi ilə eynidir',
    f.closed === o.closed && f.coded === o.coded && f.written === o.written,
    { kod: [f.closed, f.coded, f.written], resmi: [o.closed, o.coded, o.written] });
  const full = DIM.nbStage1(id, o.closed, o.coded, o.written);
  ok('dim-scoring: ' + id + ' səhvsiz iş = 100', full === 100, full);
  sum += full;
});
ok('dim-scoring: səhvsiz Buraxılış = 300', r1(sum) === 300, r1(sum));
CASES.forEach((t) => {
  const got = DIM.nbStage1(t.id, t.c, t.k, t.w);
  ok('dim-scoring: ' + t.id + ' c=' + t.c + ' k=' + t.k + ' w=' + t.w + ' → ' + nbOfficial(t.id, t.c, t.k, t.w),
    got === nbOfficial(t.id, t.c, t.k, t.w), { alinan: got });
});

/* 2. Server: saxta sayğacla yoxlanan qeyd — səhvsiz iş 300, xarici dildə 23-cü cavab sayılır */
const perfect = scoring.verifyRecord({ stage: 'blok', dim: 0, tc: {
  az: { c: 20, w: 10 }, math: { c: 13, k: 5, w: 7 }, eng: { c: 23, w: 7 } } });
ok('server verifyRecord: səhvsiz Buraxılış = 300', perfect.dim === 300, perfect);
const eng22 = scoring.verifyRecord({ stage: 'blok', dim: 0, tc: { eng: { c: 22, w: 7 } } }).dim;
const eng23 = scoring.verifyRecord({ stage: 'blok', dim: 0, tc: { eng: { c: 23, w: 7 } } }).dim;
ok('server: xarici dildə 23-cü düz cavab SAYILIR (clampTc 22-də kəsmir)', eng23 > eng22, { eng22, eng23 });
const inflated = scoring.verifyRecord({ stage: 'blok', dim: 0, tc: {
  az: { c: 999, w: 999 }, math: { c: 999, k: 999, w: 999 }, eng: { c: 999, w: 999 } } });
ok('server: şişirdilmiş sayğac yenə 300-ü keçmir', inflated.dim === 300, inflated);

/* 3. Hər panel: SCORING_BLOK həqiqətən çıxarılıb işlədilir */
function extractBlok(file) {
  const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const a = src.indexOf('  SCORING_BLOK = {');
  if (a < 0) return null;
  const b = src.indexOf('};', a);
  const body = src.slice(a, b + 2).replace('  SCORING_BLOK = ', 'return ');
  try { return new Function(body)(); } catch (e) { return null; }
}
function extractCounts(file) {
  const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const m = src.match(/BLOK_COUNTS = (\{[^\n]*\});/);
  try { return m ? new Function('return ' + m[1])() : null; } catch (e) { return null; }
}

['Student.dc.html', 'Teacher.dc.html', 'Admin.dc.html'].forEach((file) => {
  const short = file.replace('.dc.html', '');
  const cfg = extractBlok(file);
  ok(short + ': SCORING_BLOK çıxarıla bilir', !!cfg);
  if (!cfg) return;
  let s = 0;
  Object.keys(OFFICIAL).forEach((id) => {
    const c = cfg[id]; const o = OFFICIAL[id];
    ok(short + ': ' + id + ' sual quruluşu rəsmi ilə eynidir',
      c.closed === o.closed && c.coded === o.coded && c.written === o.written,
      { panel: [c.closed, c.coded, c.written], resmi: [o.closed, o.coded, o.written] });
    s += r1(Math.min(c.max, Math.max(0, c.nb(o.closed, o.coded, o.written))));
  });
  ok(short + ': səhvsiz Buraxılış = 300', r1(s) === 300, r1(s));
  const bad = CASES.filter((t) => {
    const c = cfg[t.id];
    return r1(Math.min(c.max, Math.max(0, c.nb(t.c, t.k, t.w)))) !== nbOfficial(t.id, t.c, t.k, t.w);
  });
  ok(short + ': ' + CASES.length + ' halın hamısında rəsmi düsturla eyni bal', bad.length === 0, bad);

  /* İmtahanı quran say ilə bal hesablayan say ZİDD olmamalıdır */
  const counts = extractCounts(file);
  ok(short + ': BLOK_COUNTS ilə SCORING_BLOK sual sayında uyğundur',
    !!counts && Object.keys(OFFICIAL).every((id) =>
      counts[id].closed === cfg[id].closed && counts[id].coded === cfg[id].coded
      && counts[id].written === cfg[id].written),
    counts);
});

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
