/* =========================================================================
   abtr-fit-hint.js — «ekran dardır» məsləhəti + «Tam ekran» düyməsi
   -------------------------------------------------------------------------
   Panel dizaynı geniş masaüstü üçündür (258px sidebar + ~1200px konteyner).
   Dar laptoplarda və ya brauzer yaxınlaşdırması böyük olanda analitika
   kartları sıxılır. Veb-səhifə kompüterin EKRAN İCAZƏSİNİ dəyişə bilməz
   (brauzer qadağan edir), ona görə burada:

     • pəncərə tövsiyə olunan endən dardırsa, yuxarıda üzən incə zolaq çıxır;
     • istifadəçiyə pəncərəni genişlətmək / brauzeri uzaqlaşdırmaq (Ctrl −,
       qaytarmaq Ctrl 0) məsləhət görülür;
     • «Tam ekran» düyməsi REAL işləyir (F11 kimi — requestFullscreen) və
       dərhal maksimum yer qazandırır.

   Yalnız masaüstü enlərində (desktop-only həddindən yuxarı) göstərilir;
   bağlananda həmin sessiyada bir daha narahat etmir. Panel koduna
   toxunmur — helmet-dən qoşulur, mobil/desktop-only skripti ilə üst-üstə
   düşmür (o, < MIN_BLOCK eni bağlayır).
   ========================================================================= */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  var REC_WIDTH = 1300;   /* bundan dar → məsləhət göstər (tövsiyə ~1360px) */
  var MIN_BLOCK = 905;    /* <905px artıq panelin öz responsiv mobil örtüyünə düşür (data-m-*) */
  var DISMISS_KEY = 'abtr_fit_hint_off';
  var bar = null;

  function dismissed() {
    try { return sessionStorage.getItem(DISMISS_KEY) === '1'; } catch (e) { return false; }
  }
  function width() {
    return Math.min(window.innerWidth || 0, document.documentElement.clientWidth || 0);
  }
  function narrow() {
    var w = width();
    return w >= MIN_BLOCK && w < REC_WIDTH;
  }

  function isFullscreen() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }
  function goFullscreen() {
    var el = document.documentElement;
    var fn = el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen || el.msRequestFullscreen;
    if (fn) { try { Promise.resolve(fn.call(el)).catch(function () {}); } catch (e) {} }
    /* Tam ekrandan sonra yer artır — zolağı gizlət. */
    setTimeout(update, 400);
  }

  function build() {
    if (bar) return bar;
    bar = document.createElement('div');
    bar.setAttribute('role', 'status');
    bar.style.cssText = [
      'position:fixed', 'top:12px', 'left:50%', 'transform:translateX(-50%)',
      'z-index:2147482000', 'max-width:min(680px,94vw)', 'box-sizing:border-box',
      'display:flex', 'align-items:center', 'gap:12px', 'flex-wrap:wrap',
      'justify-content:center', 'padding:10px 14px', 'border-radius:14px',
      'font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif',
      'background:linear-gradient(135deg,#1e293b,#334155)',
      'border:1px solid rgba(148,163,184,.35)',
      'box-shadow:0 18px 44px -18px rgba(0,0,0,.6)',
      'color:#e2e8f0', 'font-size:13px', 'line-height:1.45'
    ].join(';') + ';';

    var icon = '<span style="flex-shrink:0;display:inline-flex;width:30px;height:30px;border-radius:9px;align-items:center;justify-content:center;background:linear-gradient(135deg,#06b6d4,#3b82f6);">'
      + '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M16 21h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"></path></svg></span>';

    var text = '<span style="flex:1;min-width:200px;">Ən yaxşı görünüş üçün pəncərəni genişləndirin və ya brauzeri uzaqlaşdırın '
      + '(<b>Ctrl&nbsp;−</b>, qaytarmaq <b>Ctrl&nbsp;0</b>). Tövsiyə olunan en: <b>1360px+</b>.</span>';

    var btnFs = '<button type="button" data-fs style="flex-shrink:0;cursor:pointer;border:0;border-radius:10px;padding:8px 14px;'
      + 'font-family:inherit;font-size:12.5px;font-weight:800;color:#fff;'
      + 'background:linear-gradient(90deg,#06b6d4,#3b82f6);box-shadow:0 8px 20px -8px rgba(59,130,246,.6);">Tam ekran</button>';

    var btnX = '<button type="button" data-x aria-label="Bağla" style="flex-shrink:0;cursor:pointer;width:30px;height:30px;'
      + 'display:inline-flex;align-items:center;justify-content:center;border-radius:9px;'
      + 'background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);color:#cbd5e1;font-size:16px;line-height:1;">×</button>';

    bar.innerHTML = icon + text + btnFs + btnX;
    bar.querySelector('[data-fs]').addEventListener('click', goFullscreen);
    bar.querySelector('[data-x]').addEventListener('click', function () {
      try { sessionStorage.setItem(DISMISS_KEY, '1'); } catch (e) {}
      hide();
    });
    return bar;
  }

  function show() {
    build();
    if (!bar.parentNode) document.body.appendChild(bar);
    bar.style.display = 'flex';
  }
  function hide() {
    if (bar) bar.style.display = 'none';
  }
  function update() {
    if (!document.body) return;
    if (narrow() && !dismissed() && !isFullscreen()) show();
    else hide();
  }

  function start() {
    update();
    var t = null;
    window.addEventListener('resize', function () {
      clearTimeout(t); t = setTimeout(update, 180);
    });
    document.addEventListener('fullscreenchange', update);
    document.addEventListener('webkitfullscreenchange', update);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else { start(); }
})();
