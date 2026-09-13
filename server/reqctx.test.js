'use strict';
/* =========================================================================
   SORĞULAR ARASI VƏZİYYƏT İZOLYASİYASI
   -------------------------------------------------------------------------
   store-un sorğu vəziyyəti (snapshot, gözləyən yazılar, keşlər) MODUL
   səviyyəsində idi, yəni bir proses daxilində bütün sorğular arasında
   PAYLAŞILIRDI. Təhlükəli ardıcıllıq:

     1. A sorğusu: hydrate() → snapshot A-nındır
     2. A: `await ai.complete(...)` — 90 saniyəyə qədər gözləyir
     3. B sorğusu gəlir: hydrate() → `changed` TƏMİZLƏNİR, snapshot B-nin
     4. A oyanır → artıq B-nin snapshot-unu oxuyur və dəyişir
     5. A: settle() → B-nin hələ yığılmaqda olan yazılarını boşaldır
     6. B bitir → `changed` boşdur → B-NİN YAZILARI İTİR

   Uzun `await` pəncərəsi olan endpoint-lər: /api/ai/complete,
   /api/ai/analyze, qeydiyyat/şifrə bərpası (e-poçt), /api/pay/start.

   İndi hər sorğu AsyncLocalStorage konteksti ilə işləyir.
   ========================================================================= */

const store = require('./store');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

console.log('\nSorğu konteksti izolyasiyası');
console.log('──────────────────────────────────────────────────');

ok('runInContext ixrac olunub', typeof store.runInContext === 'function');

(async function run() {
  /* --- 1. UZUN sorğu paralel sorğunun yazılarını GÖRMÜR --- */
  const seen = {};

  /* A: yazır → uzun gözləyir → yenə yazır → öz sayını oxuyur */
  const A = store.runInContext(async () => {
    store.markChanged('userA', 'k1', 'a1');
    await wait(60);                       /* B məhz bu pəncərədə işləyir */
    store.markChanged('userA', 'k2', 'a2');
    seen.a = store.pendingChangeCount();
    return seen.a;
  });

  /* B: A gözləyərkən başlayır və öz kontekstində yazır */
  const B = (async () => {
    await wait(20);
    return store.runInContext(async () => {
      store.markChanged('userB', 'k1', 'b1');
      await wait(60);
      seen.b = store.pendingChangeCount();
      return seen.b;
    });
  })();

  const [a, b] = await Promise.all([A, B]);

  ok('A yalnız ÖZ 2 dəyişikliyini görür', a === 2, { a: a });
  ok('B yalnız ÖZ 1 dəyişikliyini görür', b === 1, { b: b });
  ok('A və B bir-birinin yazılarını qarışdırmır', a === 2 && b === 1, seen);

  /* --- 2. Kontekst bitəndən sonra sızma qalmır --- */
  const after = store.pendingChangeCount();
  ok('sorğulardan sonra qlobal kontekst təmizdir', after === 0, { after: after });

  /* --- 3. Kontekstsiz çağırış (skript/test/boot) hələ də işləyir --- */
  store.markChanged('global', 'boot', 'x');
  ok('kontekstsiz çağırış xəta vermir (geriyə uyğunluq)', store.pendingChangeCount() === 1);

  /* --- 4. Çoxlu paralel sorğu: hər biri öz sayını saxlayır --- */
  const N = 12;
  const counts = await Promise.all(
    Array.from({ length: N }, (_, i) => store.runInContext(async () => {
      for (let j = 0; j <= i; j++) store.markChanged('u' + i, 'k' + j, String(j));
      await wait(5 + (i % 4) * 10);
      return store.pendingChangeCount();
    }))
  );
  const wrong = counts.filter((c, i) => c !== i + 1);
  ok(N + ' paralel sorğunun hamısı öz sayını saxlayır', wrong.length === 0, { counts: counts });

  console.log('──────────────────────────────────────────────────');
  console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
