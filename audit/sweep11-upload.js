/* =========================================================================
   SÜPÜRGƏ 11 — fayl yükləmə və AI axınları
   -------------------------------------------------------------------------
   Yükləmə ən çox sui-istifadə olunan nöqtədir: uzantı yalanı, MIME yalanı,
   nəhəng fayl, polyglot (həm şəkil, həm skript sayılan) məzmun.
   AI tərəfdə isə kvota və plan qapısı yoxlanılır.
   ========================================================================= */
const P = require('./probe.js');
const PW = process.env.QA_PW;

/* Real bayt imzaları */
const PNG = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
  0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
const JPG = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0, 0x10, 0x4A, 0x46, 0x49, 0x46, 0]);
const GIF = Buffer.from('GIF89a', 'ascii');
const HTML = Buffer.from('<html><script>alert(1)</script></html>', 'ascii');
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>', 'ascii');

const du = (mime, buf) => 'data:' + mime + ';base64,' + buf.toString('base64');

(async () => {
  console.log('\n  SÜPÜRGƏ 11 — yükləmə və AI\n  ' + '─'.repeat(56));

  const A = await P.login(process.env.QA_ADMIN_EMAIL || 'admin@abituriyent.az',
    process.env.QA_ADMIN_PW || 'Abituriyent2026');
  const T = await P.login('qa.teacher@abituriyent.test', PW);
  const S = await P.login('qa.student@abituriyent.test', PW);
  if (!A.ok || !T.ok || !S.ok) { P.check('girişlər', false, { A: A.ok, T: T.ok, S: S.ok }); P.summary('SÜPÜRGƏ 11'); return; }
  const admin = P.as(A.cookie), teacher = P.as(T.cookie), student = P.as(S.cookie), guest = P.as('');

  /* --- 1. icazə --- */
  P.check('qonaq fayl yükləyə bilmir',
    (await guest('/api/upload', { method: 'POST', body: { dataUrl: du('image/png', PNG) } })).status === 401);
  P.check('TƏLƏBƏ fayl yükləyə bilmir',
    (await student('/api/upload', { method: 'POST', body: { dataUrl: du('image/png', PNG) } })).status === 403);

  /* --- 2. qanuni yükləmə --- */
  {
    const r = await teacher('/api/upload', { method: 'POST', body: { dataUrl: du('image/png', PNG) } });
    P.check('müəllim PNG yükləyə bilir', r.status === 200 && r.body && r.body.ok, r.body);
    const f = r.body && r.body.files && r.body.files[0];
    P.check('cavabda URL qayıdır', f && f.ok && !!f.url, f);
    P.check('daxili yol sızmır (mütləq fayl sistemi yolu yoxdur)',
      f && !/[A-Za-z]:\\|\/home\/|\/var\//.test(String(f.url || '')), f && f.url);
  }

  /* --- 3. tip yalanı: HTML/SVG şəkil kimi --- */
  {
    const bad = [];
    const tries = [
      ['image/png', HTML, 'HTML → PNG adı ilə'],
      ['image/jpeg', HTML, 'HTML → JPEG adı ilə'],
      ['image/png', SVG, 'SVG → PNG adı ilə'],
      ['image/svg+xml', SVG, 'SVG (öz tipi ilə)'],
      ['text/html', HTML, 'açıq HTML'],
      ['application/javascript', HTML, 'JS'],
      ['application/pdf', HTML, 'PDF adı ilə HTML'],
      /* AUDIO (20-ci tapıntı): sniffOk audio üçün şərtsiz `return true`
         edirdi — `audio/mpeg` adı ilə HTML qəbul olunurdu. */
      ['audio/mpeg', HTML, 'HTML → mp3 adı ilə'],
      ['audio/wav', HTML, 'HTML → wav adı ilə'],
      ['audio/ogg', HTML, 'HTML → ogg adı ilə'],
      ['audio/mp4', HTML, 'HTML → m4a adı ilə'],
      ['audio/webm', HTML, 'HTML → weba adı ilə']
    ];
    for (const [mime, buf, ad] of tries) {
      const r = await teacher('/api/upload', { method: 'POST', body: { dataUrl: du(mime, buf) } });
      const f = r.body && r.body.files && r.body.files[0];
      if (f && f.ok) bad.push({ ad, mime, url: f.url });
    }
    P.check('yalan tipli / icra oluna bilən məzmun QƏBUL EDİLMİR', bad.length === 0, bad);

    /* DÜZGÜN imzalı audio QƏBUL OLUNMALIDIR (qanuni yükləmə sınmasın) */
    {
      const mp3 = Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00]), Buffer.alloc(64)]);
      const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.alloc(64)]);
      const good = [];
      for (const [mime, buf, ad] of [['audio/mpeg', mp3, 'mp3'], ['audio/wav', wav, 'wav']]) {
        const r = await teacher('/api/upload', { method: 'POST', body: { dataUrl: du(mime, buf) } });
        const f = r.body && r.body.files && r.body.files[0];
        if (!(f && f.ok)) good.push({ ad, err: f && f.err });
      }
      P.check('DÜZGÜN imzalı audio qəbul olunur', good.length === 0, good);
    }
  }

  /* --- 4. pozuq giriş --- */
  {
    const bad = [];
    const junk = ['', 'salam', 'data:', 'data:image/png;base64,', 'data:image/png;base64,!!!',
      'data:image/png,notbase64', 'javascript:alert(1)', 'file:///etc/passwd'];
    for (const v of junk) {
      const r = await teacher('/api/upload', { method: 'POST', body: { dataUrl: v } });
      if (r.status >= 500) bad.push({ v: v.slice(0, 26), st: r.status });
      const f = r.body && r.body.files && r.body.files[0];
      if (f && f.ok) bad.push({ v: v.slice(0, 26), problem: 'QƏBUL OLUNDU' });
    }
    P.check('pozuq data-url nə çökdürür, nə qəbul olunur', bad.length === 0, bad);
  }

  /* --- 5. ölçü həddi --- */
  {
    const big = Buffer.concat([PNG, Buffer.alloc(12 * 1024 * 1024, 0x41)]);
    const r = await teacher('/api/upload', { method: 'POST', body: { dataUrl: du('image/png', big) } });
    const f = r.body && r.body.files && r.body.files[0];
    P.check('həddindən böyük fayl rədd edilir',
      r.status === 413 || r.status === 400 || (f && !f.ok), { st: r.status, f: f && f.err });
  }

  /* --- 6. fayl sayı həddi --- */
  {
    const many = Array.from({ length: 25 }, () => du('image/png', PNG));
    const r = await teacher('/api/upload', { method: 'POST', body: { files: many } });
    P.check('20-dən çox fayl rədd edilir', r.status === 400 && r.body && r.body.err === 'too_many',
      { st: r.status, err: r.body && r.body.err });
  }

  /* --- 7. deduplikasiya --- */
  {
    const a = await teacher('/api/upload', { method: 'POST', body: { dataUrl: du('image/jpeg', JPG) } });
    const b = await teacher('/api/upload', { method: 'POST', body: { dataUrl: du('image/jpeg', JPG) } });
    const ua = a.body && a.body.files && a.body.files[0] && a.body.files[0].url;
    const ub = b.body && b.body.files && b.body.files[0] && b.body.files[0].url;
    P.check('eyni fayl iki dəfə saxlanmır (eyni URL)', !!ua && ua === ub, { a: ua, b: ub });
  }

  /* --- 8. AI: plan qapısı və kvota --- */
  {
    const st = await guest('/api/ai/status');
    P.check('AI statusu ictimaidir', st.status === 200, st.status);

    const r = await student('/api/ai/analyze', { method: 'POST', body: { kind: 'exam', result: {} } });
    /* AI açarı yoxdursa 503, varsa plan qapısı 403 — hər ikisi səliqəli
       imtinadır; ƏSAS odur ki, pulsuz tələbəyə susmaya görə AÇIQ olmasın. */
    P.check('pulsuz tələbəyə AI susmaya görə açıq deyil',
      r.status === 503 || r.status === 403 || (r.body && r.body.ok === false),
      { st: r.status, b: r.body });
    P.check('AI imtinası səliqəli JSON-dur (stack sızmır)',
      r.body && typeof r.body === 'object' && 'ok' in r.body
      && !/at Object\.|node:internal/.test(r.text || ''), (r.text || '').slice(0, 80));

    const au = await admin('/api/admin/ai-usage');
    P.check('AI istifadə statistikası yalnız adminə açıqdır', au.status === 200, au.status);
    P.check('müəllim AI statistikasını görmür',
      [401, 403].includes((await teacher('/api/admin/ai-usage')).status));
  }

  /* --- 9. AI kvotası client-dən dəyişdirilə bilməz --- */
  {
    const w = await student('/api/state', { method: 'POST',
      body: { patch: { abtr_aiUsage: JSON.stringify({ 'qa.student@abituriyent.test': { used: 0, limit: 99999 } }) } } });
    P.check('client AI kvotasına yaza bilmir',
      ((w.body && w.body.applied) || []).indexOf('abtr_aiUsage') < 0, w.body);
  }

  P.summary('SÜPÜRGƏ 11');
})();
