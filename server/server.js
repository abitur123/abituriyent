'use strict';
/* =========================================================================
   Abituriyent — backend (sıfır asılılıq, Node >= 18)
   -------------------------------------------------------------------------
     • statik fayl serveri (.dc.html panelləri)
     • GET  /api/state           → istifadəçinin tam state snapshot-u
     • POST /api/state           → batch yazı (debounce ilə client-dən)
     • SSE  /api/events          → canlı sinxronizasiya
     • /api/auth/*               → register / login / logout / me
     • /api/sub/*, /api/earn/*   → server-authoritative billing
     • /api/exam/*               → server tərəfi DİM qiymətləndirmə
   ========================================================================= */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const store = require('./store');
const auth = require('./auth');
const keys = require('./keys');
const billing = require('./billing');
const scoring = require('./scoring');
const seed = require('./seed');
const { config, assertProductionSafe, productionWarnings } = require('./config');
const rl = require('./ratelimit');
const ai = require('./ai');
const aiusage = require('./aiusage');
const aianalyze = require('./aianalyze');
const mergelist = require('./mergelist');
const results = require('./results');
const JOIN_KEY = 'abtr_joinReqs';
const ledger = require('./ledger');
const subs = require('./subs');
const uploads = require('./uploads');
const examkey = require('./examkey');
const readscope = require('./readscope');
const payments = require('./payments');
const adminperms = require('./adminperms');
const regrade = require('./regrade');
const qversions = require('./qversions');
const qanalytics = require('./qanalytics');
const reconcile = require('./reconcile');
const settingsMod = require('./settings');
const csvsafe = require('./csvsafe');
const importer = require('./importer');
const backup = require('./backup');
const lifecycle = require('./lifecycle');
const monitor = require('./monitor');
const verify = require('./verify');
const duel = require('./duel');
const specialty = require('./specialty');
const verifyPage = require('./verify-page');
const pwreset = require('./pwreset');
const resetPage = require('./reset-page');
const mailer = require('./mailer');

const ROOT = path.resolve(__dirname, '..');
const PORT = config.PORT;
const HOST = config.HOST;

/* Production konfiqurasiya yoxlaması.
   ⚠ Serverless-də process.exit() BÜTÜN funksiyanı öldürür və istifadəçi
   yalnız FUNCTION_INVOCATION_FAILED görür — səbəb bilinmir.
   Ona görə: adi serverdə dayandırırıq, serverless-də hər sorğuya
   səbəbi izah edən 503 qaytarırıq. */
const CONFIG_ERRORS = assertProductionSafe();
/* Xəbərdarlıqlar trafiki kəsmir — yalnız loga düşür və /api/health-də
   görünür ki, problem gözdən qaçmasın. */
const CONFIG_WARNINGS = productionWarnings();
if (CONFIG_WARNINGS.length) {
  console.warn('\n  KONFİQURASİYA XƏBƏRDARLIĞI');
  CONFIG_WARNINGS.forEach((w) => console.warn('  ! ' + w));
  console.warn('');
}
if (CONFIG_ERRORS.length) {
  console.error('  PRODUCTION KONFİQURASİYA XƏTASI');
  console.error('  ' + '─'.repeat(50));
  CONFIG_ERRORS.forEach((e) => console.error('  ✗ ' + e));
  console.error('  ' + '─'.repeat(50));
}
/* Supabase rejimində (Vercel) state hər sorğuda hydrate() ilə yüklənir —
   burada fayl bazasını açmaq və ya lock almaq OLMAZ. */
if (!store.isRemote()) {
  store.load();
  seed.ensure();
  /* Dövri yedək (10-cu bənd) */
  setInterval(() => store.backup(), config.BACKUP_EVERY_MS).unref();
  /* Ödənilməmiş sifarişləri bağla */
  setInterval(() => payments.expireStale(), 5 * 60 * 1000).unref();
}

/* ---------------- SSE abunəçiləri ---------------- */
const clients = new Set();
/* Eyni vaxtda saxlanılan SSE bağlantısının sayı */
const MAX_SSE_CLIENTS = Number(process.env.ABTR_MAX_SSE || 200);

function broadcast(event, data, exceptId) {
  const payload = 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
  for (const c of clients) {
    if (exceptId && c.id === exceptId) continue;
    try { c.res.write(payload); } catch (e) { clients.delete(c); }
  }
}

/* ---------------- köməkçilər ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
};

function send(res, code, body, headers) {
  const h = Object.assign({ 'Cache-Control': 'no-store' }, headers || {});
  res.writeHead(code, h);
  res.end(body);
}
function json(res, code, obj, headers) {
  send(res, code, JSON.stringify(obj), Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers || {}));
}

function readBody(req, limit = config.BODY_MAX_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = []; let over = false;
    req.on('data', (c) => {
      if (over) return;                 /* həddi aşıb — daha yığmırıq */
      size += c.length;
      if (size > limit) {
        /* ƏVVƏL burada req.destroy() vardı: soket dərhal bağlanır və 413
           cavabı istifadəçiyə ÇATMIRDI — panel «fayl çox böyükdür» əvəzinə
           şəbəkə xətası göstərirdi (sınaqda status 0 qayıtdı). İndi qalan
           məlumat sadəcə atılır, soket cavab yazılana qədər açıq qalır. */
        over = true;
        req.__overflow = true;
        reject(new Error('payload_too_large'));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(new Error('bad_json')); }
    });
    req.on('error', reject);
  });
}

/* Xam gövdə — provayder imzası ORİJİNAL bayt ardıcıllığı üzərində hesablanır,
   JSON.parse/stringify dövrü imzanı pozardı. */
