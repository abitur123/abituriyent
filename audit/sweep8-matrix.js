/* =========================================================================
   SÜPÜRGƏ 8 — tam icazə matrisi
   -------------------------------------------------------------------------
   HƏR endpoint × HƏR rol (qonaq / tələbə / müəllim / admin) yoxlanılır və
   nəticə gözlənilən icazə ilə tutuşdurulur. Məqsəd: yeni endpoint əlavə
   olunanda susmaya görə hamıya açıq qalması dərhal görünsün.

   Gözləntilər:
     'open'   — hamıya açıqdır (qonaq daxil)
     'auth'   — giriş tələb edir, rol fərqi yoxdur
     'student'— yalnız tələbə
     'teacher'— yalnız müəllim (admin də yox — onun müəllim kodu yoxdur)
     'staff'  — müəllim və admin
     'admin'  — yalnız admin
   ========================================================================= */
const P = require('./probe.js');
const PW = process.env.QA_PW;

/* [yol, metod, gözlənilən səviyyə, gövdə] */
const EPS = [
  ['/api/health', 'GET', 'open'],
  ['/api/diag', 'GET', 'admin'],   /* diaqnostika yalnız admin */
  ['/api/sub/plans', 'GET', 'open'],
  ['/api/pay/config', 'GET', 'open'],
  ['/api/ai/status', 'GET', 'open'],
  ['/api/auth/me', 'GET', 'open'],
  ['/api/state', 'GET', 'open'],

  ['/api/auth/password', 'POST', 'auth', { current: 'x', next: 'yyyyyyyy' }],
  ['/api/exam/submit', 'POST', 'auth', { record: { stage: 'blok', date: new Date().toISOString() } }],
  ['/api/exam/begin', 'POST', 'auth', { ids: [] }],
  ['/api/exam/key', 'POST', 'auth', { sessionId: 'x', ids: [] }],
  ['/api/sub/cancel', 'POST', 'auth', {}],
  ['/api/sub/resume', 'POST', 'auth', {}],
  ['/api/sub/downgrade', 'POST', 'auth', { planCode: 'student_silver' }],
  ['/api/sub/access', 'POST', 'auth', { pkgId: 'x' }],
  ['/api/sub/feature?feature=exam_access', 'GET', 'open'],   /* qonağa {allowed:false} — sızma yoxdur */
  ['/api/pay/start', 'POST', 'auth', { kind: 'subscription', planCode: 'student_gold' }],
  ['/api/pay/status', 'GET', 'auth'],
  ['/api/ai/analyze', 'POST', 'auth', { kind: 'exam', result: {} }],
  ['/api/ai/complete', 'POST', 'auth', { prompt: 'x' }],
  ['/api/teacher/join', 'POST', 'student', { code: 'ZZZ-0000' }],   /* sinfə yalnız tələbə qoşulur */

  ['/api/teacher/code', 'POST', 'teacher', {}],   /* adminin müəllim kodu yoxdur */
  ['/api/teacher/join-decide', 'POST', 'teacher', { email: 'yox@x.az', approve: false }],
  ['/api/earn/summary', 'GET', 'staff'],
  ['/api/earn/payout', 'POST', 'teacher', { amount: 1 }],   /* öz qazancını çıxarır */

  ['/api/admin/users', 'GET', 'admin'],
  ['/api/admin/stats', 'GET', 'admin'],
  ['/api/admin/pending', 'GET', 'admin'],
  ['/api/admin/ai-usage', 'GET', 'admin'],
  ['/api/admin/verify-user', 'POST', 'admin', { email: 'yox@x.az' }],
  ['/api/admin/set-sub', 'POST', 'admin', { email: 'yox@x.az', planCode: 'student_gold' }],
  ['/api/admin/reset-link', 'POST', 'admin', { email: 'yox@x.az' }],
  ['/api/admin/ai-credit', 'POST', 'admin', { email: 'yox@x.az', credit: 1 }],
  ['/api/sub/refund', 'POST', 'admin', { paymentId: 'yox' }],
  ['/api/earn/payout/set', 'POST', 'admin', { id: 'yox', status: 'paid' }],
  ['/api/pay/orders', 'GET', 'auth']   /* icazə var, amma dilim istifadəçiyə görədir — aşağıda ayrıca yoxlanılır */
];

