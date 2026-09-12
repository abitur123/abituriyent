'use strict';
/* =========================================================================
   E-poçt təsdiqi
   -------------------------------------------------------------------------
   • qeydiyyatda token yaradılır və məktub göndərilir
   • token hash-lənmiş halda saxlanılır (baza sızsa belə link işə yaramır)
   • link 24 saat etibarlıdır, bir dəfə istifadə olunur
   • təsdiqlənməyən hesabla giriş olmur
   ========================================================================= */

const crypto = require('crypto');
const store = require('./store');
const { config } = require('./config');
const mailer = require('./mailer');

/* Token bazada AÇIQ saxlanılmır — yalnız hash-i */
function hashToken(t) {
  return crypto.createHash('sha256').update(String(t)).digest('hex');
}

function newToken() { return crypto.randomBytes(32).toString('hex'); }

/* Sayt ünvanı: env → Vercel → sorğunun host-u (ən sonuncu, ehtiyat variant) */
function baseUrl(req) {
  if (config.PUBLIC_URL) return config.PUBLIC_URL;
  const host = req && req.headers && req.headers.host;
  if (!host) return '';
  const proto = (req.headers['x-forwarded-proto'] || (config.HTTPS ? 'https' : 'http')).split(',')[0];
  return proto + '://' + host;
}

function linkFor(req, token) {
  return baseUrl(req) + '/api/auth/verify?token=' + encodeURIComponent(token);
}

/* Hesaba yeni token bağla və məktubu göndər */
async function issue(account, req) {
  const token = newToken();
  account.verifyHash = hashToken(token);
  account.verifyExp = Date.now() + config.VERIFY_TTL_MS;
  account.emailVerified = false;
  store.putAccount(account);

  const url = linkFor(req, token);
  const r = await mailer.sendVerification(account, url);

  /* Provayder yoxdursa linki loga yaz — inkişaf/sınaq üçün */
  /* Token PAROL/HESAB ələ keçirmək üçün kifayətdir — istehsalat
     jurnalına YAZILMIR. Jurnala girişi olan (və ya jurnalı toplayan
     xarici sistem) əks halda istənilən hesabı ələ keçirə bilərdi. */
  if (!r.ok) {
    if (require('./config').config.PROD) {
      console.log('[verify] təsdiq linki göndərilə bilmədi:', account.email,
        '(' + (r.err || 'naməlum') + ') — link jurnala yazılmır');
    } else {
      console.log('[verify] təsdiq linki (' + account.email + '):', url);
    }
  }

  return { ok: r.ok, err: r.err, mailed: r.ok, url: url };
}

/* Linkdəki tokeni yoxla və hesabı aktivləşdir */
function consume(token) {
  if (!token) return { ok: false, err: 'no_token' };
  const h = hashToken(token);
  const accounts = store.accounts();

  for (const email of Object.keys(accounts)) {
    const acc = accounts[email];
    if (!acc || acc.verifyHash !== h) continue;

    if (acc.emailVerified) return { ok: true, already: true, account: acc };
    if (!acc.verifyExp || acc.verifyExp < Date.now()) {
      return { ok: false, err: 'expired', account: acc };
    }

    acc.emailVerified = true;
    acc.verifiedAt = new Date().toISOString();
    acc.verifyHash = null;
    acc.verifyExp = null;
    store.putAccount(acc);
    return { ok: true, account: acc };
  }
  return { ok: false, err: 'invalid' };
}

function isVerified(acc) {
  /* Admin hesabı seed ilə yaranır — onun üçün təsdiq tələb olunmur */
  if (!acc) return false;
  /* ƏVVƏL admin e-poçt təsdiqini tamamilə keçirdi. Qeydiyyatda rol
     seçilə bildiyi üçün bu, təsdiqsiz admin girişi demək idi.
     İndi yalnız KONFİQURASİYADAKI admin (env) istisnadır — o, seed ilə
     yaradılır və e-poçt təsdiqi gözləyə bilməz. */
  if (acc.role === 'admin' && String(acc.email || '').toLowerCase()
      === String(config.ADMIN_EMAIL || '').toLowerCase()) return true;
  return acc.emailVerified === true;
}

module.exports = { issue, consume, isVerified, hashToken, newToken, linkFor, baseUrl };
