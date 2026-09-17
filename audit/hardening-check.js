'use strict';

/* .env.local-ı özümüz yükləyirik: əks halda skript «SUPABASE_URL lazımdır»
   deyib dayanır və adam onu «qoşulma pozulub» kimi oxuyur. Yalnız təyin
   olunmamış dəyişənlər doldurulur — mühitdən gələn üstündür. */
(function () {
  const fsx = require('fs');
  const pathx = require('path');
  for (const f of ['.env.local', '.env']) {
    let raw = null;
    try { raw = fsx.readFileSync(pathx.join(__dirname, '..', f), 'utf8'); } catch (e) { continue; }
    for (const line of raw.split(/\r?\n/)) {
      const i = line.indexOf('=');
      if (i <= 0 || line.trim().startsWith('#')) continue;
      const k = line.slice(0, i).trim();
      if (process.env[k] === undefined) process.env[k] = line.slice(i + 1).trim();
    }
  }
})();

/* =========================================================================
   supabase/hardening.sql tətbiq olunubmu — YALNIZ OXU
   -------------------------------------------------------------------------
   Skripti Supabase SQL Editor-da işə saldıqdan sonra:

     node audit/hardening-check.js

   Nəyi yoxlaya BİLİR:
     · abtr_orphans görünüşü yaranıbmı (REST ilə görünür)
     · yetim sətirlərin sayı nov üzrə
     · skriptin şərtləri hələ də ödənirmi (təkrarlanan kod, dublikat
       komissiya, tanınmayan rol/növ yoxdur)

   Nəyi yoxlaya BİLMİR:
     · unikal indekslərin və CHECK məhdudiyyətlərinin həqiqətən qurulduğunu.
       Bunlar pg_catalog-dadır və REST API ilə görünmür. Onu SQL Editor-un
       çıxışındakı NOTICE sətirləri göstərir: «OK: …» qurulub, «ATLANDI: …»
       qurulmayıb.
   ========================================================================= */

const K = process.env.SUPABASE_SERVICE_ROLE_KEY;
const U = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
if (!K || !U) { console.error('SUPABASE_URL və SUPABASE_SERVICE_ROLE_KEY lazımdır (.env.local)'); process.exit(1); }
const H = { apikey: K, Authorization: 'Bearer ' + K, 'Accept-Profile': 'abtr' };

async function get(q) {
  const r = await fetch(U + '/rest/v1' + q, { headers: H });
  const text = await r.text();
  if (!r.ok) { const e = new Error(r.status + ' ' + text.slice(0, 160)); e.status = r.status; throw e; }
  return JSON.parse(text);
}

let fail = 0;
function ok(name, cond, extra) {
  if (cond) console.log('  ✓ ' + name);
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

(async () => {
  console.log('\n  hardening.sql YOXLAMASI (yalnız oxu)');
  console.log('  ' + '─'.repeat(52));

  /* 1. görünüş */
  let orphans = null;
  try { orphans = await get('/abtr_orphans?select=nov,id&limit=5000'); }
  catch (e) { orphans = null; ok('abtr_orphans görünüşü mövcuddur', false, e.message); }
  if (orphans) {
    ok('abtr_orphans görünüşü mövcuddur', true);
    const by = {};
    orphans.forEach((o) => { by[o.nov] = (by[o.nov] || 0) + 1; });
    console.log('    yetim sətirlər: ' + (orphans.length ? JSON.stringify(by) : 'yoxdur'));
  }

  /* 2. şərtlər hələ də ödənir */
  const acc = await get('/abtr_accounts?select=role,teacher_code&limit=5000');
  const codes = {};
  acc.forEach((a) => { const c = String(a.teacher_code || ''); if (c) codes[c] = (codes[c] || 0) + 1; });
  ok('təkrarlanan müəllim kodu yoxdur', Object.values(codes).every((n) => n === 1));
  ok('tanınmayan rol yoxdur', acc.every((a) => ['student', 'teacher', 'admin'].indexOf(a.role) >= 0));

  const led = await get('/abtr_ledger?select=kind,payload&limit=5000');
  const pay = {};
  led.filter((l) => l.kind === 'comm').forEach((l) => {
    let p = l.payload;
    try { p = typeof p === 'string' ? JSON.parse(p) : p; } catch (e) { p = {}; }
    const id = String((p && p.paymentId) || '');
    if (id) pay[id] = (pay[id] || 0) + 1;
  });
  ok('dublikat komissiya yoxdur', Object.values(pay).every((n) => n === 1));
  ok('tanınmayan maliyyə növü yoxdur', led.every((l) => ['pay', 'comm', 'audit', 'payout'].indexOf(l.kind) >= 0));

  console.log('  ' + '─'.repeat(52));
  console.log('  ' + (fail ? fail + ' UĞURSUZ' : 'hamısı keçdi'));
  console.log('  Qeyd: indeks və CHECK-lərin qurulduğunu SQL Editor-un NOTICE çıxışı göstərir.');
  if (fail) process.exit(1);
})().catch((e) => { console.error(e.message); process.exit(1); });