/* Rol icazəlidirsə 401/403 GƏLMƏMƏLİDİR (400/404/503 normaldır — məntiq səviyyəsi).
   İcazəsizdirsə 401 və ya 403 GƏLMƏLİDİR. */
const allowed = (level, role) => {
  if (level === 'open') return true;
  if (role === 'guest') return false;
  if (level === 'auth') return true;
  if (level === 'student') return role === 'student';
  if (level === 'teacher') return role === 'teacher';   /* admin də daxil DEYİL */
  if (level === 'staff') return role === 'teacher' || role === 'admin';
  if (level === 'admin') return role === 'admin';
  return false;
};

(async () => {
  console.log('\n  SÜPÜRGƏ 8 — icazə matrisi\n  ' + '─'.repeat(56));

  const A = await P.login(process.env.QA_ADMIN_EMAIL || 'admin@abituriyent.az',
    process.env.QA_ADMIN_PW || 'Abituriyent2026');
  const T = await P.login('qa.teacher@abituriyent.test', PW);
  const S = await P.login('qa.student@abituriyent.test', PW);
  if (!A.ok || !T.ok || !S.ok) {
    P.check('girişlər', false, { A: A.ok, T: T.ok, S: S.ok });
    P.summary('SÜPÜRGƏ 8'); return;
  }
  const CALL = {
    guest: P.as(''), student: P.as(S.cookie), teacher: P.as(T.cookie), admin: P.as(A.cookie)
  };

  const leaks = [];        /* icazəsiz olduğu halda keçdi */
  const blocks = [];       /* icazəli olduğu halda bloklandı */

  for (const [path, method, level, body] of EPS) {
    for (const role of ['guest', 'student', 'teacher', 'admin']) {
      const r = await CALL[role](path, { method, body: method === 'POST' ? (body || {}) : null });
      const denied = r.status === 401 || r.status === 403;
      const may = allowed(level, role);
      if (!may && !denied) leaks.push({ path, role, level, st: r.status });
      if (may && denied) blocks.push({ path, role, level, st: r.status });
    }
  }

  P.check('icazəsiz rol heç bir endpoint-ə keçmir', leaks.length === 0, leaks.slice(0, 8));
  P.check('icazəli rol heç bir endpoint-dən bloklanmır', blocks.length === 0, blocks.slice(0, 8));

  /* --- naməlum endpoint susmaya görə AÇIQ qalmamalıdır --- */
  {
    const r = await CALL.guest('/api/yenilik-test', { method: 'POST', body: {} });
    P.check('naməlum API yolu 404 verir (susmaya görə açıq deyil)', r.status === 404, r.status);
  }

  /* --- admin endpoint-ləri müəllimə TAM bağlıdır --- */
  {
    const adminOnly = EPS.filter((e) => e[2] === 'admin');
    const bad = [];
    for (const [path, method, , body] of adminOnly) {
      const r = await CALL.teacher(path, { method, body: method === 'POST' ? (body || {}) : null });
      if (r.status !== 401 && r.status !== 403) bad.push({ path, st: r.status });
    }
    P.check('müəllim HEÇ BİR admin endpoint-inə keçmir', bad.length === 0, bad);
  }

  /* --- icazə VAR, amma məlumat dilimi düzgündürmü --- */
  {
    await CALL.student('/api/pay/start', { method: 'POST',
      body: { kind: 'subscription', planCode: 'student_gold' } });
    const so = ((await CALL.student('/api/pay/orders')).body || {}).orders || [];
    const ao = ((await CALL.admin('/api/pay/orders')).body || {}).orders || [];
    const yad = so.filter((o) => String(o.user || '').toLowerCase() !== 'qa.student@abituriyent.test');
    P.check('tələbə YALNIZ öz ödəniş sifarişlərini görür', yad.length === 0, yad.slice(0, 3));
    P.check('admin hamısını görür (dilim yalnız aşağı rollara tətbiq olunur)',
      ao.length >= so.length, { admin: ao.length, telebe: so.length });
  }

  console.log('  (' + EPS.length + ' endpoint × 4 rol = ' + (EPS.length * 4) + ' yoxlama)');
  P.summary('SÜPÜRGƏ 8');
})();
