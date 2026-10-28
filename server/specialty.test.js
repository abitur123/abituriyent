'use strict';
/* =========================================================================
   İxtisas seçimi — şans/müqayisə/ad-əlaqəsi + katalog + hədəf testləri
   -------------------------------------------------------------------------
   match/compareCut/baseName client ilə EYNİ olmalıdır. catalog() bundle-dan
   1888 sətri qaytarır (Supabase yoxdursa). targetToggle uydurma id-ni rədd edir,
   mövcud id-ni oflayn KV-də saxlayır/silir.
   ========================================================================= */
const assert = require('assert');

/* Supabase konfiqurasiyasını söndür ki, bundle (lokal) yol test olunsun */
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

const sp = require('./specialty');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

/* ---------------- match (şans kateqoriyaları) ---------------- */
(function () {
  ok('match: bal yoxdursa na', sp.match(null, 300).cat === 'na' && sp.match(400, null).cat === 'na');
  /* Yüksək: d ≥ 15 */
  let m = sp.match(315, 300); ok('match: d=15 → high 85%', m.cat === 'high' && m.pct === 85 && m.gap === 15, m);
  m = sp.match(340, 300); ok('match: d=40 → high 90%', m.cat === 'high' && m.pct === 90, m);
  m = sp.match(700, 300); ok('match: çox böyük d → 99% cap', m.cat === 'high' && m.pct === 99, m);
  /* Orta: −10 ≤ d < 15 */
  m = sp.match(300, 300); ok('match: d=0 → mid ~64%', m.cat === 'mid' && m.pct === 64, m);
  m = sp.match(290, 300); ok('match: d=−10 → mid 50%', m.cat === 'mid' && m.pct === 50, m);
  m = sp.match(314, 300); ok('match: d=14 → mid ≤84', m.cat === 'mid' && m.pct <= 84, m);
  /* Aşağı: d < −10 */
  m = sp.match(280, 300); ok('match: d=−20 → low', m.cat === 'low' && m.pct >= 2, m);
  m = sp.match(100, 700); ok('match: çox aşağı → min 2%', m.cat === 'low' && m.pct === 2, m);
})();

/* ---------------- compareCut ---------------- */
(function () {
  const c = { cutoffScore: 300, stateFundedCutoffScore: 320 };
  ok('compareCut paid → ümumi', sp.compareCut(c, 'paid') === 300);
  ok('compareCut sf → d.s.', sp.compareCut(c, 'sf') === 320);
  ok('compareCut all → d.s. varsa d.s.', sp.compareCut(c, 'all') === 320);
  const c2 = { cutoffScore: 250, stateFundedCutoffScore: null };
  ok('compareCut all → d.s. yoxdursa ümumi', sp.compareCut(c2, 'all') === 250);
  ok('compareCut sf → null ola bilər', sp.compareCut(c2, 'sf') === null);
})();

/* ---------------- baseName + statFor əlaqəsi ---------------- */
(function () {
  ok('baseName: «(tədris …)» çıxarılır',
    sp.baseName('Riyaziyyat müəllimliyi (tədris ingilis dilində)') === 'riyaziyyat müəllimliyi');
  ok('baseName: «(… filialı)» çıxarılır',
    sp.baseName('Kimya (Gəncə filialı)') === sp.baseName('Kimya'), sp.baseName('Kimya (Gəncə filialı)'));
  ok('baseName: boşluq sıxılır + kiçik hərf',
    sp.baseName('  Fizika   Müəllimliyi  ') === 'fizika müəllimliyi');
  const idx = sp.buildStatIndex([{ group: 'I', specialtyName: 'Riyaziyyat müəllimliyi', planSeats: 10 }]);
  const linked = sp.statFor(idx, { group: 'I', specialtyName: 'Riyaziyyat müəllimliyi (tədris ingilis dilində)' });
  ok('statFor: tədris-dili variantı əsas ada bağlanır', linked && linked.planSeats === 10, linked);
  ok('statFor: tapılmazsa null', sp.statFor(idx, { group: 'II', specialtyName: 'Hüquq' }) === null);
})();

/* ---------------- uniCount ---------------- */
(function () {
  const c = { universityName: 'Bakı Dövlət Universiteti' };
  const s = { universityDistribution: 'Bakı Dövlət Universiteti (42); Digər (8)' };
  ok('uniCount: universitet üzrə sayı oxuyur', sp.uniCount(c, s) === 42, sp.uniCount(c, s));
  ok('uniCount: paylanma yoxdursa null', sp.uniCount(c, { universityDistribution: '' }) === null);
})();

/* ---------------- catalog (bundle) ---------------- */
(async function () {
  sp._resetCache();
  const cat = await sp.catalog();
  ok('catalog: ok', cat.ok === true);
  ok('catalog: 1888 sətir (bundle)', cat.cutoffs.length === 1888, cat.cutoffs.length);
  ok('catalog: mənbə bundle', cat.meta.source === 'bundle', cat.meta.source);
  ok('catalog: 4 qrup yükləndi', cat.meta.loaded.join(',') === 'I,II,III,IV', cat.meta.loaded);
  const byG = {}; cat.cutoffs.forEach((r) => { byG[r.group] = (byG[r.group] || 0) + 1; });
  ok('catalog: Qrup I=722', byG.I === 722, byG);
  /* dövlət-sifarişi stats (Qrup I bundle) */
  ok('catalog: stats yüklənir (Qrup I)', cat.stats.length >= 60, cat.stats.length);
  const idx = sp.buildStatIndex(cat.stats);
  const g1 = cat.cutoffs.filter((r) => r.group === 'I');
  const linked = g1.filter((c) => sp.statFor(idx, c)).length;
  ok('catalog: Qrup I cutoffs çoxu stats-a bağlanır (≥700)', linked >= 700, linked);
  ok('catalog: hər sətirdə id/ad/kod var',
    cat.cutoffs.every((r) => r.id && r.specialtyName && r.specialtyCode && r.universityName));

  /* ---------------- hədəflər (oflayn KV) ---------------- */
  const sid = 'u:test@abtr';
  const realId = cat.cutoffs[0].id;
  let r = await sp.targetToggle(sid, 'I-000000', true);
  ok('targetToggle: uydurma id rədd edilir', r.ok === false && r.err === 'unknown_specialty', r);
  r = await sp.targetToggle(sid, realId, true);
  ok('targetToggle: mövcud id əlavə olunur', r.ok && r.targets.indexOf(realId) >= 0, r);
  let got = await sp.targetsGet(sid);
  ok('targetsGet: əlavə olunan görünür', got.indexOf(realId) >= 0, got);
  r = await sp.targetToggle(sid, realId, false);
  ok('targetToggle: silinir', r.ok && r.targets.indexOf(realId) < 0, r);
  got = await sp.targetsGet(sid);
  ok('targetsGet: silindikdən sonra boş', got.indexOf(realId) < 0, got);
  ok('targetsGet: naməlum tələbə → boş siyahı', (await sp.targetsGet('u:nobody')).length === 0);

  console.log('  ' + '─'.repeat(52));
  console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi (' + pass + ')') + '\n');
  process.exit(fail ? 1 : 0);
})();
