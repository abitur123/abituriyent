'use strict';
/* =========================================================================
   SÜPÜRGƏ 15 — təhvilin imtahan sessiyasına bağlanması
   -------------------------------------------------------------------------
   /api/exam/submit balı CLIENT-İN saydığı `tc` sayğaclarından hesablayır,
   real cavablardan yox. Yəni imtahan ÜMUMİYYƏTLƏ verilmədən mükəmməl
   nəticə göndərmək olurdu.

   Aralıq həll: təhvil real sessiyaya bağlanır. Bu süpürgə bağlamanın
   həqiqətən işlədiyini və dürüst axının pozulmadığını yoxlayır.
   ========================================================================= */
const P = require('./probe.js');

const PW = process.env.QA_PW;
if (!PW) { console.error('QA_PW verilməyib'); process.exit(1); }

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

const PERFECT = {
  az: { c: 20, k: 0, w: 10, y: 0 },
  math: { c: 13, k: 5, w: 7, y: 0 },
  eng: { c: 23, k: 0, w: 7, y: 0 }
};
const base = (extra) => Object.assign({
  stage: 'blok', tc: PERFECT, dim: 1, total: 3, correct: 3, wrong: 0, secs: 60
}, extra || {});

(async () => {
  console.log('\n  SÜPÜRGƏ 15 — təhvil ↔ imtahan sessiyası');
  console.log('  ────────────────────────────────────────────');

  const L = await P.login('qa.student@abituriyent.test', PW);
  ok('QA tələbə girişi', !!(L && L.cookie), L && L.res && L.res.body);
  if (!L || !L.cookie) { console.log('  SÜPÜRGƏ 15: ' + pass + ' keçdi, ' + (fail + 1) + ' uğursuz'); process.exit(1); }
  const C = L.cookie;
  const send = (rec) => P.raw('/api/exam/submit', { method: 'POST', body: { record: rec }, cookie: C });

  /* --- 1. Sessiyasız təhvil qəbul olunur, amma verified DEYİL --- */
  let r = await send(base());
  ok('sessiyasız təhvil qəbul olunur (dürüst nəticə itmir)', r.status === 200, { status: r.status, body: r.body });
  ok('sessiyasız təhvil «verified» İŞARƏLƏNMİR',
    !!(r.body && r.body.result) && r.body.result.verified === false, r.body && r.body.result && { verified: r.body.result.verified });

  /* --- 2. Uydurma sessiya id-si rədd olunur --- */
  r = await send(base({ examSid: 'uydurma-' + Date.now() }));
  ok('uydurma sessiya id-si 400 bad_session verir',
    r.status === 400 && r.body && r.body.err === 'bad_session', { status: r.status, body: r.body });

  /* --- 3. Real sessiya: begin → submit --- */
  const ids = ['az|closed|S1', 'az|closed|S2', 'math|closed|S3'];
  let b = await P.raw('/api/exam/begin', { method: 'POST', body: { ids: ids }, cookie: C });
  const sid = b.body && b.body.sessionId;
  ok('imtahan sessiyası açılır', !!sid, { status: b.status, body: b.body });

  r = await send(base({ examSid: sid }));
  ok('real sessiya ilə təhvil qəbul olunur', r.status === 200, { status: r.status, body: r.body });
  /* QAYDA DƏYİŞDİ (qərar 8): verified artıq yalnız server cavabları ÖZ bankı ilə
     qiymətləndirəndə true olur. Bu süpürgə açar sorğusu göndərmir və uydurma
     suallar işlədir, ona görə sessiyaya bağlı olsa da verified:false DÜZGÜNDÜR.
     verified:true yolu audit/sweep16-grading.js-də real bank sualları ilə yoxlanır. */
  ok('sessiyaya bağlı, amma server qiymətləndirməsi yoxdur → verified:false',
    !!(r.body && r.body.result) && r.body.result.verified === false, r.body && r.body.result && { verified: r.body.result.verified });

  /* --- 4. Eyni sessiya İKİNCİ dəfə işlədilə bilməz --- */
  r = await send(base({ examSid: sid }));
  ok('eyni sessiya ilə ikinci nəticə rədd olunur',
    r.status === 400 && r.body && r.body.reason === 'already_used', { status: r.status, body: r.body });

  /* --- 5. Sual sayından ÇOX sual iddia etmək olmaz --- */
  b = await P.raw('/api/exam/begin', { method: 'POST', body: { ids: ids }, cookie: C });
  const sid2 = b.body && b.body.sessionId;
  r = await send(base({ examSid: sid2, total: 60 }));
  ok('sessiyadakından çox sual iddiası rədd olunur',
    r.status === 400 && r.body && r.body.reason === 'too_many_questions', { status: r.status, body: r.body });

  /* --- 5b. İMTAHANA SƏRF OLUNAN VAXT ---
     `secs` client-dən gəlirdi və heç yerdə yoxlanılmırdı: tələbə
     3 saatlıq imtahanı `secs: 1` kimi göndərib «sürət» analitikasını və
     müəllimin gördüyü şəkli saxtalaşdıra bilirdi. Sessiya bəllidirsə
     real keçən vaxt yuxarı sərhəddir. */
  b = await P.raw('/api/exam/begin', { method: 'POST', body: { ids: ids }, cookie: C });
  const sidT = b.body && b.body.sessionId;
  await new Promise((r) => setTimeout(r, 2200));
  r = await send(base({ examSid: sidT, secs: 10800 }));
  const recT = (r.body && r.body.result) || {};
  console.log('     → iddia 10800 s, yazılan ' + recT.secs + ' s');
  ok('uydurma imtahan müddəti real keçən vaxta qədər kəsilir',
    typeof recT.secs === 'number' && recT.secs < 60, { secs: recT.secs });
  ok('vaxt sıfıra endirilmir (real müddət saxlanılır)',
    recT.secs >= 1, { secs: recT.secs });

  /* --- 6. BAŞQASININ sessiyası işlədilə bilməz --- */
  const L2 = await P.login('qa.student2@abituriyent.test', PW);
  ok('ikinci QA tələbə girişi', !!(L2 && L2.cookie));
  if (L2 && L2.cookie) {
    const b2 = await P.raw('/api/exam/begin', { method: 'POST', body: { ids: ids }, cookie: L2.cookie });
    const foreign = b2.body && b2.body.sessionId;
    r = await send(base({ examSid: foreign }));
    ok('başqa tələbənin sessiyası ilə təhvil rədd olunur',
      r.status === 400 && r.body && r.body.err === 'bad_session', { status: r.status, body: r.body });
  }

  console.log('  ────────────────────────────────────────────');
  console.log('  SÜPÜRGƏ 15: ' + pass + ' keçdi, ' + fail + ' uğursuz');
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
