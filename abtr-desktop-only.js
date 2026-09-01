/* =========================================================================
   abtr-desktop-only.js — mobil cihaz bildirişi
   -------------------------------------------------------------------------
   Panel dizaynı masaüstü üçündür (sabit 258px sidebar + 1200px konteyner).
   Telefonda layout pozulduğu üçün istifadəçiyə kompüterdən girməsi bildirilir.

   Mövcud dizayn dili ilə eyni: Poppins, gradient, radius, glassmorphism.
   Landing səhifəsinə TƏTBİQ OLUNMUR — o, mobil üçün onsuz da uyğundur.
   ========================================================================= */
(function () {
  'use strict';

  var MIN_WIDTH = 900;

  /* Landing səhifəsində göstərmə */
  if (/Landing/i.test(location.pathname)) return;

  function isNarrow() {
    return Math.min(window.innerWidth || 0, document.documentElement.clientWidth || 0) < MIN_WIDTH;
  }

  var el = null;

  function build() {
    if (el) return el;
    el = document.createElement('div');
    el.id = 'abtr-desktop-only';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.style.cssText = [
      'position:fixed', 'inset:0', 'z-index:2147483000',
      'display:flex', 'align-items:center', 'justify-content:center',
      'padding:24px', 'box-sizing:border-box',
      'background:linear-gradient(135deg,#2f3545 0%,#394155 50%,#2f3545 100%)',
      "font-family:'Poppins',system-ui,sans-serif",
      '-webkit-font-smoothing:antialiased'
    ].join(';');

    el.innerHTML = [
      '<div style="max-width:420px;width:100%;text-align:center;background:rgba(255,255,255,.10);',
      'border:1px solid rgba(255,255,255,.17);border-radius:18px;padding:34px 26px;',
      'box-shadow:0 24px 60px rgba(0,0,0,.35);backdrop-filter:blur(10px);">',

      '<div style="width:62px;height:62px;margin:0 auto 20px;border-radius:16px;',
      'display:flex;align-items:center;justify-content:center;',
      'background:linear-gradient(135deg,#06b6d4,#3b82f6);box-shadow:0 10px 26px rgba(6,182,212,.4);">',
      '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" ',
      'stroke-linecap="round" stroke-linejoin="round">',
      '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg>',
      '</div>',

      '<div style="font-size:19px;font-weight:800;color:#eef2fa;margin-bottom:10px;letter-spacing:-0.01em;">',
      'Kompüterdən giriş tələb olunur</div>',

      '<div style="font-size:13.5px;line-height:1.6;color:rgba(214,224,242,.74);margin-bottom:22px;">',
      'Abituriyent paneli imtahan interfeysi, analitika və qrafiklər üçün geniş ekran tələb edir. ',
      'Zəhmət olmasa kompüter və ya noutbukdan daxil olun.</div>',

      '<div style="display:flex;align-items:center;justify-content:center;gap:8px;padding:11px 16px;',
      'border-radius:11px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.11);',
      'font-size:12.5px;color:rgba(214,224,242,.74);">',
      '<span style="width:7px;height:7px;border-radius:9999px;background:#22d3ee;flex-shrink:0;"></span>',
      'Minimum ekran eni: ', String(MIN_WIDTH), 'px</div>',

      '<a href="Landing Page.dc.html" style="display:inline-flex;align-items:center;justify-content:center;',
      'gap:8px;margin-top:18px;padding:12px 22px;border-radius:11px;text-decoration:none;',
      'background:linear-gradient(90deg,#06b6d4,#3b82f6);color:#fff;font-size:13.5px;font-weight:800;',
      'box-shadow:0 10px 26px rgba(59,130,246,.35);">Ana səhifəyə qayıt</a>',

      '</div>'
    ].join('');
    return el;
  }

  function apply() {
    var narrow = isNarrow();
    if (narrow) {
      if (!el || !el.parentNode) document.body.appendChild(build());
      document.documentElement.style.overflow = 'hidden';
    } else if (el && el.parentNode) {
      el.parentNode.removeChild(el);
      document.documentElement.style.overflow = '';
    }
  }

  function start() { apply(); }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
  /* Pəncərə ölçüsü dəyişəndə (masaüstündə kiçildilsə də) yenidən yoxla */
  window.addEventListener('resize', apply);
  window.addEventListener('orientationchange', apply);
})();
