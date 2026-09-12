/* =========================================================================
   Canlı deploy yoxlaması — YALNIZ OXU və təhlükəsiz sorğular
   -------------------------------------------------------------------------
   Canlı bazada heç nə silinmir, dəyişdirilmir. Yalnız:
     • ictimai endpoint-lərin cavabı,
     • düzəldilmiş zəifliklərin həqiqətən bağlı olması,
     • qonağa məlumat sızmaması.

   Qeydiyyat sınağı üçün bir «qa.» hesabı yaradılır və SONDA silinməsi
   üçün e-poçtu ekrana yazılır (audit/qa-cleanup.js onu tutur).

   İstifadə:  LIVE=https://... node audit/live-check.js
   ========================================================================= */
const BASE = process.env.LIVE || 'https://abituriyent-git-main-abituriyent.vercel.app';

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 200) : '')); }
}

let cookie = '';
async function call(path, { method = 'GET', body = null, raw = null, useCookie = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (useCookie && cookie) headers.Cookie = cookie;
  const r = await fetch(BASE + path, {
    method, headers,
    body: raw != null ? raw : (body == null ? undefined : JSON.stringify(body))
  });
  const sc = r.headers.get('set-cookie');
  if (sc && useCookie) cookie = sc.split(';')[0];
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (e) {}
  return { status: r.status, body: json, text };
}

(async () => {
  console.log('\n  CANLI YOXLAMA — ' + BASE + '\n  ' + '─'.repeat(56));

  /* --- 1. sağlamlıq --- */
  const h = await call('/api/health');
  ok('server cavab verir', h.status === 200 && h.body && h.body.ok, h.status);
  ok('istehsalat rejimindədir', h.body && h.body.env === 'production', h.body && h.body.env);
  ok('baza əlçatandır', h.body && h.body.db !== false, h.body);
  /* health artıq qonağa təfərrüat vermir — admin e-poçtu, parol vəziyyəti,
     istifadəçi sayı və baza xətası sızırdı. */
  ok('health qonağa admin təfərrüatı VERMİR',
    !(h.body && (h.body.admin || h.body.users !== undefined || h.body.dbError)), Object.keys(h.body||{}));
  ok('storage supabase-dir', h.body && h.body.storage === 'supabase', h.body && h.body.storage);

  /* --- 2. ödəniş provayderi --- */
  const pc = await call('/api/pay/config');
  ok('ödəniş provayderi «manual» DEYİL (saxta təsdiq yoxdur)',
    pc.body && pc.body.provider !== 'manual', pc.body);

  /* --- 3. bağlanmış zəifliklər --- */
  const sub = await call('/api/sub/subscribe', { method: 'POST', body: { planCode: 'student_gold' } });
  ok('ödənişsiz abunəlik yolu bağlıdır', sub.status === 401 || sub.status === 403, sub.status);

  const q = await call('/api/exam/questions', { method: 'POST', body: { spec: [] } });
  ok('silinmiş sual marşrutu 404 verir', q.status === 404, q.status);

  const bad = await call('/api/state', { method: 'POST', raw: '{ pozuq,,,' });
  ok('pozuq JSON 400 verir (500 yox)', bad.status === 400, { st: bad.status, b: bad.body });
  ok('pozuq JSON cavabında daxili detal yoxdur',
    !/at Object\.|node:internal|\\server\\|\/server\//.test(bad.text), bad.text.slice(0, 80));

  const diag = await call('/api/diag');
  ok('diaqnostika qonağa bağlıdır', diag.status === 401 || diag.status === 403, diag.status);

  const au = await call('/api/admin/users');
  ok('admin siyahısı qonağa bağlıdır', au.status === 401 || au.status === 403, au.status);

  /* --- 4. qonağa sızma --- */
  const st = await call('/api/state');
  ok('qonaq state ala bilir (ictimai dilim)', st.status === 200 && st.body && st.body.ok, st.status);
  {
    const keys = Object.keys((st.body && st.body.state) || {});
    const gizli = keys.filter((k) => /abtr_users|abtr_admin|abtr_payTx|abtr_subs|abtr_moderation|abtr_stuTeacher|abtr_results/.test(k));
    ok('qonağa şəxsi/admin açarları GETMİR', gizli.length === 0, gizli);
    ok('qonaq kimliyi yoxdur', !(st.body && st.body.user), st.body && st.body.user);
  }

  /* --- 5. qeydiyyatda rol yüksəlişi --- */
  const EM = 'qa.live' + Date.now().toString(36) + '@abituriyent.test';
  const reg = await call('/api/auth/register', { method: 'POST', useCookie: false, body: {
    email: EM, password: 'Sinaq123456', name: '[QA] Live', group: 'I', role: 'admin' } });
  ok('qeydiyyatla ADMIN yaratmaq olmur',
    reg.body && reg.body.ok && reg.body.user && reg.body.user.role === 'student',
    reg.body && reg.body.user && reg.body.user.role);
  ok('yeni hesab e-poçt təsdiqi tələb edir', reg.body && reg.body.needsVerification === true);

  /* --- 6. DİM qrupları canlıda --- */
  const lp = await call('/Landing%20Page.dc.html');
  const wantGroups = ['Qrup I (RK)', 'Qrup I (Rİ)', 'Qrup II', 'Qrup III (DT)', 'Qrup III (TC)', 'Qrup IV'];
  const missing = wantGroups.filter((g) => lp.text.indexOf(g) < 0);
  ok('qeydiyyatda altı DİM qrupu var', missing.length === 0, missing);

  /* --- 7. panellər yüklənir --- */
  for (const f of ['Student.dc.html', 'Teacher.dc.html', 'Admin.dc.html']) {
    const r = await call('/' + encodeURIComponent(f));
    ok(f + ' verilir', r.status === 200 && r.text.length > 10000, { st: r.status, len: r.text.length });
  }

  /* --- 8. təhlükəsizlik başlıqları --- */
  {
    const r = await fetch(BASE + '/');
    const hh = {};
    ['x-content-type-options', 'x-frame-options', 'referrer-policy', 'strict-transport-security']
      .forEach((k) => { hh[k] = r.headers.get(k); });
    ok('X-Content-Type-Options: nosniff', hh['x-content-type-options'] === 'nosniff', hh);
    ok('X-Frame-Options qoyulub', !!hh['x-frame-options'], hh);
    ok('HSTS aktivdir', !!hh['strict-transport-security'], hh);
  }

  console.log('  ' + '─'.repeat(56));
  console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' UĞURSUZ' : 'hamısı keçdi (' + pass + ')'));
  console.log('  TƏMİZLƏNMƏLİ QA HESABI: ' + EM + '\n');
  process.exit(fail ? 1 : 0);
})();