function readRaw(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = []; let over = false;
    req.on('data', (c) => {
      if (over) return;                 /* həddi aşıb — daha yığmırıq */
      size += c.length;
      if (size > limit) {
        /* ƏVVƏL burada req.destroy() vardı: soket dərhal bağlanır və 413
           cavabı istifadəçiyə ÇATMIRDI — panel «fayl çox böyükdür» əvəzinə
           şəbəkə xətası göstərirdi (sınaqda status 0 qayıtdı). İndi qalan
           məlumat sadəcə atılır, soket cavab yazılana qədər açıq qalır. */
        over = true;
        req.__overflow = true;
        reject(new Error('payload_too_large'));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/* Təhlükəsizlik başlıqları — hər cavabda */
function securityHeaders(isHtml) {
  const h = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'SAMEORIGIN',
    'Permissions-Policy': 'geolocation=(), microphone=(), camera=()'
  };
  if (config.HTTPS) h['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  /* «same-origin-allow-popups»: Google Sign-In popup-u credential-i əsas
     pəncərəyə window.postMessage ilə geri ötürür. Sırf «same-origin» bu
     əlaqəni kəsir → hesab seçəndən sonra callback işləmir («ağ ekran»).
     «allow-popups» izolyasiyanı saxlayır, amma öz açdığımız popup-la
     əlaqəyə icazə verir. */
  if (isHtml) h['Cross-Origin-Opener-Policy'] = 'same-origin-allow-popups';
  /* ---------------- Məzmun Təhlükəsizliyi Siyasəti (CSP) ----------------
     Bu, XSS-in NƏTİCƏSİNİ məhdudlaşdıran qatdır: sinklər onsuz da
     bağlanıb (SVG təmizləyicisi, şablon bağlamalarının qaçırılması),
     amma bir sink qaçsa belə hücumçu nə edə bilməz —

       script-src 'self'  → XARİCİ skript yüklənmir
       connect-src 'self' → oğurlanan məlumat kənara göndərilmir
       object-src 'none'  → plagin/flash injeksiyası yoxdur
       base-uri 'none'    → <base> ilə bütün nisbi ünvanları oğurlamaq yoxdur
       form-action 'self' → forma başqa saytа göndərilmir

     'unsafe-inline' və 'unsafe-eval' MƏCBURDUR: Design Component runtime
     şablonları işlədərkən Function() qurur, panellər isə 100% sətiriçi
     stil və sətiriçi <script> ilə yazılıb — DİZAYN DONDURULUB, ona görə
     nonce/hash tətbiqi markup-u dəyişməyi tələb edərdi.
     Buna baxmayaraq yuxarıdakı beş direktiv real hücum yollarını bağlayır.

     img-src-də https: var: yüklənmiş şəkillər Supabase Storage-ın
     ictimai ünvanından gəlir. frame-src yalnız xəritə üçündür.
     Ölçüldü: hər dörd paneldə CSP pozuntusu YOXDUR. */
  if (isHtml) {
    h['Content-Security-Policy'] = [
      "default-src 'self'",
      /* accounts.google.com — Google Sign-In (GIS). Başqa xarici host yoxdur. */
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://accounts.google.com",
      "style-src 'self' 'unsafe-inline' https://accounts.google.com https://fonts.googleapis.com",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data: https://fonts.gstatic.com",
      "media-src 'self' data: blob:",
      "connect-src 'self' https://accounts.google.com",
      "frame-src https://www.openstreetmap.org https://accounts.google.com",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'self'"
    ].join('; ');
  }
  return h;
}

/* ---------------- yüklənmiş fayllar ---------------- */
function serveUpload(req, res, urlPath) {
  const f = uploads.resolve(urlPath.replace(/^\/uploads\//, ''));
  if (!f) return send(res, 404, 'Not found');
  const st = fs.statSync(f.path);
  res.writeHead(200, Object.assign({
    'Content-Type': f.mime,
    'Content-Length': st.size,
    /* məzmun hash-lidir → əbədi keşlənə bilər */
    'Cache-Control': 'public, max-age=31536000, immutable'
  }, securityHeaders(false)));
  fs.createReadStream(f.path).pipe(res);
}

/* ---------------- statik ---------------- */

const DENY = 'Not found';
/* Brauzerin həqiqətən istədiyi uzantılar — İCAZƏ siyahısı.
   Siyahıda olmayan hər şey (.env, .json, .md, .sql, .lock, .yml, .sh …)
   verilmir. Yeni fayl tipi lazım olsa, şüurlu şəkildə bura əlavə edilir. */
const SERVABLE = new Set([
  '.html', '.htm', '.js', '.mjs', '.css', '.map',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.svg', '.ico',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.mp3', '.mp4', '.webm', '.ogg', '.wav',
  '.pdf', '.txt', '.webmanifest'
]);
function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath);
  /* DC skeleton (hint-placeholder) bəzən bağlanmamış «{{ x.icon }}» ifadəsini
     SVG <use href> / <img src> içinə yazır → brauzer onu URL kimi çəkir. Bu
     heç vaxt real fayl deyil; 404 əvəzinə səssiz 204 qaytarırıq ki, konsol
     qırmızı xətalarla dolmasın (funksiyaya təsiri yoxdur). */
  if (rel.indexOf('{{') >= 0 || rel.indexOf('}}') >= 0) {
    res.writeHead(204); return res.end();
  }
  if (rel === '/' || rel === '') rel = '/Landing Page.dc.html';
  const full = path.join(ROOT, rel);

  /* Qovluqdan kənara çıxış. `startsWith(ROOT)` tək başına bəs deyil:
     «…/Abituriyent new-backup» kimi QARDAŞ qovluq da prefiksə uyğun
     gəlirdi. Ayırıcı ilə yoxlanılır. */
  if (full !== ROOT && !full.startsWith(ROOT + path.sep)) return send(res, 404, DENY);

  /* NÖQTƏ ilə başlayan seqmentlər — .env, .env.local, .git, .vercel …
     Yerli sınaqda GET /.env.local 200 qaytarırdı və içində Supabase
     SERVICE-ROLE açarı vardı. */
  if (rel.split(/[\\/]/).some((seg) => seg.startsWith('.') && seg !== '' && seg !== '.')) {
    return send(res, 404, DENY);
  }

  /* Yalnız brauzerə lazım olan uzantılar. Əvvəl naməlum uzantı
     `application/octet-stream` kimi olduğu kimi axıdılırdı — .json, .md,
     .js audit skriptləri, .sql sxemi, lock faylları hamısı açıq idi. */
  const ext0 = path.extname(full).toLowerCase();
  if (!SERVABLE.has(ext0)) return send(res, 404, DENY);

  /* server qovluğu (baza faylı, konfiqurasiya) ictimai deyil */
  const norm = full.toLowerCase();
  if (norm.includes(path.join(ROOT, 'server').toLowerCase())) return send(res, 404, DENY);
  if (norm.includes(path.join(ROOT, 'audit').toLowerCase())) return send(res, 404, DENY);

  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found');
    const ext = path.extname(full).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    /* vendor və font faylları dəyişmir → uzun keş; HTML həmişə təzə */
    const isVendor = rel.startsWith('/vendor/');
    const cache = isVendor ? 'public, max-age=604800' : 'no-cache';
    res.writeHead(200, Object.assign(
      { 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': cache },
      securityHeaders(ext === '.html')
    ));
    fs.createReadStream(full).pipe(res);
  });
}

/* Bu açarlar təbiətcə böyükdür (sual bankı, admin məzmunu, müəllim
   bankı) — onlara daha geniş hədd tətbiq olunur. */
const HEAVY_STATE_KEYS = new Set(['abtr_qbank', 'abtr_admin', 'abtr_teacher',
  'abtr_qbList', 'abtr_hwList', 'abtr_users']);

/* ---------------- API ---------------- */
async function api(req, res, url) {
  const p = url.pathname;
  const me = auth.currentUser(req);
  const method = req.method;

  /* ---- auth ---- */
  if (p === '/api/auth/register' && method === 'POST') {
    /* «Qeydiyyat açıq» açarı söndürülübsə yeni hesab yaradılmır.
       Yalnız AÇIQ-AŞKAR `false` bağlayır — dəyər yoxdursa açıqdır. */
    if (platformSet().regOpen === false) {
      return json(res, 403, { ok: false, err: 'registration_closed',
        hint: 'Qeydiyyat müvəqqəti bağlıdır.' });
    }
    const b = await readBody(req);
    const r = auth.register(b);
    if (!r.ok) return json(res, 400, r);
    /* Yeni e-poçtun KÖHNƏ moderasiya qeydini (blok/silinmə) təmizlə. Hesab
       «Sil»-dən sonra moderasiya qeydi e-poçta görə qalırdı; həmin e-poçtla
       yenidən qeydiyyatdan sonra giriş «hesab silinib» verir və hesab
       siyahılarda gizli qalırdı. */
    try {
      const _em = String(r.account.email).toLowerCase();
      const _mod = store.readJSON('abtr_moderation', {}, null, false) || {};
      if (_mod && typeof _mod === 'object') {
        ['stuBlocked', 'tchBlocked', 'stuDeleted', 'tchDeleted'].forEach((k) => {
          if (Array.isArray(_mod[k])) _mod[k] = _mod[k].filter((x) => String(x).toLowerCase() !== _em);
        });
        if (_mod.meta && _mod.meta[_em]) delete _mod.meta[_em];
        store.writeJSON('abtr_moderation', _mod, null, false);
      }
    } catch (e) {}
    /* Admin panelinin QALICI «silindi» işarəsini də təmizlə. Admin müəllimi/
       tələbəni siləndə id = «u:<email>» abtr_admin.admTchDel/admStuDel-ə düşür
       və bu siyahı qalıcıdır. Eyni e-poçtla yenidən qeydiyyat id-ni dəyişmədiyi
       üçün yeni, aktiv hesab admin siyahısında HƏMİŞƏLİK gizli qalırdı
       (canlı ölçüldü: mecidbagirli@gmail.com). Override-ları da silirik ki,
       köhnə ad/fənn yeni hesaba yapışmasın. */
    try {
      const _uid = 'u:' + String(r.account.email).toLowerCase();
      const _adm = store.readJSON('abtr_admin', {}, null, false) || {};
      let _ch = false;
      ['admTchDel', 'admStuDel'].forEach((k) => {
        if (Array.isArray(_adm[k]) && _adm[k].some((x) => String(x).toLowerCase() === _uid)) {
          _adm[k] = _adm[k].filter((x) => String(x).toLowerCase() !== _uid); _ch = true;
        }
      });
      ['admTchOv', 'admStuOv'].forEach((k) => {
        if (_adm[k] && _adm[k][_uid]) { delete _adm[k][_uid]; _ch = true; }
      });
      if (_ch) store.writeJSON('abtr_admin', _adm, null, false);
    } catch (e) {}
    /* Qeydiyyatda müəllim kodu ARTIQ soruşulmur (Landing-dən çıxarıldı).
       Köhnə client-dən kod gəlsə də bağlantı QURULMUR: tələbə kodu
       profilində yazır, müəllim təsdiqləyəndən sonra bağlanır.
       Kod yalnız sorğu kimi qeyd olunur ki, müəllim onu görsün. */
    if (r.account.role === 'student' && r.account.teacherCode) {
      const tCode = String(r.account.teacherCode).toUpperCase();
      const acc = Object.values(store.accounts()).find(
        (a) => a.role === 'teacher' && String(a.teacherCode || '').toUpperCase() === tCode
      );
      if (acc) {
        const reqs = store.readJSON(JOIN_KEY, [], null, false);
        const list = Array.isArray(reqs) ? reqs : [];
        list.unshift({ id: 'jr_' + Date.now().toString(36),
          email: String(r.account.email).toLowerCase(),
          name: r.account.name || r.account.email,
          teacher: String(acc.email).toLowerCase(), code: tCode, subj: '',
          status: 'pending', at: new Date().toISOString() });
        store.writeJSON(JOIN_KEY, list.slice(0, 500), null, false);
      }
    }
    seed.syncUsersKey();
    broadcast('users', { at: Date.now() });

    /* Təsdiq məktubu — hesab təsdiqlənənə qədər giriş yoxdur */
    const mail = await verify.issue(r.account, req);
    /* Hesab sətri cavabdan ƏVVƏL bazada olmalıdır (yazı gözlənilir) */
    if (store.isRemote()) {
      try { await store.flushWrites(); await store.pushChanges(); }
      catch (e) { return json(res, 503, { ok: false, err: 'db_write_failed' }); }
    }

    const out = {
      ok: true,
      user: auth.publicAccount(r.account),
      needsVerification: true,
      mailed: mail.ok,
      /* Provayderin XAM xəta mətni client-ə getmir. Resend sınaq rejimində
         bu mətn hesab sahibinin ŞƏXSİ e-poçt ünvanını ehtiva edir və
         qeydiyyatdan keçən HƏR KƏSƏ göstərilirdi (canlıda ölçüldü).
         Client bu sahəni onsuz da oxumur (yalnız `mailed`); tam səbəb
         server jurnalına yazılır. */
      mailError: mail.ok ? null : 'mail_not_delivered'
    };
    /* Yalnız İNKİŞAFDA və email provayderi yoxdursa linki qaytarırıq —
       production-da və ya real provayderlə HEÇ VAXT görünmür. */
    if (!config.PROD && !mailer.configured()) out.devVerifyUrl = mail.url;
    return json(res, 200, out);
  }

  if (p === '/api/auth/login' && method === 'POST') {
    const b = await readBody(req);
    /* Brute-force qorunması: IP və email üzrə ayrı-ayrı (3-cü bənd) */
    const byIp = rl.loginIp(req);
    if (!byIp.ok) return json(res, 429, { ok: false, err: 'too_many_attempts', retryAfter: byIp.retryAfter },
      { 'Retry-After': String(byIp.retryAfter) });
    const byEmail = rl.loginEmail(b.email);
    if (!byEmail.ok) return json(res, 429, { ok: false, err: 'too_many_attempts', retryAfter: byEmail.retryAfter },
      { 'Retry-After': String(byEmail.retryAfter) });

    const r = auth.login(b.email, b.password);
    if (!r.ok) return json(res, 401, r);
    rl.loginOk(req, b.email);      /* uğurlu giriş sayğacı sıfırlayır */
    /* Sessiya sətri cavabdan ƏVVƏL bazada olmalıdır: cookie veririk, sətir
       isə yazılmasa istifadəçi növbəti nüsxədə tanınmır. */
    if (store.isRemote()) {
      try { await store.flushWrites(); }
      catch (e) { return json(res, 503, { ok: false, err: 'db_write_failed' }); }
    }
    return json(res, 200, { ok: true, user: auth.publicAccount(r.account), token: r.token },
      { 'Set-Cookie': auth.sessionCookie(r.token) });
  }

  /* Client Google düyməsini yalnız Client ID varsa göstərir. */
  if (p === '/api/auth/config') {
    return json(res, 200, { ok: true, googleClientId: config.GOOGLE_CLIENT_ID || '' });
  }

  /* Google Sign-In: GIS-dən gələn id_token yoxlanır, hesab açılır/girişi
     edilir. Tokeninfo endpoint-i imzanı və son keçərliliyi yoxlayır; biz
     aud (Client ID), email_verified və exp-i təsdiqləyirik. */
  if (p === '/api/auth/google' && method === 'POST') {
    const clientId = config.GOOGLE_CLIENT_ID;
    if (!clientId) return json(res, 400, { ok: false, err: 'google_not_configured' });
    const byIp = rl.loginIp(req);
    if (!byIp.ok) return json(res, 429, { ok: false, err: 'too_many_attempts', retryAfter: byIp.retryAfter },
      { 'Retry-After': String(byIp.retryAfter) });
    const b = await readBody(req);
    const cred = String(b.credential || '');
    if (!cred || cred.length > 8192) return json(res, 400, { ok: false, err: 'bad_credential' });
    let info = null;
    try {
      const r0 = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(cred));
      if (r0.ok) info = await r0.json();
    } catch (e) { info = null; }
    if (!info || !info.email) return json(res, 401, { ok: false, err: 'google_verify_failed' });
    if (String(info.aud) !== String(clientId)) return json(res, 401, { ok: false, err: 'google_aud_mismatch' });
    if (!(info.email_verified === true || String(info.email_verified) === 'true')) return json(res, 401, { ok: false, err: 'google_email_unverified' });
    if (info.exp && Number(info.exp) * 1000 < Date.now()) return json(res, 401, { ok: false, err: 'google_token_expired' });

    /* «Hesab silinib» düzəlişi: Google ilə təsdiqlənmiş e-poçtun KÖHNƏ
       «silindi» moderasiya qeydini təmizləyirik (register() ilə eyni məntiq) —
       əks halda bir dəfə silinmiş istifadəçi parolla yenidən qeydiyyatdan keçə
       bilir, amma Google ilə «Hesab silinib» alırdı. BLOK qeydi SAXLANILIR:
       admin bloku Google ilə də keçmir (təhlükəsizlik). */
    try {
      const _em = String(info.email).toLowerCase();
      const _mod = store.readJSON('abtr_moderation', {}, null, false) || {};
      if (_mod && typeof _mod === 'object') {
        let _mch = false;
        ['stuDeleted', 'tchDeleted'].forEach((k) => {
          if (Array.isArray(_mod[k]) && _mod[k].some((x) => String(x).toLowerCase() === _em)) {
            _mod[k] = _mod[k].filter((x) => String(x).toLowerCase() !== _em); _mch = true;
          }
        });
        if (_mod.meta && _mod.meta[_em]) { delete _mod.meta[_em]; _mch = true; }
        if (_mch) store.writeJSON('abtr_moderation', _mod, null, false);
      }
    } catch (e) {}
    /* Rol client-dən yalnız İSTƏK kimi gəlir: teacher | student | '' (boş =
       Daxil ol forması, rol seçimi serverdə onboarding ilə aparılır). */
    const _rc = String(b.role || '');
    const r = auth.loginGoogle(info.email, info.name || '', {
      roleChoice: (_rc === 'teacher' ? 'teacher' : (_rc === 'student' ? 'student' : '')),
      subject: String(b.subject || '')
    });
    if (!r.ok) return json(res, 401, r);
    /* Google ilə (yenidən) yaradılan hesab da admin panelinin qalıcı «silindi»
       işarəsinə (abtr_admin.admTchDel/admStuDel) görə gizli qala bilərdi — eyni
       e-poçt, eyni «u:<email>» id. Aktiv hesab üçün bu işarəni təmizləyirik. */
    try {
      const _uid = 'u:' + String(info.email).toLowerCase();
      const _adm = store.readJSON('abtr_admin', {}, null, false) || {};
      let _ch = false;
      ['admTchDel', 'admStuDel'].forEach((k) => {
        if (Array.isArray(_adm[k]) && _adm[k].some((x) => String(x).toLowerCase() === _uid)) {
          _adm[k] = _adm[k].filter((x) => String(x).toLowerCase() !== _uid); _ch = true;
        }
      });
      ['admTchOv', 'admStuOv'].forEach((k) => {
        if (_adm[k] && _adm[k][_uid]) { delete _adm[k][_uid]; _ch = true; }
      });
      if (_ch) store.writeJSON('abtr_admin', _adm, null, false);
    } catch (e) {}
    rl.loginOk(req, info.email);
    try { seed.syncUsersKey(); } catch (e) {}
    broadcast('users', { at: Date.now() });
    if (store.isRemote()) {
      try { await store.flushWrites(); await store.pushChanges(); }
      catch (e) { return json(res, 503, { ok: false, err: 'db_write_failed' }); }
    }
    /* Rolu seçilməmiş yeni Google hesabı (Daxil ol forması) — «Siz kimsiniz?»
       ekranı. Sessiya YOXDUR; client onbToken ilə /api/auth/google/onboard-a
       müraciət edir. */
    if (r.needRole) return json(res, 200, { ok: true, needRole: true, onbToken: r.onbToken });
    /* Müəllim istəyi admin təsdiqinə qədər gözləmədədir — sessiya yox,
       client «Hesabınız yoxlanılır» ekranını göstərir. pendingTeacher flag-i
       bunu e-poçt təsdiqindən ayırır. */
    if (r.pendingTeacher) return json(res, 200, { ok: true, needsVerification: true, pendingTeacher: true });
    return json(res, 200, { ok: true, user: auth.publicAccount(r.account), isNew: r.isNew },
      { 'Set-Cookie': auth.sessionCookie(r.token) });
  }

  /* Onboarding rol seçimi: «Siz kimsiniz?» ekranından gələn seçim. Kimlik
     onbToken-dən tapılır (Google ilə təsdiqlənmiş) — rol/e-poçt client-dən
     etibar edilmir. teacher → admin təsdiqinə gözləmədə; student → aktiv. */
  if (p === '/api/auth/google/onboard' && method === 'POST') {
    const byIp = rl.loginIp(req);
    if (!byIp.ok) return json(res, 429, { ok: false, err: 'too_many_attempts', retryAfter: byIp.retryAfter },
      { 'Retry-After': String(byIp.retryAfter) });
    const b = await readBody(req);
    const r = auth.onboardRole(String(b.onbToken || ''), String(b.role || ''));
    if (!r.ok) return json(res, (r.err === 'expired' || r.err === 'invalid' || r.err === 'no_token') ? 400 : 401, r);
    try { seed.syncUsersKey(); } catch (e) {}
    broadcast('users', { at: Date.now() });
    if (store.isRemote()) {
      try { await store.flushWrites(); await store.pushChanges(); }
      catch (e) { return json(res, 503, { ok: false, err: 'db_write_failed' }); }
    }
    if (r.pendingTeacher) return json(res, 200, { ok: true, needsVerification: true, pendingTeacher: true });
    return json(res, 200, { ok: true, user: auth.publicAccount(r.account) },
      { 'Set-Cookie': auth.sessionCookie(r.token) });
  }

  if (p === '/api/auth/verify' && method === 'GET') {
    const r = verify.consume(url.searchParams.get('token'));
    await settle();
    const stateKey = r.ok ? (r.already ? 'already' : 'ok') : (r.err === 'expired' ? 'expired' : 'invalid');
    const email = r.account ? r.account.email : '';
    if (r.ok && !r.already) { seed.syncUsersKey(); broadcast('users', { at: Date.now() }); }
    return send(res, r.ok ? 200 : 400, verifyPage.render(stateKey, email),
      Object.assign({ 'Content-Type': 'text/html; charset=utf-8' }, securityHeaders(true)));
  }

  /* Təsdiq məktubunu yenidən göndər */
  if (p === '/api/auth/resend' && method === 'POST') {
    const b = await readBody(req);
    const lim = rl.hit('verify:' + rl.ipOf(req), config.RL_VERIFY_MAX, config.RL_VERIFY_WINDOW_MS, 0);
    if (!lim.ok) return json(res, 429, { ok: false, err: 'too_many', retryAfter: lim.retryAfter });

    const acc = store.accountByEmail(auth.normalizeEmail(b.email));
    /* Hesabın mövcudluğunu ifşa etmirik — cavab həmişə eynidir */
    if (acc && !verify.isVerified(acc)) {
      await verify.issue(acc, req);
      await settle();
    }
    return json(res, 200, { ok: true });
  }

  /* ---- parol bərpası ---- */

  /* «Şifrəmi unutdum» — hesabın mövcudluğunu ifşa etmir */
  if (p === '/api/auth/forgot' && method === 'POST') {
    const b = await readBody(req);
    const lim = rl.hit('forgot:' + rl.ipOf(req), config.RL_VERIFY_MAX, config.RL_VERIFY_WINDOW_MS, 0);
    if (!lim.ok) return json(res, 429, { ok: false, err: 'too_many', retryAfter: lim.retryAfter });

    const acc = store.accountByEmail(auth.normalizeEmail(b.email));
    if (acc) {
      await pwreset.sendReset(acc, req);
      await settle();
    }
    return json(res, 200, { ok: true });
  }

  /* Bərpa səhifəsi */
  if (p === '/api/auth/reset' && method === 'GET') {
    const f = pwreset.find(url.searchParams.get('token'));
    const html = f.ok
      ? resetPage.renderForm(url.searchParams.get('token'), f.account.email, pwreset.MIN_LEN)
      : resetPage.renderError(f.err);
    return send(res, f.ok ? 200 : 400, html,
      Object.assign({ 'Content-Type': 'text/html; charset=utf-8' }, securityHeaders(true)));
  }

  /* Yeni parolu təyin et */
  if (p === '/api/auth/reset' && method === 'POST') {
    const b = await readBody(req);
    const r = pwreset.consume(b.token, b.password);
    await settle();
    if (!r.ok) return json(res, 400, { ok: false, err: r.err, min: r.min });
    billing.audit('system', r.account.email, 'password_reset', null,
      { sessionsClosed: r.sessionsClosed });
    return json(res, 200, { ok: true });
  }

  /* Admin: istənilən istifadəçi üçün bərpa linki yarat.
     Email provayderi hər ünvana çata bilmədiyi üçün lazımdır — admin linki
     əl ilə çatdırır. */
  if (p === '/api/admin/reset-link' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    const b = await readBody(req);
    const acc = store.accountByEmail(auth.normalizeEmail(b.email));
    if (!acc) return json(res, 404, { ok: false, err: 'not_found' });

    const { url: link } = pwreset.issue(acc, req);
    await settle();
    billing.audit(me.email, acc.email, 'admin_reset_link', null, { by: me.email });
    return json(res, 200, {
      ok: true, email: acc.email, url: link,
      expiresInMinutes: Math.round(pwreset.TTL_MS / 60000)
    });
  }

  /* Admin: liderlik/statistika datasını (imtahan nəticələri) serverdə sıfırla.
     abtr_results `server_only` olduğuna görə adi /api/state yazısı ilə
     təmizlənə bilmir — köhnə/demo tələbələrin nəticələri liderlikdə qalırdı.
     Bu endpoint YALNIZ admin üçündür və açarı birbaşa boş massivə yazır. */
  if (p === '/api/admin/reset-stats' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    try {
      store.writeKey(null, 'abtr_results', '[]', false);
      await settle();
      try { billing.audit(me.email, null, 'admin_reset_stats', null, { by: me.email }); } catch (e) {}
      broadcast('state', { keys: ['abtr_results'], by: me.id }, null);
      return json(res, 200, { ok: true, cleared: 'abtr_results' });
    } catch (e) {
      return json(res, 500, { ok: false, err: 'reset_failed' });
    }
  }

  if (p === '/api/auth/logout' && method === 'POST') {
    if (me) store.dropSession(me.token);
    return json(res, 200, { ok: true }, { 'Set-Cookie': auth.clearCookie() });
  }

  if (p === '/api/auth/me') {
    if (!me) return json(res, 200, { ok: true, user: null });
    return json(res, 200, { ok: true, user: auth.publicAccount(me.account) });
  }

  /* ---- 1v1 Duello (Mərhələ 2: profil/XP/tarixçə/liderlik serverdə) ---- */
  if (p === '/api/duel/profile' && method === 'GET') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    return json(res, 200, { ok: true, profile: duel.getProfile(me) });
  }
  if (p === '/api/duel/result' && method === 'POST') {
    if (!me || me.role !== 'student') return json(res, 403, { ok: false, err: 'forbidden' });
    const b = await readBody(req);
    const r = duel.recordResult(me, b);
    if (!r.ok) return json(res, 400, r);
    await settle();
    try { broadcast('state', { keys: ['abtr_duelProfiles'], by: me.id }, null); } catch (e) {}
    return json(res, 200, r);
  }
  if (p === '/api/duel/history' && method === 'GET') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    return json(res, 200, { ok: true, rows: duel.history(me, 30) });
  }
  if (p === '/api/duel/leaderboard' && method === 'GET') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    const lb = duel.leaderboard(me, {
      period: url.searchParams.get('period'), sort: url.searchParams.get('sort'), group: url.searchParams.get('group')
    }, (id) => store.accountById(id));
    return json(res, 200, { ok: true, leaderboard: lb });
  }

  /* ---- 1v1 Duello real-time mühərriki (Mərhələ 3a: matchmaking + oyun) ---- */
  if (p === '/api/duel/queue/join' && method === 'POST') {
    if (!me || me.role !== 'student') return json(res, 403, { ok: false, err: 'forbidden' });
    const b = await readBody(req);
    const r = duel.queueJoin(me, b.settings || {}, (id) => store.accountById(id));
    if (!r.ok) return json(res, 400, r);
    await settle();
    return json(res, 200, r);
  }
  if (p === '/api/duel/queue/poll' && method === 'GET') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    return json(res, 200, duel.queuePoll(me));
  }
  if (p === '/api/duel/queue/leave' && method === 'POST') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    const r = duel.queueLeave(me); await settle();
    return json(res, 200, r);
  }
  /* 10 san real rəqib tapılmasa — reytinqsiz bot (təlim) matçı */
  if (p === '/api/duel/queue/bot' && method === 'POST') {
    if (!me || me.role !== 'student') return json(res, 403, { ok: false, err: 'forbidden' });
    const b = await readBody(req);
    const r = duel.botMatch(me, b.settings || {}, (id) => store.accountById(id));
    if (!r.ok) return json(res, 400, r);
    await settle();
    return json(res, 200, r);
  }
  if (p === '/api/duel/match/state' && method === 'GET') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    const r = duel.matchState(me, String(url.searchParams.get('id') || ''));
    if (!r.ok) return json(res, 404, r);
    await settle();
    return json(res, 200, r);
  }
  if (p === '/api/duel/match/answer' && method === 'POST') {
    if (!me || me.role !== 'student') return json(res, 403, { ok: false, err: 'forbidden' });
    const b = await readBody(req);
    const r = duel.answer(me, String(b.matchId || ''), b.qIndex, b.option);
    if (!r.ok) return json(res, 400, r);
    await settle();
    return json(res, 200, r);
  }
  /* ---- Dost otağı (kod/dəvət linki) ---- */
  if (p === '/api/duel/room/create' && method === 'POST') {
    if (!me || me.role !== 'student') return json(res, 403, { ok: false, err: 'forbidden' });
    const b = await readBody(req);
    const r = duel.createRoom(me, b.settings || {}, (id) => store.accountById(id));
    if (!r.ok) return json(res, 400, r);
    await settle();
    return json(res, 200, r);
  }
  if (p === '/api/duel/room/join' && method === 'POST') {
    if (!me || me.role !== 'student') return json(res, 403, { ok: false, err: 'forbidden' });
    const b = await readBody(req);
    const r = duel.joinRoom(me, String(b.code || ''), (id) => store.accountById(id));
    if (!r.ok) return json(res, (r.err === 'not_found' || r.err === 'expired' || r.err === 'full' || r.err === 'own_room') ? 200 : 400, r);
    await settle();
    return json(res, 200, r);
  }
  if (p === '/api/duel/room/poll' && method === 'GET') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    return json(res, 200, duel.roomPoll(me, String(url.searchParams.get('code') || '')));
  }
  if (p === '/api/duel/room/close' && method === 'POST') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    const b = await readBody(req);
    const r = duel.closeRoom(me, String(b.code || '')); await settle();
    return json(res, 200, r);
  }

  /* ---- İxtisas seçimi & şans kalkulyatoru (DİM keçid balları) ---- */
  if (p === '/api/specialty' && method === 'GET') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    const r = await specialty.catalog();
    return json(res, 200, r);
  }
  if (p === '/api/specialty/targets' && method === 'GET') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    return json(res, 200, { ok: true, targets: await specialty.targetsGet(me.id) });
  }
  if (p === '/api/specialty/targets' && method === 'POST') {
    if (!me || me.role !== 'student') return json(res, 403, { ok: false, err: 'forbidden' });
    const b = await readBody(req);
    const r = await specialty.targetToggle(me.id, String(b.id || ''), !!b.on);
    if (!r.ok) return json(res, 400, r);
    await settle();
    return json(res, 200, r);
  }

  if (p === '/api/auth/password' && method === 'POST') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    const b = await readBody(req);
    if (!auth.verifyPassword(b.current || '', me.account.salt, me.account.hash)) {
      return json(res, 400, { ok: false, err: 'bad_password' });
    }
    if (String(b.next || '').length < 6) return json(res, 400, { ok: false, err: 'weak_password' });
    auth.setPassword(me.account, b.next);

    /* Parol dəyişimi TƏHLÜKƏSİZLİK hərəkətidir: oğurlanmış sessiya ondan
       sonra da işləməməlidir. Əvvəl yalnız unudulmuş-parol axını (pwreset)
       sessiyaları bağlayırdı, bu yol isə yox — qurban parolu dəyişib özünü
       qorunmuş sanırdı, hücumçunun sessiyası isə TTL bitənə qədər sağ
       qalırdı. İndi HAMISI bağlanır, sorğunu edən cihaza dərhal yeni
       sessiya verilir ki, istifadəçi öz panelindən çıxarılmasın. */
    /* Bütün açıq sessiyalar bağlanır (remote-da uid üzrə birbaşa),
       sonra cari cihaza yeni sessiya verilir. Əvvəl remote-da yaddaşda
       yalnız cari token olduğu üçün digər cihazlar açıq qalırdı. */
    const killed = store.dropSessionsByUid(me.account.id);
    const fresh = auth.newSession(me.account.id);

    if (store.isRemote()) {
      try { await store.flushWrites(); }
      catch (e) { return json(res, 503, { ok: false, err: 'db_write_failed' }); }
    }
    return json(res, 200, { ok: true, sessionsClosed: killed },
      { 'Set-Cookie': auth.sessionCookie(fresh) });
  }

  /* ---- state ---- */
  if (p === '/api/state' && method === 'GET') {
    let snap = store.snapshotFor(me ? me.id : null);
    /* Tələbə öz müəlliminin ADINI heç bir yerdən oxuya bilmirdi: abtr_stuTeacher
       ona göndərilmir və panel sabit demo siyahısına (MCB-2481 → Məcid Bağırov)
       düşürdü — yeni müəllimin kodu «yanlış» görünürdü. İndi server deyir. */
    if (me && me.role === 'student') {
      const tEmail = billing.teacherOf(me.email);
      const tAcc = tEmail ? store.accountByEmail(tEmail) : null;
      snap = Object.assign({}, snap, {
        abtr_myTeacher: JSON.stringify(tAcc ? {
          code: String(tAcc.teacherCode || ''),
          name: String(tAcc.name || tEmail),
          subject: String(tAcc.subject || '')
        } : null)
      });
    }
    /* Müəllim/admin tələbə ADLARINI abtr_users-dən oxuyur, amma o KV köhnələ
       bilər (syncUsersKey hər oxuda çağırılmır → ad e-poçt prefiksinə düşür).
       Burada canlı hesablardan TƏZƏ siyahı inject edirik (yalnız oxu — saxlanmır),
       siyahı mövcuddan QISA olmadıqda. Beləcə adlar həmişə düzgün görünür. */
    if (me && (me.role === 'teacher' || me.role === 'admin')) {
      try {
        const fresh = Object.values(store.accounts()).map((a) => ({
          id: a.id, email: a.email, role: a.role,
          first: a.firstName || (a.name || '').split(' ')[0] || '',
          last: a.lastName || (a.name || '').split(' ').slice(1).join(' ') || '',
          firstName: a.firstName || '', lastName: a.lastName || '', name: a.name || '',
          phone: a.phone || '', group: a.group || '', subject: a.subject || '',
          status: a.status || 'active', createdAt: a.createdAt
        }));
        let prevN = 0; try { const _p = JSON.parse(snap.abtr_users || '[]'); prevN = Array.isArray(_p) ? _p.length : 0; } catch (e) {}
        if (fresh.length >= prevN) snap = Object.assign({}, snap, { abtr_users: JSON.stringify(fresh) });
      } catch (e) {}
    }
    /* Daxili sessiya açarları client-ə getmir */
    delete snap[examkey.SESS_KEY];
    Object.keys(snap).forEach((k) => { if (k.startsWith('exam_session_')) delete snap[k]; });
    /* Tələbə və qonaq sual bankını CAVABSIZ görür (9-cu bənd) */
    if (!me || me.role === 'student') snap = examkey.sanitizeStateForStudent(snap);
    /* Rola görə oxuma süzgəci — qonaq və tələbə başqasının ödənişini,
       əlaqə məlumatını, komissiya ledgerini və audit jurnalını GÖRMÜR */
    snap = readscope.scopeSnapshot(snap, me);
    return json(res, 200, {
      ok: true,
      user: me ? auth.publicAccount(me.account) : null,
      state: snap,
      serverTime: new Date().toISOString()
    });
  }

  if (p === '/api/state' && method === 'POST') {
    const b = await readBody(req);
    /* Gövdə yanlış formadadırsa səssizcə «uğur» demirik: əvvəl
       { key, value } kimi səhv forma ok:true, applied:[], rejected:[]
       qaytarırdı — göndərən tərəf yazının getdiyini sanırdı. */
    if (!b || typeof b.patch !== "object" || b.patch === null || Array.isArray(b.patch)) {
      return json(res, 400, { ok: false, err: "bad_patch",
        hint: "gövdə { patch: { <açar>: <dəyər> } } formasında olmalıdır" });
    }
    const patch = b.patch;
    /* Bir sorğuda yazıla bilən açar sayı məhduddur: prefiksli açarlar
       sərbəst adlı olduğuna görə bir sorğu ilə yüzlərlə sətir yaratmaq
       mümkün idi (ölçüldü: 300 açar, hamısı qəbul olundu). */
    if (Object.keys(patch).length > keys.MAX_KEYS_PER_WRITE) {
      return json(res, 400, { ok: false, err: 'too_many_keys',
        max: keys.MAX_KEYS_PER_WRITE, got: Object.keys(patch).length });
    }
    const role = me ? me.role : 'guest';
    /* Qonaq yazısı sürət həddinə tabedir: anonim axın ortaq siyahının
       500-lük həddini doldurub qanuni qeydləri sıxışdıra bilməsin. */
    if (!me) {
      const gl = rl.guestWrite(req);
      if (!gl.ok) {
        return json(res, 429, { ok: false, err: 'rate_limited', retryAfter: gl.retryAfter },
          { 'Retry-After': String(gl.retryAfter) });
      }
    }
    const applied = []; const rejected = [];
    for (const k of Object.keys(patch)) {
      if (keys.isServerOnly(k)) { rejected.push({ key: k, why: 'server_only' }); continue; }
      /* ÖLÇÜ HƏDDİ — əvvəl yox idi. Bir istifadəçi öz açarına 6 MB yazıb
         hər /api/state sorğusunda geri alırdı: panel ağırlaşır, hər
         sorğuda serializasiya və trafik, bazada limitsiz artım. */
      {
        const vlen = typeof patch[k] === 'string' ? patch[k].length
          : JSON.stringify(patch[k] === undefined ? null : patch[k]).length;
        const cap = HEAVY_STATE_KEYS.has(k)
          ? config.STATE_VALUE_MAX_HEAVY : config.STATE_VALUE_MAX;
        if (vlen > cap) {
          rejected.push({ key: k, why: 'too_large', bytes: vlen, max: cap });
          continue;
        }
      }
      if (!keys.canWrite(k, role)) { rejected.push({ key: k, why: 'forbidden' }); continue; }
      /* `abtr_admin.adminUsers` OXUNARKƏN abtr_users-dən qurulur (readscope
         withUsers/adminSlice). Panel snapshot-ı olduğu kimi geri yazanda
         həmin siyahı abtr_admin-in içinə də düşür: eyni yüzlərlə hesab iki
         yerdə saxlanılır, nüsxələr bir-birindən ayrılır və növbəti oxunuş
         köhnə nüsxəni göstərə bilir. Yazıda sahəni kəsirik — tək mənbə
         abtr_users qalır. */
      if (k === 'abtr_admin' && typeof patch[k] === 'string' && patch[k].indexOf('"adminUsers"') >= 0) {
        try {
          const o = JSON.parse(patch[k]);
          if (o && typeof o === 'object' && !Array.isArray(o)) {
            delete o.adminUsers;
            patch[k] = JSON.stringify(o);
          }
        } catch (e) { /* forma pozuqdursa aşağıdakı yazı onsuz da olduğu kimi gedir */ }
      }
      /* Prefiksli (sərbəst adlı) açarlar: istifadəçi başına sayı
         məhduddur — yoxsa hesab limitsiz sətir yarada bilir. */
      if (keys.isPerUserPrefix(k) && me) {
        const bag = (store.get().users || {})[me.id] || {};
        /* İstifadəçinin ÖZ kanonik açarı (prefiks + öz e-poçtu) həmişə
           yazıla bilər: paneldə dashboard tənzimləməsi məhz odur, kvota
           dolu olsa belə onu bloklamaq funksiyanı sındırardı. */
        const own = String(me.email || '').toLowerCase();
        const isOwnKey = keys.PER_USER_PREFIX.some((pfx) => k === pfx + own);
        if (!isOwnKey && bag[k] === undefined) {
          const have = Object.keys(bag).filter((x) => keys.isPerUserPrefix(x)).length;
          if (have >= keys.MAX_PREFIX_KEYS) {
            rejected.push({ key: k, why: 'too_many_keys', max: keys.MAX_PREFIX_KEYS });
            continue;
          }
        }
      }
      const perUser = keys.isPerUser(k);
      if (perUser && !me) { rejected.push({ key: k, why: 'auth_required' }); continue; }
      /* abtr_teacher xəritədir: yazıçı YALNIZ öz xanasını dəyişə bilər.
         Əvvəl açar bütövlükdə əvəz olunurdu — ikinci müəllim birincini
         silirdi, admin isə müəllimin bankını (tQBank/tPkgs) itirirdi. */
      if (k === 'abtr_teacher' && me && me.email) {
        let incoming = null;
        try { incoming = JSON.parse(patch[k]); } catch (e) { incoming = null; }
        /* Obyekt OLMAYAN dəyər (massiv, mətn, rəqəm, null) əvvəl bu bloku
           atlayıb aşağıdakı QLOBAL tam yazıya düşürdü: bir müəllim
           `abtr_teacher: "123"` göndərib BÜTÜN müəllimlərin sual bankını,
           paketlərini və tapşırıqlarını silə bilirdi. İndi açıq rədd edilir. */
        /* Modul 11.1 — sətir-səviyyəli təhlükəsizlik (saf helper, test olunur):
           yazıçı yalnız ÖZ xanasını dəyişir, başqa müəllimin datası qorunur. */
        const cur = store.readJSON('abtr_teacher', {}, null, false) || {};
        const dec = keys.teacherSlotWrite(cur, me.email, incoming);
        if (!dec.ok) { rejected.push({ key: k, why: dec.why }); continue; }
        store.writeKey(null, k, JSON.stringify(dec.map), false);
        applied.push(k);
        continue;
      }
      /* Ortaq siyahılar: tam əvəzləmə yalnız adminə. Başqasının yazısı
         qorunur — əvvəl boş massiv göndərib hamınınkını silmək olurdu. */
      if (keys.isSharedList(k)) {
        let inc = null;
        try { inc = JSON.parse(patch[k]); } catch (e) { inc = null; }
        if (Array.isArray(inc)) {
          const cur = store.readJSON(k, [], null, false);
          const next = mergelist.merge(cur, inc, me);
          store.writeKey(null, k, JSON.stringify(next), false);
          applied.push(k);
          continue;
        }
        rejected.push({ key: k, why: 'bad_shape' });
        continue;
      }
      /* Admin/rol idarəetməsi (PART 22) — privilege escalation + son-super qoruması.
         ƏVVƏL abtr_admins ADMIN_WRITE olduğu üçün İSTƏNİLƏN admin (support belə)
         onu yazıb özünü super edə bilirdi. İndi yalnız `admins.manage` icazəsi
         olan (effektiv: super) yaza bilir, və siyahı ən azı 1 aktiv super
         saxlamalıdır. abtr_adminRoles (xüsusi rollar) eyni icazə ilə qorunur. */
      if (k === 'abtr_admins' || k === 'abtr_adminRoles') {
        if (!adminperms.canManageAdmins(me)) {
          /* Audit (PART 23): super olmayan adminin admin/rol dəyişmə cəhdi. */
          try { billing.auditFail(me ? me.email : 'guest', k, 'admin_manage_denied', 'super admin deyil', { module: 'roles', targetType: 'key', targetId: k }); } catch (e) {}
          rejected.push({ key: k, why: 'forbidden_perm' }); continue;
        }
        if (k === 'abtr_admins') {
          let inc = null; try { inc = JSON.parse(patch[k]); } catch (e) { inc = null; }
          if (!Array.isArray(inc)) { rejected.push({ key: k, why: 'bad_shape' }); continue; }
          if (adminperms.activeSuperCount(inc) < 1) {
            try { billing.auditFail(me.email, k, 'last_super_blocked', 'son aktiv super admin qorunur', { module: 'roles', targetType: 'key', targetId: k }); } catch (e) {}
            rejected.push({ key: k, why: 'last_super' }); continue;
          }
          try { billing.audit(me.email, k, 'admin_users_update', null, null, { module: 'roles', targetType: 'key', targetId: k, meta: { count: inc.length } }); } catch (e) {}
        } else {
          try { billing.audit(me.email, k, 'admin_roles_update', null, null, { module: 'roles', targetType: 'key', targetId: k }); } catch (e) {}
        }
        store.writeKey(null, k, patch[k], false);
        applied.push(k);
        continue;
      }
      /* Sual versiyalaşdırma (Stage 4b) — rəsmi bank dəyişəndə köhnə versiyanı
         sabitlə. TAM İZOLƏ: xəta olsa belə sual yazısı pozulmur. */
      if (k === 'abtr_qbank') {
        try {
          const oldArr = store.readJSON('abtr_qbank', [], null, false);
          let newArr = null; try { newArr = JSON.parse(patch[k]); } catch (e2) { newArr = null; }
          if (Array.isArray(oldArr) && Array.isArray(newArr)) {
            /* Əlaqəli paketlər (Section 9): bu sualı işlədən admin + müəllim
               paketlərini topla ki, versiya qeydi hansı paketlərə aid
               olduğunu saxlasın. Oxuma xətası versiyalaşdırmanı bloklamır. */
            let pkgs = [];
            try {
              const adm = store.readJSON('abtr_admin', {}, null, false) || {};
              if (Array.isArray(adm.admPkgs)) pkgs = pkgs.concat(adm.admPkgs);
              const tmap = store.readJSON('abtr_teacher', {}, null, false) || {};
              const slots = (tmap && typeof tmap === 'object')
                ? (Object.keys(tmap).every((kk) => kk.indexOf('@') > 0) ? Object.keys(tmap).map((kk) => tmap[kk]) : [tmap])
                : [];
              slots.forEach((sl) => { if (sl && Array.isArray(sl.tPkgs)) pkgs = pkgs.concat(sl.tPkgs); });
            } catch (ePk) { pkgs = []; }
            /* captureQbank dəyişən sualların CANLI ver-ini bump edir (massivi
               yerində dəyişir); bump olunmuş massivi yazırıq ki, versiya
               nömrəsi davamlı olsun və snapshot onu dondursun. */
            /* Section 12 — hər dəyişən sual üçün audit yazısı: açar/variant
               dəyişsə 'key_correction', məzmun dəyişsə 'question_edit'. */
            const _chg = [];
            const changed = qversions.captureQbank(oldArr, newArr, {
              by: me ? me.email : '', role: me ? me.role : '', pkgs: pkgs,
              onChange: (d) => _chg.push(d)
            });
            if (changed) patch[k] = JSON.stringify(newArr);
            _chg.forEach((d) => {
              try {
                billing.audit(me ? me.email : 'system', d.qid,
                  d.changeType === 'eval' ? 'key_correction' : 'question_edit',
                  { ver: d.prevVer }, { ver: d.newVer },
                  { module: 'questions', role: me ? me.role : null, targetType: 'question', targetId: d.qid,
                    meta: { changeType: d.changeType, packageIds: d.packageIds, recalc: d.recalc } });
              } catch (eA) {}
            });
          }
        } catch (e) { /* versiyalaşdırma yazını bloklamır */ }
      }
      store.writeKey(me ? me.id : null, k, patch[k], perUser);
      applied.push(k);
    }
    if (applied.length) broadcast('state', { keys: applied, by: me ? me.id : null }, b.clientId);
    return json(res, 200, { ok: true, applied, rejected });
  }

  /* ---- SSE ---- */
  if (p === '/api/events') {
    /* Serverless funksiyalarda uzunömürlü bağlantı saxlamaq olmur.
       204 qaytarırıq → client SSE-ni söndürüb dövri yeniləməyə keçir. */
    if (store.isRemote()) return send(res, 204, '');
    /* Bağlantı sayına hədd. SSE Vercel-də onsuz da söndürülüb, amma
       `npm start` ilə öz serverini qaldıranlarda bu endpoint GİRİŞ
       TƏLƏB ETMİR: anonim axın minlərlə uzunömürlü soket açıb yaddaşı
       və fayl deskriptorlarını tükədə bilərdi. 200 eyni vaxtlı bağlantı
       kiçik quraşdırma üçün çox genişdir (hər açıq tab = 1 bağlantı). */
    if (clients.size >= MAX_SSE_CLIENTS) {
      return json(res, 503, { ok: false, err: 'too_many_clients' },
        { 'Retry-After': '30' });
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.write('retry: 3000\n\n');
    const c = { id: url.searchParams.get('clientId') || crypto.randomUUID(), res };
    clients.add(c);
    const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch (e) {} }, 25000);
    req.on('close', () => { clearInterval(ping); clients.delete(c); });
    return;
  }

  /* ---- billing ---- */
  if (p === '/api/sub/plans') {
    return json(res, 200, { ok: true, plans: billing.plans(url.searchParams.get('role') || null) });
  }

  /* ÖDƏNİŞSİZ ABUNƏLİK YOLU (AUDIT) — bu iki endpoint billing-i BİRBAŞA
     çağırırdı, yəni provayder təsdiqi olmadan premium açılır və real
     komissiya jurnala yazılırdı. Heç bir panel onları çağırmır (panellər
     /api/pay/start işlədir) — ona görə yalnız inkişaf rejimində (manual
     provayder) qalırlar, istehsalatda bağlıdır. */
  const devPayOnly = () => payments.providerName() === 'manual';
  if (p === '/api/sub/subscribe' && method === 'POST') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    if (!devPayOnly()) return json(res, 403, { ok: false, err: 'use_pay_start' });
    const b = await readBody(req);
    /* qiymət client-dən QƏBUL EDİLMİR — plandan götürülür */
    const r = billing.subscribe(me.email, b.planCode, b.idemKey);
    if (!r.ok) return json(res, 400, r);
    if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    broadcast('state', { keys: ['abtr_subs', 'abtr_payTx', 'abtr_commTx'] });
    return json(res, 200, r);
  }

  if (p === '/api/sub/buy' && method === 'POST') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    if (!devPayOnly()) return json(res, 403, { ok: false, err: 'use_pay_start' });
    const b = await readBody(req);
    const r = billing.buyPackage(me.email, b.pkgId, b.idemKey);
    if (!r.ok) return json(res, 400, r);
    if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    broadcast('state', { keys: ['abtr_payTx', 'abtr_commTx'] });
    return json(res, 200, r);
  }

  if (p === '/api/sub/cancel' && method === 'POST') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    const r = billing.cancel(me.email);
    if (r.ok && !(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    broadcast('state', { keys: ['abtr_subs'] });
    return json(res, r.ok ? 200 : 400, r);
  }

  /* ADMIN abunəlik ləğvi (PART 14) — başqa istifadəçinin abunəliyini DÖVR
     SONUNDA ləğv edir (cancelAtPeriodEnd): entitlement dövr bitənə qədər
     QORUNUR. Admin + ayrıca confirm tələb olunur; balansa toxunmur. */
  if (p === '/api/admin/sub/cancel' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'subscriptions.manage') && !adminperms.hasPerm(me, 'plans.update')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const b = await readBody(req);
    const email = String((b && b.email) || '').trim().toLowerCase();
    if (!email) return json(res, 400, { ok: false, err: 'bad_request' });
    if (b.confirm !== true) return json(res, 409, { ok: false, err: 'confirm_required' });
    const r = billing.cancel(email);
    if (r.ok) { billing.audit(me.email, email, 'admin_cancel_sub', null, { at: new Date().toISOString() });
      if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' }); }
    broadcast('state', { keys: ['abtr_subs'] });
    return json(res, r.ok ? 200 : 400, r);
  }

  if (p === '/api/sub/resume' && method === 'POST') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    const r = billing.resume(me.email);
    if (r.ok && !(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    broadcast('state', { keys: ['abtr_subs'] });
    return json(res, r.ok ? 200 : 400, r);
  }

  if (p === '/api/sub/downgrade' && method === 'POST') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    const b = await readBody(req);
    const r = billing.scheduleDowngrade(me.email, b.planCode);
    if (r.ok && !(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    broadcast('state', { keys: ['abtr_subs'] });
    return json(res, r.ok ? 200 : 400, r);
  }

  if (p === '/api/sub/refund' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    const b = await readBody(req);
    const r = billing.refund(b.paymentId, b.reason, me.email, b.partialAmount);
    if (r.ok && !(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    broadcast('state', { keys: ['abtr_payTx', 'abtr_commTx', 'abtr_subs'] });
    return json(res, r.ok ? 200 : 400, r);
  }

  if (p === '/api/sub/access' && method === 'POST') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    const b = await readBody(req);
    const admin = store.readJSON('abtr_admin', {}, null, false) || {};
    const pkg = (admin.admPkgs || []).find((x) => String(x.id) === String(b.pkgId)) || null;
    /* b.purchasedIds QƏBUL EDİLMİR — server öz ödəniş tarixçəsinə baxır */
    return json(res, 200, { ok: true, access: billing.examAccess(me.email, pkg) });
  }

  if (p === '/api/sub/feature' && method === 'GET') {
    if (!me) return json(res, 200, { ok: true, allowed: false });
    return json(res, 200, { ok: true, allowed: billing.hasFeature(me.email, url.searchParams.get('f')) });
  }

  /* ---- earnings ---- */
  if (p === '/api/earn/summary') {
    if (!me || (me.role !== 'teacher' && me.role !== 'admin')) return json(res, 403, { ok: false, err: 'forbidden' });
    const t = url.searchParams.get('teacher') || me.email;
    if (me.role !== 'admin' && t !== me.email) return json(res, 403, { ok: false, err: 'forbidden' });
    return json(res, 200, {
      ok: true, rate: billing.currentRate(t), balance: billing.balance(t),
      students: billing.activePayingStudents(t), commissions: billing.commissions(t)
    });
  }

  if (p === '/api/earn/payout' && method === 'POST') {
    if (!me || me.role !== 'teacher') return json(res, 403, { ok: false, err: 'forbidden' });
    const b = await readBody(req);
    const r = billing.requestPayout(me.email, b.amount);
    /* Əvvəl burada settle() ÜMUMİYYƏTLƏ yox idi: ödəniş tələbi yalnız
       sorğunun sonundakı done() ilə yazılırdı, o isə xətanı udur. */
    if (r.ok && !(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    broadcast('state', { keys: ['abtr_commTx', 'abtr_payouts'] });
    return json(res, r.ok ? 200 : 400, r);
  }

  if (p === '/api/earn/payout/set' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    /* Payout təsdiqi/rədd PUL HƏRƏKƏTİDİR — icazə ilə məhdudlaşır (PART 15). */
    if (!adminperms.hasPerm(me, 'payouts.approve')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const b = await readBody(req);
    const r = billing.setPayout(b.id, b.status, me.email);
    /* Ödənişin statusu pul hərəkətidir — yazı alınmasa uğur demirik. */
    if (r.ok && !(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    broadcast('state', { keys: ['abtr_commTx', 'abtr_payouts'] });
    return json(res, r.ok ? 200 : 400, r);
  }

  /* ---- imtahan (server-side scoring, AUDIT-004) ---- */
  /* /api/exam/questions SİLİNDİ (AUDIT). Səbəb:
       • heç bir panel onu çağırmırdı — canlı axın /api/exam/begin +
         /api/exam/key (examkey.js) üzərindən gedir;
       • hər çağırış `exam_session_<uuid>` adlı YENİ sətir yaradırdı və
         təhvil verilməsə heç vaxt silinmirdi → istənilən tələbə hesabı
         dövrə salıb `abtr_state` cədvəlini limitsiz şişirdə bilirdi.
     Qiymətləndirmə `record` rejimində onsuz da serverdə aparılır. */

  /* Nəticə `record` kimi gəlir, bal isə SERVERDƏ yenidən hesablanır —
     client-in yazdığı bal qəbul edilmir, uyğunsuzluq audit jurnalına düşür. */
  if (p === '/api/exam/submit' && method === 'POST') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    /* Ümumi API həddi (dəqiqədə 600) bura çox genişdir: hər təhvil
       abtr_results-da ayrıca sətirdir və 200 KB-a qədər ola bilər. */
    {
      const lim = rl.submit(req, me.id);
      if (!lim.ok) return json(res, 429, { ok: false, err: 'rate_limited', retryAfter: lim.retryAfter },
        { 'Retry-After': String(lim.retryAfter) });
    }
    const b = await readBody(req);
    let rec;

    if (b.record && typeof b.record === 'object') {
      let src = b.record;
      /* Tanınmayan mərhələ qəbul edilmir. Panellər yalnız
         'blok' | 'main' | 'single' göndərir; uydurma dəyər isə
         qiymətləndirmənin daha yumşaq qoluna düşürdü. */
      if (src.stage !== undefined && !scoring.isStage(src.stage)) {
        return json(res, 400, { ok: false, err: 'bad_stage' });
      }
      /* Təhvili REAL imtahan sessiyasına bağlayırıq. Sessiya id-si
         verilibsə tam yoxlanılır; verilməyibsə (köhnə keşdəki panel,
         və ya açar sorğusu alınmamış imtahan) qeyd QƏBUL OLUNUR, amma
         `verified: false` işarəsi ilə — beləcə heç bir dürüst nəticə
         itmir, saxta olanlar isə seçilir. */
      let sessOk = false;
      let sessStarted = 0;
      let _qDetail = null;   /* per-sual detal (regrade üçün) — sessiya qiymətləndirməsindən */
      const _sid = src && src.examSid != null ? String(src.examSid) : '';
      if (_sid) {
        const vs = examkey.verifySubmission(me.id, _sid, src.total);
        if (!vs.ok) return json(res, 400, { ok: false, err: 'bad_session', reason: vs.err });
        /* Server bu sessiyanın cavablarını ÖZÜ qiymətləndiribsə, client-in
           saydığı sayğaclar ATILIR — bal yalnız server hesabından gəlir.
           Qiymətləndirmə yoxdursa (cavab göndərilməyib, bankda tapılmayan
           sual) qeyd qəbul olunur, amma verified:false qalır. */
        if (vs.graded) {
          /* nüsxə — client obyektinə yazmırıq; sonra pickRecord ağ siyahısı yenə tətbiq olunur */
          src = Object.assign({}, src);
          src.tc = vs.graded.tc;
          src.subjects = vs.graded.subjects;
          src.total = vs.graded.total;
          src.answered = vs.graded.answered;
          src.correct = vs.graded.correct;
          src.wrong = vs.graded.wrong;
          if (Array.isArray(vs.graded.detail)) _qDetail = vs.graded.detail;
        }
        sessOk = !!vs.graded;
        sessStarted = vs.startedAt || 0;
      }
      const v = scoring.verifyRecord(src);
      /* Yalnız tanınan sahələr saxlanılır (pickRecord), kimlik isə
         client-dən DEYİL, sessiyadan. `name` də sessiyadandır: əvvəl
         client verirdi və liderlik cədvəli məhz ada görə qruplaşdırdığı
         üçün başqasının sətrinə bal yazmaq mümkün idi. */
      rec = Object.assign(scoring.pickRecord(src), {
        user: me.email, sid: me.id, role: me.role,
        name: (function () {
          const a = me.account || {};
          const n = String(me.name || ((a.firstName || '') + ' ' + (a.lastName || ''))).trim();
          return (n || me.email).slice(0, 80);
        })(),
        dim: v.dim, dimMax: v.dimMax,
        date: src.date || new Date().toISOString(),
        scoredBy: 'server',
        verified: sessOk
      });
      /* __synced onsuz da ağ siyahıda yoxdur */
      /* Sayğaclar client-dən gəldiyi kimi bazaya düşürdü: fuzz zamanı
         total:1e9, correct:-5 kimi sətirlər yarandı və bütün ortalamaları,
         dəqiqlik faizini və liderliyi saxtalaşdırırdı. Bal onsuz da
         serverdə hesablanır — indi statistik sahələr də təmizlənir. */
      Object.assign(rec, scoring.sanitizeCounts(src));
      /* Per-sual detal (qd) — regrade/audit üçün ORİJİNAL cavablarla saxlanılır.
         Yalnız server qiymətləndirməsindən gəlir (client göndərə bilməz). */
      if (Array.isArray(_qDetail) && _qDetail.length) rec.qd = _qDetail.slice(0, 500);
      /* İmtahana sərf olunan vaxt CLIENT-dən gəlir və heç yerdə
         yoxlanılmırdı: tələbə 3 saatlıq imtahanı `secs: 1` kimi
         göndərib «sürət» analitikasını və müəllimin gördüyü şəkli
         saxtalaşdıra bilirdi. Sessiya bəllidirsə real keçən vaxt
         YUXARI SƏRHƏDDİR — ondan çox ola bilməz.
         Aşağı sərhəd qoymuruq: tez bitirib gec göndərmək mümkündür. */
      if (sessStarted) {
        const elapsed = Math.max(0, Math.floor((Date.now() - sessStarted) / 1000));
        if (rec.secs > elapsed) rec.secs = elapsed;
      }
      /* Mətn sahələri də təmizlənir: topicMiss/subjects AI prompt-una,
         qa[] isə müəllimin brauzerinə düşür. Əvvəl hər ikisi client-dən
         gəldiyi kimi saxlanılırdı. */
      Object.assign(rec, scoring.sanitizeRecord(src));
      if (v.tampered) {
        rec.clientDim = v.claimed;
        billing.audit('system', me.email, 'exam_score_corrected', { dim: v.claimed }, { dim: v.dim });
      }
    } else {
      return json(res, 400, { ok: false, err: 'no_payload' });
    }

    /* Tarix client-dən gəlir və yararsız ola bilər — bazaya çatmazdan
       əvvəl normallaşdırırıq ki, nəticə itməsin. */
    { const _d = new Date(rec.date);
      rec.date = isNaN(_d.getTime()) ? new Date().toISOString() : _d.toISOString(); }

    /* Hər cəhd AYRI sətirdir. Dublikat qoruması id ilə (istifadəçi+tarix),
       ona görə oxu-dəyiş-yaz yoxdur və paralel göndərişlər itmir. */
    await results.add(rec);
    broadcast('state', { keys: ['abtr_results'] });
    return json(res, 200, { ok: true, result: rec });
  }

  /* ---- admin ---- */
  if (p === '/api/admin/users') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    const list = Object.values(store.accounts()).map(auth.publicAccount);
    return json(res, 200, { ok: true, users: list });
  }

  /* Admin: istifadəçini əl ilə təsdiqlə (dəstək halları / email çatmayanda) */
  if (p === '/api/admin/verify-user' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'users.verify')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const b = await readBody(req);
    const acc = store.accountByEmail(auth.normalizeEmail(b.email));
    if (!acc) return json(res, 404, { ok: false, err: 'not_found' });

    acc.emailVerified = true;
    acc.verifiedAt = new Date().toISOString();
    acc.verifyHash = null;
    acc.verifyExp = null;
    /* MÜƏLLİM TƏLƏBİ: qeydiyyat `role:'student'` + `requestedRole:'teacher'`
       yaradır. Admin bu hesabı təsdiqləyəndə YALNIZ e-poçt təsdiqlənir,
       rol student qalırdı — müəllim giriş edəndə tələbə paneli açılırdı.
       İndi təsdiq müəllim tələbini də müəllim edir (kod verilir, tələb
       təmizlənir, açıq sessiyalar bağlanır). */
    let becameTeacher = false;
    if (acc.requestedRole === 'teacher' && acc.role !== 'teacher') {
      acc.role = 'teacher';
      if (!acc.teacherCode) acc.teacherCode = auth.makeTeacherCode(acc);
      acc.requestedRole = '';
      becameTeacher = true;
    }
    store.putAccount(acc);
    if (becameTeacher) { try { store.dropSessionsByUid(acc.id); } catch (e) {} }
    seed.syncUsersKey();
    await settle();

    billing.audit(me.email, acc.email, becameTeacher ? 'verify_and_make_teacher' : 'manual_email_verify', null, { by: me.email });
    broadcast('users', { at: Date.now() });
    return json(res, 200, { ok: true, user: auth.publicAccount(acc) });
  }

  /* Admin: müəllim rolunu ƏL İLƏ verir (və geri alır).
     Qeydiyyat artıq müəllim rolu vermir (auth.register), e-poçt təsdiqi də
     vermir — rol dəyişikliyi YALNIZ buradadır. Yəni domen qoşulub məktublar
     çatmağa başlayanda müəllim hesabı ÖZ-ÖZÜNƏ aktivləşmir. */
  if (p === '/api/admin/set-role' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'users.manage')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const b = await readBody(req);
    const want = String(b.role || '').trim();
    if (want !== 'teacher' && want !== 'student') {
      return json(res, 400, { ok: false, err: 'bad_role' });
    }
    const acc = store.accountByEmail(auth.normalizeEmail(b.email));
    if (!acc) return json(res, 404, { ok: false, err: 'not_found' });
    /* Admin hesabının rolu buradan dəyişdirilmir (özünü kilidləmə riski). */
    if (acc.role === 'admin') return json(res, 400, { ok: false, err: 'admin_account' });

    acc.role = want;
    if (want === 'teacher' && !acc.teacherCode) acc.teacherCode = auth.makeTeacherCode(acc);
    /* Admin rolu verəndə e-poçt da təsdiqlənmiş sayılır — əks halda müəllim
       «Müəllim et»-dən sonra da `email_not_verified` ilə giriş edə bilmirdi. */
    if (!acc.emailVerified) { acc.emailVerified = true; acc.verifiedAt = new Date().toISOString(); acc.verifyHash = null; acc.verifyExp = null; }
    acc.requestedRole = '';
    store.putAccount(acc);
    /* Rol dəyişəndə AÇIQ sessiyalar köhnə səlahiyyətlə qalmamalıdır
       (remote-da uid üzrə birbaşa silinir). */
    try { store.dropSessionsByUid(acc.id); } catch (e) {}
    seed.syncUsersKey();
    if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });

    billing.audit(me.email, acc.email, 'admin_set_role', null, { by: me.email, role: want });
    broadcast('users', { at: Date.now() });
    return json(res, 200, { ok: true, user: auth.publicAccount(acc) });
  }

  /* Admin: təsdiqlənməmiş hesabların siyahısı */
  /* Admin: abunəliyi əl ilə ver / ləğv et.
     abtr_subs SERVER_ONLY-dir, ona görə panel onu birbaşa yaza bilmir:
     client optimistik yazır, sonrakı reconcile serverdən həqiqəti çəkir və
     abunəlik yox olur. Ödəniş provayderi qoşulana qədər abunəlik vermənin
     yeganə düzgün yolu budur. */
  if (p === '/api/admin/set-sub' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'subscriptions.manage')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const b = await readBody(req);
    const email = auth.normalizeEmail(b.email);
    if (!store.accountByEmail(email)) return json(res, 404, { ok: false, err: 'not_found' });

    const cancelling = b.action === 'cancel';
    const r = cancelling
      ? billing.cancelNow(email)
      : billing.subscribe(email, String(b.planCode || ''), 'admin_' + Date.now().toString(36), { grantedBy: me.email });
    if (!r || !r.ok) return json(res, 400, r || { ok: false, err: 'failed' });

    billing.audit(me.email, email, cancelling ? 'admin_sub_cancel' : 'admin_sub_grant',
      null, { by: me.email, planCode: b.planCode || null });
    /* Yazı bazaya çatmayıbsa UĞUR demirik — yoxsa panel dəyişikliyi
       göstərir, sonrakı snapshot isə köhnə dəyəri geri gətirir.
       abtr_subs cədvəlinə yazı da BURADA bitir (settle), yoxsa panelin
       dərhalki refresh-i köhnə sətri oxuyur. */
    if (!(await settle())) {
      return json(res, 503, { ok: false, err: 'db_write_failed' });
    }
    broadcast('state', { keys: ['abtr_subs', 'abtr_payTx', 'abtr_commTx'] });
    return json(res, 200, { ok: true, sub: r.sub || null });
  }

  /* Müəllim öz dəvət kodunu yeniləyir.
     ƏVVƏL panel kodu yalnız komponentin yaddaşında yaradırdı ('MCB-' +
     təsadüfi) — server onu heç vaxt görmürdü. Nəticə: tələbə həmin kodu
     yazanda «kod tapılmadı» alırdı, çünki axtarış hesabın teacherCode
     sahəsinə görə gedir. İndi kod SERVERDƏ yaranır və hesaba yazılır. */
  if (p === '/api/teacher/code' && method === 'POST') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    if (me.role !== 'teacher') return json(res, 403, { ok: false, err: 'teachers_only' });
    const code = auth.makeTeacherCode(me.account);
    me.account.teacherCode = code;
    store.putAccount(me.account);
    if (store.isRemote()) {
      try { await store.flushWrites(); }
      catch (e) { return json(res, 503, { ok: false, err: 'db_write_failed' }); }
    }
    billing.audit(me.email, me.email, 'teacher_code_regen', null, { code: code });
    await settle();
    return json(res, 200, { ok: true, code: code });
  }

  /* Tələbə müəllim koduna görə özünü bağlayır (profildən).
     Qeydiyyatdakı ilə EYNİ məntiq — billing.linkStudent. */
  if (p === '/api/teacher/join' && method === 'POST') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    if (me.role !== 'student') return json(res, 403, { ok: false, err: 'students_only' });
    const b = await readBody(req);
    const code = String(b.code || '').trim().toUpperCase();
    if (!code) return json(res, 400, { ok: false, err: 'no_code' });

    const acc = Object.values(store.accounts()).find(
      (a) => a.role === 'teacher' && String(a.teacherCode || '').toUpperCase() === code
    );
    if (!acc) return json(res, 404, { ok: false, err: 'bad_code' });

    /* Kod düzgündür, amma bağlantı DƏRHAL qurulmur: müəllim təsdiqləməlidir.
       Sorğu serverdə yazılır ki, tələbə onu dəyişdirə/uydura bilməsin. */
    const reqs = store.readJSON(JOIN_KEY, [], null, false);
    const list = Array.isArray(reqs) ? reqs : [];
    const em = String(me.email).toLowerCase();
    const tEm = String(acc.email).toLowerCase();
    const subj = String(b.subject || '').trim();
    const idx = list.findIndex((r) => r && String(r.email || '').toLowerCase() === em
      && String(r.teacher || '').toLowerCase() === tEm && String(r.subj || '') === subj);
    const rec = {
      id: (idx >= 0 && list[idx].id) || ('jr_' + Date.now().toString(36)),
      email: em, name: me.account.name || em, teacher: tEm, code: code, subj: subj,
      status: 'pending', at: new Date().toISOString()
    };
    if (idx >= 0) list[idx] = rec; else list.unshift(rec);
    store.writeJSON(JOIN_KEY, list.slice(0, 500), null, false);
    billing.audit(me.email, acc.email, 'student_join_request', null, { code: code, subj: subj });
    await settle();
    broadcast('state', { keys: [JOIN_KEY] });
    return json(res, 200, { ok: true, pending: true,
      teacher: { name: acc.name || acc.email, subject: acc.subject || '' } });
  }

  /* Müəllim sorğunu təsdiqləyir və ya rədd edir. Bağlantı MƏHZ burada
     qurulur — abtr_stuTeacher SERVER_ONLY-dir, client ona yaza bilmir. */
  if (p === '/api/teacher/join-decide' && method === 'POST') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    if (me.role !== 'teacher') return json(res, 403, { ok: false, err: 'teachers_only' });
    const b = await readBody(req);
    const sEm = auth.normalizeEmail(b.email);
    const approve = b.approve !== false;
    if (!sEm) return json(res, 400, { ok: false, err: 'no_email' });

    const reqs = store.readJSON(JOIN_KEY, [], null, false);
    const list = Array.isArray(reqs) ? reqs : [];
    const tEm = String(me.email).toLowerCase();
    const hit = list.filter((r) => r && String(r.email || '').toLowerCase() === sEm
      && String(r.teacher || '').toLowerCase() === tEm);
    if (!hit.length) return json(res, 404, { ok: false, err: 'no_request' });

    hit.forEach((r) => { r.status = approve ? 'accepted' : 'rejected';
      r.decidedAt = new Date().toISOString(); });
    store.writeJSON(JOIN_KEY, list, null, false);
    if (approve) billing.linkStudent(sEm, me.email);
    billing.audit(me.email, sEm, approve ? 'join_approved' : 'join_rejected', null, null);
    await settle();
    broadcast('state', { keys: [JOIN_KEY, 'abtr_stuTeacher'] });
    return json(res, 200, { ok: true, status: approve ? 'accepted' : 'rejected' });
  }

  /* Müəllim öz tələbəsini bloklayır / açır. abtr_moderation ADMIN_WRITE
     olduğuna görə client birbaşa yaza bilmirdi — blok panelə görünürdü,
     lakin serverə çatmır, tələbə girməyə davam edirdi. Sahiblik burada
     yoxlanır: müəllim YALNIZ öz tələbəsinə və YALNIZ blok/açma edə bilir.
     Admin da bu marşrutu işlədə bilər (istənilən tələbə). */
  if (p === '/api/teacher/block-student' && method === 'POST') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    if (me.role !== 'teacher' && me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    const b = await readBody(req);
    const sEm = auth.normalizeEmail(b.email);
    const block = b.block !== false;
    if (!sEm) return json(res, 400, { ok: false, err: 'no_email' });

    const target = Object.values(store.accounts())
      .find((a) => String(a.email || '').toLowerCase() === sEm);
    if (!target || target.role !== 'student') return json(res, 404, { ok: false, err: 'not_student' });

    if (me.role === 'teacher') {
      const owner = String(billing.teacherOf(sEm) || '').toLowerCase();
      if (owner !== String(me.email).toLowerCase()) return json(res, 403, { ok: false, err: 'not_your_student' });
    }

    const mod = store.readJSON('abtr_moderation', {}, null, false) || {};
    let arr = Array.isArray(mod.stuBlocked) ? mod.stuBlocked : [];
    mod.meta = (mod.meta && typeof mod.meta === 'object') ? mod.meta : {};
    const prevMeta = mod.meta[sEm] || {};

    /* Müəllim adminin qoyduğu bloku aça bilməz. */
    if (me.role === 'teacher' && !block && prevMeta.by === 'admin') {
      return json(res, 403, { ok: false, err: 'admin_block' });
    }

    if (block) { if (arr.indexOf(sEm) < 0) arr.push(sEm); }
    else { arr = arr.filter((x) => x !== sEm); }
    mod.stuBlocked = arr;
    mod.meta[sEm] = Object.assign({}, prevMeta, {
      by: me.role, reason: String(b.reason || '').slice(0, 300),
      action: block ? 'block' : 'unblock', at: new Date().toISOString()
    });
    store.writeJSON('abtr_moderation', mod, null, false);
    billing.audit(me.email, sEm, block ? 'teacher_block_student' : 'teacher_unblock_student', null, { by: me.role });
    if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    /* Blok dərhal qüvvəyə minsin: tələbənin açıq sessiyaları bağlanır. */
    if (block && target.id) { try { store.dropSessionsByUid(target.id); } catch (e) {} }
    broadcast('state', { keys: ['abtr_moderation'] });
    return json(res, 200, { ok: true, blocked: block });
  }

  /* Admin: BÜTÜN sualları sil — admin bankı (abtr_qbank) + qlobal siyahı
     (abtr_qbList) + hər müəllimin öz bankı (abtr_teacher[*].tQBank/qbList).
     Paketlər, ev tapşırıqları, ödənişlər TOXUNULMUR. Client admin başqa
     müəllimin xanasını yaza bilmədiyinə görə (öz-xana məhdudiyyəti) bu toplu
     silmə yalnız serverdə mümkündür. */
  if (p === '/api/admin/wipe-questions' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'questions.approve')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    let removed = 0;
    const len = (v) => (Array.isArray(v) ? v.length : 0);

    const qbank = store.readJSON('abtr_qbank', [], null, false);
    removed += len(qbank);
    store.writeJSON('abtr_qbank', [], null, false);

    const qbList = store.readJSON('abtr_qbList', [], null, false);
    removed += len(qbList);
    store.writeJSON('abtr_qbList', [], null, false);

    const tmap = store.readJSON('abtr_teacher', {}, null, false) || {};
    if (tmap && typeof tmap === 'object' && !Array.isArray(tmap)) {
      Object.keys(tmap).forEach((em) => {
        const slot = tmap[em];
        if (slot && typeof slot === 'object') {
          if (Array.isArray(slot.tQBank)) { removed += slot.tQBank.length; slot.tQBank = []; }
          if (Array.isArray(slot.qbList)) { removed += slot.qbList.length; slot.qbList = []; }
        }
      });
      store.writeJSON('abtr_teacher', tmap, null, false);
    }

    try { billing.audit(me.email, 'all', 'admin_wipe_questions', null, { removed }); } catch (e) {}
    if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    broadcast('state', { keys: ['abtr_qbank', 'abtr_qbList', 'abtr_teacher'] });
    return json(res, 200, { ok: true, removed });
  }

  /* Admin «Müəllim sual bankı»: BİR müəllimin bankından TƏK sual silir.
     Client başqa müəllimin xanasını yaza bilmədiyinə görə serverdə edilir. */
  if (p === '/api/admin/teacher-q-del' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'questions.approve')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const b = await readBody(req);
    const em = String((b && b.email) || '').trim().toLowerCase();
    const qid = String((b && b.qid) || '').trim();
    if (!em || !qid) return json(res, 400, { ok: false, err: 'bad_request' });
    const tmap = store.readJSON('abtr_teacher', {}, null, false) || {};
    const slot = tmap[em];
    if (!slot || typeof slot !== 'object') return json(res, 404, { ok: false, err: 'teacher_not_found' });
    let removed = 0;
    if (Array.isArray(slot.tQBank)) { const n0 = slot.tQBank.length; slot.tQBank = slot.tQBank.filter((q) => String(q && q.id) !== qid); removed += n0 - slot.tQBank.length; }
    if (Array.isArray(slot.qbList)) { const n0 = slot.qbList.length; slot.qbList = slot.qbList.filter((q) => String(q && q.id) !== qid); removed += n0 - slot.qbList.length; }
    if (!removed) return json(res, 404, { ok: false, err: 'q_not_found' });
    store.writeJSON('abtr_teacher', tmap, null, false);
    try { billing.audit(me.email, em, 'admin_teacher_q_del', null, { qid, removed }); } catch (e) {}
    if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    broadcast('state', { keys: ['abtr_teacher'] });
    return json(res, 200, { ok: true, removed });
  }

  /* ===== Regrade — admin təsdiqli yenidən-hesablama (Stage 4) ===== */
  if (p === '/api/admin/regrade/list' && method === 'GET') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'results.read')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    return json(res, 200, { ok: true, requests: regrade.all() });
  }
  /* PART 20 — Sual analitikası & keyfiyyət qiymətləndirməsi. Tarixi cəhd
     datasını YALNIZ OXUYUR (abtr_results → qa). Nəticələrə baxış icazəsi
     tələb olunur. Statistik etibarsız metrikalar reliable:false ilə gəlir. */
  if (p === '/api/admin/question-analytics' && method === 'GET') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'results.read')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const limit = Math.max(100, Math.min(20000, parseInt(url.searchParams.get('limit'), 10) || 5000));
    try {
      const data = await qanalytics.compute({ results, store, qversions }, { limit });
      return json(res, 200, { ok: true, analytics: data });
    } catch (e) {
      return json(res, 500, { ok: false, err: 'analytics_failed' });
    }
  }
  /* ===== PART 28 — Texniki monitorinq & sistem sağlamlığı ===== */
  /* REAL metrikalar (in-process sorğu/latency/xəta, Node resursları, AI
     istifadəsi, storage, job, db). UYDURMA metrika yoxdur — ölçülə bilməyən
     «unavailable». Alertlər real həddən yaranır, DUBLİKAT birləşir. */
  if (p === '/api/admin/health/metrics' && method === 'GET') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    const m = monitor.metrics();
    const resPr = monitor.resources();
    /* AI istifadəsi — REAL aqreqat (abtr_aiUsage) */
    let ai = { configured: !!(config.ANTHROPIC_API_KEY || config.AI_API_KEY), spentUsd: 0, requests: 0, tokensIn: 0, tokensOut: 0 };
    try { const au = aiusage.all ? aiusage.all() : {}; Object.values(au || {}).forEach((u) => { if (u && typeof u === 'object') { ai.spentUsd += Number(u.spentUsd || 0) + Number(u.extraUsd || 0); ai.requests += Number(u.requests || 0); ai.tokensIn += Number(u.tokensIn || 0); ai.tokensOut += Number(u.tokensOut || 0); } }); ai.spentUsd = Math.round(ai.spentUsd * 100) / 100; } catch (e) {}
    /* Storage — REAL KV ölçüsü + uploads */
    let kv = { keyCount: 0, bytes: 0 };
    try { const g = store.get().global || {}; Object.keys(g).forEach((k) => { if (k.indexOf('abtr_') === 0) { kv.keyCount++; kv.bytes += Buffer.byteLength(String(g[k] || ''), 'utf8'); } }); } catch (e) {}
    let up = null; try { up = uploads.stats(); } catch (e) {}
    /* Background jobs — REAL: gözləyən yazılar */
    let jobs = { pendingWrites: 0 };
    try { jobs.pendingWrites = store.pendingChangeCount ? store.pendingChangeCount() : 0; } catch (e) {}
    const db = { mode: store.isRemote() ? 'supabase' : 'file', ok: !req.__dbError, error: req.__dbError || null,
      note: store.isRemote() ? 'Supabase daxili performans metrikaları bu endpointdən əlçatan deyil — dashboard-dan yoxlayın.' : null };
    /* Alert qiymətləndir + dedup (REAL həddən) */
    const fresh = monitor.evaluate(m, resPr, { dbError: req.__dbError || null });
    let alerts = []; try { alerts = store.readJSON('abtr_healthAlerts', [], null, false) || []; } catch (e) {}
    if (!Array.isArray(alerts)) alerts = [];
    const ded = monitor.dedupeAlerts(alerts, fresh, 30 * 60 * 1000, Date.now());
    if (ded.added || fresh.length) { try { store.writeJSON('abtr_healthAlerts', ded.list, null, false); await settle(); } catch (e) {} }
    const level = ded.list.slice(0, 20).some((a) => a.level === 'critical' && (Date.now() - new Date(a.lastAt).getTime()) < 30 * 60 * 1000) ? 'critical'
      : fresh.some((a) => a.level) ? 'warning' : (req.__dbError ? 'critical' : 'ok');
    return json(res, 200, { ok: true,
      scope: store.isRemote() ? 'per-instance (serverless — soyuq başlanğıcda sıfırlanır)' : 'process',
      level, requests: m, resources: resPr, ai, storage: { kv, uploads: up }, jobs, db,
      activeAlerts: fresh, incidents: ded.list.slice(0, 30) });
  }

  /* ===== PART 27 — Data lifecycle (arxiv/soft-delete/bərpa) ===== */
  if ((p === '/api/admin/lifecycle/status' || p === '/api/admin/lifecycle/archive' ||
       p === '/api/admin/lifecycle/restore' || p === '/api/admin/lifecycle/delete')) {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'users.manage')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const rj = (k, d) => { try { return store.readJSON(k, d, null, false); } catch (e) { return d; } };
    const lcDeps = (email) => lifecycle.dependencies(email, {
      results: rj('abtr_results', []), payments: (function () { try { return store.readJSON('abtr_payTx', [], null, false) || []; } catch (e) { return []; } })(),
      commissions: (function () { try { return store.readJSON('abtr_commTx', [], null, false) || []; } catch (e) { return []; } })(),
      subs: rj('abtr_subs', {}), stuTeacher: rj('abtr_stuTeacher', {})
    });
    const lcLog = (ev) => { let l = rj('abtr_lifecycleLog', []); if (!Array.isArray(l)) l = []; l.unshift(ev); store.writeJSON('abtr_lifecycleLog', l.slice(0, 1000), null, false); };

    if (p === '/api/admin/lifecycle/status' && method === 'GET') {
      const email = auth.normalizeEmail(url.searchParams.get('email') || '');
      if (!email) return json(res, 400, { ok: false, err: 'no_email' });
      const ov = rj('abtr_userOv', {});
      const acc = store.accountByEmail(email);
      return json(res, 200, { ok: true, email, exists: !!acc, role: acc ? acc.role : null,
        status: lifecycle.statusOf(ov, email), dependencies: lcDeps(email) });
    }
    if (p === '/api/admin/lifecycle/archive' && method === 'POST') {
      const b = await readBody(req); const email = auth.normalizeEmail(b.email || '');
      if (!email) return json(res, 400, { ok: false, err: 'no_email' });
      const acc = store.accountByEmail(email);
      if (acc && acc.role === 'admin') return json(res, 403, { ok: false, err: 'admin_account' });
      const ov = rj('abtr_userOv', {});
      const next = lifecycle.archive(ov, email, me.email, String(b.reason || ''));
      store.writeJSON('abtr_userOv', next, null, false);
      try { if (acc && acc.id) store.dropSessionsByUid(acc.id); } catch (e) {}  /* açıq sessiya bağlanır */
      lcLog({ kind: 'archive', email, by: me.email, at: new Date().toISOString(), reason: String(b.reason || '') });
      try { billing.audit(me.email, email, 'account_archive', null, { reason: String(b.reason || '') }, { module: 'users', targetType: 'account', targetId: email }); } catch (e) {}
      if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
      return json(res, 200, { ok: true, status: lifecycle.statusOf(next, email) });
    }
    if (p === '/api/admin/lifecycle/restore' && method === 'POST') {
      const b = await readBody(req); const email = auth.normalizeEmail(b.email || '');
      if (!email) return json(res, 400, { ok: false, err: 'no_email' });
      const ov = rj('abtr_userOv', {});
      const next = lifecycle.restore(ov, email);
      store.writeJSON('abtr_userOv', next, null, false);
      lcLog({ kind: 'restore', email, by: me.email, at: new Date().toISOString() });
      try { billing.audit(me.email, email, 'account_restore', null, null, { module: 'users', targetType: 'account', targetId: email }); } catch (e) {}
      if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
      return json(res, 200, { ok: true, status: lifecycle.statusOf(next, email) });
    }
    if (p === '/api/admin/lifecycle/delete' && method === 'POST') {
      const b = await readBody(req); const email = auth.normalizeEmail(b.email || '');
      if (!email) return json(res, 400, { ok: false, err: 'no_email' });
      const acc = store.accountByEmail(email);
      if (acc && acc.role === 'admin') return json(res, 403, { ok: false, err: 'admin_account' });
      /* Açıq təsdiq — dağıdıcı silmə */
      if (b.confirm !== true || String(b.confirmPhrase || '').trim().toUpperCase() !== 'SİL') {
        return json(res, 409, { ok: false, err: 'confirm_required', need: 'confirm=true + confirmPhrase="SİL"' });
      }
      const deps = lcDeps(email);  /* QORUNACAQ qeydlər — silinmir */
      try { if (acc && acc.id) store.dropSessionsByUid(acc.id); } catch (e) {}
      try { store.removeAccount(email); } catch (e) {}
      /* MALİYYƏ və İMTAHAN qeydləri (abtr_payTx/commTx/results) e-poçta görə
         açarlanır — TOXUNULMUR, qalır. Yalnız hesab (PII) silinir. */
      lcLog({ kind: 'delete', email, by: me.email, at: new Date().toISOString(), preserved: deps.preserved, deps: { results: deps.results, payments: deps.payments, commissions: deps.commissions } });
      try { billing.audit(me.email, email, 'account_delete', null, { preserved: deps.preserved }, { module: 'users', targetType: 'account', targetId: email }); } catch (e) {}
      if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
      return json(res, 200, { ok: true, deleted: true, preserved: deps.preserved });
    }
    return json(res, 404, { ok: false, err: 'not_found' });
  }

  /* ===== PART 26 — Ehtiyat nüsxə & bərpa ===== */
  /* STATUS — DÜRÜST: panel tam Postgres backup yarada bilmir; Supabase
     avtomatik backup/PITR plandan asılıdır. Saxta qeyd yoxdur. */
  if (p === '/api/admin/backup/status' && method === 'GET') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'backup.manage')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const g = (function () { try { return store.get().global || {}; } catch (e) { return {}; } })();
    let keyCount = 0, bytes = 0;
    Object.keys(g).forEach((k) => { if (k.indexOf('abtr_') === 0) { keyCount++; bytes += Buffer.byteLength(String(g[k] || ''), 'utf8'); } });
    let log = []; try { log = store.readJSON('abtr_backupLog', [], null, false) || []; } catch (e) {}
    if (!Array.isArray(log)) log = [];
    const lastBackup = log.find((x) => x && x.kind === 'backup') || null;   /* REAL — yoxdursa null */
    const lastRestore = log.find((x) => x && x.kind === 'restore') || null;
    return json(res, 200, { ok: true,
      provider: backup.providerInfo(store.isRemote()),
      kv: { keyCount, bytes },
      lastBackup: lastBackup ? { at: lastBackup.at, by: lastBackup.by, keyCount: lastBackup.keyCount } : null,
      lastRestore: lastRestore ? { at: lastRestore.at, by: lastRestore.by, replaced: lastRestore.replaced } : null,
      history: log.slice(0, 20)
    });
  }
  /* DOWNLOAD — real KV snapshot faylı. REAL hadisə loglanır. */
  if (p === '/api/admin/backup/download' && method === 'GET') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'backup.manage')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const g = (function () { try { return store.get().global || {}; } catch (e) { return {}; } })();
    const snap = backup.build(g, store.isRemote() ? 'supabase' : 'file');
    let log = store.readJSON('abtr_backupLog', [], null, false) || []; if (!Array.isArray(log)) log = [];
    log.unshift({ id: impId('bk'), kind: 'backup', by: me.email, at: snap.at, keyCount: snap.keyCount, bytes: snap.bytes });
    store.writeJSON('abtr_backupLog', log.slice(0, 500), null, false);
    try { billing.audit(me.email, 'backup', 'backup_download', null, { keyCount: snap.keyCount, bytes: snap.bytes }, { module: 'backup', targetType: 'backup', targetId: 'kv-snapshot' }); } catch (e) {}
    try { await settle(); } catch (e) {}  /* backupLog + audit persist */
    const fname = 'abtr-backup-' + snap.at.slice(0, 10) + '.json';
    return send(res, 200, JSON.stringify(snap), { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="' + fname + '"' });
  }
  /* VERIFY — bərpadan əvvəl snapshot-u yoxla + PLAN (dry-run, yazmır). */
  if (p === '/api/admin/backup/verify' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'backup.manage')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const b = await readBody(req);
    const snap = b && b.snapshot;
    const v = backup.verify(snap);
    if (!v.valid) return json(res, 200, { ok: true, valid: false, errors: v.errors });
    const g = (function () { try { return store.get().global || {}; } catch (e) { return {}; } })();
    return json(res, 200, { ok: true, valid: true, keyCount: v.keyCount, plan: backup.restorePlan(g, snap) });
  }
  /* RESTORE — DAĞIDICI. Açıq təsdiq (confirm + ifadə) olmadan İCRA OLUNMUR. */
  if (p === '/api/admin/backup/restore' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'backup.manage')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const b = await readBody(req);
    const snap = b && b.snapshot;
    const v = backup.verify(snap);
    if (!v.valid) return json(res, 400, { ok: false, err: 'invalid_snapshot', errors: v.errors });
    /* Açıq təsdiq tələbi — təsadüfi/səssiz dağıdıcı bərpanın qarşısı */
    if (b.confirm !== true || String(b.confirmPhrase || '').trim().toUpperCase() !== 'BƏRPA ET') {
      return json(res, 409, { ok: false, err: 'confirm_required', need: 'confirm=true + confirmPhrase="BƏRPA ET"' });
    }
    const g = (function () { try { return store.get().global || {}; } catch (e) { return {}; } })();
    const plan = backup.restorePlan(g, snap);
    let applied = 0;
    Object.keys(snap.keys).forEach((k) => { try { store.writeKey(null, k, snap.keys[k], false); applied++; } catch (e) {} });
    let log = store.readJSON('abtr_backupLog', [], null, false) || []; if (!Array.isArray(log)) log = [];
    log.unshift({ id: impId('rs'), kind: 'restore', by: me.email, at: new Date().toISOString(),
      applied, replaced: plan.replaceCount, added: plan.addCount, snapshotAt: snap.at });
    store.writeJSON('abtr_backupLog', log.slice(0, 500), null, false);
    try { billing.audit(me.email, 'backup', 'backup_restore', { keys: plan.total }, { applied, replaced: plan.replaceCount, added: plan.addCount }, { module: 'backup', targetType: 'restore', targetId: 'kv-snapshot' }); } catch (e) {}
    if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    return json(res, 200, { ok: true, applied, replaced: plan.replaceCount, added: plan.addCount });
  }

  /* ===== PART 25 — Toplu idxal / ixrac ===== */
  /* İXRAC — formula-injection-safe CSV. «Hesabat ixracı» icazəsi.
     Həssas data qorunur (parol hash-ı HEÇ VAXT ixrac olunmur). */
  if (p === '/api/admin/export' && method === 'GET') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'reports.export')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const type = String(url.searchParams.get('type') || '').trim();
    const rj = (k) => { try { return store.readJSON(k, [], null, false) || []; } catch (e) { return []; } };
    let head = [], rows = [], fname = type;
    const LBL = ['A', 'B', 'C', 'D', 'E'];
    if (type === 'questions') {
      head = ['Fənn', 'Sual', 'A', 'B', 'C', 'D', 'E', 'Düzgün', 'Mövzu', 'Çətinlik'];
      const qb = rj('abtr_qbank'); const arr = Array.isArray(qb) ? qb : (qb.questions || []);
      rows = arr.map((q) => { const o = q.opts || []; return [q.subj || '', q.qAz || q.q || '', o[0] || '', o[1] || '', o[2] || '', o[3] || '', o[4] || '', (q.correct != null ? LBL[q.correct] : ''), q.topic || '', q.diff || '']; });
    } else if (type === 'packages') {
      head = ['Ad', 'No', 'Fənn', 'Sual sayı', 'Qiymət', 'Saat'];
      const adm = store.readJSON('abtr_admin', {}, null, false) || {};
      rows = (adm.admPkgs || []).map((p2) => [p2.title || p2.name || '', p2.no || '', p2.subject || '', (p2.questions ? p2.questions.length : (p2.qCount || '')), p2.price != null ? p2.price : '', p2.hours || '']);
    } else if (type === 'users') {
      head = ['Ad', 'E-poçt', 'Rol', 'Qrup/Fənn', 'Qeydiyyat'];
      rows = Object.values(store.accounts()).map((a) => [a.name || '', a.email || '', a.role || '', a.group || a.subject || '', a.createdAt || '']); /* parol hash-ı YOX */
    } else if (type === 'results') {
      head = ['İstifadəçi', 'Tarix', 'DİM', 'DİM maks', 'Düz', 'Səhv', 'Cəmi'];
      rows = rj('abtr_results').map((r) => [r.user || '', r.date || '', r.dim != null ? r.dim : '', r.dimMax != null ? r.dimMax : '', r.correct != null ? r.correct : '', r.wrong != null ? r.wrong : '', r.total != null ? r.total : '']);
    } else if (type === 'financial') {
      head = ['Tarix', 'İstifadəçi', 'Tip', 'Açıqlama', 'Məbləğ', 'Status'];
      rows = rj('abtr_payTx').map((t) => [t.date || '', t.user || '', t.type || '', t.label || '', t.amount != null ? t.amount : '', t.status || '']);
    } else if (type === 'audit') {
      head = ['Vaxt', 'Aktor', 'Əməl', 'Modul', 'Status', 'Hədəf'];
      rows = rj('abtr_subAudit').map((a) => [a.at || '', a.actorEmail || a.admin || '', a.action || '', a.module || '', a.status || '', a.targetId || a.target || '']);
    } else {
      return json(res, 400, { ok: false, err: 'unknown_type' });
    }
    const csv = csvsafe.toCSV(head, rows, {});
    try { billing.audit(me.email, 'export:' + type, 'data_export', null, { rows: rows.length }, { module: 'exports', targetType: 'export', targetId: type }); } catch (e) {}
    try { await settle(); } catch (e) {}  /* audit yazısını persist et (cavab onsuz da fayldır) */
    return send(res, 200, csv, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="' + fname + '.csv"' });
  }
  /* İDXAL — PREVIEW (validasiya, HEÇ NƏ YAZMIR). «İdxal» icazəsi. */
  if (p === '/api/admin/import/preview' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'imports.run')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const b = await readBody(req);
    const entity = String((b && b.entity) || '').trim();
    if (!importer.SCHEMAS[entity]) return json(res, 400, { ok: false, err: 'unknown_entity' });
    const parsed = csvsafe.parseCSV(String((b && b.csv) || ''));
    const existing = importExistingKeys(entity);
    const prev = importer.validate(entity, parsed.rows, existing);
    /* Böyük preview-i kəs (ilk 200 sətir göstərilir, xülasə tamdır) */
    const shown = prev.rows.slice(0, 200);
    return json(res, 200, { ok: true, entity, canCommit: prev.canCommit, total: prev.total, summary: prev.summary, idemKey: prev.idemKey, rows: shown, truncated: prev.rows.length > shown.length });
  }
  /* İDXAL — COMMIT (yalnız commit-edilə bilən entity: questions). Dedup,
     ÜZƏRİNƏ YAZMADAN, idempotent, tarixçə + audit. */
  if (p === '/api/admin/import/commit' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'imports.run')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const b = await readBody(req);
    const entity = String((b && b.entity) || '').trim();
    const sc = importer.SCHEMAS[entity];
    if (!sc) return json(res, 400, { ok: false, err: 'unknown_entity' });
    if (!sc.commit) return json(res, 403, { ok: false, err: 'commit_disabled', reason: 'Bu növ üçün toplu commit təhlükəsizlik səbəbi ilə söndürülüb (yalnız preview).' });
    const parsed = csvsafe.parseCSV(String((b && b.csv) || ''));
    const existing = importExistingKeys(entity);
    const prev = importer.validate(entity, parsed.rows, existing);
    /* İdempotentlik: eyni idemKey əvvəl tətbiq olunubsa təkrar yazma */
    let log = store.readJSON('abtr_importLog', [], null, false) || []; if (!Array.isArray(log)) log = [];
    if (log.some((x) => x && x.idemKey === prev.idemKey && x.status === 'applied')) {
      return json(res, 200, { ok: true, idempotent: true, applied: 0, summary: prev.summary, idemKey: prev.idemKey });
    }
    const toApply = importer.toApply(prev);
    let applied = 0;
    if (entity === 'questions' && toApply.length) {
      const qb = store.readJSON('abtr_qbank', [], null, false); const arr = Array.isArray(qb) ? qb : [];
      toApply.forEach((d) => { arr.push(Object.assign({ id: 'IMP-' + impId('q').slice(2) }, d)); applied++; });
      store.writeJSON('abtr_qbank', arr, null, false);
    }
    const entry = { id: impId('imp'), idemKey: prev.idemKey, entity, by: me.email, at: new Date().toISOString(),
      total: prev.total, applied, skippedDup: prev.summary.duplicates, errors: prev.summary.errors, status: 'applied' };
    log.unshift(entry); store.writeJSON('abtr_importLog', log.slice(0, 500), null, false);
    try { billing.audit(me.email, 'import:' + entity, 'data_import', null, { applied, dup: prev.summary.duplicates, err: prev.summary.errors }, { module: 'imports', targetType: 'import', targetId: entity }); } catch (e) {}
    if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    return json(res, 200, { ok: true, applied, summary: prev.summary, idemKey: prev.idemKey });
  }

  /* ===== PART 24 — Sistem tənzimləmələri & təhlükəsizlik ===== */
  /* Redaktə oluna bilən platforma tənzimləmələri (abtr_admin.admSet).
     GET: təhlükəsiz görünüş (SECRET YOX). Admin görə bilər. */
  if (p === '/api/admin/settings' && method === 'GET') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    const adm = store.readJSON('abtr_admin', {}, null, false) || {};
    const secrets = {
      aiKey: !!(config.ANTHROPIC_API_KEY || config.AI_API_KEY),
      googleId: !!config.GOOGLE_CLIENT_ID,
      supabase: store.isRemote(),
      paymentProvider: payments.providerName()
    };
    return json(res, 200, { ok: true, settings: settingsMod.publicView(adm.admSet || {}, config, secrets) });
  }
  /* POST: validasiya + saxla + AUDIT (dəyişiklik tarixçəsi). Yalnız
     «settings.configure» icazəsi. SECRET-lərə toxunmur. */
  if (p === '/api/admin/settings' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'settings.configure')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const b = await readBody(req);
    const adm = store.readJSON('abtr_admin', {}, null, false) || {};
    const curSet = (adm.admSet && typeof adm.admSet === 'object') ? adm.admSet : {};
    const { clean, errors, changed } = settingsMod.sanitize(b && b.settings ? b.settings : b, curSet);
    if (errors.length) return json(res, 400, { ok: false, err: 'validation', errors: errors });
    if (!changed.length) return json(res, 200, { ok: true, changed: 0, settings: settingsMod.publicView(curSet, config, {}) });
    adm.admSet = Object.assign({}, curSet, clean);
    store.writeJSON('abtr_admin', adm, null, false);
    changed.forEach((ch) => {
      try { billing.audit(me.email, 'settings', 'settings_update', { field: ch.field, value: ch.from }, { field: ch.field, value: ch.to },
        { module: 'settings', targetType: 'setting', targetId: ch.field }); } catch (e) {}
    });
    if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    const secrets = { aiKey: !!(config.ANTHROPIC_API_KEY || config.AI_API_KEY), googleId: !!config.GOOGLE_CLIENT_ID, supabase: store.isRemote(), paymentProvider: payments.providerName() };
    return json(res, 200, { ok: true, changed: changed.length, settings: settingsMod.publicView(adm.admSet, config, secrets) });
  }

  /* ===== PART 16 — Maliyyə uzlaşması (yalnız-oxuma aşkarlama) ===== */
  /* Daxili qeydləri provayder qeydləri ilə tutuşdurur, uyğunsuzluqları qaytarır.
     MALİYYƏ QEYDLƏRİNİ DƏYİŞMİR. Ödənişlərə baxış icazəsi tələb olunur. */
  if (p === '/api/admin/reconcile' && method === 'GET') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'payments.read')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const live = url.searchParams.get('live') === '1';
    try {
      const data = await reconcile.compute({ ledger, payProviders: payments, store, billing }, { live });
      return json(res, 200, { ok: true, reconcile: data });
    } catch (e) { return json(res, 500, { ok: false, err: 'reconcile_failed' }); }
  }
  /* Uzlaşma baxış/təsdiq qərarı — AYRI saxlanılır (abtr_reconReview), maliyyə
     qeydi DƏYİŞMİR, balans avtomatik dəyişmir. Təsdiqlənmiş düzəliş də yalnız
     ayrıca qeyd kimi saxlanılır. */
  if (p === '/api/admin/reconcile/review' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'payments.refund')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const b = await readBody(req);
    const ref = String((b && b.ref) || '').trim();
    const decision = String((b && b.decision) || '').trim();
    if (!ref || ['approved', 'dismissed', 'adjustment'].indexOf(decision) < 0) return json(res, 400, { ok: false, err: 'bad_request' });
    let list = []; try { list = store.readJSON('abtr_reconReview', [], null, false) || []; } catch (e) { list = []; }
    if (!Array.isArray(list)) list = [];
    const entry = { ref, decision, note: String((b && b.note) || ''),
      adjustAmount: (b && b.adjustAmount != null && !isNaN(Number(b.adjustAmount))) ? Number(b.adjustAmount) : null,
      by: me.email, at: new Date().toISOString() };
    list = list.filter((x) => x && x.ref !== ref); list.unshift(entry);
    store.writeKey(null, 'abtr_reconReview', JSON.stringify(list.slice(0, 5000)), false);
    try { billing.audit(me.email, ref, 'reconcile_review', null, { decision, adjustAmount: entry.adjustAmount }, { module: 'billing', targetType: 'reconcile', targetId: ref }); } catch (e) {}
    if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    return json(res, 200, { ok: true, review: entry });
  }
  /* Provayder statement idxalı (uzlaşma referansı) — abtr_providerTx. Maliyyə
     qeydi DEYİL, yalnız tutuşdurma üçün referans datası. */
  if (p === '/api/admin/reconcile/import-provider' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'payments.read')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const b = await readBody(req);
    const recs = (b && Array.isArray(b.records)) ? b.records : null;
    if (!recs) return json(res, 400, { ok: false, err: 'records_required' });
    const clean = recs.filter((r) => r && (r.orderId || r.reference || r.providerRef)).map((r) => ({
      orderId: r.orderId || null, reference: r.reference || r.providerRef || null,
      amount: (r.amount != null ? Number(r.amount) : null), status: String(r.status || ''), date: r.date || null }));
    store.writeKey(null, 'abtr_providerTx', JSON.stringify(clean.slice(0, 10000)), false);
    try { billing.audit(me.email, 'abtr_providerTx', 'provider_statement_import', null, { count: clean.length }, { module: 'billing', targetType: 'key', targetId: 'abtr_providerTx' }); } catch (e) {}
    if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    return json(res, 200, { ok: true, imported: clean.length });
  }

  /* Sual versiya tarixçəsi (Modul 5): abtr_qversions SERVER_ONLY-dir, client
     birbaşa oxuya bilmir — admin audit üçün təhlükəsiz endpoint. */
  if (p === '/api/admin/qversions' && method === 'GET') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'questions.approve')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const qid = String(url.searchParams.get('qid') || '');
    if (!qid) return json(res, 400, { ok: false, err: 'qid_required' });
    return json(res, 200, { ok: true, qid: qid, versions: qversions.history(qid) });
  }

  /* Section 12 — Audit jurnalı oxuma. Admin PLATFORMA səviyyəsini görür;
     müəllim YALNIZ öz hərəkətlərini (actorEmail===me.email) — başqa müəllim/
     admin qeydlərinə sızma yoxdur. abtr_subAudit append-only, SERVER_ONLY. */
  if (p === '/api/admin/audit' && method === 'GET') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'results.read')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const limit = Math.max(1, Math.min(5000, parseInt(url.searchParams.get('limit'), 10) || 1000));
    let rows = store.readJSON('abtr_subAudit', [], null, false);
    rows = Array.isArray(rows) ? rows : [];
    const act = String(url.searchParams.get('action') || '').trim();
    const mod = String(url.searchParams.get('module') || '').trim();
    if (act) rows = rows.filter((r) => r && r.action === act);
    if (mod) rows = rows.filter((r) => r && r.module === mod);
    return json(res, 200, { ok: true, rows: rows.slice(0, limit), total: rows.length });
  }
  if (p === '/api/teacher/audit' && method === 'GET') {
    if (!me || me.role !== 'teacher') return json(res, 403, { ok: false, err: 'teachers_only' });
    const meEm = String(me.email).toLowerCase();
    const limit = Math.max(1, Math.min(2000, parseInt(url.searchParams.get('limit'), 10) || 500));
    let rows = store.readJSON('abtr_subAudit', [], null, false);
    rows = Array.isArray(rows) ? rows : [];
    /* SCOPE: yalnız müəllimin ÖZ hərəkətləri (icra edən = bu müəllim). */
    rows = rows.filter((r) => r && String(r.actorEmail || (typeof r.admin === 'string' && r.admin.indexOf('@') > 0 ? r.admin : '')).toLowerCase() === meEm);
    return json(res, 200, { ok: true, rows: rows.slice(0, limit), total: rows.length });
  }

  /* PART 8 — DİM qrup FƏNN konfiqurasiyasını açmaq üçün admin re-auth.
     Təhlükəli redaktə (qrupun fənn dəstəyi) yalnız admin cari PAROLUNU təsdiq
     edəndən sonra açılır. Çəkilər (mainW) HƏR HALDA kilidlidir — bu endpoint
     heç nəyi yazmır, yalnız kimliyi təsdiqləyir. Giriş kimi rate-limit olunur. */
  if (p === '/api/admin/reauth' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    const byIp = rl.loginIp(req);
    if (!byIp.ok) return json(res, 429, { ok: false, err: 'too_many_attempts', retryAfter: byIp.retryAfter });
    const byEmail = rl.loginEmail(me.email);
    if (!byEmail.ok) return json(res, 429, { ok: false, err: 'too_many_attempts', retryAfter: byEmail.retryAfter });
    const b = await readBody(req);
    const password = String((b && b.password) || '');
    const acc = me.account;
    if (!acc || !acc.salt || !acc.hash || !auth.verifyPassword(password, acc.salt, acc.hash)) {
      return json(res, 401, { ok: false, err: 'bad_password' });
    }
    rl.loginOk(req, me.email);
    return json(res, 200, { ok: true });
  }
  if (p === '/api/admin/regrade/scan' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'questions.approve')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const b = await readBody(req);
    const qid = String((b && b.qid) || '').trim();
    if (!qid) return json(res, 400, { ok: false, err: 'bad_request' });
    const r = await regrade.scan(qid, me.email, b && b.reason);
    if (!r.ok) return json(res, 400, r);
    if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    return json(res, 200, r);
  }
  if (p === '/api/admin/regrade/apply' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'questions.approve')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const b = await readBody(req);
    const id = String((b && b.id) || '').trim();
    if (!id) return json(res, 400, { ok: false, err: 'bad_request' });
    /* PRODUKSİYA TƏSDİQİ: tarixi balları dəyişmək üçün ayrıca confirm:true. */
    const r = await regrade.apply(id, me.email, b && b.confirm === true, me.role);
    if (!r.ok) return json(res, (r.err === 'confirm_required' ? 409 : 400), r);
    /* Section 9: sualın cari versiyasının recalc statusunu 'done' işarələ. */
    try { if (r.request && r.request.qid) qversions.markRecalc(r.request.qid, 'done', me.email); } catch (eRc) {}
    if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    broadcast('state', { keys: ['abtr_results', 'abtr_regrade', 'abtr_qversions'] });
    return json(res, 200, r);
  }
  /* ===== MÜƏLLİM regrade (6.2): yalnız ÖZ paketləri + ÖZ tələbələri =====
     Admin regrade müəllim paketlərinə toxunmur; müəllim öz sualının açarını
     düzəldəndə ÖZ tələbələrinin tamamlanmış cəhdlərini yenidən hesablaya bilər.
     Scope serverdə məcburidir (opts.teacher = me.email) — başqasının nəticəsinə
     giriş mümkün deyil. */
  if (p === '/api/teacher/regrade/list' && method === 'GET') {
    if (!me || me.role !== 'teacher') return json(res, 403, { ok: false, err: 'teachers_only' });
    const meEm = String(me.email).toLowerCase();
    return json(res, 200, { ok: true, requests: regrade.all().filter((r) => r && r.scopeTeacher === meEm) });
  }
  if (p === '/api/teacher/regrade/scan' && method === 'POST') {
    if (!me || me.role !== 'teacher') return json(res, 403, { ok: false, err: 'teachers_only' });
    const b = await readBody(req);
    const qid = String((b && b.qid) || '').trim();
    if (!qid) return json(res, 400, { ok: false, err: 'bad_request' });
    const r = await regrade.scan(qid, me.email, b && b.reason, { teacher: me.email });
    if (!r.ok) return json(res, 400, r);
    if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    return json(res, 200, r);
  }
  if (p === '/api/teacher/regrade/apply' && method === 'POST') {
    if (!me || me.role !== 'teacher') return json(res, 403, { ok: false, err: 'teachers_only' });
    const b = await readBody(req);
    const id = String((b && b.id) || '').trim();
    if (!id) return json(res, 400, { ok: false, err: 'bad_request' });
    /* SAHİBLİK: müəllim yalnız ÖZ scope-undakı sorğunu tətbiq edə bilər. */
    const own = regrade.all().find((x) => x && x.id === id);
    if (!own || own.scopeTeacher !== String(me.email).toLowerCase()) return json(res, 403, { ok: false, err: 'not_your_request' });
    const r = await regrade.apply(id, me.email, b && b.confirm === true, me.role);
    if (!r.ok) return json(res, (r.err === 'confirm_required' ? 409 : 400), r);
    /* Section 9: sualın cari versiyasının recalc statusunu 'done' işarələ. */
    try { if (r.request && r.request.qid) qversions.markRecalc(r.request.qid, 'done', me.email); } catch (eRc) {}
    if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    broadcast('state', { keys: ['abtr_results', 'abtr_regrade', 'abtr_qversions'] });
    return json(res, 200, r);
  }
  if (p === '/api/admin/regrade/rollback' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'questions.approve')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const b = await readBody(req);
    const id = String((b && b.id) || '').trim();
    if (!id) return json(res, 400, { ok: false, err: 'bad_request' });
    const r = await regrade.rollback(id, me.email, b && b.confirm === true);
    if (!r.ok) return json(res, (r.err === 'confirm_required' ? 409 : 400), r);
    if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    broadcast('state', { keys: ['abtr_results', 'abtr_regrade'] });
    return json(res, 200, r);
  }
  if (p === '/api/admin/regrade/reject' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'questions.approve')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const b = await readBody(req);
    const id = String((b && b.id) || '').trim();
    if (!id) return json(res, 400, { ok: false, err: 'bad_request' });
    const r = regrade.reject(id, me.email);
    if (!r.ok) return json(res, 400, r);
    if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    return json(res, 200, r);
  }

  /* Admin: BÜTÜN tələbə və müəllim hesablarını sil (adminlər QALIR).
     Hesablar + açıq sessiyalar silinir; onlara bağlı data (nəticələr, abunə,
     müəllim bankı, qoşulma/sahiblik xəritələri) boşaldılır. Admin və onun
     konfiqurasiyası (abtr_admin, sual bankı) toxunulmur. */
  if (p === '/api/admin/wipe-users' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'users.manage')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const b = await readBody(req);
    const scope = b.scope === 'student' ? 'student' : (b.scope === 'teacher' ? 'teacher' : 'all');
    const wantRole = (r) => (scope === 'all' ? (r === 'student' || r === 'teacher') : r === scope);
    let removed = 0;
    Object.values(store.accounts()).forEach((a) => {
      if (!a || a.role === 'admin') return;
      if (wantRole(a.role)) {
        try { if (a.id) store.dropSessionsByUid(a.id); } catch (e) {}
        try { if (store.removeAccount(a.email)) removed++; } catch (e) {}
      }
    });
    /* Bağlı data — scope-a görə boşaldılır (orphan qalmasın) */
    const clearArr = (k) => { try { store.writeJSON(k, [], null, false); } catch (e) {} };
    const clearObj = (k) => { try { store.writeJSON(k, {}, null, false); } catch (e) {} };
    const keysOut = ['abtr_users', 'abtr_joinReqs', 'abtr_stuTeacher', 'abtr_moderation'];
    clearArr('abtr_joinReqs'); clearObj('abtr_stuTeacher'); clearObj('abtr_moderation');
    if (scope === 'student' || scope === 'all') {
      clearArr('abtr_results'); clearObj('abtr_myTeacher'); clearObj('abtr_subs');
      keysOut.push('abtr_results', 'abtr_myTeacher', 'abtr_subs');
    }
    if (scope === 'teacher' || scope === 'all') {
      clearObj('abtr_teacher'); clearArr('abtr_teacherStudents');
      keysOut.push('abtr_teacher', 'abtr_teacherStudents');
    }
    try { seed.syncUsersKey(true); } catch (e) {}   /* abtr_users — qəsdən qısalmağa icazə */
    try { billing.audit(me.email, 'all', 'admin_wipe_users', null, { scope, removed }); } catch (e) {}
    if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    broadcast('state', { keys: keysOut });
    broadcast('users', { at: Date.now() });
    return json(res, 200, { ok: true, removed, scope });
  }

  /* Admin: imtahan paketlərini sil. scope='admin' → tələbələrə göstərilən
     admin paketləri (abtr_admin.admPkgs). scope='teacher' → müəllimlərin öz
     paketləri (abtr_teacher[*].tPkgs). Suallar/tapşırıqlar toxunulmur. */
  if (p === '/api/admin/wipe-packages' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    if (!adminperms.hasPerm(me, 'exams.manage')) return json(res, 403, { ok: false, err: 'forbidden_perm' });
    const b = await readBody(req);
    const scope = b.scope === 'teacher' ? 'teacher' : (b.scope === 'admin' ? 'admin' : '');
    if (!scope) return json(res, 400, { ok: false, err: 'bad_scope' });
    let removed = 0;
    let keysOut = [];
    if (scope === 'admin') {
      const admin = store.readJSON('abtr_admin', {}, null, false) || {};
      if (admin && typeof admin === 'object') {
        if (Array.isArray(admin.admPkgs)) { removed += admin.admPkgs.length; admin.admPkgs = []; }
        store.writeJSON('abtr_admin', admin, null, false);
      }
      keysOut = ['abtr_admin'];
    } else {
      const tmap = store.readJSON('abtr_teacher', {}, null, false) || {};
      if (tmap && typeof tmap === 'object' && !Array.isArray(tmap)) {
        Object.keys(tmap).forEach((em) => {
          const slot = tmap[em];
          if (slot && typeof slot === 'object' && Array.isArray(slot.tPkgs)) { removed += slot.tPkgs.length; slot.tPkgs = []; }
        });
        store.writeJSON('abtr_teacher', tmap, null, false);
      }
      keysOut = ['abtr_teacher'];
    }
    try { billing.audit(me.email, 'all', 'admin_wipe_packages', null, { scope, removed }); } catch (e) {}
    if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    broadcast('state', { keys: keysOut });
    return json(res, 200, { ok: true, removed, scope });
  }

  /* Admin: TƏK hesabı tam sil (e-poçtu azad olur). Moderasiya «silinmə»
     hesab sətrini saxlayırdı, ona görə həmin e-poçt yenidən qeydiyyata
     «artıq var» verirdi. Bu, hesabı həqiqətən silir. Adminlər silinmir. */
  if (p === '/api/admin/delete-user' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    const b = await readBody(req);
    const em = auth.normalizeEmail(b.email);
    if (!em) return json(res, 400, { ok: false, err: 'no_email' });
    const acc = store.accountByEmail(em);
    if (!acc) return json(res, 200, { ok: true, already: true });
    if (acc.role === 'admin') return json(res, 403, { ok: false, err: 'admin_account' });
    try { if (acc.id) store.dropSessionsByUid(acc.id); } catch (e) {}
    try { store.removeAccount(em); } catch (e) {}
    /* Moderasiya qeydini də sil — e-poçt tam azad olsun (yenidən qeydiyyat
       sonra «hesab silinib» verməsin). */
    try {
      const _mod = store.readJSON('abtr_moderation', {}, null, false) || {};
      if (_mod && typeof _mod === 'object') {
        ['stuBlocked', 'tchBlocked', 'stuDeleted', 'tchDeleted'].forEach((k) => {
          if (Array.isArray(_mod[k])) _mod[k] = _mod[k].filter((x) => String(x).toLowerCase() !== em);
        });
        if (_mod.meta && _mod.meta[em]) delete _mod.meta[em];
        store.writeJSON('abtr_moderation', _mod, null, false);
      }
    } catch (e) {}
    try { seed.syncUsersKey(true); } catch (e) {}
    try { billing.audit(me.email, em, 'admin_delete_user', null, { role: acc.role }); } catch (e) {}
    if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
    broadcast('state', { keys: ['abtr_users'] });
    broadcast('users', { at: Date.now() });
    return json(res, 200, { ok: true });
  }

  if (p === '/api/admin/pending') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    /* İki qrup: (a) e-poçtu təsdiqlənməmiş hesablar; (b) müəllimlik İSTƏYƏN,
       amma rolu hələ verilməmiş hesablar — e-poçtu təsdiqlənsə belə siyahıda
       qalır, yoxsa admin rolu verməyə yer tapa bilməzdi. */
    const list = Object.values(store.accounts())
      .filter((a) => a.role !== 'admin'
        && (a.emailVerified !== true
          || (a.requestedRole === 'teacher' && a.role !== 'teacher')))
      .map((a) => ({ email: a.email, role: a.role, name: a.name, createdAt: a.createdAt,
        emailVerified: a.emailVerified === true,
        requestedRole: a.requestedRole === 'teacher' ? 'teacher' : '' }));
    return json(res, 200, { ok: true, pending: list });
  }

  if (p === '/api/admin/stats') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    return json(res, 200, { ok: true, stats: billing.stats() });
  }

  /* ================= ÖDƏNİŞ =================
     Vəziyyət maşını: created → pending → paid|failed|expired
     Abunəlik YALNIZ provayder təsdiqindən sonra açılır. */

  if (p === '/api/pay/start' && method === 'POST') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    const b = await readBody(req);
    /* Qiymət client-dən QƏBUL EDİLMİR — plandan/paketdən götürülür */
    const r = await payments.startPayment({
      user: me, kind: b.kind, planCode: b.planCode, pkgId: b.pkgId, returnUrl: b.returnUrl
    });
    if (!r.ok) return json(res, 400, r);

    /* manual rejim (yalnız inkişaf): dərhal təsdiqlə */
    if (r.autoConfirmed) {
      payments.confirmPayment(r.orderId, { status: 'paid', amount: r.amount, providerRef: 'manual' });
      /* Manual rejimdə də yazı bazaya çatmasa «ödənildi» demirik. */
      if (!(await settle())) return json(res, 503, { ok: false, err: 'db_write_failed' });
      broadcast('state', { keys: ['abtr_subs', 'abtr_payTx', 'abtr_commTx'] });
      const st = payments.orderStatus(me, r.orderId);
      return json(res, 200, Object.assign({}, r, { status: st.status }));
    }
    return json(res, 200, r);
  }

  if (p === '/api/pay/status') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    const r = payments.orderStatus(me, url.searchParams.get('orderId'));
    return json(res, r.ok ? 200 : 404, r);
  }

  if (p === '/api/pay/config') {
    return json(res, 200, {
      ok: true,
      provider: payments.providerName(),
      enabled: payments.providerName() !== 'none'
    });
  }

  /* Provayder callback / webhook — imza yoxlanmadan HEÇ NƏ edilmir */
  if (p.startsWith('/api/pay/callback/') && (method === 'POST' || method === 'GET')) {
    const name = p.slice('/api/pay/callback/'.length);
    const prov = payments.providers[name];
    if (!prov) return json(res, 404, { ok: false, err: 'unknown_provider' });
    if (name !== payments.providerName()) return json(res, 400, { ok: false, err: 'provider_not_active' });

    let body, raw = '';
    if (method === 'POST') {
      raw = await readRaw(req);
      try { body = raw ? JSON.parse(raw) : {}; }
      catch (e) { body = Object.fromEntries(new URLSearchParams(raw)); }
    } else {
      body = Object.fromEntries(url.searchParams);
    }

    req.__clientIp = rl.ipOf(req);
    if (!(await prov.verifyCallback(body, req, raw))) {
      console.warn('[pay] callback imzası SƏHV —', name, rl.ipOf(req));
      return json(res, 403, { ok: false, err: 'bad_signature' });
    }

    const parsed = await prov.parseCallback(body, req);
    if (!parsed || !parsed.orderId) return json(res, 400, { ok: false, err: 'bad_payload' });
    /* Hələ yekun deyil (məs. Yığım statusu in-progress) — 200 ack, yekunlaşdırma yoxdur */
    if (parsed.status === 'pending') return json(res, 200, { ok: true, pending: true });

    const r = payments.confirmPayment(parsed.orderId, parsed);
    /* Ödəniş təsdiqi ƏN kritik yazıdır: provayder 200 alandan sonra
       təkrar göndərmir. Yazı bitməsə ödənilmiş abunəlik itə bilər.
       Yazı alınmasa 500 qaytarırıq ki, provayder yenidən göndərsin. */
    if (r.ok && !(await settle())) {
      return json(res, 500, { ok: false, err: 'db_write_failed' });
    }
    if (r.ok) broadcast('state', { keys: ['abtr_subs', 'abtr_payTx', 'abtr_commTx'] });
    /* Provayderlər adətən 200 gözləyir, əks halda təkrar göndərirlər */
    return json(res, r.ok ? 200 : 400, { ok: r.ok, err: r.err });
  }

  if (p === '/api/pay/orders') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    const isAdmin = me.role === 'admin';
    return json(res, 200, {
      ok: true,
      orders: payments.listOrders(isAdmin ? {} : { user: me.email })
    });
  }

  /* ---- imtahan sessiyası + cavab açarı (9-cu bənd) ---- */
  if (p === '/api/exam/begin' && method === 'POST') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    const b = await readBody(req);
    return json(res, 200, examkey.begin(me.id, b.ids || b.fps, b.meta));
  }

  if (p === '/api/exam/key' && method === 'POST') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    const b = await readBody(req);
    /* Cavablar açarla BİRLİKDƏ gəlir: server əvvəl qiymətləndirir, sonra açarı verir. */
    const r = examkey.releaseKey(me.id, b.sessionId, b.ids, b.answers);
    return json(res, r.ok ? 200 : 400, r);
  }

  /* ---- AI proxy (6-cı bənd) — açar serverdə qalır ---- */
  if (p === '/api/ai/complete' && method === 'POST') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    if (!ai.configured()) return json(res, 503, { ok: false, err: 'ai_not_configured' });
    if (!ai.canUseAI(me)) return json(res, 403, { ok: false, err: 'ai_not_in_plan' });
    const lim = rl.ai(req, me.id);
    if (!lim.ok) { aiusage.addError('ai_complete', 'rate_limited');
      return json(res, 429, { ok: false, err: 'rate_limited', retryAfter: lim.retryAfter },
        { 'Retry-After': String(lim.retryAfter) }); }
    const b = await readBody(req);

    /* Aylıq limit SERVERDƏ. Əvvəl yalnız `check()` idi və xərc sorğudan
       SONRA yazılırdı — provayder çağırışı 90 saniyəyə qədər çəkdiyi üçün
       paralel sorğular eyni köhnə `spent` dəyərini oxuyub hamısı keçirdi
       (1 kreditlə N əməliyyat). İndi xərc ƏVVƏLCƏ rezerv olunur. */
    const maxTok = (b && b.request && b.request.max_tokens) || undefined;
    const quota = aiusage.reserve(me.email, maxTok);
    if (!quota.ok) {
      aiusage.addError((b && b.feature) || 'ai_complete', 'quota_exceeded');
      return json(res, 402, { ok: false, err: 'ai_quota_exceeded',
        spentUsd: quota.spentUsd, limitUsd: quota.limitUsd, period: quota.period });
    }
    await settle();                       /* rezerv dərhal davamlı olsun */

    const r = await ai.complete(b && b.request !== undefined ? b.request : b);
    /* Provayderə ÇATMAYAN xəta (şəbəkə, 401, 400) → rezerv geri qaytarılır.
       Timeout və 5xx-də rezerv SAXLANILIR: provayder tokenləri onsuz da
       yaradıb və fakturaya yazıb. */
    {
      const reachedProvider = r.ok || (r.upstreamStatus && Number(r.upstreamStatus) >= 500)
        || String(r.err || '') === 'timeout';
      aiusage.settle(me.email, b && b.feature, r.ok ? r.usage : null,
        quota.estUsd, !reachedProvider);
      await settle();
    }
    /* Provayderin xəta mətni diaqnostika üçün lazımdır, lakin açar/limit
       detallarını adi istifadəçiyə göstərmirik — yalnız admin görür. */
    if (!r.ok) aiusage.addError((b && b.feature) || 'ai_complete', r.err || ('upstream_' + (r.upstreamStatus || 'err')));
    if (!r.ok && (!me || me.role !== 'admin')) { delete r.upstreamStatus; delete r.upstreamMessage; }
    return json(res, r.ok ? 200 : 502, r);
  }

  /* ---- Açıq (yazılı/kod) cavabların AI qiymətləndirməsi ----
     Admin «AI açıq cavab qiymətləndirməsi» açarı (admSet.aiGrading) aktivdirsə və
     AI konfiqdirsə, tələbənin açıq cavablarını AI MƏZMUNCA yoxlayır. Platforma-idarəli
     funksiyadır (tələbənin şəxsi AI planından asılı deyil); cavablar serverdə qalır. */
  if (p === '/api/exam/grade-open' && method === 'POST') {
    if (!me || me.role !== 'student') return json(res, 403, { ok: false, err: 'forbidden' });
    if (platformSet().aiGrading !== true) return json(res, 200, { ok: true, active: false, reason: 'disabled' });
    if (!ai.configured()) return json(res, 200, { ok: true, active: false, reason: 'ai_not_configured' });
    const b = await readBody(req);
    const items = Array.isArray(b && b.items) ? b.items.slice(0, 20) : [];
    if (!items.length) return json(res, 200, { ok: true, active: true, results: [] });
    const lim = rl.ai(req, me.id);
    if (!lim.ok) return json(res, 429, { ok: false, err: 'rate_limited', retryAfter: lim.retryAfter });
    const lines = items.map((it, i) => {
      const q = String((it && it.q) || '').slice(0, 600);
      const a = String((it && it.a) || '').slice(0, 600);
      const key = String((it && it.ans) || '').slice(0, 300);
      const type = (it && it.type === 'coded') ? 'kod (qısa/rəqəm cavab)' : 'yazılı (açıq cavab)';
      return (i + 1) + '. Tip: ' + type + '\nSual: ' + q + '\nDüzgün cavab/açar: ' + (key || '(verilməyib — məzmunca qiymətləndir)') + '\nTələbənin cavabı: ' + (a || '(boş)');
    }).join('\n\n');
    const prompt = 'Sən DİM imtahanını qiymətləndirən mütəxəssissən. Aşağıdakı açıq cavabları yoxla. '
      + 'Hər biri üçün tələbənin cavabı MƏZMUNCA düzgündürmü? Kiçik yazılış/format/işarə fərqlərini bağışla; '
      + 'mahiyyət düzgündürsə correct=true, boş və ya yanlışdırsa false. YALNIZ etibarlı JSON massiv qaytar, '
      + 'markdown olmadan:\n[{"i":1,"correct":true,"score":1}]\nscore: 0 (səhv) və ya 1 (düzgün). i — sual nömrəsi.\n\nCAVABLAR:\n' + lines;
    const r = await ai.complete({ messages: [{ role: 'user', content: prompt }], max_tokens: 800 });
    if (!r.ok) return json(res, 200, { ok: true, active: false, reason: 'ai_failed' });
    let parsed = [];
    try { const x = String(r.text).indexOf('['), y = String(r.text).lastIndexOf(']'); parsed = JSON.parse(String(r.text).slice(x, y + 1)); } catch (e) { parsed = []; }
    const results = (Array.isArray(parsed) ? parsed : [])
      .map((p2) => ({ i: Number(p2 && p2.i), correct: !!(p2 && (p2.correct === true || Number(p2.score) > 0)) }))
      .filter((x) => isFinite(x.i));
    return json(res, 200, { ok: true, active: true, results });
  }

  /* Admin: AI istifadə hesabatı */
  if (p === '/api/admin/ai-usage') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    return json(res, 200, Object.assign({ ok: true }, aiusage.summary()));
  }

  /* Admin: əlavə AI krediti ver */
  if (p === '/api/admin/ai-credit' && method === 'POST') {
    if (!me || me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    const b = await readBody(req);
    const email = auth.normalizeEmail(b.email);
    if (!store.accountByEmail(email)) return json(res, 404, { ok: false, err: 'not_found' });
    const usd = Number(b.usd);
    if (!isFinite(usd) || usd === 0) return json(res, 400, { ok: false, err: 'bad_amount' });
    const out = aiusage.grant(email, usd);
    billing.audit(me.email, email, 'ai_credit_grant', null, { usd: usd });
    await settle();
    return json(res, 200, Object.assign({ ok: true }, out));
  }

  /* Server tərəfli analiz: kontekst BURADA real məlumatdan yığılır,
     sahiblik hər sorğuda yoxlanılır. Client yalnız kimi/nəyi soruşduğunu
     göndərir — məlumatın özünü yox. */
  if (p === '/api/ai/analyze' && method === 'POST') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    if (!ai.configured()) return json(res, 503, { ok: false, err: 'ai_not_configured' });
    if (!ai.canUseAI(me)) return json(res, 403, { ok: false, err: 'ai_not_in_plan' });

    const b = await readBody(req);
    const kind = String(b.kind || '').trim();
    if (!aianalyze.KINDS[kind]) return json(res, 400, { ok: false, err: 'bad_kind' });

    /* class analizi müəllimin ÖZ sinfidir — hədəf tələbə yoxdur */
    let ctx = null;
    if (kind === 'class') {
      if (me.role !== 'teacher' && me.role !== 'admin') {
        return json(res, 403, { ok: false, err: 'teachers_only' });
      }
      ctx = aianalyze.classContext(me.email);
      if (!ctx.students) return json(res, 400, { ok: false, err: 'no_students' });
    } else {
      const target = auth.normalizeEmail(b.studentEmail || me.email);
      const acl = aianalyze.canAccess(me, target);
      if (!acl.ok) return json(res, 403, { ok: false, err: acl.err });
      if (!store.accountByEmail(target)) return json(res, 404, { ok: false, err: 'not_found' });

      ctx = (kind === 'result')
        ? aianalyze.resultContext(target, b.date)
        : aianalyze.studentContext(target, b.subject);
      if (!ctx || (kind !== 'result' && !ctx.exams)) {
        return json(res, 400, { ok: false, err: 'no_results' });
      }
    }

    /* Rezerv — bax /api/ai/complete-dəki izah */
    const quota = aiusage.reserve(me.email);
    if (!quota.ok) {
      return json(res, 402, { ok: false, err: 'ai_quota_exceeded',
        spentUsd: quota.spentUsd, limitUsd: quota.limitUsd, period: quota.period });
    }

    const rl2 = rl.ai(req, me.id);
    if (!rl2.ok) return json(res, 429, { ok: false, err: 'rate_limited', retryAfter: rl2.retryAfter },
      { 'Retry-After': String(rl2.retryAfter) });

    const prompt = aianalyze.buildPrompt(kind, ctx, b.lang);
    const r = await ai.complete({ max_tokens: 2400, messages: [{ role: 'user', content: prompt }] });
    if (!r.ok) {
      /* Rezervi geri qaytar — yalnız provayderə ÇATMAYAN xətalarda */
      const reached = (r.upstreamStatus && Number(r.upstreamStatus) >= 500) || String(r.err || '') === 'timeout';
      aiusage.settle(me.email, aianalyze.KINDS[kind].feature, null, quota.estUsd, !reached);
      await settle();
      if (!me || me.role !== 'admin') { delete r.upstreamStatus; delete r.upstreamMessage; }
      return json(res, 502, r);
    }

    aiusage.settle(me.email, aianalyze.KINDS[kind].feature, r.usage, quota.estUsd, false);
    await settle();

    /* Struktur cavabı serverdə yoxlayırıq — panel etibarlı obyekt alsın */
    let data = null;
    try {
      const t = String(r.text || '');
      const i = t.indexOf('{'), j = t.lastIndexOf('}');
      if (i >= 0 && j > i) data = JSON.parse(t.slice(i, j + 1));
    } catch (e) { data = null; }
    if (!data || typeof data !== 'object') return json(res, 502, { ok: false, err: 'bad_ai_response' });

    /* Panelin analiz ekranının gözlədiyi forma — dizayn dondurulub. */
    const arr = (x) => Array.isArray(x) ? x.map(String).filter(Boolean).slice(0, 12) : [];
    const SEV = { high: 1, medium: 1, low: 1 };
    const topics = Array.isArray(data.weakTopics) ? data.weakTopics.slice(0, 6).map((w) => ({
      topic: String((w && w.topic) || ''), reason: String((w && w.reason) || ''),
      review: String((w && w.review) || ''), read: String((w && w.read) || ''),
      severity: SEV[String(w && w.severity)] ? String(w.severity) : 'medium'
    })).filter((w) => w.topic) : [];
    const strong = Array.isArray(data.strongTopics) ? data.strongTopics.slice(0, 4).map((x) => ({
      topic: String((x && (x.topic || x.name)) || ''), note: String((x && (x.note || x.reason)) || '')
    })).filter((x) => x.topic) : [];
    return json(res, 200, { ok: true, kind: kind, data: {
      summary: String(data.summary || ''), weakTopics: topics, strongTopics: strong,
      reviewTopics: arr(data.reviewTopics), plan: arr(data.plan),
      advice: String(data.advice || '')
    }, context: ctx, usage: r.usage });
  }

  if (p === '/api/ai/status') {
    const out = { ok: true, configured: ai.configured(), allowed: ai.canUseAI(me) };
    /* Admin üçün detallar — AÇAR GÖNDƏRİLMİR, yalnız provayder/model/vəziyyət. */
    if (me && me.role === 'admin') {
      out.provider = ai.provider() || null;
      out.model = config.AI_MODEL || null;
      out.monthlyUsd = config.AI_MONTHLY_USD != null ? config.AI_MONTHLY_USD : null;
      /* Rate limit (sorğu/pəncərə) — AÇAR deyil, yalnız siyasət. */
      out.rateLimit = { max: config.RL_AI_MAX, windowMs: config.RL_AI_WINDOW_MS };
      /* Xəta monitorinqi (real — fabrikasiya yox) */
      try { const s = aiusage.summary(); out.errorsTotal = s.errorsTotal; out.errorsThisPeriod = s.errorsThisPeriod; } catch (e) {}
    }
    return json(res, 200, out);
  }

  /* ---- Yükləmə (8-ci bənd) — şəkil bazaya deyil, diskə ---- */
  if (p === '/api/upload' && method === 'POST') {
    if (!me) return json(res, 401, { ok: false, err: 'unauthorized' });
    if (me.role !== 'teacher' && me.role !== 'admin') return json(res, 403, { ok: false, err: 'forbidden' });
    const lim = rl.upload(req, me.id);
    if (!lim.ok) return json(res, 429, { ok: false, err: 'rate_limited', retryAfter: lim.retryAfter });
    const b = await readBody(req);
    const list = Array.isArray(b.files) ? b.files : (b.dataUrl ? [b.dataUrl] : []);
    if (!list.length) return json(res, 400, { ok: false, err: 'no_files' });
    if (list.length > 20) return json(res, 400, { ok: false, err: 'too_many' });
    const out = list.map((d) => uploads.saveDataUrl(d));
    /* Supabase Storage asinxrondur — cavabdan əvvəl bitməsini gözlə */
    for (const f of out) {
      if (f && f.pending) {
        try { await f.pending; } catch (e) { f.ok = false; f.err = 'storage_failed'; }
        delete f.pending;
      }
    }
    return json(res, 200, { ok: true, files: out });
  }

  if (p === '/api/diag') {
    /* diag YALNIZ admin üçün — şərtsiz.
       ƏVVƏL burada arxa qapı vardı: `!req.__dbError &&` şərti səbəbindən
       baza nasazlığı zamanı yoxlama tam atlanırdı və endpoint hər kəsə
       açılırdı — cavabda isə Supabase açarının prefiksi, layihə ref-i,
       AI açarının prefiksi, admin parolunun uzunluğu və canlı Supabase
       cavabı var. Baza nasazlığı məhz hücumçunun yoxlayacağı andır.
       Baza olmadan diaqnostika lazımdırsa, ayrıca DIAG_TOKEN başlığı
       ilə açılmalıdır (env-də verilmirsə, bağlıdır). */
    const diagTok = String(process.env.ABTR_DIAG_TOKEN || '');
    const hdrTok = String(req.headers['x-diag-token'] || '');
    const byToken = diagTok.length >= 16 && hdrTok === diagTok;
    if (!byToken && (!me || me.role !== 'admin')) {
      return json(res, 403, { ok: false, err: 'forbidden' });
    }
    const sbUrl = process.env.SUPABASE_URL || '';
    const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
    let keyRole = null, keyRef = null;
    try {
      const pl = JSON.parse(Buffer.from(sbKey.split('.')[1], 'base64').toString('utf8'));
      keyRole = pl.role || null; keyRef = pl.ref || null;
    } catch (e) {}
    let host = null;
    try { host = new URL(sbUrl).host; } catch (e) {}

    const out = {
      ok: true,
      env: {
        SUPABASE_URL_set: !!sbUrl,
        SUPABASE_URL_host: host,
        SUPABASE_URL_hasTrailingSlash: /\/$/.test(sbUrl),
        SUPABASE_KEY_set: !!sbKey,
        SUPABASE_KEY_role: keyRole,          /* JWT açarlar üçün 'service_role' olmalıdır */
        SUPABASE_KEY_format: store.sb.keyFormat(),
        /* Xam və təmizlənmiş açarın müqayisəsi — sirr ifşa olunmur,
           yalnız uzunluq və format prefiksi (sb_secret_ / eyJ) göstərilir */
        keyRawLen: sbKey.length,
        keyCleanLen: require('./env-clean').cleanEnv(sbKey).length,
        keyRawPrefix: sbKey.slice(0, 10),
        keyCleanPrefix: require('./env-clean').cleanEnv(sbKey).slice(0, 10),
        SUPABASE_KEY_problem: store.sb.keyProblem(),
        SUPABASE_KEY_projectRef: keyRef,     /* URL-dəki ref ilə eyni olmalıdır */
        urlRefMatchesKey: !!(host && keyRef && host.startsWith(keyRef + '.')),
        NODE_ENV: process.env.NODE_ENV || null,
        SEED_DEMO: process.env.SEED_DEMO || null,
        HTTPS: process.env.HTTPS || null,
        ADMIN_EMAIL_set: !!process.env.ABTR_ADMIN_EMAIL,
        ADMIN_PASSWORD_set: !!process.env.ABTR_ADMIN_PASSWORD,
        ADMIN_PASSWORD_len: (process.env.ABTR_ADMIN_PASSWORD || '').length
      },
      storeIsRemote: store.isRemote(),
      hydrateError: req.__dbError || null,
      /* AI konfiqurasiyası — açarın ÖZÜ göstərilmir, yalnız ölçü/format */
      ai: (() => {
        const raw = process.env.AI_API_KEY || '';
        const clean = require('./env-clean').cleanEnv(raw);
        return {
          provider: ai.provider(),
          configured: ai.configured(),
          AI_PROVIDER: process.env.AI_PROVIDER || null,
          AI_BASE_URL: config.AI_BASE_URL || null,
          AI_MODEL: config.AI_MODEL || null,
          AI_EFFORT: config.AI_EFFORT || null,
          keySet: !!raw,
          keyRawLen: raw.length,
          keyCleanLen: clean.length,
          keyPrefix: clean.slice(0, 7),
          keyHasSpace: /\s/.test(clean),
          configKeyLen: (config.AI_API_KEY || '').length
        };
      })(),
      probe: null
    };

    /* Canlı sınaq sorğusu — xam xəta mətnini göstər (açar YOX) */
    if (sbUrl && sbKey) {
      try {
        const r = await fetch(sbUrl.replace(/\/$/, '') + '/rest/v1/abtr_state?select=scope&limit=1', {
          headers: { apikey: sbKey, Authorization: 'Bearer ' + sbKey }
        });
        const body = await r.text();
        out.probe = { status: r.status, ok: r.ok, body: body.slice(0, 400) };
      } catch (e) {
        out.probe = { error: e.message };
      }
    }
    return json(res, 200, out);
  }

  if (p === '/api/health') {
    /* Qonağa YALNIZ «işləyirmi» bilgisi. Əvvəl bu endpoint tamamilə açıq
       idi və admin e-poçtunu, admin parolunun vəziyyətini (qoyulubmu,
       qısadırmı), sıfırlama bayrağını, istifadəçi sayını və baza xətasını
       qaytarırdı — kimlik hücumu üçün hazır hədəf məlumatı. */
    const full = me && me.role === 'admin';
    if (!full) {
      /* Monitorinq üçün bazanın əlçatanlığı lazımdır — amma yalnız
         BOOLEAN kimi, xəta mətni olmadan (mətn daxili detal sızdırır). */
      return json(res, 200, {
        ok: !req.__dbError,
        db: !req.__dbError,
        env: config.PROD ? 'production' : 'development',
        storage: store.isRemote() ? 'supabase' : 'file'
      });
    }
    return json(res, 200, {
      ok: true,
      users: Object.keys(store.accounts()).length,
      clients: clients.size,
      ai: ai.configured(),
      mail: mailer.providerName(),
      admin: (function () {
        const pw = config.ADMIN_PASSWORD;
        let status = 'ok';
        if (!pw) status = 'verilmeyib';
        else if (pw.length < 12) status = 'qisadir_12_simvol_lazim';
        const acc = store.accountByEmail(config.ADMIN_EMAIL);
        return {
          email: config.ADMIN_EMAIL,
          accountExists: !!acc,
          resetFlag: config.ADMIN_PASSWORD_RESET,
          adminPasswordStatus: status,
          /* env parolu bazadakı hash ilə uyğundurmu (dəyər ifşa olunmur) */
          envMatchesAccount: !!(acc && pw && auth.verifyPassword(pw, acc.salt, acc.hash))
        };
      })(),
      /* Platforma açarlarının SERVERDƏKİ həqiqi vəziyyəti — panelin nə
         göstərdiyindən asılı olmayaraq. Əvvəl bu açarların heç biri
         serverdə oxunmurdu və admin yanlış təsəvvürdə qalırdı. */
      platform: {
        regOpen: platformSet().regOpen !== false,
        maintenance: platformSet().maintenance === true,
        tApprove: 'always',          /* söndürülə bilməz — rolu yalnız admin verir */
        notifEmail: notifyAllowed(),
        aiGrading: platformSet().aiGrading === true
      },
      uploads: uploads.stats(),
      payment: payments.providerName(),
      results: (function () { try { return (store.readJSON('abtr_results', [], null, false) || []).length; } catch (e) { return 0; } })(),
      qbank: (function () { try { return (store.readJSON('abtr_qbank', [], null, false) || []).length; } catch (e) { return 0; } })(),
      regradePending: (function () { try { return (store.readJSON('abtr_regrade', [], null, false) || []).filter(function (r) { return r && r.status === 'pending'; }).length; } catch (e) { return 0; } })(),
      env: config.PROD ? 'production' : 'development',
      storage: store.isRemote() ? 'supabase' : 'file',
      dbError: req.__dbError || null
    });
  }

  return json(res, 404, { ok: false, err: 'not_found' });
}

