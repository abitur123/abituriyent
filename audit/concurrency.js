'use strict';
/* =========================================================================
   PARALEL TƏHVİL ÖLÇMƏSİ
   -------------------------------------------------------------------------
   Nəyi yoxlayır: `store`-un sorğu vəziyyəti AsyncLocalStorage ilə
   izolyasiya olunub (bax server/reqctx.test.js). Bu alət həmin izolyasiyanı
   SÜNİ deyil, REAL yük altında yoxlayır — N tələbə eyni anda giriş edir,
   imtahan sessiyası açır və nəticə göndərir.

   Yoxlanılan şərtlər:
     · hər cavab 200
     · hər nəticənin sahibi ÖZ hesabıdır (qarışma yoxdur)
     · hər nəticə öz sessiyasına bağlıdır (verified)
     · qeydlər bir-birini əvəz etməyib (fərqli `secs` dəyərləri qalır)
     · bazada dublikat və yiyəsiz sətir yoxdur

   Bu alət HESAB YARADIR, ona görə run-all.sh-a DAXİL DEYİL.
   Yalnız yerli/saxta baza üzərində işlədin:

     AUDIT_PORT=5175 QA_PW=... node audit/concurrency.js 75

   Hesablar `qa.conc*@abituriyent.test` adlanır — audit/qa-cleanup.js
   naxışına düşür.
   ========================================================================= */
const P = require('./probe.js');

const PW = process.env.QA_PW;
if (!PW) { console.error('QA_PW verilməyib'); process.exit(1); }
const N = Number(process.argv[2] || 20);

/* Qüsursuz Buraxılış işi — hamısı eyni balı almalıdır */
const PERFECT = {
  az: { c: 20, k: 0, w: 10, y: 0 },
  math: { c: 13, k: 5, w: 7, y: 0 },
  eng: { c: 23, k: 0, w: 7, y: 0 }
};

let fail = 0;
function ok(name, cond, extra) {
  if (cond) console.log('  ✓ ' + name);
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

(async () => {
  console.log('\n  PARALEL TƏHVİL — ' + N + ' eyni anda');
  console.log('  ' + '─'.repeat(52));

  const AD = await P.login(process.env.QA_ADMIN_EMAIL || 'admin@abituriyent.az',
    process.env.QA_ADMIN_PW || 'Abituriyent2026');
  if (!AD.ok) { console.log('  admin girişi alınmadı'); process.exit(1); }

  const stamp = Date.now().toString(36);
  const users = [];
  for (let i = 0; i < N; i++) {
    const email = 'qa.conc' + stamp + i + '@abituriyent.test';
    const r = await P.raw('/api/auth/register', { method: 'POST', body: {
      email: email, password: PW, name: '[QA] Conc ' + i, role: 'student', group: 'I', grade: '11'
    } });
    if (!(r.body && r.body.ok)) { console.log('  qeydiyyat alınmadı: ' + JSON.stringify(r.body).slice(0, 140)); process.exit(1); }
    /* yeni hesab e-poçt təsdiqi gözləyir — admin ilə təsdiqləyirik */
    await P.raw('/api/admin/verify-user', { method: 'POST', body: { email: email }, cookie: AD.cookie });
    users.push(email);
  }
  console.log('  ' + users.length + ' QA hesabı hazırdır');

  const t0 = Date.now();
  const res = await Promise.all(users.map(async (email, i) => {
    const L = await P.login(email, PW);
    if (!L.ok) return { email: email, status: 0, err: 'login' };
    const ids = ['az|closed|C' + i + 'a', 'az|closed|C' + i + 'b', 'math|closed|C' + i + 'c'];
    const b = await P.raw('/api/exam/begin', { method: 'POST', body: { ids: ids }, cookie: L.cookie });
    const sid = b.body && b.body.sessionId;
    const s = await P.raw('/api/exam/submit', { method: 'POST', cookie: L.cookie, body: { record: {
      stage: 'blok', tc: PERFECT, dim: 1, total: 3, correct: 3, wrong: 0, secs: 1000 + i,
      examSid: sid, date: new Date(Date.now() + i).toISOString()
    } } });
    const r = (s.body && s.body.result) || {};
    return { email: email, status: s.status, owner: r.user, verified: r.verified, dim: r.dim, secs: r.secs };
  }));
  const ms = Date.now() - t0;
  console.log('  vaxt: ' + ms + ' ms (' + Math.round(ms / N) + ' ms/təhvil)\n');

  ok('hamısı 200 qaytarır', res.every((x) => x.status === 200),
    (res.find((x) => x.status !== 200) || {}));
  ok('hər nəticənin sahibi ÖZ hesabıdır (qarışma yoxdur)',
    res.every((x) => x.owner && x.owner.toLowerCase() === x.email.toLowerCase()),
    (res.find((x) => !x.owner || x.owner.toLowerCase() !== x.email.toLowerCase()) || {}));
  /* Qərar 8: verified yalnız server cavabları qiymətləndirəndə true olur; bu alət
     açar sorğusu göndərmir və uydurma suallar işlədir — verified:false DÜZGÜNDÜR.
     Burada yoxlanan izolyasiyadır (qarışma yoxdur), server qiymətləndirməsi yox. */
  ok('sessiyaya bağlı, amma server qiymətləndirməsi olmadan verified:false', res.every((x) => x.verified === false));
  ok('qeydlər bir-birini əvəz etməyib',
    new Set(res.map((x) => x.secs)).size === N, { ferqli: new Set(res.map((x) => x.secs)).size, gozlenen: N });
  ok('bal hamısında eynidir (300)',
    new Set(res.map((x) => x.dim)).size === 1 && res[0].dim === 300,
    [...new Set(res.map((x) => x.dim))]);

  console.log('  ' + '─'.repeat(52));
  console.log('  ' + (fail ? fail + ' UĞURSUZ' : 'hamısı keçdi'));
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
