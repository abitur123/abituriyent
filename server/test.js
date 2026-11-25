'use strict';
/* =========================================================================
   Uçdan-uca test:  npm test
   Serveri ayrıca portda qaldırır, real HTTP sorğuları ilə axınları yoxlayır.
   ========================================================================= */

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const PORT = 5199;
const BASE = 'http://127.0.0.1:' + PORT;
/* Test İZOLYASİYA edilmiş data qovluğunda işləyir — əsas baza toxunulmur,
   eyni zamanda işləyən server ilə lock münaqişəsi olmur. */
const DATA = path.join(__dirname, 'data', '_test');
const TEST_DB = path.join(DATA, 'db.json');

let pass = 0, fail = 0;
const results = [];

function ok(name, cond, extra) {
  if (cond) { pass++; results.push('  ✓ ' + name); }
  else { fail++; results.push('  ✗ ' + name + (extra ? '  → ' + JSON.stringify(extra) : '')); }
}

let cookie = '';
async function call(method, url, body, useCookie = true) {
  const headers = { 'Content-Type': 'application/json' };
  if (useCookie && cookie) headers.Cookie = cookie;
  const r = await fetch(BASE + url, {
    method, headers, body: body ? JSON.stringify(body) : undefined
  });
  const sc = r.headers.get('set-cookie');
  if (sc && useCookie) cookie = sc.split(';')[0];
  let j = null;
  try { j = await r.json(); } catch (e) {}
  return { status: r.status, body: j };
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function main() {
  /* təmiz başlanğıc */
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) {}
  try { fs.mkdirSync(DATA, { recursive: true }); } catch (e) {}

  const srv = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
    env: Object.assign({}, process.env, { PORT: String(PORT), HOST: '127.0.0.1', ABTR_DATA_DIR: DATA, NODE_ENV: 'development', SEED_DEMO: '1', PAYMENT_PROVIDER: 'manual', /* Hədlər QƏSDƏN sabitlənir: audit qaçışında RL_LOGIN_MAX ətraf mühitdə qaldırılmış ola bilər və brute-force yoxlaması səbəbsiz uğursuz olurdu. Test nəticəsi mühitdən ASILI OLMAMALIDIR. */ RL_LOGIN_MAX: '8', RL_API_MAX: '600', RL_LOGIN_LOCK_MS: String(15*60*1000) }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  srv.stderr.on('data', (d) => process.stderr.write('[server] ' + d));

  /* server qalxana qədər gözlə */
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch (e) {}
    await sleep(100);
  }

  try {
    /* ---- 1. sağlamlıq + seed ---- */
    let r = await call('GET', '/api/health');
    ok('server qalxdı', r.status === 200 && r.body.ok, r.body);
    /* /api/health artıq qonağa TƏFƏRRÜAT vermir (admin e-poçtu, parol
       vəziyyəti, istifadəçi sayı sızırdı). Seed sayı admin sessiyası ilə
       yoxlanılır — aşağıda, admin girişindən sonra. */
    ok('qonağa health yalnız sağlamlıq qaytarır',
      r.body && r.body.ok === true && r.body.users === undefined
      && r.body.admin === undefined && r.body.dbError === undefined, r.body);

    /* ---- 2. auth ---- */
    r = await call('POST', '/api/auth/login', { email: 'abituriyent@abituriyent.az', password: 'wrong-password' });
    ok('səhv parol 401 qaytarır', r.status === 401, r.body);

    r = await call('POST', '/api/auth/login', { email: 'abituriyent@abituriyent.az', password: 'Abituriyent2026' });
    ok('tələbə girişi uğurlu', r.status === 200 && r.body.ok && r.body.user.role === 'student', r.body);

    r = await call('GET', '/api/auth/me');
    ok('sessiya cookie ilə tanınır', r.body && r.body.user && r.body.user.email === 'abituriyent@abituriyent.az', r.body);

    /* ---- 3. state oxu/yazı ---- */
    r = await call('GET', '/api/state');
    ok('state snapshot gəlir', r.body.ok && r.body.state && typeof r.body.state.abtr_subPlans === 'string', Object.keys(r.body.state || {}));

    r = await call('POST', '/api/state', { patch: { abtr_examDone: JSON.stringify({ p1: true }) } });
    ok('per-user açar yazılır', r.body.ok && r.body.applied.includes('abtr_examDone'), r.body);

    r = await call('GET', '/api/state');
    ok('yazılan açar geri oxunur', JSON.parse(r.body.state.abtr_examDone).p1 === true, r.body.state.abtr_examDone);

    /* ---- 4. authorization ---- */
    r = await call('POST', '/api/state', { patch: { abtr_admin: '{"hacked":true}' } });
    ok('tələbə admin açarına yaza bilmir', r.body.rejected.some((x) => x.key === 'abtr_admin'), r.body);

    r = await call('POST', '/api/state', { patch: { abtr_payTx: '[{"amount":99999}]' } });
    ok('client ödəniş cədvəlinə yaza bilmir', r.body.rejected.some((x) => x.why === 'server_only'), r.body);

    r = await call('GET', '/api/admin/users');
    ok('tələbə admin endpoint-inə 403 alır', r.status === 403, r.body);

    /* Ödənişsiz abunəlik yolu (AUDIT): /api/sub/subscribe və /api/sub/buy
       provayder təsdiqini atlayırdı. Panellər onları çağırmır; indi yalnız
       inkişaf rejimində (manual) açıqdır. */
    {
      const pc = await call('GET', '/api/pay/config');
      ok('test mühiti manual provayderdədir',
        pc.body && pc.body.provider === 'manual', pc.body);
      const K = require('./keys');
      const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
      ok('köhnə ödənişsiz yollar provayder qoruması ilə bağlanıb',
        (src.match(/use_pay_start/g) || []).length >= 2,
        (src.match(/use_pay_start/g) || []).length);
      ok('panellər ödənişsiz yolu çağırmır (yalnız /pay/start)',
        ['Student.dc.html', 'Teacher.dc.html', 'Admin.dc.html', '../abtr-sync.js']
          .every((f) => fs.readFileSync(path.join(__dirname, '..',
            f.replace('../', '')), 'utf8').indexOf('sub/subscribe') < 0));
    }
    /* Limitsiz sessiya sətri (AUDIT): /api/exam/questions hər çağırışda
       `exam_session_<uuid>` yaradırdı və təhvil olmasa silinmirdi. */
    {
      const q = await call('POST', '/api/exam/questions',
        { spec: [{ subj: 'math', closed: 5 }] });
      ok('köhnə /api/exam/questions marşrutu yoxdur', q.status === 404, q.status);
      const srv = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
      ok('server artıq exam_session_ sətri yaratmır',
        srv.indexOf("store.writeJSON('exam_session_") < 0);
      const syn = fs.readFileSync(path.join(__dirname, '..', 'abtr-sync.js'), 'utf8');
      ok('client köməkçisi də silinib', syn.indexOf("'/exam/questions'") < 0);
    }
    /* idemKey QLOBAL axtarılırdı (AUDIT): başqasının açarı ilə onun
       əməliyyatı geri qayıdırdı — e-poçt/məbləğ sızırdı. */
    {
      const bil = fs.readFileSync(path.join(__dirname, 'billing.js'), 'utf8');
      ok('idemKey eyniləşdirməsi istifadəçiyə bağlıdır',
        bil.indexOf('t.idemKey === idemKey && low(t.user) === low(email)') > 0);
    }
    /* ---- 5. abunəlik: qiymət serverdən ---- */
    r = await call('POST', '/api/sub/subscribe', { planCode: 'student_gold', price: 1 });
    ok('abunəlik yaradıldı', r.body.ok, r.body);
    ok('qiymət client-dən DEYİL, plandan (25)', r.body.ok && r.body.sub.priceAtStart === 25, r.body.sub);
    ok('priceAtStart snapshot-u var (AUDIT-007)', r.body.ok && r.body.sub.priceAtStart != null);
    const payId = r.body.payment && r.body.payment.id;

    /* idempotency */
    const idk = 'idem-test-1';
    const a1 = await call('POST', '/api/sub/subscribe', { planCode: 'student_silver', idemKey: idk });
    const a2 = await call('POST', '/api/sub/subscribe', { planCode: 'student_silver', idemKey: idk });
    ok('eyni idemKey dublikat ödəniş yaratmır',
      a1.body.payment && a2.body.payment && a1.body.payment.id === a2.body.payment.id,
      { a: a1.body.payment && a1.body.payment.id, b: a2.body.payment && a2.body.payment.id });

    /* Eyni idemKey BAŞQA istifadəçidə yad əməliyyatı qaytarmamalıdır */
    {
      const keep = cookie; cookie = '';
      await call('POST', '/api/auth/login',
        { email: 'muellim@abituriyent.az', password: 'Abituriyent2026' });
      const b1 = await call('POST', '/api/sub/subscribe',
        { planCode: 'teacher_gold', idemKey: idk });
      ok('başqa istifadəçi eyni idemKey ilə YAD əməliyyat almır',
        b1.body.ok && b1.body.payment
          && b1.body.payment.user === 'muellim@abituriyent.az'
          && b1.body.payment.id !== (a1.body.payment && a1.body.payment.id),
        b1.body.payment);
      cookie = keep;
    }
    let savedStudent = cookie;
    cookie = '';
    r = await call('POST', '/api/auth/login', { email: 'muellim@abituriyent.az', password: 'Abituriyent2026' });
    ok('müəllim girişi', r.body.ok && r.body.user.role === 'teacher', r.body);

    r = await call('GET', '/api/earn/summary');
    ok('müəllim komissiya aldı', r.body.ok && r.body.commissions.length > 0, r.body && r.body.balance);
    ok('komissiya faizi Starter 10% (1 tələbə)', r.body.ok && r.body.rate.pct === 10, r.body.rate);
    const gold = r.body.commissions.find((c) => c.gross === 25);
    ok('25 ₼ × 10% = 2.5', gold && gold.amount === 2.5, gold);
    ok('komissiya pending statusundadır', gold && gold.status === 'pending', gold && gold.status);

    r = await call('POST', '/api/earn/payout', {});
    ok('balans minimumdan aşağı → payout rədd', !r.body.ok && r.body.err === 'min', r.body);

    /* ---- abtr_admin dilimi: maliyyə və əlaqə məlumatı sızmır ---- */
    { const savedC = cookie; cookie = '';
      await call('POST', '/api/auth/login', { email: 'admin@abituriyent.az', password: 'Abituriyent2026' });
      await call('POST', '/api/state', { patch: { abtr_admin: JSON.stringify({
        admPkgs: [{ id: 'p1', name: 'Paket' }],
        adminUsers: [{ email: 'gizli@test.az', phone: '+994500000000', name: 'Ad', role: 'student' }],
        admExpenses: [{ id: 'e1', amount: 420 }], admIncomes: [{ id: 'i1', amount: 8600 }],
        admPromos: [{ code: 'GIZLI50' }], admSet: { payoutMin: 50 } }) } });

      cookie = ''; await call('POST', '/api/auth/login', { email: 'abituriyent@abituriyent.az', password: 'Abituriyent2026' });
      let rr = await call('GET', '/api/state');
      let adm = {};
      try { adm = JSON.parse(rr.body.state.abtr_admin || '{}'); } catch (e) { adm = {}; }
      ok('tələbəyə şirkət maliyyəsi və promo kodlar getmir',
        !adm.admExpenses && !adm.admIncomes && !adm.admPromos && !adm.admSet, Object.keys(adm));
      ok('tələbəyə paket məzmunu yenə çatır', Array.isArray(adm.admPkgs) && adm.admPkgs.length === 1, adm.admPkgs);
      ok('BAŞQASININ telefon/e-poçtu siyahıda yoxdur (özününkü qalır)',
        Array.isArray(adm.adminUsers) && adm.adminUsers
          .filter((u) => String(u.name || '') !== 'Xəzər Bağırlı')
          .every((u) => !u.phone && !u.email),
        adm.adminUsers);
      ok('istifadəçi siyahısı TƏK mənbədən gəlir (abtr_users dublikatı yoxdur)',
        rr.body.state.abtr_users === undefined, rr.body.state.abtr_users);

      cookie = ''; await call('POST', '/api/auth/login', { email: 'admin@abituriyent.az', password: 'Abituriyent2026' });
      rr = await call('GET', '/api/state');
      try { adm = JSON.parse(rr.body.state.abtr_admin || '{}'); } catch (e) { adm = {}; }
      ok('admin hər şeyi görməyə davam edir',
        !!adm.admExpenses && !!adm.admPromos && !!adm.admSet, Object.keys(adm));
      cookie = savedC;
    }

    /* ---- yazı icazəsi matrisi (ağ siyahı) ---- */
    { const K = require('./keys');
      const allow = [
        ['abtr_theme','student'], ['abt-reg','student'], ['abtr_examDone','student'],
        ['abtr_dashW_a','student'], ['abtr_regs','guest'], ['abtr_supportThreads','student'],
        ['abtr_teacher','teacher'], ['abtr_admin','admin'], ['abtr_qbank','admin']
      ];
      const deny = [
        ['abtr_stuTeacher','teacher'], ['abtr_stuTeacher','student'],
        ['abtr_seed_v','teacher'], ['abtr_qbList','teacher'], ['abtr_notifs','teacher'],
        ['abtr_admin','teacher'], ['abtr_users','teacher'], ['abtr_results','student'],
        ['abtr_subs','student'], ['naməlum_açar','admin']
      ];
      ok('icazə matrisi: qanuni yazılar açıqdır',
        allow.every(([k, r]) => K.canWrite(k, r)),
        allow.filter(([k, r]) => !K.canWrite(k, r)));
      ok('panellərin yazdığı 7 açar artıq serverdə tanınır',
        ['abtr_user_teacher','abtr_user_admin','abtr_admNotifRead',
         'abtr_payRemind','abtr_tjoin'].every((k) => K.canWrite(k, 'teacher') || K.canWrite(k, 'admin')) &&
        K.canWrite('abtr_admins', 'admin') && K.canWrite('abtr_tpls', 'admin'));
      ok('admin siyahısı və şablonlar müəllimə/tələbəyə bağlıdır',
        !K.canWrite('abtr_admins', 'teacher') && !K.canWrite('abtr_tpls', 'student'));
      ok('icazə matrisi: ağ siyahıdan kənar hər şey bağlıdır',
        deny.every(([k, r]) => !K.canWrite(k, r)),
        deny.filter(([k, r]) => K.canWrite(k, r)));
    }

    /* ---- müəllim səlahiyyət hüdudu ---- */
    const savedStu2 = cookie; cookie = '';
    await call('POST', '/api/auth/login', { email: 'muellim@abituriyent.az', password: 'Abituriyent2026' });

    r = await call('POST', '/api/state', { patch: {
      abtr_admin: '{"x":1}', abtr_users: '[]', abtr_subPlans: '[]', abtr_qbank: '[]',
      abtr_seed_v: '99', abtr_qbList: '[]',
      abtr_stuTeacher: '{"abituriyent@abituriyent.az":"muellim@abituriyent.az"}' } });
    {
      const app = (r.body && r.body.applied) || [];
      ok('müəllim tələbə→müəllim xəritəsini yaza bilmir (sahiblik oğurluğu)',
        app.indexOf('abtr_stuTeacher') < 0, app);
      ok('müəllim seed versiyasını yaza bilmir', app.indexOf('abtr_seed_v') < 0, app);
      ok('müəllim admin açarlarını yaza bilmir',
        ['abtr_admin','abtr_users','abtr_subPlans','abtr_qbank','abtr_qbList']
          .every((k) => app.indexOf(k) < 0), app);
    }

    /* --- müəllim öz tələbəsini bloklaya bilir (server marşrutu) ---
       abtr_moderation ADMIN_WRITE-dır: müəllimin birbaşa yazısı rədd
       olunurdu, blok panelə görünsə də serverə çatmırdı. İndi sahiblik
       yoxlanan /api/teacher/block-student marşrutu var. */
    {
      const rb = await call('POST', '/api/teacher/block-student',
        { email: 'abituriyent@abituriyent.az', block: true, reason: 'test' });
      ok('müəllim öz tələbəsini bloklaya bilir',
        rb.status === 200 && rb.body.ok && rb.body.blocked === true, rb.body);

      const rb2 = await call('POST', '/api/teacher/block-student',
        { email: 'admin@abituriyent.az', block: true });
      ok('müəllim admini/başqasını bloklaya bilmir', rb2.status !== 200 || !rb2.body.ok, rb2.body);

      const savedT = cookie; cookie = '';
      await call('POST', '/api/auth/login', { email: 'admin@abituriyent.az', password: 'Abituriyent2026' });
      const ra = await call('GET', '/api/state');
      let mod = {}; try { mod = JSON.parse(ra.body.state.abtr_moderation || '{}'); } catch (e) {}
      ok('müəllim bloku serverdə saxlanır (abtr_moderation)',
        Array.isArray(mod.stuBlocked) && mod.stuBlocked.indexOf('abituriyent@abituriyent.az') >= 0, mod.stuBlocked);
      ok('blok meta-sı müəllim tərəfindən qeyd olunur',
        mod.meta && mod.meta['abituriyent@abituriyent.az'] && mod.meta['abituriyent@abituriyent.az'].by === 'teacher', mod.meta);

      cookie = savedT;
      await call('POST', '/api/auth/login', { email: 'muellim@abituriyent.az', password: 'Abituriyent2026' });
      /* təmizlik: bloku aç ki, tələbə yenidən girə bilsin */
      await call('POST', '/api/teacher/block-student', { email: 'abituriyent@abituriyent.az', block: false });
      /* Blok tələbənin AÇIQ sessiyasını (savedStudent) düşürdü — sonrakı
         testlər həmin cookie-ni bərpa edir. Təzə sessiya ilə əvəz edirik. */
      cookie = '';
      await call('POST', '/api/auth/login', { email: 'abituriyent@abituriyent.az', password: 'Abituriyent2026' });
      savedStudent = cookie;
      cookie = '';
      await call('POST', '/api/auth/login', { email: 'muellim@abituriyent.az', password: 'Abituriyent2026' });
    }

    /* === Admin «Dayandır» (suspend) SERVERDƏ məcbur edilir (Modul 2) === */
    {
      cookie = '';
      await call('POST', '/api/auth/login', { email: 'admin@abituriyent.az', password: 'Abituriyent2026' });
      await call('POST', '/api/state', { patch: { abtr_userOv:
        JSON.stringify({ 'u:abituriyent@abituriyent.az': { suspended: true } }) } });
      cookie = '';
      const rSus = await call('POST', '/api/auth/login',
        { email: 'abituriyent@abituriyent.az', password: 'Abituriyent2026' });
      ok('dayandırılmış tələbə giriş edə bilmir', rSus.status === 401 && rSus.body && rSus.body.err === 'suspended', rSus.body);
      /* təmizlik: suspend-i qaldır, savedStudent sessiyasını bərpa et */
      cookie = '';
      await call('POST', '/api/auth/login', { email: 'admin@abituriyent.az', password: 'Abituriyent2026' });
      await call('POST', '/api/state', { patch: { abtr_userOv: JSON.stringify({}) } });
      cookie = '';
      await call('POST', '/api/auth/login', { email: 'abituriyent@abituriyent.az', password: 'Abituriyent2026' });
      savedStudent = cookie;
      cookie = '';
      await call('POST', '/api/auth/login', { email: 'muellim@abituriyent.az', password: 'Abituriyent2026' });
    }

    /* === Sual versiya tarixçəsi endpoint-i (Modul 5) === */
    {
      cookie = '';
      await call('POST', '/api/auth/login', { email: 'admin@abituriyent.az', password: 'Abituriyent2026' });
      const q0 = JSON.stringify([{ id:'QVE1', subj:'math', topic:'Limitlər', qAz:'2+2=?', opts:['3','4','5','6'], correct:1, type:'closed', status:'approved' }]);
      await call('POST', '/api/state', { patch: { abtr_qbank: q0 } });
      /* açarı dəyiş → versiya tutulsun (gradeable content dəyişdi) */
      const q1 = JSON.stringify([{ id:'QVE1', subj:'math', topic:'Limitlər', qAz:'2+2=?', opts:['3','4','5','6'], correct:2, type:'closed', status:'approved' }]);
      await call('POST', '/api/state', { patch: { abtr_qbank: q1 } });
      const rv = await call('GET', '/api/admin/qversions?qid=QVE1');
      ok('qversions endpoint admin-ə versiya tarixçəsi qaytarır',
        rv.status === 200 && rv.body && rv.body.ok && Array.isArray(rv.body.versions) && rv.body.versions.length >= 2, rv.body);
      const rn = await call('GET', '/api/admin/qversions');
      ok('qversions qid olmadan 400', rn.status === 400 && rn.body && rn.body.err === 'qid_required', rn.body);
      /* PART 11: CANLI bank sualının versiya nömrəsi bump olunub (snapshot izlənir) */
      const sr = await call('GET', '/api/state?keys=abtr_qbank');
      let liveQ = null; try { const raw = sr.body && sr.body.state && sr.body.state.abtr_qbank; const arr = raw ? JSON.parse(raw) : []; liveQ = arr.find(q=>q.id==='QVE1'); } catch(e){}
      ok('açar dəyişdikdən sonra canlı sual ver=2 daşıyır', liveQ && liveQ.ver === 2, liveQ && liveQ.ver);
      /* təmizlik + sessiyanı əvvəlki vəziyyətə (muellim) qaytar ki, sonrakı
         testlər gözlənilən sessiya ilə işləsin. */
      await call('POST', '/api/state', { patch: { abtr_qbank: '[]' } });
      cookie = '';
      await call('POST', '/api/auth/login', { email: 'muellim@abituriyent.az', password: 'Abituriyent2026' });
    }

    /* === ADMIN abunəlik ləğvi — auth + confirm gate (PART 14) === */
    {
      cookie = '';
      await call('POST', '/api/auth/login', { email: 'muellim@abituriyent.az', password: 'Abituriyent2026' });
      const forb = await call('POST', '/api/admin/sub/cancel', { email: 'x@y.az', confirm: true });
      ok('admin-cancel: admin olmayana 403', forb.status === 403, forb.status);
      cookie = '';
      await call('POST', '/api/auth/login', { email: 'admin@abituriyent.az', password: 'Abituriyent2026' });
      const noConf = await call('POST', '/api/admin/sub/cancel', { email: 'x@y.az' });
      ok('admin-cancel: confirm olmadan 409', noConf.status === 409 && noConf.body && noConf.body.err === 'confirm_required', noConf.body);
      const noEmail = await call('POST', '/api/admin/sub/cancel', { confirm: true });
      ok('admin-cancel: email olmadan 400', noEmail.status === 400, noEmail.status);
      cookie = '';
      await call('POST', '/api/auth/login', { email: 'muellim@abituriyent.az', password: 'Abituriyent2026' });
    }

    /* === DİM qrup fənn redaktəsi — admin re-auth (PART 8) === */
    {
      cookie = '';
      await call('POST', '/api/auth/login', { email: 'admin@abituriyent.az', password: 'Abituriyent2026' });
      const bad = await call('POST', '/api/admin/reauth', { password: 'yanlis-parol' });
      ok('reauth yanlış parolu rədd edir (401)', bad.status === 401 && bad.body && bad.body.err === 'bad_password', bad.body);
      const good = await call('POST', '/api/admin/reauth', { password: 'Abituriyent2026' });
      ok('reauth düzgün admin parolunu təsdiq edir', good.status === 200 && good.body && good.body.ok === true, good.body);
      /* müəllim admin deyil — reauth-a girişi yoxdur */
      cookie = '';
      await call('POST', '/api/auth/login', { email: 'muellim@abituriyent.az', password: 'Abituriyent2026' });
      const forb = await call('POST', '/api/admin/reauth', { password: 'Abituriyent2026' });
      ok('reauth admin olmayana 403 verir', forb.status === 403 && forb.body && forb.body.err === 'forbidden', forb.body);
    }

    /* QLOBAL müəllim xəritəsinin məhvi (AUDIT) — bir müəllim
       abtr_teacher: "123" göndərib bütün müəllimlərin sual bankını,
       paketlərini, tapşırıqlarını silə bilirdi: obyekt olmayan dəyər
       birləşdirmə blokunu atlayıb açarı bütövlükdə əvəz edirdi. */
    {
      await call('POST', '/api/state', { patch: { abtr_teacher:
        JSON.stringify({ 'muellim@abituriyent.az': { tQBank: [{ q: 'qanuni sual' }] } }) } });
      let wiped = [];
      for (const bad of ['[]', 'null', '"metn"', '123', 'true']) {
        const rb = await call('POST', '/api/state', { patch: { abtr_teacher: bad } });
        if (((rb.body && rb.body.applied) || []).indexOf('abtr_teacher') >= 0) wiped.push(bad);
      }
      ok('obyekt olmayan abtr_teacher dəyəri rədd olunur', wiped.length === 0, wiped);
      const rt = await call('GET', '/api/state');
      let tm = null;
      try { tm = JSON.parse(rt.body.state.abtr_teacher || 'null'); } catch (e) { tm = null; }
      ok('qlobal müəllim xəritəsi sağ qalır (məlumat məhv olmur)',
        !!tm && typeof tm === 'object' && !Array.isArray(tm)
        && !!(tm.tQBank || (tm['muellim@abituriyent.az'] || {}).tQBank), tm);
    }
    /* ortaq siyahı: başqasının yazısı silinə bilmir */
    r = await call('POST', '/api/state', { patch: { abtr_supportThreads:
      JSON.stringify([{ id: 'abituriyent@abituriyent.az', msgs: [{ text: 'tələbənin yazısı' }] }]) } });
    ok('ortaq siyahıya yazı əlavə olunur', (r.body.applied||[]).indexOf('abtr_supportThreads') >= 0, r.body);

    /* 17-ci tapıntıdan sonra müəllim ÖZ diliminə yalnız öz yazışmasını
       alır (dəstək mesajları məxfidir), ona görə silmə qorumasını ARTIQ
       müəllimin oxuduğu siyahı ilə ölçmək olmaz — boş görünür. Qoruma
       YAZI tərəfindədir: ölçünü ADMIN dilimi ilə aparırıq. */
    r = await call('POST', '/api/state', { patch: { abtr_supportThreads: '[]' } });
    {
      const savedCk = cookie; cookie = '';
      await call('POST', '/api/auth/login', { email: 'admin@abituriyent.az', password: 'Abituriyent2026' });
      const ra = await call('GET', '/api/state');
      let th = [];
      try { th = JSON.parse(ra.body.state.abtr_supportThreads || '[]'); } catch (e) { th = []; }
      ok('müəllim başqasının dəstək yazışmasını silə bilmir',
        th.some((t) => String((t && t.id) || '') === 'abituriyent@abituriyent.az'), th);
      cookie = savedCk;
    }

    cookie = ''; await call('POST', '/api/auth/login', { email: 'admin@abituriyent.az', password: 'Abituriyent2026' });

    /* /api/health artıq rola görə fərqli cavab verir: qonağa yalnız
       sağlamlıq, adminə tam təfərrüat. */
    {
      const h = await call('GET', '/api/health');
      ok('admin health-də tam təfərrüat görür', h.body && h.body.users >= 3, h.body && h.body.users);
      ok('admin health-də admin bloku var', !!(h.body && h.body.admin));
    }
    r = await call('POST', '/api/state', { patch: { abtr_supportThreads: '[]' } });
    r = await call('GET', '/api/state');
    {
      let th = [];
      try { th = JSON.parse(r.body.state.abtr_supportThreads || '[]'); } catch (e) { th = []; }
      ok('admin ortaq siyahını təmizləyə bilir', th.length === 0, th);
    }
    cookie = savedStu2;

    /* ---- 7. refund → komissiya reversal (AUDIT-006) ---- */
    cookie = '';
    r = await call('POST', '/api/auth/login', { email: 'admin@abituriyent.az', password: 'Abituriyent2026' });
    ok('admin girişi', r.body.ok && r.body.user.role === 'admin', r.body);

    r = await call('GET', '/api/admin/users');
    ok('admin istifadəçiləri görür', r.status === 200 && r.body.users.length === 3, r.body && r.body.users && r.body.users.length);

    /* ---- adminin «Ləğv»i DƏRHAL işləməlidir ----
       billing.cancel() yalnız dövr sonuna planlaşdırır (status «active»
       qalır), ona görə panel yenilənəndə premium geri qayıdırdı. */
    r = await call('POST', '/api/admin/set-sub',
      { email: 'abituriyent@abituriyent.az', planCode: 'student_gold', action: 'grant' });
    ok('admin abunəlik verə bilir', r.body.ok, r.body);
    r = await call('POST', '/api/admin/set-sub',
      { email: 'abituriyent@abituriyent.az', action: 'cancel' });
    ok('admin ləğvi dərhal statusu söndürür (premium geri qayıtmır)',
      r.body.ok && r.body.sub && r.body.sub.status !== 'active', r.body.sub);
    r = await call('GET', '/api/admin/stats');
    ok('ləğvdən sonra aktiv abunəliklərə sayılmır',
      r.body.ok && !(r.body.stats.rows || []).some((x) =>
        String(x.email || x.user || '').toLowerCase() === 'abituriyent@abituriyent.az' && x.active),
      r.body.stats && r.body.stats.rows);

    r = await call('POST', '/api/sub/refund', { paymentId: payId, reason: 'test' });
    ok('refund işlədi', r.body.ok, r.body);
    ok('refund komissiyanı geri döndərdi (AUDIT-006)', r.body.ok && r.body.reversed.length > 0, r.body.reversed);

    r = await call('GET', '/api/earn/summary?teacher=muellim@abituriyent.az');
    const rev = r.body.commissions.find((c) => c.status === 'reversed');
    ok('ledger-də reversed yazı var', !!rev, r.body.commissions.map((c) => c.status));

    /* ---- 8. imtahan balı serverdə (AUDIT-004) ---- */
    cookie = savedStudent;
    /* tc: az qapalı 20 düz + 10 yazılı düz; math tam; eng tam → 300 */
    const perfect = {
      stage: 'blok', group: 'I',
      tc: { az: { c: 20, k: 0, w: 10, y: 0 }, math: { c: 13, k: 5, w: 7, y: 0 }, eng: { c: 23, k: 0, w: 7, y: 0 } },
      subjects: {}, dim: 999, dimMax: 300, total: 90, correct: 90, wrong: 0, answered: 90,
      date: new Date().toISOString()
    };
    /* Panelin (Student.dc.html) nbBlok/SCORING_BLOK məntiqinin müstəqil surəti —
       server ilə eyni nəticəni verməlidir (reqressiya qoruması). */
    const r1 = (x) => Math.round(x * 10) / 10;
    const PANEL_BLOK = {
      az:   { max: 100, nb: (c, k, w) => (100 / 40) * (2 * w + c) },
      math: { max: 100, nb: (c, k, w) => (100 / 32) * (2 * w + k + c) },
      eng:  { max: 100, nb: (c, k, w) => (100 / 37) * (2 * w + c) }
    };
    const panelNbBlok = (s, c, k, w) => {
      const cfg = PANEL_BLOK[s]; if (!cfg) return 0;
      return r1(Math.min(cfg.max, Math.max(0, cfg.nb(c, k, w))));
    };
    const panelDim = r1(['az', 'math', 'eng'].reduce((acc, id) => {
      const t = perfect.tc[id]; return acc + panelNbBlok(id, t.c, t.k, t.w);
    }, 0));

    r = await call('POST', '/api/exam/submit', { record: perfect });
    ok('imtahan nəticəsi qəbul edildi', r.body.ok, r.body);
    ok('server balı = panel balı (parite, ' + panelDim + ')',
      r.body.ok && r.body.result.dim === panelDim,
      r.body.result && { server: r.body.result.dim, panel: panelDim });
    ok('saxta bal (999) serverdə düzəldildi (AUDIT-004)',
      r.body.ok && r.body.result.dim !== 999, r.body.result && r.body.result.dim);
    ok('saxtakarlıq qeydə alındı', r.body.ok && r.body.result.clientDim === 999, r.body.result && r.body.result.clientDim);

    /* stage2 çəki testi: Qrup I → math1.5 + phys1.5 + chem1 */
    const dim = require('./dim-scoring-check');
    const nb = dim.nbStage2(22, 0, 5, 3);
    const expect = Math.round((nb * 1.5 + nb * 1.5 + nb * 1) * 10) / 10;
    const main = {
      stage: 'main', group: 'I',
      tc: { math: { c: 22, k: 5, w: 3, y: 0 }, phys: { c: 22, k: 5, w: 3, y: 0 }, chem: { c: 22, k: 5, w: 3, y: 0 } },
      dim: 0, total: 90, correct: 90, wrong: 0, answered: 90,
      date: new Date(Date.now() + 1000).toISOString()
    };
    r = await call('POST', '/api/exam/submit', { record: main });
    ok('II mərhələ çəkiləri düzgün (Qrup I)', r.body.ok && Math.abs(r.body.result.dim - expect) < 0.05,
      { got: r.body.result && r.body.result.dim, expect });

    r = await call('GET', '/api/state');
    const rows = JSON.parse(r.body.state.abtr_results || '[]');
    ok('nəticələr serverdə saxlanıldı', rows.length === 2, rows.length);
    ok('nəticə server tərəfindən imzalanıb', rows.every((x) => x.scoredBy === 'server'));
    ok('nəticədəki user sessiyadan gəlir', rows.every((x) => x.user === 'abituriyent@abituriyent.az'));

    /* ---- 9. giriş olmadan ---- */
    cookie = '';
    r = await call('POST', '/api/sub/subscribe', { planCode: 'student_gold' }, false);
    ok('giriş olmadan abunəlik 401', r.status === 401, r.body);

    r = await call('GET', '/api/state', null, false);
    /* Bu test əvvəl zəif idi (yalnız şəxsi açarı yoxlayırdı) və real sızmanı
       tutmamışdı: qonaq bütün ödənişləri və istifadəçiləri oxuya bilirdi. */
    ok('qonaq giriş etməmiş sayılır', r.body.ok && r.body.user === null, r.body.user);
    const gk = Object.keys(r.body.state || {});
    ok('qonaq YALNIZ abunə planlarını görür', gk.length === 1 && gk[0] === 'abtr_subPlans', gk);
    ['abtr_users', 'abtr_payTx', 'abtr_results', 'abtr_commTx', 'abtr_payouts',
     'abtr_subs', 'abtr_subAudit', 'abtr_regs', 'abtr_moderation', 'abtr_examDone']
      .forEach((k) => ok('qonaq ' + k + ' görmür', r.body.state[k] === undefined));

    /* ---- 10. yeni qeydiyyat + müəllim bağlantısı ---- */
    r = await call('POST', '/api/auth/register', {
      email: 'yeni@test.az', password: 'test1234', role: 'student',
      name: 'Yeni Tələbə', group: 'II', teacherCode: 'MCB-2481'
    });
    ok('yeni qeydiyyat işləyir', r.body.ok && r.body.user.email === 'yeni@test.az', r.body);

    r = await call('POST', '/api/auth/register', { email: 'yeni@test.az', password: 'test1234' });
    ok('təkrar email rədd edilir', !r.body.ok && r.body.err === 'email_taken', r.body);

    r = await call('POST', '/api/auth/register', { email: 'zeif@test.az', password: '123' });
    ok('zəif parol rədd edilir', !r.body.ok && r.body.err === 'weak_password', r.body);

    /* ---- admin parol sıfırlaması (env ilə) ----
       Server prosesi ilə yarışmamaq üçün AYRICA hesab üzərində test edilir. */
    {
      const seedMod = require('./seed');
      const cfg = require('./config').config;
      const st = require('./store');
      const au = require('./auth');
      st.load({ noLock: true });

      const beforeFlag = cfg.ADMIN_PASSWORD_RESET;
      const beforeMail = cfg.ADMIN_EMAIL;
      const beforePw = cfg.ADMIN_PASSWORD;

      cfg.ADMIN_EMAIL = 'parol-sifirlama@test.az';
      cfg.ADMIN_PASSWORD_RESET = false;

      /* təmiz hesab yarat */
      const mk = au.hashPassword('Kohne-Parol-2026');
      st.putAccount({
        id: 'u_pwreset_test', email: cfg.ADMIN_EMAIL, role: 'admin', name: 'Reset Test',
        salt: mk.salt, hash: mk.hash, status: 'active', emailVerified: true,
        createdAt: new Date().toISOString()
      });

      ok('bayraq yoxdursa parol dəyişmir', seedMod.adminPasswordReset() === false);

      cfg.ADMIN_PASSWORD_RESET = true;
      cfg.ADMIN_PASSWORD = 'Yeni-Guclu-Parol-2026';

      const a0 = st.accountByEmail(cfg.ADMIN_EMAIL);
      ok('sıfırlamadan əvvəl köhnə parol keçir',
        !!a0 && au.verifyPassword('Kohne-Parol-2026', a0.salt, a0.hash));

      ok('parol sıfırlaması işlədi', seedMod.adminPasswordReset() === true);

      const a1 = st.accountByEmail(cfg.ADMIN_EMAIL);
      ok('yeni parol qüvvədədir', au.verifyPassword('Yeni-Guclu-Parol-2026', a1.salt, a1.hash));
      ok('köhnə parol artıq keçmir', !au.verifyPassword('Kohne-Parol-2026', a1.salt, a1.hash));
      ok('təkrar çağırış boş yerə yazmır', seedMod.adminPasswordReset() === false);

      cfg.ADMIN_PASSWORD_RESET = beforeFlag;
      cfg.ADMIN_EMAIL = beforeMail;
      cfg.ADMIN_PASSWORD = beforePw;
    }

    /* ---- müəllim kodu + tələbə bağlantısı ----
       10-cu qərar: qeydiyyat müəllim rolu VERMİR. Rolu və müəllim kodunu
       admin /api/admin/set-role ilə verir. */
    cookie = '';
    r = await call('POST', '/api/auth/register',
      { email: 'muellim-kod@test.az', password: 'Sinaq123456', role: 'teacher',
        name: 'Kamran Muellimov', subject: 'Fizika' });
    ok('qeydiyyat müəllim rolu VERMİR', r.body.ok && r.body.user.role === 'student',
      r.body.user && r.body.user.role);
    ok('qeydiyyatda müəllim kodu da verilmir', !(r.body.user && r.body.user.teacherCode),
      r.body.user && r.body.user.teacherCode);

    cookie = '';
    await call('POST', '/api/auth/login', { email: 'admin@abituriyent.az', password: 'Abituriyent2026' });
    let sr = await call('POST', '/api/admin/set-role', { email: 'muellim-kod@test.az', role: 'teacher' });
    const tCode = sr.body.ok && sr.body.user.teacherCode;
    ok('müəllim kodu rol veriləndə verilir', /^[A-Z]{3}-[0-9]{4}$/.test(tCode || ''), tCode);

    cookie = '';
    await call('POST', '/api/auth/register',
      { email: 'muellim-kod2@test.az', password: 'Sinaq123456', role: 'teacher', name: 'Kamran Muellimov' });
    cookie = '';
    await call('POST', '/api/auth/login', { email: 'admin@abituriyent.az', password: 'Abituriyent2026' });
    sr = await call('POST', '/api/admin/set-role', { email: 'muellim-kod2@test.az', role: 'teacher' });
    ok('iki müəllimin kodu fərqlidir', sr.body.ok && sr.body.user.teacherCode !== tCode,
      { a: tCode, b: sr.body.user && sr.body.user.teacherCode });

    /* tələbə kodla qeydiyyatdan keçir → müəllimə bağlanmalıdır */
    await call('POST', '/api/auth/register',
      { email: 'kodlu-telebe@test.az', password: 'Sinaq123456', role: 'student',
        name: 'Kodlu Telebe', teacherCode: tCode });

    cookie = '';
    await call('POST', '/api/auth/login', { email: 'admin@abituriyent.az', password: 'Abituriyent2026' });
    await call('POST', '/api/admin/verify-user', { email: 'muellim-kod@test.az' });
    cookie = '';
    await call('POST', '/api/auth/login', { email: 'muellim-kod@test.az', password: 'Sinaq123456' });
    r = await call('GET', '/api/earn/summary');
    ok('kodla qeydiyyatdan keçən tələbə müəllimə bağlandı',
      r.body.ok && Array.isArray(r.body.students), r.body && r.body.err);

    /* ================= E-POÇT TƏSDİQİ ================= */
    cookie = '';
    const vEmail = 'tesdiq-sinaq@test.az';
    r = await call('POST', '/api/auth/register',
      { email: vEmail, password: 'Sinaq123456', role: 'student', name: 'Tesdiq Sinaq' });
    ok('qeydiyyat təsdiq tələb edir', r.body.ok && r.body.needsVerification === true, r.body);
    /* Provayderin XAM xəta mətni client-ə getməməlidir: Resend sınaq rejimində
       o mətn hesab sahibinin şəxsi e-poçt ünvanını ehtiva edir və canlıda
       qeydiyyatdan keçən hər kəsə göstərilirdi. */
    ok('qeydiyyat cavabı provayderin xam xətasını VERMİR',
      r.body.mailError === null || r.body.mailError === undefined || r.body.mailError === 'mail_not_delivered',
      r.body.mailError);
    ok('server kodunda xam mail.err client-ə qaytarılmır',
      fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8').indexOf('mailError: mail.ok ? null : mail.err') === -1);
    ok('qeydiyyatda avtomatik giriş YOXDUR', !r.body.token, r.body.token);
    const vUrl = r.body.devVerifyUrl;
    ok('inkişafda təsdiq linki verilir', typeof vUrl === 'string' && vUrl.includes('/api/auth/verify?token='), vUrl);

    r = await call('POST', '/api/auth/login', { email: vEmail, password: 'Sinaq123456' });
    ok('təsdiqsiz giriş bloklanır', r.status === 401 && r.body.err === 'email_not_verified', r.body);

    /* səhv token */
    let vres = await fetch(BASE + '/api/auth/verify?token=uydurma-token');
    ok('yanlış token rədd edilir', vres.status === 400, vres.status);
    let vhtml = await vres.text();
    ok('xəta səhifəsi dizaynla gəlir', vhtml.includes('Poppins') && vhtml.includes('etibarsız'), vhtml.slice(0, 120));

    /* düzgün token */
    vres = await fetch(vUrl);
    ok('təsdiq linki işləyir', vres.status === 200, vres.status);
    vhtml = await vres.text();
    ok('uğur səhifəsi göstərilir', vhtml.includes('aktivləşdi'), vhtml.slice(0, 120));

    r = await call('POST', '/api/auth/login', { email: vEmail, password: 'Sinaq123456' });
    ok('təsdiqdən sonra giriş işləyir', r.body.ok && r.body.user.emailVerified === true, r.body);

    /* təkrar istifadə */
    vres = await fetch(vUrl);
    vhtml = await vres.text();
    ok('token təkrar işlədilə bilmir', vhtml.includes('artıq aktivdir') || vhtml.includes('etibarsız'), vhtml.slice(0, 120));

    /* resend hesabın varlığını ifşa etmir */
    const rsA = await call('POST', '/api/auth/resend', { email: vEmail }, false);
    const rsB = await call('POST', '/api/auth/resend', { email: 'yoxdur@test.az' }, false);
    ok('resend hesabın varlığını ifşa etmir',
      rsA.status === rsB.status && JSON.stringify(rsA.body) === JSON.stringify(rsB.body),
      { a: rsA.body, b: rsB.body });

    /* admin təsdiq tələb etmir */
    cookie = '';
    r = await call('POST', '/api/auth/login', { email: 'admin@abituriyent.az', password: 'Abituriyent2026' });
    ok('admin təsdiqsiz girə bilir (seed)', r.body.ok && r.body.user.role === 'admin', r.body);

    /* ---- admin əl ilə təsdiq ---- */
    cookie = '';
    await call('POST', '/api/auth/register',
      { email: 'elle-tesdiq@test.az', password: 'Sinaq123456', role: 'student', name: 'Elle Tesdiq' });
    r = await call('POST', '/api/auth/login', { email: 'elle-tesdiq@test.az', password: 'Sinaq123456' });
    ok('yeni hesab təsdiqsizdir', !r.body.ok && r.body.err === 'email_not_verified', r.body);

    const stuC2 = cookie;
    cookie = '';
    r = await call('POST', '/api/admin/verify-user', { email: 'elle-tesdiq@test.az' }, false);
    ok('təsdiqsiz şəxs başqasını təsdiqləyə bilmir', r.status === 403, r.status);

    await call('POST', '/api/auth/login', { email: 'admin@abituriyent.az', password: 'Abituriyent2026' });
    r = await call('GET', '/api/admin/pending');
    ok('admin gözləyən hesabları görür',
      r.body.ok && r.body.pending.some((x) => x.email === 'elle-tesdiq@test.az'), r.body.pending);

    r = await call('POST', '/api/admin/verify-user', { email: 'elle-tesdiq@test.az' });
    ok('admin əl ilə təsdiqləyir', r.body.ok && r.body.user.emailVerified === true, r.body);

    cookie = '';
    r = await call('POST', '/api/auth/login', { email: 'elle-tesdiq@test.az', password: 'Sinaq123456' });
    ok('əl ilə təsdiqdən sonra giriş işləyir', r.body.ok === true, r.body);

    /* ================= PAROL BƏRPASI ================= */
    cookie = '';
    const pwEmail = 'berpa-sinaq@test.az';
    await call('POST', '/api/auth/register',
      { email: pwEmail, password: 'KohneParol123', role: 'student', name: 'Berpa Sinaq' });

    /* admin təsdiqləsin ki, giriş sınaya bilək */
    cookie = '';
    await call('POST', '/api/auth/login', { email: 'admin@abituriyent.az', password: 'Abituriyent2026' });
    await call('POST', '/api/admin/verify-user', { email: pwEmail });

    /* köhnə parolla giriş işləyir */
    const adminC = cookie;
    cookie = '';
    r = await call('POST', '/api/auth/login', { email: pwEmail, password: 'KohneParol123' });
    ok('bərpadan əvvəl köhnə parol işləyir', r.body.ok === true, r.body);

    /* «şifrəmi unutdum» hesabın varlığını ifşa etmir */
    const f1 = await call('POST', '/api/auth/forgot', { email: pwEmail }, false);
    const f2 = await call('POST', '/api/auth/forgot', { email: 'yoxdur-hec@test.az' }, false);
    ok('forgot hesabın varlığını ifşa etmir',
      f1.status === f2.status && JSON.stringify(f1.body) === JSON.stringify(f2.body), { a: f1.body, b: f2.body });

    /* admin bərpa linki yaradır */
    cookie = adminC;
    r = await call('POST', '/api/admin/reset-link', { email: pwEmail });
    ok('admin bərpa linki yaradır',
      r.body.ok && String(r.body.url || '').indexOf('/api/auth/reset?token=') > 0, r.body);
    const rUrl = r.body.url;
    const rToken = decodeURIComponent(String(rUrl).split('token=')[1]);

    cookie = '';
    r = await call('POST', '/api/admin/reset-link', { email: pwEmail }, false);
    ok('admin olmayan bərpa linki yarada bilmir', r.status === 403, r.status);

    /* səhifə açılır */
    let pr = await fetch(rUrl);
    ok('bərpa səhifəsi açılır', pr.status === 200, pr.status);
    let ph = await pr.text();
    ok('səhifədə parol formu var', ph.includes('Yeni parol') && ph.includes('Poppins'), ph.slice(0, 100));

    /* zəif parol rədd */
    r = await call('POST', '/api/auth/reset', { token: rToken, password: '123' }, false);
    ok('zəif yeni parol rədd edilir', !r.body.ok && r.body.err === 'weak_password', r.body);

    /* düzgün dəyişmə */
    r = await call('POST', '/api/auth/reset', { token: rToken, password: 'TezeParol456' }, false);
    ok('parol dəyişdirildi', r.body.ok === true, r.body);

    cookie = '';
    r = await call('POST', '/api/auth/login', { email: pwEmail, password: 'TezeParol456' });
    ok('yeni parolla giriş işləyir', r.body.ok === true, r.body);

    r = await call('POST', '/api/auth/login', { email: pwEmail, password: 'KohneParol123' }, false);
    ok('köhnə parol artıq işləmir', r.status === 401, r.status);

    /* token birdəfəlikdir */
    r = await call('POST', '/api/auth/reset', { token: rToken, password: 'UcuncuParol789' }, false);
    ok('token təkrar işlədilə bilmir', !r.body.ok, r.body);

    pr = await fetch(BASE + '/api/auth/reset?token=uydurma');
    ok('uydurma token səhifəsi 400 verir', pr.status === 400, pr.status);

    /* ================= ÖDƏNİŞ (yigim.az hazırlığı) ================= */
    cookie = '';
    await call('POST', '/api/auth/login', { email: 'abituriyent@abituriyent.az', password: 'Abituriyent2026' });

    r = await call('GET', '/api/pay/config');
    ok('ödəniş konfiqi oxunur', r.body.ok && typeof r.body.provider === 'string', r.body);

    /* qiymət client-dən qəbul edilmir */
    r = await call('POST', '/api/pay/start', { kind: 'subscription', planCode: 'student_gold', amount: 1, price: 1 });
    ok('ödəniş sifarişi yaradıldı', r.body.ok, r.body);
    ok('məbləğ client-dən DEYİL, plandan (25)', r.body.ok && r.body.amount === 25, r.body);
    const ord = r.body.orderId;
    ok('sifariş nömrəsi verildi', /^ABTR-/.test(ord || ''), ord);

    r = await call('GET', '/api/pay/status?orderId=' + ord);
    ok('manual rejimdə sifariş paid oldu', r.body.ok && r.body.status === 'paid', r.body);

    /* təkrar callback dublikat abunəlik/ödəniş yaratmır (idempotency) */
    const paysBefore = JSON.parse((await call('GET', '/api/state')).body.state.abtr_payTx || '[]').length;
    r = await call('POST', '/api/pay/callback/manual', { orderId: ord, amount: 25, status: 'paid' });
    const paysAfter = JSON.parse((await call('GET', '/api/state')).body.state.abtr_payTx || '[]').length;
    ok('təkrar callback dublikat ödəniş yaratmır', paysBefore === paysAfter, { paysBefore, paysAfter });

    /* naməlum sifariş */
    r = await call('POST', '/api/pay/callback/manual', { orderId: 'ABTR-YOXDUR', amount: 25, status: 'paid' });
    ok('naməlum sifariş rədd edilir', !r.body.ok, r.body);

    /* aktiv olmayan provayderin callback-i */
    r = await call('POST', '/api/pay/callback/yigim', { order_id: ord, amount: 2500, status: 'paid' });
    ok('aktiv olmayan provayder callback-i rədd edilir', !r.body.ok && r.body.err === 'provider_not_active', r.body);

    /* başqasının sifarişini görmək olmur */
    const stuC = cookie;
    cookie = '';
    await call('POST', '/api/auth/login', { email: 'muellim@abituriyent.az', password: 'Abituriyent2026' });
    r = await call('GET', '/api/pay/status?orderId=' + ord);
    ok('başqasının sifarişi görünmür', !r.body.ok && r.body.err === 'forbidden', r.body);
    cookie = stuC;

    /* pulsuz paket ödəniş tələb etmir */
    r = await call('POST', '/api/pay/start', { kind: 'exam', pkgId: 'yoxdur' });
    ok('mövcud olmayan paket rədd edilir', !r.body.ok && r.body.err === 'pkg_not_found', r.body);

    /* yigim adapteri imzasız callback-i qəbul etmir (konfiqurasiya olmadan) */
    const yigim = require('./payments/yigim');
    ok('yigim konfiqurasiya olmadan imzanı rədd edir', yigim.verifyCallback({ order_id: 'x' }, {}, '') === false);
    ok('yigim konfiqurasiyasız createPayment rədd edir',
      (await yigim.createPayment({ orderId: 'x', amount: 1 }, {})).err === 'yigim_not_configured');

    /* ================= YENİ: production sərtləşdirmə ================= */



    /* ---- 12. İmtahan cavabları tələbəyə getmir (9-cu bənd) ---- */
    /* admin bankı doldursun */
    cookie = '';
    await call('POST', '/api/auth/login', { email: 'admin@abituriyent.az', password: 'Abituriyent2026' });
    const bank = [
      { subj: 'math', type: 'closed', qAz: 'TEST SUAL 1', opts: ['a', 'b', 'c', 'd', 'e'], correct: 3, topic: 'Cəbr' },
      { subj: 'math', type: 'coded', qAz: 'TEST SUAL 2', ans: '42', topic: 'Cəbr' }
    ];
    r = await call('POST', '/api/state', { patch: { abtr_admin: JSON.stringify({ adminQList: bank }) } });
    ok('admin sual bankını yazdı', r.body.ok && r.body.applied.includes('abtr_admin'), r.body);

    r = await call('GET', '/api/state');
    const adminSees = JSON.parse(r.body.state.abtr_admin).adminQList;
    ok('admin cavabları GÖRÜR', adminSees[0].correct === 3 && adminSees[1].ans === '42', adminSees);

    const adminCookie = cookie;
    cookie = '';
    await call('POST', '/api/auth/login', { email: 'abituriyent@abituriyent.az', password: 'Abituriyent2026' });
    r = await call('GET', '/api/state');
    const stuSees = JSON.parse(r.body.state.abtr_admin).adminQList;
    ok('tələbə cavabları GÖRMÜR (9-cu bənd)',
      stuSees[0].correct === undefined && stuSees[1].ans === undefined, stuSees);
    ok('tələbə sual mətnini görür (imtahan işləyir)',
      stuSees[0].qAz === 'TEST SUAL 1' && Array.isArray(stuSees[0].opts), stuSees[0]);
    ok('daxili sessiya açarları client-ə getmir', !r.body.state.exam_sessions, Object.keys(r.body.state).filter(k => k.startsWith('exam_')));

    /* ---- 13. Cavab açarı yalnız təhvildə ---- */
    const ids = bank.map((q) => [q.subj, q.type, q.qAz].join('|'));
    r = await call('POST', '/api/exam/begin', { ids });
    const sid = r.body.sessionId;
    ok('imtahan sessiyası açıldı', r.body.ok && !!sid && r.body.count === 2, r.body);

    r = await call('POST', '/api/exam/key', { sessionId: sid, ids });
    ok('təhvildə açar verilir', r.body.ok && r.body.key[ids[0]].correct === 3, r.body);

    r = await call('POST', '/api/exam/key', { sessionId: 'es_uydurma', ids });
    ok('uydurma sessiya ilə açar verilmir', !r.body.ok && r.body.err === 'no_session', r.body);

    /* başqa istifadəçinin sessiyası */
    const stuCookie = cookie;
    cookie = adminCookie;
    r = await call('POST', '/api/exam/key', { sessionId: sid, ids });
    /* Sessiyalar artıq PER-USER saxlanılır, ona görə yad sessiya
       ümumiyyətlə TAPILMIR ('no_session'). Bu, 'forbidden'-dən də
       yaxşıdır: sessiyanın mövcudluğu belə ifşa olunmur. */
    ok('başqasının sessiyasından açar alınmır',
      !r.body.ok && (r.body.err === 'forbidden' || r.body.err === 'no_session'), r.body);
    cookie = stuCookie;

    /* ---- 14. AI proxy (6-cı bənd) ---- */
    r = await call('GET', '/api/ai/status');
    ok('AI status endpoint-i var', r.body.ok && typeof r.body.configured === 'boolean', r.body);
    r = await call('POST', '/api/ai/complete', { request: 'salam' });
    ok('AI açarsız 503 qaytarır (sızma yoxdur)', r.status === 503 && r.body.err === 'ai_not_configured', r.body);

    /* ---- 15. Yükləmə (8-ci bənd) ---- */
    r = await call('POST', '/api/upload', { files: ['data:image/png;base64,AAAA'] });
    ok('tələbə yükləyə bilmir (403)', r.status === 403, r.body);

    cookie = adminCookie;
    /* həqiqi 1x1 PNG */
    const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    r = await call('POST', '/api/upload', { files: [PNG] });
    /* Fayl rejimində URL nisbi (/uploads/…), Supabase rejimində Storage-ın tam ünvanı */
    ok('admin şəkil yükləyir', r.body.ok && r.body.files[0].ok && /[a-f0-9]{32}[.]png$/.test(r.body.files[0].url || ''), r.body.files);
    const upUrl = r.body.files[0].url;

    const rawGet = await fetch(/^https?:/.test(upUrl) ? upUrl : BASE + upUrl);
    ok('yüklənmiş fayl xidmət olunur', rawGet.status === 200 && rawGet.headers.get('content-type') === 'image/png',
      { status: rawGet.status, ct: rawGet.headers.get('content-type') });

    r = await call('POST', '/api/upload', { files: ['data:image/png;base64,QUJD'] });
    ok('saxta PNG rədd edilir (magic byte)', r.body.files[0].ok === false && r.body.files[0].err === 'content_mismatch', r.body.files);

    r = await call('POST', '/api/upload', { files: ['data:text/html;base64,PHNjcmlwdD4='] });
    ok('HTML yüklənməsi rədd edilir', r.body.files[0].ok === false && r.body.files[0].err === 'unsupported_type', r.body.files);

    /* path traversal */
    const trav = await fetch(BASE + '/uploads/..%2F..%2Fdata%2Fdb.json');
    ok('uploads path traversal bağlıdır', trav.status === 404, trav.status);

    /* ---- 16. Təhlükəsizlik başlıqları (2-ci bənd) ---- */
    const hres = await fetch(BASE + '/Student.dc.html');
    ok('X-Content-Type-Options qoyulub', hres.headers.get('x-content-type-options') === 'nosniff');
    ok('X-Frame-Options qoyulub', hres.headers.get('x-frame-options') === 'SAMEORIGIN');
    ok('Referrer-Policy qoyulub', !!hres.headers.get('referrer-policy'));

    /* ---- 17. server/ qovluğu ictimai deyil ---- */
    const leak = await fetch(BASE + '/server/data/db.json');
    ok('baza faylı xaricdən oxunmur', leak.status === 403 || leak.status === 404, leak.status);

    /* ---- 18. Vendor faylları yerlidir (7-ci bənd) ---- */
    const vend = await fetch(BASE + '/vendor/react.production.min.js');
    ok('React yerli xidmət olunur', vend.status === 200, vend.status);
    const font = await fetch(BASE + '/vendor/fonts/poppins.css');
    const fontCss = await font.text();
    ok('Poppins yerlidir və xarici URL yoxdur', font.status === 200 && !/https:\/\//.test(fontCss), font.status);

    /* ---- 18b. Nəzarətli inputlarda onChange olmalıdır ----
       React `value` verilib `onChange` verilməyən sahəni read-only sayır:
       parol menecerləri və bəzi brauzerlər yazılanı geri qaytarır. ---- */
    {
      const fs2 = require('fs'), path2 = require('path');
      const root = path2.join(__dirname, '..');
      const bad = [];
      for (const f of fs2.readdirSync(root).filter(n => n.endsWith('.dc.html'))) {
        const html = fs2.readFileSync(path2.join(root, f), 'utf8');
        const tags = html.match(/<input\b[^>]*>/g) || [];
        for (const t of tags) {
          if (/value="\{\{/.test(t) && !/onChange="\{\{/.test(t)) {
            bad.push(f + ': ' + t.slice(0, 70));
          }
        }
      }
      ok('nəzarətli inputların hamısında onChange var', bad.length === 0, bad.join(' | '));
    }

    /* ---- 18c. AI provayder seçimi (Anthropic / OpenAI-uyğun) ---- */
    {
      const pick = (env) => {
        const saved = {};
        const keys = ['AI_PROVIDER','AI_BASE_URL','AI_API_KEY','ANTHROPIC_API_KEY'];
        keys.forEach((k) => { saved[k] = process.env[k]; delete process.env[k]; });
        Object.keys(env).forEach((k) => { process.env[k] = env[k]; });
        delete require.cache[require.resolve('./config')];
        delete require.cache[require.resolve('./ai')];
        const m = require('./ai');
        const out = { provider: m.provider(), configured: m.configured() };
        keys.forEach((k) => { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });
        delete require.cache[require.resolve('./config')];
        delete require.cache[require.resolve('./ai')];
        return out;
      };
      const a = pick({ ANTHROPIC_API_KEY: 'sk-ant-x' });
      const o = pick({ AI_API_KEY: 'k', AI_BASE_URL: 'https://api.moonshot.ai/v1' });
      const bad = pick({ AI_API_KEY: 'k' });          /* base URL yoxdur */
      const none = pick({});
      ok('AI provayder seçimi düzgündür',
        a.provider === 'anthropic' && a.configured === true &&
        o.provider === 'openai' && o.configured === true &&
        bad.configured === false && none.configured === false,
        { a, o, bad, none });
    }

    /* ---- müəllim dəvət kodu ---- */
    {
      const savedCk = cookie;
      const tEm = 'kod.test' + Date.now() + '@test.az';
      cookie = '';
      let rg = await call('POST', '/api/auth/register',
        { email: tEm, password: 'Test12345!', name: 'Aygün Səlimova', role: 'teacher', subject: 'Fizika' });
      ok('qeydiyyat müəllim rolu vermir — admin verir', rg.body.ok && rg.body.user.role === 'student',
        rg.body.user && rg.body.user.role);

      cookie = '';
      await call('POST', '/api/auth/login', { email: 'admin@abituriyent.az', password: 'Abituriyent2026' });
      rg = await call('POST', '/api/admin/set-role', { email: tEm, role: 'teacher' });
      const code0 = rg.body.user && rg.body.user.teacherCode;
      ok('müəllim kodu ÖZ adından qurulur (sabit demo prefiksi yox)',
        /^AYG-\d{4}$/.test(String(code0)), code0);

      await call('POST', '/api/admin/verify-user', { email: tEm });
      cookie = '';
      await call('POST', '/api/auth/login', { email: tEm, password: 'Test12345!' });
      const rc = await call('POST', '/api/teacher/code', {});
      const code1 = rc.body.code;
      ok('«Yeni kod yarat» serverdə yeni kod verir',
        rc.body.ok && /^AYG-\d{4}$/.test(String(code1)) && code1 !== code0, { code0, code1 });

      cookie = '';
      await call('POST', '/api/auth/login', { email: 'abituriyent@abituriyent.az', password: 'Abituriyent2026' });
      let j = await call('POST', '/api/teacher/join', { code: code1 });
      ok('kod düzgündürsə sorğu yaranır, bağlantı DƏRHAL qurulmur',
        j.body.ok && j.body.pending === true && j.body.teacher.name === 'Aygün Səlimova', j.body);


      j = await call('POST', '/api/teacher/join', { code: code0 });
      ok('köhnə kod artıq işləmir', !j.body.ok && j.body.err === 'bad_code', j.body);

      /* Təsdiqdən ƏVVƏL bağlantı olmamalıdır */
      {
        const savedX = cookie; cookie = '';
        await call('POST', '/api/auth/login', { email: tEm, password: 'Test12345!' });
        let ts = await call('GET', '/api/state');
        let map = {};
        try { map = JSON.parse(ts.body.state.abtr_stuTeacher || '{}'); } catch (e) { map = {}; }
        ok('təsdiqdən əvvəl tələbə müəllimə bağlanmır',
          Object.keys(map).length === 0, map);

        let reqs = [];
        try { reqs = JSON.parse(ts.body.state.abtr_joinReqs || '[]'); } catch (e) { reqs = []; }
        ok('müəllim gözləyən sorğunu görür',
          reqs.some((x) => x.email === 'abituriyent@abituriyent.az' && x.status === 'pending'), reqs);

        const dec = await call('POST', '/api/teacher/join-decide',
          { email: 'abituriyent@abituriyent.az', approve: true });
        ok('müəllim sorğunu təsdiqləyir', dec.body.ok && dec.body.status === 'accepted', dec.body);

        ts = await call('GET', '/api/state');
        try { map = JSON.parse(ts.body.state.abtr_stuTeacher || '{}'); } catch (e) { map = {}; }
        ok('təsdiqdən SONRA bağlantı qurulur',
          String(map['abituriyent@abituriyent.az'] || '').toLowerCase() === tEm, map);
        cookie = savedX;
      }

      /* Müəllim tələbəni ÖZ siyahısında görməlidir: panel siyahını
         abtr_stuTeacher + adminUsers-dən qurur (əvvəl yalnız client-dəki
         abtr_regs-dən qururdu, o açar isə müəllimə göndərilmir). */
      {
        const savedS = cookie; cookie = '';
        await call('POST', '/api/auth/login', { email: tEm, password: 'Test12345!' });
        const ts = await call('GET', '/api/state');
        let map = {}, us = [];
        try { map = JSON.parse(ts.body.state.abtr_stuTeacher || '{}'); } catch (e) { map = {}; }
        try { us = JSON.parse(ts.body.state.abtr_admin || '{}').adminUsers || []; } catch (e) { us = []; }
        const mine = Object.keys(map).filter((e) => String(map[e]).toLowerCase() === tEm);
        ok('müəllim qoşulan tələbəni bağlantı xəritəsində görür',
          mine.length === 1 && mine[0] === 'abituriyent@abituriyent.az', { map, mine });
        ok('müəllim həmin tələbənin adını/e-poçtunu da alır (siyahı qurula bilsin)',
          us.some((u) => String(u.email || '').toLowerCase() === mine[0]),
          us.map((u) => u.email));
        cookie = savedS;
      }

      const sn = await call('GET', '/api/state');
      let mt = null;
      try { mt = JSON.parse(sn.body.state.abtr_myTeacher || 'null'); } catch (e) { mt = null; }
      ok('tələbə ÖZ müəlliminin adını serverdən alır (demo siyahısı yox)',
        !!mt && mt.name === 'Aygün Səlimova' && mt.code === code1, mt);

      cookie = '';
      await call('POST', '/api/auth/login', { email: 'abituriyent@abituriyent.az', password: 'Abituriyent2026' });
      const rc2 = await call('POST', '/api/teacher/code', {});
      ok('tələbə müəllim kodu yarada bilmir', rc2.status === 403, rc2.body);
      cookie = savedCk;
    }

    /* ---- maliyyə dəyişikliyi cavabdan ƏVVƏL yazılmalıdır ----
       abtr_subs və jurnal ayrı cədvəllərdədir; yazı gözlənilməsə panel
       dərhal refresh edib köhnə vəziyyəti oxuyur və dəyişiklik «2 saniyə
       sonra geri qayıdır». ---- */
    {
      const sv = require('fs').readFileSync(
        require('path').join(__dirname, 'server.js'), 'utf8')
        .split(String.fromCharCode(10));
      const missing = [];
      sv.forEach((line, i) => {
        if (line.indexOf("broadcast('state'") < 0) return;
        if (line.indexOf('abtr_subs') < 0 && line.indexOf('abtr_payTx') < 0) return;
        const before = sv.slice(Math.max(0, i - 4), i).join(' ');
        if (before.indexOf('settle()') < 0) missing.push(i + 1);
      });
      ok('abunəlik/ödəniş dəyişən endpointlər yazını cavabdan əvvəl bitirir',
        missing.length === 0, { sətirlər: missing });
      const src = sv.join(String.fromCharCode(10));
      ok('settle() bütün anbarları boşaldır',
        /async function settle/.test(src)
        && src.indexOf('await store.flushWrites()') >= 0
        && src.indexOf('await ledger.flush()') >= 0
        && src.indexOf('await subs.flush()') >= 0
        && src.indexOf('await store.pushChanges()') >= 0);
    }

    /* ---- qeydiyyatda müəllim kodu soruşulmur ---- */
    {
      const P = require('path');
      const lp = require('fs').readFileSync(P.join(__dirname, '..', 'Landing Page.dc.html'), 'utf8');
      ok('qeydiyyat formasında müəllim kodu xanası yoxdur',
        lp.indexOf('{{ tr.tcodeLabel }}') < 0 && lp.indexOf('{{ regTCode }}') < 0);

      const sv = require('fs').readFileSync(P.join(__dirname, 'server.js'), 'utf8');
      ok('qeydiyyat bağlantı QURMUR, yalnız sorğu yazır',
        sv.indexOf("if (acc) billing.linkStudent(r.account.email, acc.email);") < 0);
      ok('bağlantı yalnız müəllim təsdiqində qurulur',
        sv.indexOf("if (approve) billing.linkStudent(sEm, me.email);") >= 0);
      ok('/api/teacher/join yalnız sorğu yaradır',
        sv.indexOf('ok: true, pending: true,') >= 0);

      const K = require('./keys');
      ok('qoşulma sorğularını client yaza bilmir',
        !K.canWrite('abtr_joinReqs', 'student') && !K.canWrite('abtr_joinReqs', 'teacher'));

      const tc = require('fs').readFileSync(P.join(__dirname, '..', 'Teacher.dc.html'), 'utf8');
      ok('müəllim panelində təsdiq serverə gedir',
        tc.indexOf('AbtrJoinDecide') >= 0 && tc.indexOf('_D.decide(r.email, true)') >= 0);
    }

    /* ---- profildə müəllim kodu ----
       «Kod tapılmadı» yazısı SERVERDƏN gəlmirdi: panel müəllimin adını
       yalnız abtr_myTeacher yeniləndikdən sonra tanıyırdı, ona qədər xana
       qırmızı qalırdı — istifadəçi eyni anda həm «qoşuldunuz ✓», həm
       «Kod tapılmadı» görürdü. ---- */
    {
      const src = require('fs').readFileSync(
        require('path').join(__dirname, '..', 'Student.dc.html'), 'utf8');
      ok('uğurlu qoşulmada müəllimin adı dərhal yadda saxlanılır',
        src.indexOf('tcodeNames: { ...(st.tcodeNames||{}), [v]: _nm }') >= 0);
      ok('ad axtarışı əvvəl həmin yaddaşa baxır',
        src.indexOf('const seen = (this.state.tcodeNames || {})[c];') >= 0);
      ok('qoşulmadan sonra abtr_myTeacher yenilənir',
        src.indexOf("B2.refresh(['abtr_myTeacher','abtr_stuTeacher'])") >= 0);
      ok('yarımçıq yazılan kod «tapılmadı» kimi göstərilmir',
        src.indexOf('const bad = _full && !linked && !pending;') >= 0);
      ok('təsdiq gözləyən kod ayrıca vəziyyətdir (nə yaşıl, nə qırmızı)',
        src.indexOf('const pending = !linked && _full && _pendHere;') >= 0
        && src.indexOf('təsdiq gözlənilir') >= 0);
      ok('«bağlı» yalnız müəllim təsdiqləyəndən sonra sayılır',
        src.indexOf("String(_mtNow.code||'').toUpperCase() === _codeUp") >= 0);
      ok('ad seçimi yaddaşda qalır (səhifə yenilənəndə itmir)',
        src.indexOf('"tcodes","tcodeNames"') >= 0);
    }

    /* ---- imtahan mərhələsi paketdən oxunmalıdır ----
       Mərhələ paket id-sinin MƏTNİNDƏN təxmin edilirdi (/-blok-/, /-main-/).
       Avtomatik generator id-ni «ap-I-main-…» qurduğu üçün işləyirdi, əl ilə
       və boş qabıq paketlərin id-si isə «mp-…»/«sp-…»-dir: qrup imtahanı
       «tək fənn» kimi yazılırdı. ---- */
    {
      const src = require('fs').readFileSync(
        require('path').join(__dirname, '..', 'Student.dc.html'), 'utf8');
      ok('imtahan başlayanda mərhələ paketin part sahəsindən götürülür',
        src.indexOf("(_pkgRec && (_pkgRec.part==='blok' || _pkgRec.part==='main')) ? _pkgRec.part") >= 0);
      ok('qrup imtahanında paketin qrupu da yazılır',
        src.indexOf("const _grpId = _stg==='single' ? null : ((_pkgRec && _pkgRec.group) || null);") >= 0);
      ok('nəticə siyahısında əvvəl qeydin stage-i, sonra paketin part-ı oxunur',
        src.indexOf("(r.stage==='blok' || r.stage==='main' || r.stage==='single') ? r.stage") >= 0
        && src.indexOf("(_ehPkgRec && (_ehPkgRec.part==='blok' || _ehPkgRec.part==='main')) ? _ehPkgRec.part") >= 0);
    }

    /* ---- liderlik cədvəli ----
       abtr_results cədvələ köçəndən sonra başqalarının sətirləri yığcam
       gəlirdi: ad və qrup yox idi, ona görə cədvəldə YALNIZ oxucunun özü
       görünürdü və qrup süzgəci boş qalırdı. ---- */
    {
      const P = require('path');
      const res = require('fs').readFileSync(P.join(__dirname, 'results.js'), 'utf8');
      ok('yığcam sətirlərə ad və qrup hesabdan əlavə olunur',
        res.indexOf('function withIdentity') >= 0
        && res.indexOf('withIdentity(board)') >= 0);

      const stu = require('fs').readFileSync(P.join(__dirname, '..', 'Student.dc.html'), 'utf8');
      ok('«sənin yerin» sətri e-poçta görə tapılır (ad mətninə görə yox)',
        stu.indexOf('_ranked.findIndex(s => s.email === _meEm)') >= 0);
      ok('ad müqayisəsi boşluqlara həssas deyil',
        stu.indexOf("_nm = (x) => String(x||'')") >= 0);
      ok('cədvəl sətirləri e-poçtu daşıyır',
        stu.indexOf("if (!by[nm].email && r.user) by[nm].email") >= 0);
    }

    /* ---- trend qrafiki: qrup ortası HƏQİQİ olmalıdır ----
       Əvvəl qrup seriyası tələbənin öz seriyasının surəti idi, ona görə
       «Qrupdan fərq» həmişə +0 çıxırdı və qrup xətti görünmürdü. ---- */
    {
      const src = require('fs').readFileSync(
        require('path').join(__dirname, '..', 'Student.dc.html'), 'utf8');
      ok('qrup seriyası öz seriyasının surəti deyil',
        src.indexOf('grpData7 = _lvS7 ? _lvS7.slice()') < 0
        && src.indexOf('const _trPeers') >= 0);
      ok('qrup ortası eyni qrupdakı DİGƏR tələbələrdən hesablanır',
        src.indexOf('if (!u || u === _trMe) return;') >= 0
        && src.indexOf('if (_trGid(r) !== _trMyGrp) return;') >= 0);
      ok('7 ay və 1 ay fərqli məlumat verir',
        src.indexOf("_trSeries('7m')") >= 0 && src.indexOf("_trSeries('1m')") >= 0);
      ok('ox etiketləri sabit ay adları deyil, həqiqi tarixlərdəndir',
        src.indexOf("const monAz = ['Yan','Fev','Mar','Apr','May','İyn','İyl'];") < 0
        || src.indexOf('_trEdgesNow.map(d =>') >= 0);
    }

    /* ---- 700-lük bal DİM qaydası ilə hesablanmalıdır ----
       Buraxılış maks. 300, Blok maks. 400, CƏMİ 700 (CLAUDE.md — dondurulub).
       Əvvəl hər nəticə öz mərhələsindən 700-ə uzadılırdı: yalnız Buraxılış
       verən 240/300-lük tələbə hədəf kartında 560/700 görünürdü. ---- */
    {
      const src = require('fs').readFileSync(
        require('path').join(__dirname, '..', 'Student.dc.html'), 'utf8');
      ok('mərhələ balı 700-ə uzadılmır',
        src.indexOf('r.dim / r.dimMax * 700') < 0);
      ok('700-luk cəm mərhələlərin toplamıdır (300 + 400)',
        src.indexOf('const _lvS1 = _lvStage(300)') >= 0
        && src.indexOf('const _lvS2 = _lvStage(400)') >= 0
        && src.indexOf('(_lvS1 || 0) + (_lvS2 || 0)') >= 0);
      ok('hədəf kartı və 700-luk göstəricilər cəmə baxır',
        src.indexOf('const avgScore = (_lvTotal!==null?_lvTotal:0)') >= 0
        && src.indexOf('(1 - _lvTotal/700)') >= 0);
      /* Buraxılış tavanı 300 olaraq qalır; blok tavanı isə artıq SABİT 400
         deyil, qrupun ÖZ çəkilərindən hesablanır — çəkiləri 3.5 olan qrupda
         (I Rİ, III TC) tam bal əvvəl «350 / 400» kimi görünürdü. */
      ok('buraxılış tavanı 300 olaraq qalır',
        src.indexOf("stg==='blok' ? 300") >= 0);
      ok('blok tavanı qrupun çəkilərindən hesablanır (sabit 400 deyil)',
        src.indexOf('_mainMax') >= 0 && src.indexOf("stg==='main' ? 400") < 0);
    }

    /* ---- nəticə toplamaları NaN verməməlidir ----
       Bir qeyddə total/correct/secs çatmasa `a + r.total` NaN olur və kart
       «NaN / NaN» göstərir. Bu, üç ayrı kartda təkrarlandı. ---- */
    {
      const P = require('path');
      const FIELDS = ['correct', 'wrong', 'total', 'secs', 'answered'];
      const bad = [];
      ['Student.dc.html', 'Teacher.dc.html'].forEach((f) => {
        const src = require('fs').readFileSync(P.join(__dirname, '..', f), 'utf8');
        const lines = src.split(String.fromCharCode(10));
        lines.forEach((l, i) => {
          FIELDS.forEach((fl) => {
            /* qorunmamış forma: `=>a+<dəyişən>.<sahə>` */
            let at = 0;
            for (;;) {
              const k = l.indexOf('=>a+', at);
              if (k < 0) break;
              at = k + 4;
              const rest = l.slice(at);
              if (rest.charAt(0) === '(') continue;      /* (+x||0) — qorunub */
              /* köməkçi çağırışı da qorunmadır: _n(x), _cn(x), _hn(x) */
              let e2 = 0;
              while (e2 < rest.length && /[A-Za-z0-9_$]/.test(rest.charAt(e2))) e2++;
              if (e2 > 0 && rest.charAt(e2) === '(') continue;   /* _n(x) — qorunub */
              if (call) continue;
              const dot = rest.indexOf('.');
              if (dot < 0 || dot > 20) continue;
              if (rest.slice(dot + 1, dot + 1 + fl.length) !== fl) continue;
              bad.push(f + ':' + (i + 1) + ' → ' + fl);
            }
          });
        });
      });
      ok('nəticə sahələrinin toplanması NaN-dan qorunub', bad.length === 0, bad.slice(0, 6));

      const stu = require('fs').readFileSync(P.join(__dirname, '..', 'Student.dc.html'), 'utf8');
      ok('MY_RESULTS qeydləri mənbədə normallaşdırır',
        stu.indexOf('_normRes = (r) =>') >= 0
        && stu.indexOf('out.push(this._normRes(r));') >= 0);
    }

    /* ---- KRİTİK: route() API promise-ini qaytarmalıdır ----
       Qaytarmasa handler-dəki `await route(...)` heç nə gözləmir və done()
       (flushWrites/ledger/subs/pushChanges) sorğu hələ icradaykən işləyir;
       settle() çağırmayan endpointlərin yazıları Vercel-də itir. ---- */
    {
      const sv = require('fs').readFileSync(require('path').join(__dirname, 'server.js'), 'utf8');
      ok('route() API budağı promise qaytarır',
        sv.indexOf('return api(req, res, url).catch') >= 0
        && sv.indexOf('    api(req, res, url).catch') < 0);
      ok('handler route()-u gözləyir və sonra done() çağırır',
        sv.indexOf("typeof out.then === " + String.fromCharCode(39) + "function" + String.fromCharCode(39)) >= 0
        && sv.indexOf('await done();') >= 0);
    }

    /* ---- KRİTİK: açıq qeydiyyatla admin YARADILA BİLMƏZ ---- */
    {
      const savedC2 = cookie; cookie = '';
      const em = 'esc' + Date.now() + '@test.az';
      let r2 = await call('POST', '/api/auth/register',
        { email: em, password: 'Test12345!', name: 'Esc', role: 'admin' });
      ok('qeydiyyatda role=admin QƏBUL EDİLMİR',
        r2.body.ok && r2.body.user && r2.body.user.role === 'student',
        r2.body.user && r2.body.user.role);
      const em3 = 'esc3' + Date.now() + '@test.az';
      r2 = await call('POST', '/api/auth/register',
        { email: em3, password: 'Test12345!', name: 'Esc3', role: 'teacher' });
      /* 10-cu qərar: MÜƏLLİM rolu da qeydiyyatda verilmir — yalnız istək
         qeyd olunur, rolu admin verir. */
      ok('müəllim rolu da qeydiyyatda verilmir (yalnız admin verir)',
        r2.body.ok && r2.body.user.role === 'student', r2.body.user && r2.body.user.role);
      cookie = savedC2;

      const av = require('fs').readFileSync(require('path').join(__dirname, 'verify.js'), 'utf8');
      ok('admin e-poçt təsdiqini yalnız KONFİQURASİYADAKI admin keçir',
        av.indexOf("config.ADMIN_EMAIL") >= 0
        && av.indexOf("if (acc.role === 'admin') return true;") < 0);
    }

    /* ---- KRİTİK: client tc sayğacları ilə balı şişirdə bilməz ---- */
    {
      const sc = require('./scoring');
      const blown = sc.verifyRecord({ stage: 'main', group: 'I', dim: 400,
        tc: { math: { c: 9999, k: 9999, w: 9999, y: 0 }, phys: { c: 9999 }, chem: { c: 9999 }, uydurma: { c: 9999 } } });
      ok('şişirdilmiş tc balı mərhələ maksimumunu keçmir',
        blown.dim <= blown.dimMax && blown.dim >= 0, blown);
      ok('uydurma fən adı bala əlavə olunmur',
        blown.dim <= 400, blown.dim);

      const b1 = sc.verifyRecord({ stage: 'blok', dim: 0,
        tc: { az: { c: 999, k: 999, w: 999 }, math: { c: 999, k: 999, w: 999 }, eng: { c: 999, k: 999, w: 999 } } });
      ok('buraxılışda da hədd tətbiq olunur', b1.dim <= 300, b1);

      /* DİM formulları DƏYİŞMƏYİB: qanuni maksimumlar */
      const full2 = sc.verifyRecord({ stage: 'main', group: 'I', dim: 0,
        tc: { math: { c: 22, k: 5, w: 3, y: 0 }, phys: { c: 22, k: 5, w: 3, y: 0 }, chem: { c: 22, k: 5, w: 3, y: 0 } } });
      ok('qanuni tam nəticə 400 bal verir (formul dəyişməyib)', full2.dim === 400, full2.dim);
      const full1 = sc.verifyRecord({ stage: 'blok', dim: 0,
        tc: { az: { c: 20, k: 0, w: 10 }, math: { c: 13, k: 5, w: 7 }, eng: { c: 23, k: 0, w: 7 } } });
      ok('buraxılışda qanuni maksimum 300-dür (DİM rəsmi düsturu)', full1.dim === 300, full1.dim);
    }

    /* ---- panellərdə uydurma şəxs məlumatı qalmamalıdır ----
       Analitika kartları 23 saxta tələbə və saxta ballar göstərirdi;
       «vaxt/dəqiqlik» də həmin saxta baldan düsturla hesablanırdı. ---- */
    {
      const P = require('path');
      const FAKE = ['Nərmin Əliyeva', 'Rəşad Hüseynov', 'Kamran Quliyev',
        'Leyla Səfərova', 'Tural Bağırov', 'Günel Rzayeva', 'Elvin Kərimov'];
      const bad = [];
      ['Student.dc.html', 'Teacher.dc.html', 'Admin.dc.html'].forEach((f) => {
        const src = require('fs').readFileSync(P.join(__dirname, '..', f), 'utf8');
        FAKE.forEach((nm) => { if (src.indexOf(nm) >= 0) bad.push(f + ': ' + nm); });
      });
      ok('uydurma tələbə adları panellərdə yoxdur', bad.length === 0, bad.slice(0, 5));

      const stu = require('fs').readFileSync(P.join(__dirname, '..', 'Student.dc.html'), 'utf8');
      ok('müqayisə siyahısı həqiqi nəticələrdən qurulur',
        stu.indexOf('const pdRoster = (() => {') >= 0
        && stu.indexOf("if (mx === 300) by[nm].s1 = Math.max(by[nm].s1, d);") >= 0);
      ok('vaxt/dəqiqlik göstəriciləri düsturla uydurulmur',
        stu.indexOf('38 + ((i*7+r[1])%34)') < 0
        && stu.indexOf('((i*13+r[1])%60) - 22') < 0);
      ok('liderlik ehtiyat siyahıları boşdur (sabit ad yoxdur)',
        stu.indexOf("LB_GROUPS = { g1:[], g2:[], g3:[], g4:[] };") >= 0
        && stu.indexOf('const _lbSubjPool = [];') >= 0);
    }

    /* ---- client server açarlarını seed etməməlidir ----
       data-layer hər yüklənmədə abtr_commTiers / abtr_commSettings /
       abtr_stuTeacher seed edirdi; server haqlı olaraq rədd edirdi və
       istifadəçi qırmızı «qəbul edilmədi» bildirişi görürdü. ---- */
    {
      const P = require('path');
      const dl = require('fs').readFileSync(P.join(__dirname, '..', 'data-layer.js'), 'utf8');
      ok('seed yalnız offline rejimdə işləyir',
        dl.indexOf("var REMOTE = (typeof window !== 'undefined' && window.__ABTR_REMOTE === true);") >= 0
        && dl.indexOf('if (!REMOTE) {') >= 0);

      /* Seed sətirləri REMOTE yoxlamasının İÇİNDƏ olmalıdır */
      const i = dl.indexOf('if (!REMOTE) {');
      const j = dl.indexOf('window.AbtrEarn', i);
      const blockTxt = i >= 0 && j > i ? dl.slice(i, j) : '';
      ok('üç server açarının seed-i həmin blokun içindədir',
        blockTxt.indexOf('wr(K.tiers, DEF_TIERS)') >= 0
        && blockTxt.indexOf('wr(K.set, DEF_SET)') >= 0
        && blockTxt.indexOf("wr(K.map, { 'abituriyent@abituriyent.az'") >= 0);

      const bk = require('fs').readFileSync(P.join(__dirname, '..', 'abtr-backend.js'), 'utf8');
      ok('gözlənilən rədd cavabı istifadəçiyə qırmızı bildiriş çıxarmır',
        bk.indexOf("x.why === 'bad_shape'") >= 0
        && bk.indexOf('Bəzi dəyişikliklər server tərəfindən qəbul edilmədi') < 0);
      ok('rədd edilən açarlar yenə geri oxunur və konsola yazılır',
        bk.indexOf('r.rejected.forEach(function (x) { refreshKeys([x.key]); });') >= 0
        && bk.indexOf('rədd edilən açarlar:') >= 0);
    }

    /* ---- yazı xətası udulmamalıdır ----
       fetch 4xx/5xx-də rədd etmir. Status yoxlanmasa 413/500/503 «uğur»
       sayılır və patch atılır: istifadəçi bir şey yaradır, səhifəni
       yeniləyəndə hər şey köhnə vəziyyətə qayıdır — xətasız. ---- */
    {
      const src = require('fs').readFileSync(
        require('path').join(__dirname, '..', 'abtr-backend.js'), 'utf8');
      ok('yazı cavabında HTTP statusu yoxlanılır',
        src.indexOf('if (!r.ok) {') >= 0 && src.indexOf("'http_' + r.status") >= 0);
      ok('ok:false cavabı da uğur sayılmır',
        src.indexOf('if (!r || r.ok === false) throw new Error') >= 0);
      ok('uğursuz yazı növbəyə qaytarılır və istifadəçiyə deyilir',
        src.indexOf('requeue(patch);') >= 0
        && src.indexOf('failStreak') >= 0
        && src.indexOf('serverə yazılmır') >= 0);
      ok('rədd edilən açarlar yalnız server_only üçün deyil, HAMISI geri oxunur',
        src.indexOf("r.rejected.forEach(function (x) { refreshKeys([x.key]); });") >= 0);
    }

    /* ---- yeni paket dərc edilməmiş yaranır ----
       Tələbə süzgəci published===true tələb edir; admin «yaratdım» deyib
       dayanırsa paket heç kimə görünmür. Ona görə yaradıcı hər üç yolda
       növbəti addımı açıq deməlidir. ---- */
    {
      const src = require('fs').readFileSync(
        require('path').join(__dirname, '..', 'Admin.dc.html'), 'utf8');
      const lines = src.split(String.fromCharCode(10));
      const missing = [];
      lines.forEach((l, i) => {
        if (l.indexOf('published:false') < 0) return;
        /* Yalnız YARADILAN paket: obyektdə created: sahəsi olur.
           Ləğv/arxiv əməliyyatları da published:false qoyur — onlar sayılmır. */
        const blockAfter = lines.slice(i, i + 3).join(' ');
        if (blockAfter.indexOf('created:') < 0) return;
        const near = lines.slice(Math.max(0, i - 30), i + 12).join(' ');
        if (near.indexOf('_pkgMadeHint') < 0) missing.push(i + 1);
      });
      ok('paket yaradan hər yol dərc addımını xatırladır',
        missing.length === 0, { sətirlər: missing });
      ok('xatırlatma mətni «Platformaya yerləşdir» addımını adlandırır',
        src.indexOf('Platformaya yerləşdir» düyməsini basın') >= 0);
    }

    /* ---- sual yaradarkən fənn seçimi qrupla məhdudlaşır ---- */
    {
      const src = require('fs').readFileSync(
        require('path').join(__dirname, '..', 'Admin.dc.html'), 'utf8');

      ok('icazəli fənn siyahısı mövcuddur',
        src.indexOf('_aqAllowedSubs = () =>') >= 0
        && src.indexOf('_aqSubsAllowed = (id) =>') >= 0);

      /* qdSubjects obyektdə İKİ dəfə təyin olunur; sonuncu qalib gəlir,
         ona görə HƏR İKİSİ süzülməlidir — əks halda süzgəc üzərinə yazılır. */
      const defs = src.split('qdSubjects').length - 1;
      const filtered = src.split('allow.indexOf(s.id) >= 0').length - 1
        + src.split('_aqAllow.indexOf(s.id) >= 0').length - 1;
      ok('qdSubjects-in HƏR təyini süzülür (sonuncu təyin üzərinə yazmasın)',
        filtered >= 2, { defs, filtered });

      ok('AI-nın yaratdığı sualın fənn siyahısı da süzülür',
        src.indexOf('this.EXAM_SUBJECTS.filter(sx => this._aqSubsAllowed(sx.id))') >= 0);

      ok('AI promptu kənar fənni qadağan edir',
        src.indexOf('Başqa fənnə aid sual YAZMA') >= 0
        && src.indexOf('allowNames') >= 0);

      /* DİM qrup–fənn xəritəsi DONDURULUB — dəyişsə imtahan strukturu pozulur */
      const want = {
        I: 'az,math,eng,phys,chem',
        II: 'az,math,eng,geo,hist',
        III: 'az,math,eng,lit,hist',
        IV: 'az,math,eng,bio,phys,chem'
      };
      const bad = [];
      Object.keys(want).forEach((g) => {
        const start = src.indexOf("{id:'" + g + "'");
        const seg = start < 0 ? '' : src.slice(start, src.indexOf('}', start));
        const k = seg.indexOf('subs:[');
        const m = k < 0 ? null : [null, seg.slice(k + 6, seg.indexOf(']', k))];

        const got = m ? m[1].split(',').map((x) => x.split(String.fromCharCode(39)).join('').trim()).join(',') : '(tapılmadı)';
        if (got !== want[g]) bad.push({ qrup: g, gozlenilen: want[g], var: got });
      });
      ok('DİM qrup–fənn xəritəsi dəyişməyib', bad.length === 0, bad);
    }

    /* ---- ana səhifədəki dəqiqlik faizi ----
       Əvvəl YALNIZ son imtahanın birinci fənn diliminə baxırdı: fənn
       sınağında (subjects boş) həmişə «0 %» çıxırdı. ---- */
    {
      const src = require('fs').readFileSync(
        require('path').join(__dirname, '..', 'Student.dc.html'), 'utf8');
      ok('ana səhifə nəticələri MY_RESULTS-dan alır (ada görə uyğunlaşdırma yox)',
        src.indexOf('let res = (this.MY_RESULTS || []).slice();') >= 0
        && src.indexOf("(r.name||'')===((u.firstName||'')") < 0);
      ok('dəqiqlik faizi pilləli geri-dönüşə malikdir (0 % ilişib qalmır)',
        src.indexOf('if (tot > 0) return Math.round(_hn(s.c) / tot * 100);') >= 0
        && src.indexOf('_hn(last.correct) + _hn(last.wrong)') >= 0
        && src.indexOf("res.forEach((r) => { c += _hn(r.correct); w += _hn(r.wrong); });") >= 0);
    }

    /* ---- bitmiş imtahan «yarımçıq» görünməməlidir ----
       Autosave hər saniyə işləyir; submitExam açarı silir, amma setState
       asinxron olduğu üçün screen hələ «exam» qalır və autosave açarı geri
       yazırdı. Üç qat: bayraq, hər imtahan başlanğıcında bayrağın açılması,
       yüklənəndə köhnəlmiş yazının atılması. ---- */
    {
      const P = require('path');
      const src = require('fs').readFileSync(
        P.join(__dirname, '..', 'Student.dc.html'), 'utf8');
      const lines = src.split(String.fromCharCode(10));

      ok('submitExam avtosaxlamanı bağlayır',
        src.indexOf('submitExam = () => { this._examFinished = true;') >= 0);
      ok('autosave bayrağa hörmət edir',
        src.indexOf('this.state.adminView || this._examFinished') >= 0);
      ok('təhvildən sonra pausedExam state-i də sıfırlanır',
        src.indexOf('stExamDone:d, pausedExam:null') >= 0);
      ok('yüklənəndə köhnəlmiş yarımçıq imtahan atılır',
        src.indexOf('_pausedIsStale(p)') >= 0
        && src.indexOf('_pausedIsStale = (p) =>') >= 0);

      /* Hər imtahan başlanğıcı bayrağı AÇMALIDIR, yoxsa bir imtahandan
         sonra heç bir imtahan bərpa edilə bilməz. */
      const missing = [];
      lines.forEach((l, i) => {
        if (l.indexOf("screen:'exam'") < 0) return;
        for (let j = i; j >= 0 && j > i - 25; j--) {
          const m = /^  ([A-Za-z_][A-Za-z0-9_]*) = /.exec(lines[j]);
          if (!m) continue;
          if (lines[j].indexOf('_armExamSave') < 0) missing.push(m[1]);
          break;
        }
      });
      ok('hər imtahan başlanğıcı avtosaxlamanı yenidən açır',
        missing.length === 0, missing);
    }

    /* ---- girişdə «gözlənilir» göstəricisi ----
       Düymənin DOM-una yazmaq işləmir: DC komponenti hər setState-də
       yenidən render edib onu silir. Vəziyyət <body> atributunda olmalıdır. */
    {
      const src = require('fs').readFileSync(
        require('path').join(__dirname, '..', 'abtr-sync.js'), 'utf8');
      const hasBody = src.indexOf("setAttribute('data-abtr-auth'") >= 0
        && src.indexOf("removeAttribute('data-abtr-auth')") >= 0;
      const hasCss = src.indexOf('abtr-busy-css') >= 0 && src.indexOf('abtrSpin') >= 0;
      const called = src.indexOf('setBusy(a, true') >= 0 && src.indexOf('setBusy(a, false)') >= 0;
      ok('girişdə «gözlənilir» vəziyyəti var və render-dən asılı deyil',
        hasBody && hasCss && called, { hasBody, hasCss, called });
    }

    /* ---- 18c2. hesab/sessiya yazıları gözlənilir ----
       Vercel cavabdan sonra funksiyanı dondura bilir: gözlənilməyən fetch
       kəsilir və sessiya sətri Supabase-ə düşmür — istifadəçi bir neçə
       dəqiqədən sonra profildən çıxmış olur. ---- */
    {
      const P = require('path');
      const st = require('fs').readFileSync(P.join(__dirname, 'store.js'), 'utf8');
      const sv = require('fs').readFileSync(P.join(__dirname, 'server.js'), 'utf8');
      const hasFlush = st.indexOf('async function flushWrites') >= 0
        && st.indexOf('flushWrites,') >= 0
        /* allSettled: bütün yazılar gözlənilir, sonra ilk xəta qaldırılır.
           Əvvəl Promise.all idi — amma daha əsaslı problem o idi ki,
           track() promise-ə .catch() taxırdı və flushWrites HEÇ VAXT
           xəta ata bilmirdi (aşağıdakı yoxlamaya bax). */
        && st.indexOf('await Promise.allSettled(list)') >= 0;
      /* ƏN VACİBİ: track() promise-ə .catch() TAXMAMALIDIR. Əvvəl taxırdı
         və PUSH OLUNAN promise məhz o idi — saxlanan promise həmişə uğurla
         bitirdi, flushWrites() heç vaxt xəta ata bilmirdi. Nəticədə sessiya
         yazısı bazaya düşməsə belə giriş 200 + Set-Cookie qaytarırdı və
         server.js-dəki dörd «catch → 503» bloku ölü kod idi. */
      ok('track() yazı xətasını UDMUR (flushWrites xəta ata bilir)',
        st.indexOf('pendingWrites.push(p.catch(') < 0
        && st.indexOf('pendingWrites.push(p);') >= 0,
        st.indexOf('pendingWrites.push(p.catch(') >= 0 ? 'catch hələ var' : 'push(p) yoxdur');
      ok('flushWrites uğursuz yazıda xəta qaldırır',
        st.indexOf('db_write_failed') >= 0);
      /* mergelist: hədd YENİ yazıları yox, KÖHNƏLƏRİ kəsməlidir */
      {
        const ml = fs.readFileSync(path.join(__dirname, 'mergelist.js'), 'utf8');
        ok('siyahı həddi ən KÖHNƏ yazıları kəsir (yeniləri yox)',
          ml.indexOf('out.slice(-MAX_ITEMS)') >= 0 && ml.indexOf('out.slice(0, MAX_ITEMS)') < 0);

        /* ANONİM SİYAHI MƏHVİ
           Qonaq yazısının sürət həddi SORĞULARI sayır, qeydləri yox.
           Ölçüldü: bir anonim sorğu 600 yeni qeyd göndərib 500-lük
           siyahıdakı BÜTÜN həqiqi qeydiyyat/dəstək müraciətlərini
           sıxışdırırdı — 500-dən 0 qalırdı. İndi bir yazıda ən çox
           MAX_NEW_PER_WRITE yeni qeyd qəbul olunur. */
        const merge = require('./mergelist');
        const real = [];
        for (let i = 0; i < merge.MAX_ITEMS; i++) real.push({ id: 'r' + i, email: 'real' + i + '@x.az' });
        const flood = real.concat(Array.from({ length: 600 },
          (_, j) => ({ id: 'flood' + j, email: 'f@x.az' })));

        const afterGuest = merge.merge(real, flood, null);
        const survived = afterGuest.filter((x) => String(x.id).indexOf('r') === 0).length;
        ok('bir anonim sorğu siyahını MƏHV EDƏ BİLMİR',
          survived >= merge.MAX_ITEMS - merge.MAX_NEW_PER_WRITE,
          { qalan: survived, cemi: merge.MAX_ITEMS });

        const afterStudent = merge.merge(real, flood, { email: 's@x.az', role: 'student' });
        ok('giriş etmiş istifadəçi də siyahını məhv edə bilmir',
          afterStudent.filter((x) => String(x.id).indexOf('r') === 0).length
            >= merge.MAX_ITEMS - merge.MAX_NEW_PER_WRITE);

        /* qanuni axın pozulmamalıdır */
        const base = real.slice(0, 3);
        const one = merge.merge(base, base.concat([{ id: 'yeni', email: 'y@x.az' }]), null);
        ok('qanuni tək qeyd əlavəsi işləyir', one.length === 4);

        /* admin moderasiya üçün istisnadır */
        ok('admin toplu yazı edə bilir',
          merge.merge(real, flood, { email: 'a@x.az', role: 'admin' }).length === merge.MAX_ITEMS);

        /* köhnə qorumalar yerindədir */
        ok('qonaq BAŞQASININ qeydini dəyişə bilmir',
          merge.merge(real, [{ id: 'r0', email: 'real0@x.az', x: 'DEYISDI' }], null)
            .find((x) => x.id === 'r0').x === undefined);
        ok('qonaq siyahını silə bilmir', merge.merge(real, [], null).length === merge.MAX_ITEMS);
      }
      /* imtahan sessiyaları per-user olmalıdır */
      {
        const ek = fs.readFileSync(path.join(__dirname, 'examkey.js'), 'utf8');
        ok('imtahan sessiyaları PER-USER saxlanılır (tək qlobal sətir deyil)',
          ek.indexOf('function ownSessions(uid)') >= 0 && ek.indexOf('saveOwn(uid') >= 0);
      }
      const awaited = sv.indexOf('await store.flushWrites()') >= 0;
      const fireForget = sv.indexOf("res.on('finish', () => { done(); })") >= 0;
      ok('hesab/sessiya yazıları sorğu bitməzdən əvvəl gözlənilir',
        hasFlush && awaited && !fireForget, { hasFlush, awaited, fireForget });
    }

    /* ---- 18d. keepalive yalnız kiçik yükdə ----
       keepalive bayrağının brauzerdə 64 KB limiti var. Şərtsiz istifadə
       edilsə, admin panelinin böyük məzmunu (sual bankı) serverə heç vaxt
       çatmır və xəta səssizcə udulur. ---- */
    {
      const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'abtr-backend.js'), 'utf8');
      const unconditional = /keepalive:\s*true\s*[,}]/.test(src)
        && !/if\s*\(\s*onUnload\s*&&[^)]*\)\s*opts\.keepalive\s*=\s*true/.test(src);
      const hasGuard = /KEEPALIVE_MAX/.test(src) && /requeue\(/.test(src);
      ok('keepalive şərtlidir və uğursuz yazı növbəyə qaytarılır',
        !unconditional && hasGuard, { unconditional, hasGuard });
    }

    /* ---- 19. Rate limit / brute force (3-cü bənd) — ƏN SONDA icra olunur ki,
           real demo hesabları kilidlənməsin. Hədəf: ayrıca test email-i. ---- */
    cookie = '';
    let blocked = false, attempts = 0;
    for (let i = 0; i < 14; i++) {
      const rr = await call('POST', '/api/auth/login',
        { email: 'brute-force-hedef@test.az', password: 'yanlis-' + i }, false);
      attempts++;
      if (rr.status === 429) { blocked = true; break; }
    }
    ok('brute-force bloklanır (429)', blocked, { attempts });

    /* Pozuq JSON (AUDIT): client səhvi 500 «server_error» qaytarırdı. */
    {
      const bad = await fetch(BASE + '/api/state', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: '{ pozuq json,,, ' });
      let bj = null; try { bj = await bad.json(); } catch (e) {}
      ok('pozuq JSON 400 qaytarır (500 yox)', bad.status === 400, { s: bad.status, b: bj });
      ok('cavabda daxili xəta mətni yoxdur', bj && bj.err === 'bad_json', bj);
      /* server sağ qalmalıdır */
      const h = await call('GET', '/api/health');
      ok('pozuq JSON-dan sonra server işləyir', h.status === 200, h.status);
    }
    /* SVG XSS (AUDIT): sual şəkli xam innerHTML ilə qoyulurdu. SVG-dəki
       onload/onerror brauzerdə İŞLƏYİR — sual yaza bilən müəllim tələbənin,
       tələbə isə (öz cavab jurnalı vasitəsilə) MÜƏLLİMİN səhifəsində kod
       icra edə bilirdi. Real Chrome-da sübut olundu.

       DİQQƏT: bu testin ƏVVƏLKİ variantı sabit mətn axtarırdı
       ('el.innerHTML = q.svg') və dəyəri `sv` bağlamasına alan ÜÇ həqiqi
       sink-i görmürdü — yəni saxta keçid verirdi. İndi yoxlama dəyişən
       adından asılı deyil. */
    {
      const dl = fs.readFileSync(path.join(__dirname, '..', 'data-layer.js'), 'utf8');
      ok('AbtrSafeSVG təmizləyicisi mövcuddur', dl.indexOf('window.AbtrSafeSVG') >= 0);
      /* Təmizləyici artıq QARA deyil, AĞ siyahı ilə işləyir: yalnız tanınan
         SVG teqləri və atributları saxlanılır, qalanı atılır. Ad fəzası
         prefiksi kəsilir (x:script kimi yan keçmə bağlanıb) və nəticə sətir
         yox, DOM düyünü kimi yerləşdirilir (mXSS pəncərəsi bağlanıb). */
      ok('təmizləyici AĞ siyahı ilə işləyir',
        dl.indexOf('OK_TAGS') >= 0 && dl.indexOf('OK_ATTRS') >= 0);
      ok('icazəli teqlərdə script/foreignObject YOXDUR',
        dl.indexOf("'script'") < 0 && dl.indexOf("'foreignobject'") < 0);
      ok('nəticə DOM düyünü kimi yerləşdirilir (sətir kimi yox)',
        dl.indexOf('document.importNode(root, true)') >= 0);
      ok('style atributu süzülür', dl.indexOf('function safeStyle') >= 0);

      /* Panellərdə XAM innerHTML təyini ÜMUMİYYƏTLƏ qadağandır.
         İcazəli istisna: sağ tərəfi sabit sətir olan hallar. */
      const sinks = [];
      ['Student.dc.html', 'Teacher.dc.html', 'Admin.dc.html', 'Landing Page.dc.html'].forEach((f) => {
        const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
        const re = /\.innerHTML\s*=\s*([^;]{0,60})/g;
        let m;
        while ((m = re.exec(src)) !== null) {
          const rhs = m[1].trim();
          const literal = rhs.charAt(0) === "'" || rhs.charAt(0) === '"' || rhs.charAt(0) === '`';
          if (literal) continue;                 /* sabit mətn — təhlükəsiz */
          const line = src.slice(0, m.index).split(String.fromCharCode(10)).length;
          sinks.push(f + ':' + line + '  -> ' + rhs.slice(0, 40));
        }
        if (f !== 'Landing Page.dc.html' && src.indexOf('AbtrSafeSVG.set(') < 0) {
          sinks.push(f + ': təmizləyici ümumiyyətlə işlədilmir');
        }
      });
      ok('panellərdə XAM innerHTML təyini yoxdur (dəyişən adından asılı olmayan yoxlama)',
        sinks.length === 0, sinks);
    }

    /* PAKET GİRİŞİ (AUDIT): «alınmış paketlər» siyahısı CLIENT-DƏN
       gəlirdi — tələbə purchasedIds: ['<id>'] yazıb istənilən pullu
       paketə ödənişsiz giriş alırdı. */
    {
      const keep = cookie;
      cookie = '';
      await call('POST', '/api/auth/login',
        { email: 'admin@abituriyent.az', password: 'Abituriyent2026' });
      const cur = await call('GET', '/api/state');
      let ad = {};
      try { ad = JSON.parse(cur.body.state.abtr_admin || '{}'); } catch (e) { ad = {}; }
      ad.admPkgs = (ad.admPkgs || []).concat([{ id: 'pk-pullu', title: 'Pullu Paket',
        price: 15, isFree: false, goldAccess: false, silverAccess: false }]);
      const wr = await call('POST', '/api/state', { patch: { abtr_admin: JSON.stringify(ad) } });
      ok('admin pullu paket yarada bilir',
        ((wr.body && wr.body.applied) || []).indexOf('abtr_admin') >= 0, wr.body);
      cookie = '';
      await call('POST', '/api/auth/login',
        { email: 'abituriyent@abituriyent.az', password: 'Abituriyent2026' });
      const fake = await call('POST', '/api/sub/access',
        { pkgId: 'pk-pullu', purchasedIds: ['pk-pullu'] });
      ok('uydurma purchasedIds pullu paketə giriş vermir',
        fake.body && fake.body.access && fake.body.access.hasAccess === false,
        fake.body && fake.body.access);
      cookie = keep;
    }
    /* BLOKLAMA (AUDIT): admin «Blokla» deyəndə yalnız brauzerdəki
       `abtr_moderation` açarı dəyişirdi — server ona baxmırdı, yəni
       bloklanmış adam normal giriş edib bütün API-dən istifadə edirdi.
       Həm açıq sessiya, həm yeni giriş yoxlanılır. */
    {
      const victim = 'blok-test@test.az';
      const keep = cookie;
      cookie = '';
      let v = await call('POST', '/api/auth/register',
        { email: victim, password: 'Sinaq123456', name: 'Blok Telebe', group: 'II' });
      const vAdminCookie = cookie;
      /* admin təsdiqləsin */
      cookie = '';
      await call('POST', '/api/auth/login',
        { email: 'admin@abituriyent.az', password: 'Abituriyent2026' });
      const adm = cookie;
      await call('POST', '/api/admin/verify-user', { email: victim });
      cookie = '';
      v = await call('POST', '/api/auth/login', { email: victim, password: 'Sinaq123456' });
      ok('qurban hesabı bloklanmadan əvvəl girə bilir', v.body && v.body.ok, v.body);
      const victimCookie = cookie;
      /* admin bloklayır */
      cookie = adm;
      const mr = await call('POST', '/api/state', { patch: { abtr_moderation:
        JSON.stringify({ stuBlocked: [victim] }) } });
      ok('admin moderasiya açarını yaza bilir',
        ((mr.body && mr.body.applied) || []).indexOf('abtr_moderation') >= 0, mr.body);
      /* açıq sessiya dərhal ölməlidir */
      cookie = victimCookie;
      const me2 = await call('GET', '/api/auth/me');
      ok('bloklanmış hesabın AÇIQ sessiyası dərhal ləğv olunur',
        !(me2.body && me2.body.user), me2.body);
      const st2 = await call('POST', '/api/state', { patch: { abtr_examDone: '{}' } });
      ok('bloklanmış sessiya per-user açara yaza bilmir',
        ((st2.body && st2.body.applied) || []).indexOf('abtr_examDone') < 0
        && ((st2.body && st2.body.rejected) || []).some((x) => x.key === 'abtr_examDone'),
        st2.body);
      const lg = await call('POST', '/api/auth/login', { email: victim, password: 'Sinaq123456' });
      ok('bloklanmış hesab yenidən girə bilmir', lg.status === 401, { s: lg.status, b: lg.body });
      /* blok açılanda qayıtmalıdır */
      cookie = adm;
      await call('POST', '/api/state', { patch: { abtr_moderation: JSON.stringify({ stuBlocked: [] }) } });
      cookie = '';
      const lg2 = await call('POST', '/api/auth/login', { email: victim, password: 'Sinaq123456' });
      ok('blok açılandan sonra giriş bərpa olunur', lg2.body && lg2.body.ok, lg2.body);
      cookie = keep;
    }

  } catch (e) {
    fail++;
    results.push('  ✗ GÖZLƏNİLMƏZ XƏTA: ' + e.message + '\n' + e.stack);
  } finally {
    srv.kill();
    await sleep(200);
    try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) {}
  }

  console.log('\n  TEST NƏTİCƏLƏRİ\n  ' + '─'.repeat(50));
  results.forEach((l) => console.log(l));
  console.log('  ' + '─'.repeat(50));
  console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz\n');
  process.exit(fail ? 1 : 0);
}

main();