/* =========================================================================
   Sorğu emalı — həm adi Node serveri, həm də Vercel serverless üçün
   -------------------------------------------------------------------------
   Supabase rejimində (Vercel) hər sorğuda:
     hydrate(token) → state yaddaşa çəkilir (sinxron kod işləyə bilsin)
     ...emal...
     pushChanges()  → yalnız dəyişən açarlar Postgres-ə yazılır
   ========================================================================= */
/* Bu yollar ağır açarlara toxunmur (yoxlanılıb: examkey/billing onlardan
   istifadə etmir). Qalan hər şey — o cümlədən /api/state — tam yüklənir. */
const LIGHT_PATHS = [
  '/api/auth/', '/api/ai/', '/api/health', '/api/diag', '/api/events'
];
/* Server tərəfdə lazım olan e-poçt dəsti: null = hamı (admin). */
function billingCohort(me) {
  if (!me) return [];
  if (me.role === 'admin') return null;
  const em = String(me.email).toLowerCase();
  if (me.role === 'teacher') {
    return Array.from(new Set([em].concat(Array.from(aianalyze.studentsOfTeacher(em)))));
  }
  const t = billing.teacherOf(em);
  if (!t) return [em];
  return Array.from(new Set([em, t].concat(Array.from(aianalyze.studentsOfTeacher(t)))));
}

