/* SÜPÜRGƏ 5 — kənar hallar, pozuq giriş, paralellik */
const P = require('./probe.js');
const PW = process.env.QA_PW;
const SE = 'qa.student@abituriyent.test';

(async () => {
  console.log('\n  SÜPÜRGƏ 5 — kənar hallar və dağıdıcı testlər\n  ' + '─'.repeat(56));
  const A = await P.login(process.env.QA_ADMIN_EMAIL || 'admin@abituriyent.az', process.env.QA_ADMIN_PW || 'Abituriyent2026');
  const S = await P.login(SE, PW);
  if (!A.ok || !S.ok) { P.check('girişlər', false, {}); P.summary('SÜPÜRGƏ 5'); return; }
  const admin = P.as(A.cookie), student = P.as(S.cookie);

  /* --- pozuq gövdə --- */
  const EPS = ['/api/auth/login', '/api/auth/register', '/api/state', '/api/exam/submit',
    '/api/teacher/join', '/api/sub/subscribe', '/api/admin/set-sub'];
  for (const ep of EPS) {
    const r = await student(ep, { method: 'POST', body: null });
    P.check('boş gövdə ' + ep + ' → 500 DEYİL', r.status !== 500, { st: r.status });
  }
  /* JSON olmayan gövdə */
  const http = require('http');
  const badJson = await new Promise((res) => {
    const q = http.request({ host: '127.0.0.1', port: Number(process.env.AUDIT_PORT || 5174),
      path: '/api/state', method: 'POST', headers: { 'content-type': 'application/json', cookie: S.cookie } },
      (r) => { let b = ''; r.on('data', (c) => b += c); r.on('end', () => res({ status: r.statusCode, text: b })); });
    q.write('{bu json deyil'); q.end();
  });
  P.check('pozuq JSON serveri çökdürmür', badJson.status !== 500, { st: badJson.status });

  /* --- həddindən böyük dəyər --- */
  const big = 'x'.repeat(200000);
  const rBig = await student('/api/state', { method: 'POST', body: { patch: { abtr_theme: big } } });
  P.check('200 KB-lıq dəyər serveri çökdürmür', rBig.status !== 500, { st: rBig.status });

  /* --- unicode / emoji / naməlum açar --- */
  const rUni = await student('/api/state', { method: 'POST', body: { patch: { abtr_theme: '🎓 Ünüşlü — "tırnaq" \ və \n sətir' } } });
  P.check('unicode dəyər qəbul olunur', rUni.status === 200 && (rUni.body.applied || []).includes('abtr_theme'), rUni.body);
  const _unkKey = 'naməlum_açar_' + Date.now();
  const _unkPatch = {}; _unkPatch[_unkKey] = '1';
  const rUnk = await student('/api/state', { method: 'POST', body: { patch: _unkPatch } });
  P.check('naməlum açar rədd edilir, çökmür', rUnk.status === 200 && (rUnk.body.applied || []).length === 0, rUnk.body);

  /* --- e-poçt normallaşdırma / brute force --- */
  const variants = [SE.toUpperCase(), ' ' + SE + ' ', '<' + SE + '>'];
  for (const v of variants) {
    const r = await P.raw('/api/auth/login', { method: 'POST', body: { email: v, password: PW } });
    P.check('e-poçt variantı «' + v.trim().slice(0, 28) + '» tanınır', r.status === 200 && r.body && r.body.ok, { st: r.status });
  }
  /* səhv parolla ardıcıl cəhd → bloklanmalıdır */
  let blocked = false;
  for (let i = 0; i < 12; i++) {
    const r = await P.raw('/api/auth/login', { method: 'POST', body: { email: 'qa.student2@abituriyent.test', password: 'yanlis' + i } });
    if (r.status === 429) { blocked = true; break; }
  }
  /* Audit qaçışında fuzz/yarış süpürmələri minlərlə sorğu göndərir, ona görə
     test serveri yüksək həddlə qaldırıla bilər (RL_LOGIN_MAX). O halda bu
     yoxlama mənasızdır — səhv nəticə verməkdənsə açıq şəkildə atlanır.
     Brute-force qoruması npm test-də normal həddlə yoxlanılır. */
  const RL = Number(process.env.RL_LOGIN_MAX || 8);
  if (RL > 1000) {
    console.log('  ~ brute-force yoxlaması ATLANDI (RL_LOGIN_MAX=' + RL + ' — test rejimi)');
  } else {
    P.check('ardıcıl səhv parol cəhdi bloklanır (429)', blocked);
  }

  /* --- paralel yazı: eyni tələbə 5 nəticəni eyni anda göndərir --- */
  const base = Date.now();
  const RUN = 'qa-par-' + base + '-';
  const subs = await Promise.all([0, 1, 2, 3, 4].map((i) => student('/api/exam/submit', {
    method: 'POST',
    body: { record: { pkg: '[QA] paralel', pkgId: RUN + i, stage: 'main', total: 20, answered: 20,
      correct: 10 + i, wrong: 10 - i, secs: 600, subjects: { math: { c: 10 + i, w: 10 - i, t: 20 } },
      date: new Date(base + i * 1000).toISOString() } }
  })));
  P.check('5 paralel nəticənin hamısı qəbul olunur', subs.every((r) => r.status === 200 && r.body.ok),
    subs.map((r) => r.status));
  await new Promise((r) => setTimeout(r, 1200));
  const st = (await student('/api/state')).body.state || {};
  let rows = []; try { rows = JSON.parse(st.abtr_results || '[]'); } catch (e) {}
  const par = rows.filter((r) => String(r.pkgId || '').indexOf(RUN) === 0);
  P.check('paralel göndərilən 5 nəticənin heç biri İTMİR', par.length === 5, { tapilan: par.length });

  /* --- eyni anda iki abunəlik əməliyyatı --- */
  const both = await Promise.all([
    admin('/api/admin/set-sub', { method: 'POST', body: { email: SE, planCode: 'student_gold', action: 'grant' } }),
    admin('/api/admin/set-sub', { method: 'POST', body: { email: SE, action: 'cancel' } })
  ]);
  P.check('paralel abunəlik əməliyyatları çökmür', both.every((r) => r.status !== 500), both.map((r) => r.status));

  /* --- sessiya --- */
  const meBefore = await student('/api/auth/me');
  P.check('sessiya tanınır', meBefore.status === 200 && meBefore.body.ok);
  P.check('saxta cookie ilə giriş yoxdur',
    /* /api/auth/me qonağa {ok:true, user:null} qaytarır — «ok» sorğunun
       uğurunu bildirir, girişi YOX. Kimlik user sahəsi ilə yoxlanılır. */
    !((await P.raw('/api/auth/me', { cookie: 'abtr_sid=uydurma-token-12345' })).body || {}).user);
  const lo = await student('/api/auth/logout', { method: 'POST', body: {} });
  P.check('çıxış işləyir', lo.status === 200);
  P.check('çıxışdan SONRA sessiya etibarsızdır',
    !((await student('/api/auth/me')).body || {}).user);
  /* və yazı icazəsi də getməlidir */
  {
    const w = await student('/api/state', { method: 'POST', body: { patch: { abtr_examDone: '{}' } } });
    P.check('çıxışdan sonra per-user açara yazmaq olmur',
      ((w.body && w.body.applied) || []).indexOf('abtr_examDone') < 0
      && ((w.body && w.body.rejected) || []).some((x) => x.why === 'auth_required'), w.body);
  }

  const out = P.summary('SÜPÜRGƏ 5');
  require('fs').writeFileSync(__dirname + '/sweep5-result.json', JSON.stringify(out, null, 2));
})();
