'use strict';
/* =========================================================================
   Parol bərpası
   -------------------------------------------------------------------------
   İki yol, eyni mexanizm:
     1) İstifadəçi «şifrəmi unutdum» → e-poçtuna birdəfəlik link gedir
     2) Admin istənilən istifadəçi üçün link yaradır → əl ilə çatdırır
        (email provayderi hələ hər ünvana çata bilmədiyi üçün lazımdır)

   Təhlükəsizlik:
     • token bazada AÇIQ saxlanılmır — yalnız sha256 hash-i
     • 1 saat etibarlıdır, bir dəfə işlənir
     • parol dəyişəndə həmin istifadəçinin BÜTÜN sessiyaları bağlanır
     • «şifrəmi unutdum» hesabın mövcudluğunu ifşa etmir
   ========================================================================= */

const crypto = require('crypto');
const store = require('./store');
const auth = require('./auth');
const mailer = require('./mailer');
const { baseUrl } = require('./verify');

const TTL_MS = Number(process.env.RESET_TTL_MS || 60 * 60 * 1000);  /* 1 saat */
const MIN_LEN = 6;

function hashToken(t) {
  return crypto.createHash('sha256').update(String(t)).digest('hex');
}
function newToken() { return crypto.randomBytes(32).toString('hex'); }

function linkFor(req, token) {
  return baseUrl(req) + '/api/auth/reset?token=' + encodeURIComponent(token);
}

/* Hesaba bərpa tokeni bağla və linki qaytar */
function issue(account, req) {
  const token = newToken();
  account.resetHash = hashToken(token);
  account.resetExp = Date.now() + TTL_MS;
  store.putAccount(account);
  return { token, url: linkFor(req, token) };
}

/* «Şifrəmi unutdum» — e-poçt göndər */
async function sendReset(account, req) {
  const { url } = issue(account, req);
  const r = await mailer.sendReset(account, url);
  /* Token PAROL/HESAB ələ keçirmək üçün kifayətdir — istehsalat
     jurnalına YAZILMIR. Jurnala girişi olan (və ya jurnalı toplayan
     xarici sistem) əks halda istənilən hesabı ələ keçirə bilərdi. */
  if (!r.ok) {
    if (require('./config').config.PROD) {
      console.log('[reset] bərpa linki göndərilə bilmədi:', account.email,
        '(' + (r.err || 'naməlum') + ') — link jurnala yazılmır');
    } else {
      console.log('[reset] bərpa linki (' + account.email + '):', url);
    }
  }
  return { ok: r.ok, err: r.err, url };
}

/* Tokeni tap — istifadə ETMƏDƏN (səhifəni göstərmək üçün) */
function find(token) {
  if (!token) return { ok: false, err: 'no_token' };
  const h = hashToken(token);
  const accounts = store.accounts();
  for (const email of Object.keys(accounts)) {
    const acc = accounts[email];
    if (!acc || acc.resetHash !== h) continue;
    if (!acc.resetExp || acc.resetExp < Date.now()) return { ok: false, err: 'expired', account: acc };
    return { ok: true, account: acc };
  }
  return { ok: false, err: 'invalid' };
}

/* Yeni parolu təyin et — token birdəfəlikdir */
function consume(token, newPassword) {
  const f = find(token);
  if (!f.ok) return f;

  const pw = String(newPassword || '');
  if (pw.length < MIN_LEN) return { ok: false, err: 'weak_password', min: MIN_LEN };

  const acc = f.account;
  auth.setPassword(acc, pw);
  acc.resetHash = null;
  acc.resetExp = null;
  store.putAccount(acc);

  /* Bütün açıq sessiyaları bağla — parol dəyişəndə köhnə giriş qalmamalıdır.
     Remote-da yaddaşda yalnız cari token olurdu, ona görə oğurlanmış
     sessiya reset-dən sağ çıxırdı; indi uid üzrə birbaşa silinir. */
  const killed = store.dropSessionsByUid(acc.id);

  return { ok: true, account: acc, sessionsClosed: killed };
}

module.exports = { issue, sendReset, find, consume, hashToken, newToken, linkFor, TTL_MS, MIN_LEN };