function SKIP_HEAVY(p) {
  for (const x of LIGHT_PATHS) if (p === x || p.indexOf(x) === 0) return true;
  return false;
}

/* Hansı yollar nəticə siyahısına baxır — qalanlarında oxu edilmir. */
const RESULT_PATHS = [
  '/api/state', '/api/exam/', '/api/ai/analyze', '/api/admin/', '/api/earn/'
];
function NEEDS_RESULTS(p) {
  for (const x of RESULT_PATHS) if (p === x || p.indexOf(x) === 0) return true;
  return false;
}

/* Dəyişiklik edən endpoint CAVABDAN ƏVVƏL bütün yazıları bitirməlidir.
   Əks halda panel dərhal refresh edir, sorğu isə (başqa nüsxəyə düşüb)
   hələ yazılmamış vəziyyəti oxuyur və dəyişiklik «2 saniyədən sonra geri
   qayıdır». abtr_subs və maliyyə jurnalı artıq ayrıca cədvəllərdədir,
   ona görə pushChanges tək başına kifayət etmir. */
async function settle() {
  if (!store.isRemote()) return true;
  try {
    await store.flushWrites();
    await ledger.flush();
    await subs.flush();
    await store.pushChanges();
    return true;
  } catch (e) {
    console.error('[settle]', e.message);
    return false;
  }
}

