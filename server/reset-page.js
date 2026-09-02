'use strict';
/* =========================================================================
   Parol bərpa səhifəsi — panellərin dizayn dilində
   (Poppins, cyan→mavi qradient, glassmorphism, eyni radius və kölgələr)
   ========================================================================= */

const HEAD = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/vendor/fonts/poppins.css">
<style>
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;
    font-family:'Poppins',system-ui,sans-serif;-webkit-font-smoothing:antialiased;
    background:linear-gradient(135deg,#2f3545 0%,#394155 50%,#2f3545 100%);}
  .card{max-width:430px;width:100%;padding:36px 28px;border-radius:18px;text-align:center;
    background:rgba(255,255,255,.10);border:1px solid rgba(255,255,255,.17);
    box-shadow:0 24px 60px rgba(0,0,0,.35);backdrop-filter:blur(10px);}
  .ic{width:62px;height:62px;margin:0 auto 20px;border-radius:16px;display:flex;align-items:center;
    justify-content:center;box-shadow:0 10px 26px rgba(6,182,212,.4);
    background:linear-gradient(135deg,#06b6d4,#3b82f6);}
  h1{margin:0 0 10px;font-size:20px;font-weight:800;color:#eef2fa;letter-spacing:-.01em;}
  p{margin:0 0 20px;font-size:13.5px;line-height:1.65;color:rgba(214,224,242,.74);}
  label{display:block;text-align:left;font-size:12.5px;font-weight:700;color:rgba(214,224,242,.74);margin:0 0 7px;}
  input{width:100%;padding:12px 14px;border-radius:11px;font-family:inherit;font-size:15px;
    background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.17);color:#eef2fa;outline:none;}
  input:focus{border-color:#22d3ee;}
  .field{margin-bottom:14px;}
  button{width:100%;margin-top:6px;padding:13px;border:0;border-radius:11px;cursor:pointer;
    background:linear-gradient(90deg,#06b6d4,#3b82f6);color:#fff;font-family:inherit;
    font-size:14.5px;font-weight:800;box-shadow:0 10px 26px rgba(59,130,246,.35);}
  button[disabled]{opacity:.6;cursor:default;}
  .msg{margin-top:14px;padding:11px 14px;border-radius:10px;font-size:13px;font-weight:600;line-height:1.45;}
  .err{background:rgba(239,68,68,.14);color:#f87171;}
  .okm{background:rgba(34,197,94,.14);color:#22c55e;}
  a.btn{display:inline-flex;align-items:center;justify-content:center;margin-top:20px;padding:12px 24px;
    border-radius:11px;text-decoration:none;background:linear-gradient(90deg,#06b6d4,#3b82f6);
    color:#fff;font-size:14px;font-weight:800;}
</style>`;

const KEY_ICON = '<path d="M21 2l-2 2m-7.6 7.6a5 5 0 11-7.1 7.1 5 5 0 017.1-7.1zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3"/>';
const WARN_ICON = '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>';

/* Səhv / vaxtı keçmiş link */
function renderError(kind) {
  const t = kind === 'expired'
    ? { h: 'Linkin vaxtı bitib', p: 'Bərpa linki 1 saat etibarlıdır. Giriş səhifəsindən yeni link tələb edin.' }
    : { h: 'Link etibarsızdır', p: 'Bu link yanlışdır və ya artıq istifadə olunub. Giriş səhifəsindən yeni link tələb edin.' };

  return `<!doctype html><html lang="az"><head>${HEAD}<title>Abituriyent — ${t.h}</title></head>
<body><div class="card">
  <div class="ic" style="background:linear-gradient(135deg,#f59e0b,#ea580c);box-shadow:0 10px 26px rgba(245,158,11,.4);">
    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4"
      stroke-linecap="round" stroke-linejoin="round">${WARN_ICON}</svg></div>
  <h1>${t.h}</h1><p>${t.p}</p>
  <a class="btn" href="/Landing%20Page.dc.html">Giriş səhifəsi</a>
</div></body></html>`;
}

/* Yeni parol formu */
function renderForm(token, email, minLen) {
  const safeEmail = String(email || '').replace(/[<>&"]/g, '');
  return `<!doctype html><html lang="az"><head>${HEAD}<title>Abituriyent — yeni parol</title></head>
<body><div class="card">
  <div class="ic"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff"
    stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${KEY_ICON}</svg></div>
  <h1>Yeni parol təyin edin</h1>
  <p>${safeEmail}</p>

  <div class="field">
    <label for="p1">Yeni parol</label>
    <input id="p1" type="password" autocomplete="new-password" placeholder="Ən azı ${minLen} simvol">
  </div>
  <div class="field">
    <label for="p2">Yeni parolu təkrarlayın</label>
    <input id="p2" type="password" autocomplete="new-password" placeholder="Eyni parolu yazın">
  </div>
  <button id="go">Parolu dəyiş</button>
  <div id="m"></div>

<script>
(function () {
  var token = ${JSON.stringify(token)};
  var min = ${Number(minLen)};
  var p1 = document.getElementById('p1'), p2 = document.getElementById('p2');
  var btn = document.getElementById('go'), box = document.getElementById('m');

  function say(text, good) {
    box.className = 'msg ' + (good ? 'okm' : 'err');
    box.textContent = text;
  }

  btn.onclick = function () {
    var a = p1.value, b = p2.value;
    if (a.length < min) return say('Parol ən azı ' + min + ' simvol olmalıdır.', false);
    if (a !== b) return say('Parollar uyğun gəlmir.', false);

    btn.disabled = true;
    say('Göndərilir…', true);

    fetch('/api/auth/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: token, password: a })
    }).then(function (r) { return r.json(); }).then(function (r) {
      if (r && r.ok) {
        say('Parol dəyişdirildi. Giriş səhifəsinə keçirilirsiniz…', true);
        setTimeout(function () { location.href = '/Landing%20Page.dc.html'; }, 1400);
      } else {
        btn.disabled = false;
        var m = { weak_password: 'Parol çox qısadır.', expired: 'Linkin vaxtı bitib.',
                  invalid: 'Link etibarsızdır.', no_token: 'Link etibarsızdır.' };
        say((r && m[r.err]) || 'Alınmadı, yenidən cəhd edin.', false);
      }
    })['catch'](function () {
      btn.disabled = false;
      say('Şəbəkə xətası. Yenidən cəhd edin.', false);
    });
  };

  p2.addEventListener('keydown', function (e) { if (e.key === 'Enter') btn.click(); });
})();
</script>
</div></body></html>`;
}

module.exports = { renderForm, renderError };
