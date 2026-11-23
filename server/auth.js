'use strict';
/* =========================================================================
   Auth — scrypt parol hash-i + server sessiyaları (httpOnly cookie)
   AUDIT-001 həlli: rol artıq URL parametrindən deyil, sessiyadan gəlir.
   ========================================================================= */

const crypto = require('crypto');
const store = require('./store');
const { config } = require('./config');

const SESSION_TTL = 1000 * 60 * 60 * 24 * config.SESSION_TTL_DAYS;
/* HTTPS-də __Host- prefiksi: cookie yalnız bu host-a, yalnız Secure, Path=/ */
const COOKIE = config.HTTPS ? '__Host-abtr_sid' : 'abtr_sid';

function hashPassword(password, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const h = crypto.scryptSync(String(password), s, 64).toString('hex');
  return { salt: s, hash: h };
}

function verifyPassword(password, salt, hash) {
  try {
    const h = crypto.scryptSync(String(password), salt, 64);
    const known = Buffer.from(hash, 'hex');
    return h.length === known.length && crypto.timingSafeEqual(h, known);
  } catch (e) { return false; }
}

function newToken() { return crypto.randomBytes(32).toString('hex'); }
function newId() { return 'u_' + crypto.randomBytes(9).toString('hex'); }

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie;
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

/* Mövcud hesab üçün yeni sessiya açır (parol dəyişimindən sonra
   köhnələr bağlanır, cari cihaz isə panelində qalır). */
function newSession(uid) {
  const token = newToken();
  store.putSession(token, uid, SESSION_TTL);
  return token;
}

function sessionCookie(token, maxAgeMs) {
  const parts = [
    COOKIE + '=' + token,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=' + Math.floor((maxAgeMs || SESSION_TTL) / 1000)
  ];
  /* HTTPS-də cookie şəbəkədə açıq getməsin */
  if (config.HTTPS) parts.push('Secure');
  return parts.join('; ');
}

function clearCookie() {
  return COOKIE + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' + (config.HTTPS ? '; Secure' : '');
}

/* Sorğudan cari istifadəçi (yoxdursa null) */
/* Bloklama/silinmə YALNIZ brauzerdə saxlanılırdı (`abtr_moderation`,
   AbtrMod). Server ona heç vaxt baxmırdı, yəni admin «Blokla» düyməsini
   basandan sonra da həmin adam normal giriş edir və bütün API-dən
   istifadə edə bilirdi — blok sadəcə öz panelinin görünüşü idi.
   İndi qərar SERVERDƏ verilir. Açar ADMIN_WRITE-dır, yəni yalnız admin
   dəyişə bilər. */
function moderationStatus(email) {
  const em = String(email || '').trim().toLowerCase();
  if (!em) return 'active';
  let o = null;
  try { o = store.readJSON('abtr_moderation', {}, null, false); } catch (e) { o = null; }
  if (!o || typeof o !== 'object') return 'active';
  const has = (k) => Array.isArray(o[k]) && o[k].some((x) =>
    String(x || '').trim().toLowerCase() === em);
  if (has('stuDeleted') || has('tchDeleted')) return 'deleted';
  if (has('stuBlocked') || has('tchBlocked')) return 'blocked';
  return 'active';
}
/* Admin «Dayandır» (suspend) — abtr_userOv[`u:<email>`].suspended. Blokdan
   yumşaqdır, amma ARTIQ SERVERDƏ məcburidir: dayandırılmış istifadəçi giriş
   edə bilmir və açıq sessiyası ləğv olunur. Açar ADMIN_WRITE (yalnız admin). */
