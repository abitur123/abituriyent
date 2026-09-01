'use strict';
/* =========================================================================
   Təsdiq nəticəsi səhifəsi — panellərin dizayn dilində
   (Poppins, cyan→mavi qradient, glassmorphism, eyni radius və kölgələr)
   ========================================================================= */

const STATES = {
  ok: {
    icon: '<polyline points="20 6 9 17 4 12"/>',
    grad: 'linear-gradient(135deg,#22c55e,#10b981)',
    glow: 'rgba(34,197,94,.4)',
    title: 'Hesabınız aktivləşdi',
    text: 'E-poçtunuz təsdiqləndi. İndi hesabınıza daxil ola bilərsiniz.',
    cta: 'Daxil ol'
  },
  already: {
    icon: '<polyline points="20 6 9 17 4 12"/>',
    grad: 'linear-gradient(135deg,#06b6d4,#3b82f6)',
    glow: 'rgba(6,182,212,.4)',
    title: 'Hesab artıq aktivdir',
    text: 'Bu e-poçt əvvəlcədən təsdiqlənib. Birbaşa daxil ola bilərsiniz.',
    cta: 'Daxil ol'
  },
  expired: {
    icon: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
    grad: 'linear-gradient(135deg,#f59e0b,#ea580c)',
    glow: 'rgba(245,158,11,.4)',
    title: 'Linkin vaxtı bitib',
    text: 'Təsdiq linki 24 saat etibarlıdır. Giriş səhifəsində yeni link tələb edə bilərsiniz.',
    cta: 'Giriş səhifəsi'
  },
  invalid: {
    icon: '<circle cx="12" cy="12" r="10"/><path d="M15 9l-6 6M9 9l6 6"/>',
    grad: 'linear-gradient(135deg,#ef4444,#dc2626)',
    glow: 'rgba(239,68,68,.4)',
    title: 'Link etibarsızdır',
    text: 'Bu təsdiq linki yanlışdır və ya artıq istifadə olunub. Giriş səhifəsindən yeni link istəyin.',
    cta: 'Giriş səhifəsi'
  }
};

function render(stateKey, email) {
  const s = STATES[stateKey] || STATES.invalid;
  const who = email
    ? '<div style="margin-top:14px;display:inline-flex;align-items:center;gap:8px;padding:9px 15px;border-radius:10px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.11);font-size:12.5px;color:rgba(214,224,242,.74);">'
      + '<span style="width:7px;height:7px;border-radius:9999px;background:#22d3ee;flex-shrink:0;"></span>'
      + String(email).replace(/[<>&"]/g, '') + '</div>'
    : '';

  return `<!doctype html>
<html lang="az"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Abituriyent — ${s.title}</title>
<link rel="stylesheet" href="/vendor/fonts/poppins.css">
<style>
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;
    font-family:'Poppins',system-ui,sans-serif;-webkit-font-smoothing:antialiased;
    background:linear-gradient(135deg,#2f3545 0%,#394155 50%,#2f3545 100%);}
  .card{max-width:430px;width:100%;text-align:center;padding:38px 28px;border-radius:18px;
    background:rgba(255,255,255,.10);border:1px solid rgba(255,255,255,.17);
    box-shadow:0 24px 60px rgba(0,0,0,.35);backdrop-filter:blur(10px);}
  .ic{width:64px;height:64px;margin:0 auto 22px;border-radius:17px;display:flex;align-items:center;
    justify-content:center;background:${s.grad};box-shadow:0 10px 28px ${s.glow};}
  h1{margin:0 0 11px;font-size:20px;font-weight:800;color:#eef2fa;letter-spacing:-.01em;}
  p{margin:0;font-size:13.5px;line-height:1.65;color:rgba(214,224,242,.74);}
  a.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;margin-top:24px;
    padding:13px 26px;border-radius:11px;text-decoration:none;background:linear-gradient(90deg,#06b6d4,#3b82f6);
    color:#fff;font-size:14px;font-weight:800;box-shadow:0 10px 26px rgba(59,130,246,.35);}
</style></head>
<body>
  <div class="card">
    <div class="ic"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff"
      stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${s.icon}</svg></div>
    <h1>${s.title}</h1>
    <p>${s.text}</p>
    ${who}
    <a class="btn" href="/Landing%20Page.dc.html">${s.cta}</a>
  </div>
</body></html>`;
}

module.exports = { render, STATES };