/* =========================================================================
   PLATFORMA AÇARLARI (Admin → Tənzimləmələr)
   -------------------------------------------------------------------------
   Admin panelində dörd açar var: «Qeydiyyat açıq», «Texniki fasilə
   rejimi», «Müəllim təsdiqi tələb olunur», «E-poçt bildirişləri».
   HEÇ BİRİ server tərəfindən oxunmurdu — yəni admin qeydiyyatı
   bağladığını və ya platformanı fasiləyə saldığını SANIR, halbuki
   heç nə dəyişmirdi.

   Burada ikisi real edilir: `regOpen` və `maintenance`. Hər ikisinin
   mənası birmənalıdır və admin onları geri qaytara bilir.
   `tApprove` ARTIQ HƏMİŞƏ qüvvədədir: qeydiyyat müəllim rolu vermir
   (auth.register), rolu yalnız admin /api/admin/set-role ilə verir —
   ona görə panel onu söndürülməz göstərir.
   `notifEmail` isə aşağıdakı notifyAllowed() ilə serverdə oxunur.

   DİQQƏT: dəyər YOXDURSA və ya `false` deyilsə, davranış ƏVVƏLKİ KİMİ
   qalır — yalnız açıq-aşkar seçim nəyisə dəyişir. */
/* PART 25 — idxal köməkçiləri */
function impId(pfx) { return (pfx || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function importExistingKeys(entity) {
  const out = new Set();
  try {
    if (entity === 'questions') {
      const qb = store.readJSON('abtr_qbank', [], null, false); const arr = Array.isArray(qb) ? qb : (qb && qb.questions || []);
      arr.forEach((q) => { if (q) { const t = String(q.qAz || q.q || '').toLowerCase().trim().replace(/\s+/g, ' '); out.add('q|' + String(q.subj || '').toLowerCase().trim() + '|' + t); } });
    } else if (entity === 'students' || entity === 'teachers') {
      Object.values(store.accounts()).forEach((a) => { if (a && a.email) out.add('u|' + String(a.email).toLowerCase()); });
    }
  } catch (e) {}
  return out;
}

function platformSet() {
  try {
    const adm = store.readJSON('abtr_admin', {}, null, false) || {};
    const st = adm.admSet;
    return st && typeof st === 'object' ? st : {};
  } catch (e) { return {}; }
}

/* «E-poçt bildirişləri» açarı. Bildiriş məktubu göndərən HƏR yol
   buradan keçməlidir — açarın yeganə keçid nöqtəsi budur.

   DÜRÜST QEYD: bu gün sistemdə bildiriş məktubu YOXDUR. `mailer` yalnız
   iki TRANZAKSİYA məktubu göndərir — hesab təsdiqi və parol bərpası —
   və onlar bu açardan QƏSDƏN asılı deyil: açar söndürüləndə həmin
   məktublar da kəsilsəydi, istifadəçi nə qeydiyyatı tamamlaya, nə də
   parolunu bərpa edə bilərdi. Yəni açar indi heç bir məktubu dayandırmır;
   ilk bildiriş məktubu yazılanda onun qarşısında məhz bu yoxlama durur.
   Serverdəki həqiqi vəziyyət /api/health (admin) cavabında görünür. */
function notifyAllowed() { return platformSet().notifEmail !== false; }

/* Texniki fasilədə açıq qalan yollar: admin özü bağlaya/açsın deyə
   giriş və sessiya endpointləri, bir də sağlamlıq yoxlaması. */
const MAINT_OPEN = new Set([
  '/api/auth/login', '/api/auth/logout', '/api/health', '/api/diag'
]);

async function handlerInner(req, res) {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));

  /* Konfiqurasiya yanlışdırsa səbəbi göstər — funksiyanı öldürmə */
  if (CONFIG_ERRORS.length) {
    return json(res, 503, {
      ok: false,
      err: 'config_error',
      problems: CONFIG_ERRORS,
      hint: 'Vercel → Settings → Environment Variables düzəldib redeploy edin.'
    });
  }

  if (store.isRemote()) {
    /* Serverless: sessiya + state hər sorğuda yenidən yüklənir */
    const cookies = auth.parseCookies(req);
    let token = cookies[auth.COOKIE];
    if (!token) {
      const a = req.headers.authorization || '';
      if (a.startsWith('Bearer ')) token = a.slice(7).trim();
    }
    /* Ağır açarlar (paketlər, sual bankı, müəllim bankları — onlarla KB)
       yalnız onlara toxunan yollarda yüklənir. Siyahı İNKAR siyahısıdır:
       yeni endpoint əlavə olunanda o, susmaya görə HAMISINI alır. */
    const skipHeavy = SKIP_HEAVY(url.pathname) && !seed.pendingMigration();
    try { await store.hydrate(token, { skipHeavy: skipHeavy }); }
    catch (e) {
      console.error('[store] hydrate:', e.message);
      /* Diaqnostika endpoint-ləri baza olmadan da cavab verməlidir */
      if (url.pathname === '/api/health' || url.pathname === '/api/diag') {
        req.__dbError = e.message;
      } else {
        return json(res, 503, { ok: false, err: 'db_unavailable' });
      }
    }
    try { await seed.ensureAsync(); } catch (e) { console.error('[seed]', e.message); }

    /* Nəticələr artıq öz cədvəlindədir. Snapshot-a yalnız OXUCUYA aid
       dilim qoyulur — həm də yalnız buna ehtiyacı olan yollarda, yəni
       auth/ödəniş sorğuları bu oxunu ümumiyyətlə etmir (Faza B). */
    /* Nəticələr və maliyyə jurnalı öz cədvəllərindədir: yaddaşa yalnız
       OXUCUYA aid dilim qoyulur. Jurnal billing-in demək olar hər yerində
       lazımdır, ona görə o, «yüngül» yollardan başqa hər yerdə yüklənir. */
    if (!skipHeavy || NEEDS_RESULTS(url.pathname)) {
      try {
        const me = auth.currentUser(req);
        const stu = (me && me.role === 'teacher')
          ? Array.from(aianalyze.studentsOfTeacher(me.email)) : null;
        if (NEEDS_RESULTS(url.pathname)) {
          const list = await results.snapshotFor(me, stu);
          store.injectGlobal(results.KEY, JSON.stringify(list));
        }
        if (!skipHeavy) {
          /* Komissiya dərəcəsi müəllimin BÜTÜN ödəyən tələbələrindən asılıdır
             (activePayingStudents). Ona görə tələbə ödəyəndə də sinif yoldaşları
             server tərəfdə lazımdır. Client-ə çatan hissəni readscope daraldır. */
          const cohort = billingCohort(me);
          await ledger.inject(me, cohort && me && me.role !== 'admin' ? cohort : stu);
          await subs.inject(cohort);
        }
      } catch (e) { console.error('[slice]', e.message); }
    }

    /* /api/ai/* «yüngül» yoldur (LIGHT_PATHS) — abunələr YÜKLƏNMİRDİ və
       canUseAI → billing.activePlan HƏR tələbə/müəllim üçün null qaytarırdı:
       aktiv Gold abunəsi olan tələbə «ai_not_in_plan» alırdı. Admin bu
       yoxlamadan keçmədiyi üçün admin panelində AI işləyirdi; lokal fayl
       rejimində hər şey yükləndiyi üçün testlər də tutmurdu.
       İndi yalnız oxucunun ÖZ abunəsi yüklənir (tək sətir). */
    if (skipHeavy && url.pathname.indexOf('/api/ai/') === 0) {
      try {
        const me = auth.currentUser(req);
        if (me && me.role !== 'admin') await subs.inject([me.email]);
      } catch (e) { console.error('[subs-ai]', e.message); }
    }
  }

  const done = async () => {
    if (store.isRemote()) {
      /* Hesab/sessiya yazıları — ƏVVƏL gözlənilmirdi (bax: store.flushWrites) */
      try { await store.flushWrites(); } catch (e) { console.error('[store] yazı:', e.message); }
      try { await ledger.flush(); } catch (e) {}
      try { await subs.flush(); } catch (e) {}
      try { await store.pushChanges(); } catch (e) {}
    }
  };

  /* Yazılar cavab GÖNDƏRİLDİKDƏN sonra da bitməlidir, amma funksiya
     qayıtmazdan ƏVVƏL: Vercel qaytarılan promise həll olunana qədər
     nüsxəni saxlayır. Əvvəl bu res.on('finish') ilə «göndər və unut»
     idi — cavabdan sonra funksiya donanda yazı yarımçıq qalırdı. */
  try {
    const out = route(req, res, url);
    if (out && typeof out.then === 'function') await out;
    await done();
    return out;
  } catch (e) {
    await done();
    throw e;
  }
}