function isSuspended(email) {
  const em = String(email || '').trim().toLowerCase();
  if (!em) return false;
  let o = null;
  try { o = store.readJSON('abtr_userOv', {}, null, false); } catch (e) { o = null; }
  if (!o || typeof o !== 'object') return false;
  const rec = o['u:' + em];
  return !!(rec && rec.suspended);
}
function currentUser(req) {
  const cookies = parseCookies(req);
  let token = cookies[COOKIE];
  if (!token) {
    const a = req.headers.authorization || '';
    if (a.startsWith('Bearer ')) token = a.slice(7).trim();
  }
  if (!token) return null;
  const sess = store.getSession(token);
  if (!sess) return null;
  const acc = store.accountById(sess.uid);
  if (!acc) return null;
  /* Bloklama yalnız login-də yoxlanılırdı: admin hesabı bloklayandan sonra
     həmin adamın AÇIQ sessiyası TTL bitənə qədər (günlərlə) tam səlahiyyətlə
     işləməyə davam edirdi. İndi sessiya dərhal ləğv olunur. */
  if (acc.status === 'blocked' || moderationStatus(acc.email) !== 'active'
      || (acc.role !== 'admin' && isSuspended(acc.email))) {
    try { store.dropSession(token); } catch (e) {}
    return null;
  }
  return { token, id: acc.id, email: acc.email, role: acc.role, name: acc.name || '', account: acc };
}

function publicAccount(acc) {
  if (!acc) return null;
  return {
    id: acc.id, email: acc.email, role: acc.role, name: acc.name || '',
    firstName: acc.firstName || '', lastName: acc.lastName || '',
    phone: acc.phone || '', group: acc.group || '', gender: acc.gender || '',
    subject: acc.subject || '', school: acc.school || '', grade: acc.grade || '',
    teacherCode: acc.teacherCode || '', status: acc.status || 'active',
    emailVerified: acc.emailVerified === true,
    createdAt: acc.createdAt
  };
}

/* Müəllim kodu: tələbələr qeydiyyatda bu kodu yazaraq müəllimə bağlanır.
   Format: 3 hərf + 4 rəqəm (məs. MCB-2481). Unikallıq yoxlanılır. */
const AZ_MAP = { 'Ə':'E','Ü':'U','Ö':'O','Ğ':'G','Ş':'S','Ç':'C','İ':'I','I':'I' };

function makeTeacherCode(acc) {
  const raw = String(acc.name || acc.email || '');
  const ascii = raw.toUpperCase().replace(/[ƏÜÖĞŞÇİ]/g, (c) => AZ_MAP[c] || c);
  const letters = ascii.replace(/[^A-Z]/g, '');
  const base = (letters.slice(0, 3) || 'TCH').padEnd(3, 'X');

  const taken = new Set(
    Object.values(store.accounts())
      .map((a) => String(a.teacherCode || '').toUpperCase())
      .filter(Boolean)
  );

  for (let i = 0; i < 50; i++) {
    const code = base + '-' + String(1000 + crypto.randomInt(9000));
    if (!taken.has(code)) return code;
  }
  /* Ehtiyat yol ƏVVƏL  idi: eyni millisaniyədə qeydiyyatdan
     keçən iki müəllim EYNİ kodu alırdı və /api/teacher/join sonra kodu
     Array.find ilə tapıb TƏSADÜFİ müəllimə bağlayırdı. Unikallıq yoxlaması
     onsuz da yalnız yaddaşdakı siyahıya görədir (çox nüsxəli mühitdə
     tam zəmanət vermir), ona görə ehtiyat yol TƏSADÜFİ olmalıdır.
     Bazada da şərti unikal indeks tövsiyə olunur — supabase/hardening.sql. */
  return base + '-' + String(1000 + crypto.randomInt(9000))
    + crypto.randomBytes(2).toString('hex').toUpperCase();
}

function normalizeEmail(v) {
  return String(v == null ? '' : v).trim().replace(/^<+|>+$/g, '').trim().toLowerCase();
}


/* SERVER DAXİLİ hesab yaradıcısı — rolu sərbəst təyin edir (seed, admin).
   HTTP marşrutundan ÇAĞIRILMIR: /api/auth/register yalnız register()-i işlədir. */
function createAccount(input, role) {
  const r = register(Object.assign({}, input, { role: 'student' }));
  if (!r.ok) return r;
  const want = ['student', 'teacher', 'admin'].includes(role) ? role : 'student';
  if (want !== r.account.role) {
    r.account.role = want;
    if (want === 'teacher' && !r.account.teacherCode) r.account.teacherCode = makeTeacherCode(r.account);
    store.putAccount(r.account);
  }
  return r;
}

