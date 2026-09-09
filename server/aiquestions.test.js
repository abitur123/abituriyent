'use strict';
/* =========================================================================
   AI sualları — düzgün cavabın mövqeyi
   -------------------------------------------------------------------------
   Modellər demək olar həmişə düzgün cavabı BİRİNCİ variantda verir, yəni
   bütün suallarda cavab «A» olurdu. Qarışdırma bizim tərəfdədir; bu test
   həmin funksiyanı hər üç paneldən çıxarıb HƏQİQƏTƏN işlədir — mənbədə
   sətir axtarmır.
   ========================================================================= */

const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

/* Paneldən _shuffleQ metodunu çıxarıb işlək funksiyaya çevirir */
function extract(file) {
  const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const a = src.indexOf('  _shuffleQ = (opts, ci) => {');
  if (a < 0) return null;
  const b = src.indexOf('  };', a);
  if (b < 0) return null;
  const body = src.slice(a, b + 4).replace('  _shuffleQ = ', 'const _shuffleQ = ');
  try { return new Function(body + ' return _shuffleQ;')(); }
  catch (e) { return null; }
}

const PANELS = ['Student.dc.html', 'Teacher.dc.html', 'Admin.dc.html'];
const N = 3000;

console.log('\n  AI sualları — cavab mövqeyi\n  ' + '─'.repeat(52));

PANELS.forEach((file) => {
  const sh = extract(file);
  const short = file.replace('.dc.html', '');
  if (!sh) { ok(short + ': _shuffleQ mövcuddur', false, 'tapılmadı və ya işləmir'); return; }
  ok(short + ': _shuffleQ mövcuddur', true);

  /* 1. düzgün cavab HƏMİŞƏ düzgün izlənir */
  let tracked = true;
  const seen = {};
  for (let i = 0; i < N; i++) {
    const r = sh(['DÜZGÜN', 'B', 'C', 'D', 'E'], 0);
    if (r.opts[r.correct] !== 'DÜZGÜN') { tracked = false; break; }
    seen[r.correct] = (seen[r.correct] || 0) + 1;
  }
  ok(short + ': düzgün cavab qarışdırmadan sonra da düzgün qalır', tracked);

  /* 2. bütün mövqelərə paylanır — «hamısı A» halı qayıtmasın */
  const used = Object.keys(seen).length;
  const minShare = Math.min.apply(null, [0, 1, 2, 3, 4].map((k) => (seen[k] || 0) / N));
  ok(short + ': cavab 5 mövqeyin hamısına düşür', used === 5, seen);
  ok(short + ': heç bir mövqe kənarda qalmır (hər biri ≥ %10)',
    minShare >= 0.10, { minShare: Math.round(minShare * 100) + '%' });

  /* 3. boş («—») yerlər qarışmır */
  let emptyOk = true;
  for (let i = 0; i < 200; i++) {
    const r = sh(['DÜZGÜN', 'B', '—', '—', '—'], 0);
    if (r.opts[2] !== '—' || r.opts[3] !== '—' || r.opts[4] !== '—') { emptyOk = false; break; }
    if (r.opts[r.correct] !== 'DÜZGÜN') { emptyOk = false; break; }
  }
  ok(short + ': boş variantlar yerində qalır', emptyOk);

  /* 4. eyni mətnli variantlar — mövqeyə görə izlənməlidir, mətnə görə yox */
  let dupOk = true;
  for (let i = 0; i < 200; i++) {
    const r = sh(['X', 'X', 'DÜZGÜN', 'X', 'X'], 2);
    if (r.opts[r.correct] !== 'DÜZGÜN') { dupOk = false; break; }
  }
  ok(short + ': təkrar mətnli variantlarda da düzgün cavab itmir', dupOk);

  /* 5. tək variant / yanlış indeks — toxunmur */
  const one = sh(['TƏK'], 0);
  ok(short + ': tək variant dəyişdirilmir', one.opts.length === 1 && one.correct === 0);
  const badIdx = sh(['A', 'B', 'C'], 9);
  ok(short + ': yanlış indeks gələndə sıra pozulmur',
    badIdx.correct === 9 && badIdx.opts.join(',') === 'A,B,C');
});

/* Hər parse yerində qarışdırma çağırılırmı */
PANELS.forEach((file) => {
  const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const lines = src.split(String.fromCharCode(10));
  const missing = [];
  lines.forEach((l, i) => {
    if (l.indexOf('correctIndex') < 0) return;
    if (!/ci\s*=\s*0;\s*$/.test(l)) return;
    const next = lines[i + 1] || '';
    if (next.indexOf('_shuffleQ(opts, ci)') < 0) missing.push(i + 1);
  });
  ok(file.replace('.dc.html', '') + ': AI cavabının oxunduğu HƏR yerdə qarışdırılır',
    missing.length === 0, { sətirlər: missing });
});

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
