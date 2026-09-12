/* =========================================================================
   SÜPÜRGƏ 12 — autentifikasiya, sessiya, parol bərpası, CSRF
   -------------------------------------------------------------------------
   FAZA 4 + 22: giriş ömrü, sessiyanın ləğvi, cookie bayraqları, hesabın
   ifşası, bərpa tokeninin ömrü/təkrar istifadəsi, sessiya fiksasiyası,
   CSRF və HTTP metodu ilə yan keçmə.
   ========================================================================= */
const P = require('./probe.js');
const PW = process.env.QA_PW;
const uniq = () => Date.now().toString(36) + Math.floor(Math.random() * 1e4);

(async () => {
  console.log('\n  SÜPÜRGƏ 12 — auth / sessiya / bərpa\n  ' + '─'.repeat(56));

  const A = await P.login(process.env.QA_ADMIN_EMAIL || 'admin@abituriyent.az',
    process.env.QA_ADMIN_PW || 'Abituriyent2026');
  if (!A.ok) { P.check('admin girişi', false); P.summary('SÜPÜRGƏ 12'); return; }
  const admin = P.as(A.cookie), guest = P.as('');

  const EM = 'qa.auth' + uniq() + '@abituriyent.test';

  /* --- 1. qeydiyyat: parol siyasəti --- */
  {
    const weak = await guest('/api/auth/register', { method: 'POST',
      body: { email: 'qa.weak' + uniq() + '@abituriyent.test', password: '123', name: '[QA] Weak' } });
    P.check('çox qısa parol qəbul edilmir', !(weak.body && weak.body.ok), weak.body);

    const badEmail = await guest('/api/auth/register', { method: 'POST',
      body: { email: 'bu-epoct-deyil', password: PW, name: '[QA] Bad' } });
    P.check('yararsız e-poçt qəbul edilmir', !(badEmail.body && badEmail.body.ok), badEmail.body);

    const r = await guest('/api/auth/register', { method: 'POST',
      body: { email: EM, password: PW, name: '[QA] Auth', group: 'I' } });
    P.check('qanuni qeydiyyat işləyir', r.body && r.body.ok, r.body);
    P.check('cavabda parol hash-i və duz YOXDUR',
      !/\bhash\b|\bsalt\b/.test(JSON.stringify(r.body || {})), Object.keys((r.body && r.body.user) || {}));

    const dup = await guest('/api/auth/register', { method: 'POST',
      body: { email: EM, password: PW, name: '[QA] Dup' } });
    P.check('təkrar e-poçt ilə qeydiyyat olmur', !(dup.body && dup.body.ok), dup.body);
  }

  await admin('/api/admin/verify-user', { method: 'POST', body: { email: EM } });

  /* --- 2. hesabın ifşası --- */
  {
    const yox = await P.raw('/api/auth/login', { method: 'POST',
      body: { email: 'ele-bir-hesab-yoxdur' + uniq() + '@abituriyent.test', password: 'Sinaq123456' } });
    const var_ = await P.raw('/api/auth/login', { method: 'POST',
      body: { email: EM, password: 'Sinaq123456-YANLIS' } });
    P.check('mövcud və olmayan hesabda eyni HTTP statusu',
      yox.status === var_.status, { yox: yox.status, var: var_.status });
    /* Mətnin fərqli olması da ipucudur — qeyd edirik */
    P.check('cavab mətni hesabın mövcudluğunu AÇIQ demir',
      !(var_.body && /no_such_user/.test(JSON.stringify(var_.body))),
      { yox: yox.body, var: var_.body });

    const forgot1 = await guest('/api/auth/forgot', { method: 'POST', body: { email: EM } });
    const forgot2 = await guest('/api/auth/forgot', { method: 'POST',
      body: { email: 'yoxdur' + uniq() + '@abituriyent.test' } });
    P.check('«şifrəmi unutdum» hesabın mövcudluğunu ifşa etmir',
      forgot1.status === forgot2.status
      && JSON.stringify(forgot1.body) === JSON.stringify(forgot2.body),
      { a: forgot1.body, b: forgot2.body });
  }

  /* --- 3. cookie bayraqları --- */
  {
    const r = await P.raw('/api/auth/login', { method: 'POST', body: { email: EM, password: PW } });
    const sc = (r.setCookie || []).join(' | ');
    P.check('giriş cookie-si qoyulur', !!sc, sc);
    P.check('cookie HttpOnly-dir', /HttpOnly/i.test(sc), sc);
    P.check('cookie SameSite qoruması var', /SameSite=(Lax|Strict)/i.test(sc), sc);
    P.check('cookie Path=/ ilə məhdudlaşır', /Path=\//.test(sc), sc);
    P.check('cookie-də parol və ya e-poçt yoxdur',
      !new RegExp(EM.split('@')[0], 'i').test(sc) && !/Sinaq|Qa!/.test(sc), sc);
    /* HTTPS-də Secure və __Host- gözlənilir; yerli HTTP-də olmaya bilər */
    const https = /Secure/i.test(sc);
    console.log('    (yerli HTTP: Secure=' + https + ' — istehsalatda HTTPS ilə qoyulur)');
    var stuCookie = (r.setCookie || []).map((x) => x.split(';')[0]).join('; ');
  }

  /* --- 4. sessiya fiksasiyası --- */
  {
    const r1 = await P.raw('/api/auth/login', { method: 'POST', body: { email: EM, password: PW } });
    const t1 = (r1.setCookie || []).join(';').match(/abtr_sid=([^;]+)/);
    const r2 = await P.raw('/api/auth/login', { method: 'POST', body: { email: EM, password: PW } });
    const t2 = (r2.setCookie || []).join(';').match(/abtr_sid=([^;]+)/);
    P.check('hər girişdə YENİ sessiya tokeni verilir',
      t1 && t2 && t1[1] !== t2[1], { a: t1 && t1[1].slice(0, 10), b: t2 && t2[1].slice(0, 10) });

    /* Hücumçunun təyin etdiyi token qəbul edilməməlidir */
    const fixed = await P.raw('/api/auth/me', { cookie: 'abtr_sid=hucumcunun-tokeni-123' });
    P.check('kənardan təyin edilmiş token kimlik vermir', !(fixed.body && fixed.body.user), fixed.body);
  }

  /* --- 5. parol dəyişimi bütün sessiyaları bağlayır --- */
  {
    const s1 = await P.login(EM, PW);
    const s2 = await P.login(EM, PW);
    const c1 = P.as(s1.cookie), c2 = P.as(s2.cookie);
    P.check('iki paralel sessiya işləyir',
      !!(await c1('/api/auth/me')).body.user && !!(await c2('/api/auth/me')).body.user);

    /* Səhv cari parol yoxlaması parol DƏYİŞMƏDƏN ƏVVƏL edilir: dəyişimdən
       sonra bütün sessiyalar (o cümlədən bu) bağlanır və cavab 401 olur. */
    P.check('SƏHV cari parolla dəyişmək olmur',
      (await c1('/api/auth/password', { method: 'POST', body: { current: 'yanlis', next: 'BasqaParol1' } })).status === 400);

    const NEWPW = PW + 'X';
    const ch = await c1('/api/auth/password', { method: 'POST', body: { current: PW, next: NEWPW } });
    P.check('parol dəyişir', ch.status === 200 && ch.body && ch.body.ok, ch.body);
    P.check('dəyişən cihaza YENİ sessiya verilir (paneldən çıxarılmır)',
      (ch.setCookie || []).some((x) => /abtr_sid=/.test(x)), ch.setCookie);

    const still2 = await c2('/api/auth/me');
    P.check('parol dəyişəndə DİGƏR sessiyalar da bağlanır',
      !(still2.body && still2.body.user), still2.body && still2.body.user && 'hələ aktivdir');

    P.check('köhnə parolla giriş olmur', !(await P.login(EM, PW)).ok);
    P.check('yeni parolla giriş olur', (await P.login(EM, NEWPW)).ok);
    var CURPW = NEWPW;
  }

  /* --- 6. bərpa tokeni: birdəfəlik və vaxtlı --- */
  {
    const link = await admin('/api/admin/reset-link', { method: 'POST', body: { email: EM } });
    const url = link.body && (link.body.url || link.body.link);
    P.check('admin bərpa linki yarada bilir', !!url, link.body);
    if (url) {
      const tok = String(url).split('token=')[1];
      const NEW2 = 'BerpaParol123';
      const r1 = await P.raw('/api/auth/reset', { method: 'POST', body: { token: tok, password: NEW2 } });
      P.check('bərpa tokeni ilə parol dəyişir', r1.status === 200 || (r1.body && r1.body.ok), { st: r1.status, b: r1.body });
      const r2 = await P.raw('/api/auth/reset', { method: 'POST', body: { token: tok, password: 'YeneBirParol1' } });
      P.check('eyni bərpa tokeni İKİNCİ dəfə işləmir',
        !(r2.body && r2.body.ok), { st: r2.status, b: r2.body });
      P.check('uydurma bərpa tokeni işləmir',
        !((await P.raw('/api/auth/reset', { method: 'POST', body: { token: 'uydurma', password: 'Parol12345' } })).body || {}).ok);
      CURPW = NEW2;
      P.check('bərpadan sonra yeni parolla giriş olur', (await P.login(EM, CURPW)).ok);
    }
  }

  /* --- 7. CSRF / metod ilə yan keçmə --- */
  {
    const S = await P.login(EM, CURPW);
    const c = P.as(S.cookie);
    /* Vəziyyət dəyişdirən əməliyyat GET ilə olmamalıdır */
    const getCancel = await c('/api/sub/cancel');
    P.check('abunəliyi GET ilə ləğv etmək olmur', getCancel.status === 404 || getCancel.status === 405,
      getCancel.status);
    const getLogout = await c('/api/auth/logout');
    P.check('çıxışı GET ilə etmək olmur', getLogout.status === 404 || getLogout.status === 405, getLogout.status);
    /* Sessiya hələ sağ olmalıdır */
    P.check('GET cəhdlərindən sonra sessiya sağdır', !!(await c('/api/auth/me')).body.user);

    /* Kənar Origin ilə POST — SameSite=Lax brauzerdə bloklayır; server
       tərəfdə də ən azı zərərsiz olmalıdır (500 verməməlidir). */
    const cross = await P.raw('/api/sub/cancel', { method: 'POST', body: {},
      cookie: S.cookie, headers: { Origin: 'https://kenar-sayt.example', Referer: 'https://kenar-sayt.example/' } });
    P.check('kənar Origin ilə sorğu serveri çökdürmür', cross.status < 500, cross.status);
  }

  /* --- 8. çıxış --- */
  {
    const S = await P.login(EM, CURPW);
    const c = P.as(S.cookie);
    const lo = await c('/api/auth/logout', { method: 'POST', body: {} });
    P.check('çıxış işləyir', lo.status === 200, lo.status);
    P.check('çıxışdan sonra kimlik yoxdur', !(await c('/api/auth/me')).body.user);
    const sc = (lo.setCookie || []).join(' ');
    P.check('çıxışda cookie silinir (Max-Age=0)', /Max-Age=0/.test(sc), sc);
  }

  console.log('  (auth tələbəsi: ' + EM + ')');
  P.summary('SÜPÜRGƏ 12');
})();