function register(input) {
  /* Email tez-tez yer tutucu ilə birlikdə kopyalanır: <ad@domen.az>.
     Bucaqlı mötərizələri və artıq boşluqları təmizləyirik. */
  const email = normalizeEmail(input.email);
  const password = String(input.password || '');
  /* TƏHLÜKƏSİZLİK: rol client-dən GƏLMİR.
     Əvvəl `input.role` olduğu kimi qəbul edilirdi — istənilən şəxs
     {"role":"admin"} göndərib ADMIN hesabı yarada bilirdi (tam platforma
     ələ keçirmə). Açıq qeydiyyatda yalnız tələbə və müəllim ola bilər.
     Server daxili çağırışlar (seed) createAccount() işlədir. */
  /* MÜƏLLİM ROLU QEYDİYYATDA VERİLMİR. Əvvəl `teacher` sərbəst seçilə
     bilirdi: istənilən adam müəllim kimi girib admin sual bankının 363
     sualını DÜZGÜN CAVABLARI ilə alırdı. İndi hesab həmişə tələbə yaranır,
     müəllim istəyi yalnız QEYD olunur — rolu admin verir
     (/api/admin/set-role, «E-poçt təsdiqi» ekranındakı düymə).
     Diqqət: e-poçt təsdiqi və ya domen qoşulması rolu VERMİR. */
  const asked = String(input.role || '').trim();
  const role = 'student';
  const requestedRole = asked === 'teacher' ? 'teacher' : '';

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, err: 'invalid_email' };
  if (password.length < 6) return { ok: false, err: 'weak_password' };
  if (store.accountByEmail(email)) return { ok: false, err: 'email_taken' };

  const { salt, hash } = hashPassword(password);
  const name = String(input.name || '').trim();
  const sp = name.split(/\s+/).filter(Boolean);

  const acc = {
    id: newId(), email, role, salt, hash,
    name,
    firstName: input.firstName || sp[0] || '',
    lastName: input.lastName || sp.slice(1).join(' ') || '',
    phone: input.phone || '', group: input.group || '', gender: input.gender || 'm',
    subject: input.subject || '', school: input.school || '', grade: input.grade || '',
    teacherCode: String(input.teacherCode || '').trim().toUpperCase(),
    requestedRole,
    status: 'active',
    emailVerified: false,
    verifyHash: null, verifyExp: null, verifiedAt: null,
    createdAt: new Date().toISOString()
  };
  /* Müəllim kodsuz qeydiyyatdan keçirsə, kodu özümüz veririk */
  if (acc.role === 'teacher' && !acc.teacherCode) acc.teacherCode = makeTeacherCode(acc);
  store.putAccount(acc);
  return { ok: true, account: acc };
}

function login(email, password) {
  const acc = store.accountByEmail(normalizeEmail(email));
  if (!acc) return { ok: false, err: 'no_such_user' };
  if (acc.status === 'blocked') return { ok: false, err: 'blocked' };
  {
    const ms = moderationStatus(acc.email);
    if (ms !== 'active') return { ok: false, err: ms };
  }
  if (acc.role !== 'admin' && isSuspended(acc.email)) return { ok: false, err: 'suspended' };
  if (!verifyPassword(password, acc.salt, acc.hash)) return { ok: false, err: 'bad_password' };
  /* Parol düzgündür, amma e-poçt təsdiqlənməyib */
  if (!require('./verify').isVerified(acc)) {
    return { ok: false, err: 'email_not_verified', email: acc.email };
  }
  const token = newToken();
  store.putSession(token, acc.id, SESSION_TTL);
  return { ok: true, token, account: acc };
}

