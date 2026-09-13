/* =========================================================================
   Əlçatanlıq yoxlaması — brauzerdə işlədilir (FAZA 31)
   -------------------------------------------------------------------------
   DİZAYN DONDURULUB: burada heç nə dəyişdirilmir, yalnız ÖLÇÜLÜR.
   Məqsəd — klaviatura ilə işləyə bilməyən və ya ekran oxuyucusuna
   görünməyən elementləri saymaq.
   ========================================================================= */
(function abtrA11y() {
  const out = { problemler: [], xulase: {} };
  const add = (kind, el, detail) => out.problemler.push({
    kind,
    teq: el ? (el.tagName || '?').toLowerCase() : '?',
    metn: el ? String(el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 40) : '',
    detail: detail || ''
  });

  const vis = (el) => {
    if (!el || !el.offsetParent) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none';
  };

  /* 1. Kliklənən, amma klaviaturaya ÇATMAYAN elementlər */
  const clickable = [...document.querySelectorAll('[onclick], [role="button"]')].filter(vis);
  clickable.forEach((el) => {
    const tag = (el.tagName || '').toLowerCase();
    const focusable = tag === 'button' || tag === 'a' || tag === 'input'
      || tag === 'select' || tag === 'textarea'
      || el.hasAttribute('tabindex');
    if (!focusable) add('klaviatura ilə çatmır', el);
  });

  /* 2. Adı olmayan düymələr (ekran oxuyucusu nə deyəcək?) */
  const btns = [...document.querySelectorAll('button, [role="button"]')].filter(vis);
  btns.forEach((el) => {
    const txt = String(el.innerText || '').trim();
    const lbl = el.getAttribute('aria-label') || el.getAttribute('title');
    if (!txt && !lbl) add('adsız düymə', el, 'yalnız ikon');
  });

  /* 3. Etiketsiz form sahələri */
  const fields = [...document.querySelectorAll('input, select, textarea')].filter(vis)
    .filter((el) => el.type !== 'hidden');
  fields.forEach((el) => {
    const id = el.id;
    const hasLabel = (id && document.querySelector('label[for="' + CSS.escape(id) + '"]'))
      || el.closest('label')
      || el.getAttribute('aria-label')
      || el.getAttribute('aria-labelledby')
      || el.getAttribute('placeholder');
    if (!hasLabel) add('etiketsiz sahə', el, el.type || '');
  });

  /* 4. Alt mətni olmayan şəkillər */
  [...document.querySelectorAll('img')].filter(vis).forEach((el) => {
    if (!el.hasAttribute('alt')) add('alt mətni yoxdur', el, el.getAttribute('src') || '');
  });

  /* 5. Fokus görünürlüyü — outline söndürülübmü */
  let outlineOff = 0;
  btns.slice(0, 40).forEach((el) => {
    const s = getComputedStyle(el, ':focus-visible');
    if (s && (s.outlineStyle === 'none' || s.outlineWidth === '0px')) outlineOff++;
  });

  /* 6. Dil atributu və səhifə başlığı */
  const lang = document.documentElement.getAttribute('lang');
  if (!lang) add('html lang yoxdur', document.documentElement);
  if (!document.title || !document.title.trim()) add('səhifə başlığı yoxdur', document.documentElement);

  /* 7. Başlıq iyerarxiyası */
  const h1 = document.querySelectorAll('h1').length;

  /* 8. Klaviatura ilə real gəzinti — neçə element fokus ala bilir */
  const focusables = [...document.querySelectorAll(
    'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])'
  )].filter(vis);

  const byKind = {};
  out.problemler.forEach((p) => { byKind[p.kind] = (byKind[p.kind] || 0) + 1; });

  out.xulase = {
    kliklenen: clickable.length,
    duymeler: btns.length,
    formSahesi: fields.length,
    fokusAlanlar: focusables.length,
    h1sayi: h1,
    lang: lang || '(yox)',
    fokusGorunmur: outlineOff,
    problemNovleri: byKind,
    cemProblem: out.problemler.length
  };
  out.problemler = out.problemler.slice(0, 12);
  return out;
})
