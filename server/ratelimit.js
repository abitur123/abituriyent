'use strict';
/* =========================================================================
   Rate limit — sürüşən pəncərə, yaddaşda (tək proses üçün)
   -------------------------------------------------------------------------
   • ümumi API limiti (IP üzrə)
   • login limiti (IP + email üzrə ayrı-ayrı) + kilidləmə
   • AI və yükləmə üçün ayrıca limitlər
   Çoxprosesli quruluşda Redis-ə köçürülməlidir.
   ========================================================================= */

const { config } = require('./config');

const buckets = new Map();   /* key → { hits: number[], lockedUntil: number } */

function prune(b, windowMs, now) {
  const cut = now - windowMs;
  while (b.hits.length && b.hits[0] < cut) b.hits.shift();
}

/* Nəticə: { ok:true } və ya { ok:false, retryAfter: saniyə } */
function hit(key, max, windowMs, lockMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b) { b = { hits: [], lockedUntil: 0 }; buckets.set(key, b); }

  if (b.lockedUntil > now) {
    return { ok: false, retryAfter: Math.ceil((b.lockedUntil - now) / 1000), locked: true };
  }

  prune(b, windowMs, now);
  if (b.hits.length >= max) {
    if (lockMs) b.lockedUntil = now + lockMs;
    const retry = lockMs ? Math.ceil(lockMs / 1000) : Math.ceil((b.hits[0] + windowMs - now) / 1000);
    return { ok: false, retryAfter: retry, locked: !!lockMs };
  }
  b.hits.push(now);
  return { ok: true, remaining: max - b.hits.length };
}

/* Uğurlu girişdən sonra sayğacı sıfırla */
function reset(key) { buckets.delete(key); }

/* İstifadəçinin real IP-si (reverse proxy arxasında X-Forwarded-For) */
function ipOf(req) {
  if (config.TRUST_PROXY) {
    /* Platformanın ÖZ başlığı — client onu qoya bilmir (proxy üzərinə yazır) */
    const plat = req.headers['x-vercel-forwarded-for'] || req.headers['cf-connecting-ip'];
    if (plat) return String(plat).split(',')[0].trim();
    /* X-Forwarded-For zəncirində SOLDAKI dəyər client-in özünün
       göndərdiyi ola bilər: `X-Forwarded-For: 1.2.3.4` yazan adam hər
       sorğuda yeni «IP» uydurub giriş limitini (brute-force qoruması)
       tamamilə atlayırdı. Zəncirə son dəyəri ƏN YAXIN etibarlı proxy
       yazır — ona görə SAĞDAKINI götürürük. */
    const xf = req.headers['x-forwarded-for'];
    if (xf) {
      const parts = String(xf).split(',').map(function (x) { return x.trim(); }).filter(Boolean);
      if (parts.length) return parts[parts.length - 1];
    }
    const xr = req.headers['x-real-ip'];
    if (xr) return String(xr).trim();
  }
  const s = req.socket;
  return (s && (s.remoteAddress || '')) || 'unknown';
}

/* Qonağın ortaq siyahıya yazısı (yalnız abtr_regs) — anonim axın
   siyahı həddini doldurub qanuni qeydiyyatları sıxışdıra bilməsin. */
const guestWrite = (req) =>
  hit('gw:' + ipOf(req), Number(process.env.RL_GUEST_WRITE_MAX || 10), 60 * 1000, 0);

const api = (req) => hit('api:' + ipOf(req), config.RL_API_MAX, config.RL_API_WINDOW_MS, 0);

const loginIp = (req) =>
  hit('login:ip:' + ipOf(req), config.RL_LOGIN_MAX * 3, config.RL_LOGIN_WINDOW_MS, config.RL_LOGIN_LOCK_MS);

const loginEmail = (email) =>
  hit('login:em:' + String(email || '').toLowerCase(), config.RL_LOGIN_MAX, config.RL_LOGIN_WINDOW_MS, config.RL_LOGIN_LOCK_MS);

const loginOk = (req, email) => {
  reset('login:ip:' + ipOf(req));
  reset('login:em:' + String(email || '').toLowerCase());
};

const ai = (req, uid) => hit('ai:' + (uid || ipOf(req)), config.RL_AI_MAX, config.RL_AI_WINDOW_MS, 0);
/* İmtahan təhvili — istifadəçi başına (uid yoxdursa İP üzrə) */
const submit = (req, uid) => hit('sub:' + (uid || ipOf(req)), config.RL_SUBMIT_MAX, config.RL_SUBMIT_WINDOW_MS, 0);
const upload = (req, uid) => hit('up:' + (uid || ipOf(req)), config.RL_UPLOAD_MAX, config.RL_UPLOAD_WINDOW_MS, 0);

/* Köhnə bucket-ləri təmizlə (yaddaş sızmasın) */
setInterval(() => {
  const now = Date.now();
  const maxWin = Math.max(config.RL_API_WINDOW_MS, config.RL_LOGIN_WINDOW_MS, config.RL_LOGIN_LOCK_MS) * 2;
  for (const [k, b] of buckets) {
    const last = b.hits.length ? b.hits[b.hits.length - 1] : 0;
    if (b.lockedUntil < now && now - last > maxWin) buckets.delete(k);
  }
}, 10 * 60 * 1000).unref();

module.exports = {
  guestWrite, hit, reset, ipOf, api, loginIp, loginEmail, loginOk, ai, upload, submit, _buckets: buckets };
