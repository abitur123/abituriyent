'use strict';
/* =========================================================================
   Mailer — provayderdən asılı olmayan email qatı
   -------------------------------------------------------------------------
   Adapter yalnız bir şey bilir: send({to, subject, html, text}).
   Şablonlar burada — provayder dəyişəndə mətnlər eyni qalır.

   MAIL_PROVIDER=none     → email göndərilmir (link serverin logunda görünür)
   MAIL_PROVIDER=resend   → resend.com API (defolt, açar verilibsə)
   ========================================================================= */

const { config } = require('../config');

const providers = {
  none: require('./none'),
  resend: require('./resend')
};

function provider() {
  const name = config.MAIL_PROVIDER || 'none';
  return providers[name] || providers.none;
}
function providerName() { return config.MAIL_PROVIDER || 'none'; }
function configured() { return provider().configured(); }

/* ---------------- dizayn ---------------- */
/* Panellərin rəng dili: cyan→mavi qradient, Poppins, yumşaq kölgə */
const BRAND = {
  grad: 'linear-gradient(90deg,#06b6d4,#3b82f6)',
  ink: '#10203f',
  muted: '#64748b',
  border: '#e2e8f0',
  bg: '#f1f5f9'
};

function layout({ title, intro, buttonText, buttonUrl, footer, rawLink }) {
  return `<!doctype html>
<html lang="az"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:${BRAND.bg};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.bg};padding:32px 16px;">
<tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;border:1px solid ${BRAND.border};overflow:hidden;font-family:'Poppins',-apple-system,Segoe UI,Roboto,Arial,sans-serif;">
    <tr><td style="background:${BRAND.grad};padding:22px 28px;">
      <span style="color:#fff;font-size:19px;font-weight:800;letter-spacing:-.01em;">Abituriyent</span>
    </td></tr>
    <tr><td style="padding:30px 28px 8px;">
      <h1 style="margin:0 0 12px;font-size:20px;font-weight:800;color:${BRAND.ink};letter-spacing:-.01em;">${title}</h1>
      <p style="margin:0 0 22px;font-size:14px;line-height:1.65;color:${BRAND.muted};">${intro}</p>
    </td></tr>
    <tr><td align="center" style="padding:0 28px 26px;">
      <a href="${buttonUrl}" style="display:inline-block;padding:13px 30px;border-radius:11px;background:${BRAND.grad};color:#fff;text-decoration:none;font-size:14.5px;font-weight:800;">${buttonText}</a>
    </td></tr>
    <tr><td style="padding:0 28px 26px;">
      <p style="margin:0 0 6px;font-size:12px;color:${BRAND.muted};">Düymə işləmirsə, bu ünvanı brauzerə köçürün:</p>
      <p style="margin:0;font-size:12px;word-break:break-all;"><a href="${rawLink}" style="color:#3b82f6;">${rawLink}</a></p>
    </td></tr>
    <tr><td style="padding:18px 28px;border-top:1px solid ${BRAND.border};background:#f8fafc;">
      <p style="margin:0;font-size:11.5px;line-height:1.6;color:${BRAND.muted};">${footer}</p>
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
}

/* ---------------- şablonlar ---------------- */
function verifyTemplate(name, url) {
  const hello = name ? (name + ', salam!') : 'Salam!';
  return {
    subject: 'Abituriyent — e-poçtunuzu təsdiqləyin',
    html: layout({
      title: 'E-poçtunuzu təsdiqləyin',
      intro: hello + ' Abituriyent platformasında qeydiyyatdan keçdiniz. '
        + 'Hesabınızı aktivləşdirmək üçün aşağıdakı düyməyə basın.',
      buttonText: 'Hesabı aktivləşdir',
      buttonUrl: url,
      rawLink: url,
      footer: 'Bu link <b>24 saat</b> etibarlıdır. Əgər siz qeydiyyatdan keçməmisinizsə, '
        + 'bu məktubu nəzərə almayın — heç bir hesab aktivləşməyəcək.'
    }),
    text: hello + '\n\nAbituriyent hesabınızı aktivləşdirmək üçün bu linki açın:\n' + url
      + '\n\nLink 24 saat etibarlıdır. Qeydiyyatdan keçməmisinizsə, məktubu nəzərə almayın.'
  };
}

function resetTemplate(name, url) {
  const hello = name ? (name + ', salam!') : 'Salam!';
  return {
    subject: 'Abituriyent — parolunuzu bərpa edin',
    html: layout({
      title: 'Parolu bərpa edin',
      intro: hello + ' Hesabınız üçün parol bərpası tələb olundu. '
        + 'Yeni parol təyin etmək üçün aşağıdakı düyməyə basın.',
      buttonText: 'Yeni parol təyin et',
      buttonUrl: url,
      rawLink: url,
      footer: 'Bu link <b>1 saat</b> etibarlıdır və bir dəfə işlənir. '
        + 'Əgər bunu siz tələb etməmisinizsə, məktubu nəzərə almayın — '
        + 'parolunuz dəyişməyəcək.'
    }),
    text: hello + '\n\nParolu bərpa etmək üçün bu linki açın:\n' + url
      + '\n\nLink 1 saat etibarlıdır. Siz tələb etməmisinizsə, məktubu nəzərə almayın.'
  };
}

/* ---------------- göndərmə ---------------- */
async function sendReset(account, url) {
  const t = resetTemplate(account.firstName || account.name, url);
  try {
    const r = await provider().send({ to: account.email, subject: t.subject, html: t.html, text: t.text });
    if (!r.ok) console.error('[mail] bərpa göndərilmədi:', r.err, '→', account.email);
    else console.log('[mail] bərpa linki göndərildi →', account.email);
    return r;
  } catch (e) {
    console.error('[mail] xəta:', e.message);
    return { ok: false, err: 'send_failed' };
  }
}

async function sendVerification(account, url) {
  const t = verifyTemplate(account.firstName || account.name, url);
  const p = provider();
  try {
    const r = await p.send({ to: account.email, subject: t.subject, html: t.html, text: t.text });
    if (!r.ok) console.error('[mail] göndərilmədi:', r.err, '→', account.email);
    else console.log('[mail] təsdiq göndərildi →', account.email);
    return r;
  } catch (e) {
    console.error('[mail] xəta:', e.message);
    return { ok: false, err: 'send_failed' };
  }
}

module.exports = {
  providers, provider, providerName, configured,
  sendVerification, sendReset, verifyTemplate, resetTemplate, layout, BRAND
};