/* Onboarding tokeni — VƏZİYYƏTSİZ (stateless) imzalı token.
   «Siz kimsiniz?» ekranı üçün hesab YARADILMIR; token yalnız Google ilə
   təsdiqlənmiş e-poçtu daşıyır. Serverless-də (Vercel) bir sorğuda yazılan
   müvəqqəti sahə növbəti sorğuda itirdiyi (və Supabase sütunu olmadığı) üçün
   hesaba bağlı token işləmirdi — imzalı token bu problemi aradan qaldırır və
   artıq yazı/sütun tələb etmir (baza xətası yox). Açar server-only Supabase
   service-role açarıdır (stabil, brauzerə getmir). */
const ONB_TTL_MS = 10 * 60 * 1000;
function onbSecret() {
  return String(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.ABTR_ONB_SECRET || 'abtr-onb-local-v1');
}
function _b64u(buf) { return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function _b64uDecode(s) { return Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64'); }
function issueOnbToken(email, name) {
  const body = _b64u(JSON.stringify({ e: normalizeEmail(email), n: String(name || ''), x: Date.now() + ONB_TTL_MS }));
  const sig = _b64u(crypto.createHmac('sha256', onbSecret()).update(body).digest());
  return body + '.' + sig;
}
function verifyOnbToken(token) {
  const t = String(token || ''); const i = t.indexOf('.');
  if (i < 0) return null;
  const body = t.slice(0, i), sig = t.slice(i + 1);
  const exp = _b64u(crypto.createHmac('sha256', onbSecret()).update(body).digest());
  let a, b;
  try { a = Buffer.from(sig); b = Buffer.from(exp); } catch (e) { return null; }
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let obj = null;
  try { obj = JSON.parse(_b64uDecode(body).toString('utf8')); } catch (e) { return null; }
  if (!obj || !obj.e || !obj.x || Number(obj.x) < Date.now()) return null;
  return { email: obj.e, name: obj.n || '' };
}

/* Google ilə təsdiqlənmiş e-poçt üçün yeni hesab obyekti (təsadüfi parol). */
function _newGoogleAccount(em, name, extra) {
  const nm = String(name || '').trim();
  const sp = nm.split(/\s+/).filter(Boolean);
  const { salt, hash } = hashPassword(crypto.randomBytes(24).toString('hex'));
  return Object.assign({
    id: newId(), email: em, salt, hash,
    name: nm, firstName: sp[0] || '', lastName: sp.slice(1).join(' ') || '',
    phone: '', group: '', gender: 'm', school: '', grade: '', teacherCode: '',
    subject: '', requestedRole: '', status: 'active',
    emailVerified: true, verifyHash: null, verifyExp: null, verifiedAt: new Date().toISOString(),
    google: true, createdAt: new Date().toISOString()
  }, extra || {});
}

/* Google Sign-In: e-poçt Google tərəfindən təsdiqlənib. Hesab varsa giriş.
   Yeni hesab:
     • roleChoice='teacher' (Qeydiyyat forması) → requestedRole=teacher, admin
       təsdiqinə qədər gözləmədə (sessiya yox);
     • roleChoice='student' (Qeydiyyat forması) → aktiv tələbə, sessiya;
     • roleChoice boş (Daxil ol forması) → HESAB YARADILMIR; imzalı onbToken
       qaytarılır, client «Siz kimsiniz?» ekranını göstərir, rol seçiləndən
       sonra hesab yaradılır.
   Rol client-dən yalnız İSTƏK kimi gəlir — müəllim dərhal müəllim olmur. */
function loginGoogle(email, name, opts) {
  const em = normalizeEmail(email);
  if (!em || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return { ok: false, err: 'invalid_email' };
  const choice = String((opts && opts.roleChoice) || '').trim();
  const wantTeacher = choice === 'teacher';
  const wantStudent = choice === 'student';
  const wantSubject = String((opts && opts.subject) || '').trim();
  let acc = store.accountByEmail(em);
  const isNew = !acc;
  if (acc) {
    if (acc.status === 'blocked') return { ok: false, err: 'blocked' };
    const ms = moderationStatus(acc.email);
    if (ms !== 'active') return { ok: false, err: ms };
    if (!acc.emailVerified) {
      acc.emailVerified = true; acc.verifiedAt = new Date().toISOString();
      acc.verifyHash = null; acc.verifyExp = null; store.putAccount(acc);
    }
    /* Köhnə «onboarding» hesabı (əvvəlki versiyadan qalıb) — rol hələ yoxdur,
       «Siz kimsiniz?» ekranına yönləndiririk; rol seçiləndə həmin hesab
       finalize olunur. Sessiya yox. */
    if (acc.role === 'onboarding' || acc.status === 'onboarding') {
      return { ok: true, needRole: true, onbToken: issueOnbToken(em, acc.name || name), account: acc, isNew: false };
    }
    /* Müəllim istəyi qeyd olunub, amma admin hələ təsdiqləməyib — panelə
       buraxmırıq, «gözləmədə» cavabı qaytarırıq (sessiya açmırıq). */
    if (acc.role !== 'teacher' && String(acc.requestedRole || '') === 'teacher') {
      return { ok: true, pendingTeacher: true, account: acc, isNew: false };
    }
  } else {
    if (wantTeacher) {
      acc = _newGoogleAccount(em, name, { role: 'student', subject: wantSubject || 'Kimya', requestedRole: 'teacher' });
      store.putAccount(acc);
      return { ok: true, pendingTeacher: true, account: acc, isNew: true };
    }
    if (wantStudent) {
      acc = _newGoogleAccount(em, name, { role: 'student' });
      store.putAccount(acc);
    } else {
      /* Rol seçilməyib (Daxil ol forması) → HESAB YARADILMIR, imzalı token
         qaytarılır. Heç bir yazı yoxdur (baza xətası riski yoxdur). */
      return { ok: true, needRole: true, onbToken: issueOnbToken(em, name), isNew: true };
    }
  }
  const token = newToken();
  store.putSession(token, acc.id, SESSION_TTL);
  return { ok: true, token, account: acc, isNew };
}

/* Onboarding rol seçimini tətbiq edir. Kimlik imzalı token-dən gəlir (Google
   ilə təsdiqlənmiş) — rol/e-poçt client-dən ETİBAR EDİLMİR. Token etibarlıdırsa
   hesab yaradılır (yoxdursa) və ya mövcud «onboarding» hesabı finalize olunur:
   teacher → requestedRole, admin təsdiqinə gözləmədə; student → aktiv+sessiya. */
function onboardRole(onbToken, roleChoice) {
  const payload = verifyOnbToken(onbToken);
  if (!payload) return { ok: false, err: 'invalid' };
  const em = normalizeEmail(payload.email);
  if (!em) return { ok: false, err: 'invalid' };
  const ms = moderationStatus(em);
  if (ms !== 'active') return { ok: false, err: ms };
  let acc = store.accountByEmail(em);
  if (acc && acc.status === 'blocked') return { ok: false, err: 'blocked' };
  const teacher = String(roleChoice || '').trim() === 'teacher';
  if (!acc) {
    acc = _newGoogleAccount(em, payload.name, teacher ? { role: 'student', subject: 'Kimya', requestedRole: 'teacher' } : { role: 'student' });
  } else {
    acc.role = 'student'; acc.status = 'active';
    acc.requestedRole = teacher ? 'teacher' : '';
    if (teacher && !acc.subject) acc.subject = 'Kimya';
    if (!acc.emailVerified) { acc.emailVerified = true; acc.verifiedAt = new Date().toISOString(); }
  }
  store.putAccount(acc);
  if (teacher) return { ok: true, pendingTeacher: true, account: acc };
  const token = newToken();
  store.putSession(token, acc.id, SESSION_TTL);
  return { ok: true, token, account: acc };
}

function setPassword(acc, password) {
  const { salt, hash } = hashPassword(password);
  acc.salt = salt; acc.hash = hash;
  store.putAccount(acc);
  return true;
}

module.exports = {
  newSession,
  SESSION_TTL, COOKIE, normalizeEmail, makeTeacherCode, createAccount,
  hashPassword, verifyPassword, newToken, newId,
  parseCookies, sessionCookie, clearCookie,
  currentUser, publicAccount, register, login, loginGoogle, onboardRole, setPassword
};