function route(req, res, url) {

  if (url.pathname.startsWith('/uploads/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    return serveUpload(req, res, url.pathname);
  }

  if (url.pathname.startsWith('/api/')) {
    /* Texniki fasilə rejimi. Admin İSTİSNADIR — yoxsa rejimi
       söndürə bilməzdi. Giriş də açıqdır ki, admin daxil ola bilsin. */
    if (platformSet().maintenance === true && !MAINT_OPEN.has(url.pathname)) {
      const who = auth.currentUser(req);
      if (!who || who.role !== 'admin') {
        return json(res, 503, { ok: false, err: 'maintenance',
          hint: 'Platforma müvəqqəti texniki fasilədədir.' }, { 'Retry-After': '300' });
      }
    }
    /* Ümumi API rate limiti — SSE istisna (uzunömürlü bağlantıdır) */
    if (url.pathname !== '/api/events') {
      const lim = rl.api(req);
      if (!lim.ok) {
        return json(res, 429, { ok: false, err: 'rate_limited', retryAfter: lim.retryAfter },
          { 'Retry-After': String(lim.retryAfter) });
      }
    }
    /* Promise QAYTARILIR: əks halda handler-dəki `await route(...)` heç nə
       gözləmir və done() (flushWrites/ledger/subs/pushChanges) sorğu HƏLƏ
       icradaykən işləyir — settle() çağırmayan endpointlərin, ən əsası
       POST /api/state-in yazıları Vercel-də İTİR. */
    return api(req, res, url).catch((e) => {
      const em = (e && e.message) || '';
      /* Pozuq JSON CLIENT səhvidir — əvvəl 500 «server_error» qaytarırdı,
         yəni sınaq alətləri və loglar onu server nasazlığı kimi görürdü
         (həm də daxili stack izi jurnala düşürdü). İndi 400-dür. */
      const MAP = { payload_too_large: 413, bad_json: 400 };
      const code = MAP[em] || 500;
      if (code === 500) console.error('[api]', e);
      /* Gövdə həddi aşanda qalan axın oxunmur. Soketi ZORLA qırmaq olmaz:
         keep-alive-da növbəti sorğu ölü soketə düşür və heç bir cavab
         almır (sınaqda status 0). Ona görə cavabda Connection: close
         göndəririk — bağlanma səliqəli, cavabdan sonra baş verir. */
      const extra = req.__overflow ? { Connection: 'close' } : null;
      json(res, code, { ok: false, err: code === 500 ? 'server_error' : em }, extra);
    });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
  serveStatic(req, res, url.pathname);
}

/* Hər sorğu ÖZ store kontekstində icra olunur.
   Əvvəl store-un sorğu vəziyyəti (snapshot, gözləyən yazılar, keşlər)
   modul səviyyəsində idi: uzun `await` pəncərəsində (AI 90 s, e-poçt,
   ödəniş provayderi) paralel sorğu snapshot-u əvəz edir və birinci
   sorğunun yazıları itirdi. İndi izolyasiya olunub. */
function handler(req, res) {
  /* PART 28 — REAL sorğu metrikası (latency + status). In-process sayğac. */
  const _t0 = Date.now();
  let _rec = false;
  const _done = () => { if (_rec) return; _rec = true;
    try { monitor.record({ ms: Date.now() - _t0, status: res.statusCode, api: String(req.url || '').indexOf('/api/') === 0 }); } catch (e) {} };
  try { res.on('finish', _done); res.on('close', _done); } catch (e) {}
  return store.runInContext(() => handlerInner(req, res));
}

/* Vercel serverless funksiyası bu handler-i çağırır */
module.exports = { handler, route };

/* Birbaşa işə salınıbsa (npm start) adi HTTP serveri qaldır */
if (require.main === module) {
/* Adi serverdə səhv konfiqurasiya ilə başlamırıq (serverless-dən fərqli
   olaraq burada dayanmaq təhlükəsizdir — sayt onsuz da qalxmayıb). */
if (CONFIG_ERRORS.length) {
  console.error('  Düzəltmədən server başlamayacaq.');
  process.exit(1);
}
const server = http.createServer((req, res) => {
  handler(req, res).catch((e) => {
    console.error('[handler]', e);
    try { json(res, 500, { ok: false, err: 'server_error' }); } catch (e2) {}
  });
});

server.listen(PORT, HOST, () => {
  store.pruneSessions();
  console.log('');
  console.log('  Abituriyent backend işləyir  [' + (config.PROD?'production':'development') + ']');
  console.log('  ───────────────────────────────────────────');
  console.log('  Landing : http://' + HOST + ':' + PORT + '/Landing%20Page.dc.html');
  console.log('  Student : http://' + HOST + ':' + PORT + '/Student.dc.html');
  console.log('  Teacher : http://' + HOST + ':' + PORT + '/Teacher.dc.html');
  console.log('  Admin   : http://' + HOST + ':' + PORT + '/Admin.dc.html');
  console.log('  Baza    : ' + (store.isRemote() ? 'Supabase (' + (process.env.SUPABASE_URL||'') + ')' : store.DB_FILE));
  console.log('');
});

setInterval(() => store.pruneSessions(), 60 * 60 * 1000).unref();
}
