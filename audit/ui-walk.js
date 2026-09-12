/* =========================================================================
   Brauzer gəzintisi — səhifəyə yeridilir, HƏR ekranı/düyməni gəzir
   -------------------------------------------------------------------------
   Nəyi tutur:
     • JS istisnaları və tutulmamış promise rədləri
     • DC render xətaları («...renderVals(): ...»)
     • ekranda görünən NaN / undefined / Invalid Date
     • uydurma (mövcud olmayan) şəxs adları

   Naviqasiya (çıxış, xarici link, panel dəyişimi) QƏSDƏN atlanır — əks
   halda gəzinti öz-özünü səhifədən çıxarır və nəticə itir. Nəticə həm də
   sessionStorage-də saxlanılır ki, gözlənilməz keçiddə itməsin.
   ========================================================================= */
(async function abtrUiWalk(opts) {
  opts = opts || {};
  const MAX = opts.max || 60;
  const WAIT = opts.wait || 380;
  const KEY = '__abtr_walk';

  const errs = [];
  const problems = [];
  const seen = new Set();

  if (!window.__abtrWalkHooked) {
    window.__abtrWalkHooked = true;
    window.addEventListener('error', (e) => errs.push('error: ' + e.message));
    window.addEventListener('unhandledrejection', (e) =>
      errs.push('promise: ' + ((e.reason && e.reason.message) || e.reason)));
  }

  /* Mövcud olmayan şəxslər və sabit demo mövzuları */
  const GHOSTS = ['Tural Süleymanov', 'Elvin Həsənov', 'Kamran Rzayev', 'Rəşad İbrahimov',
    'Günel Həsənova', 'Zaur bəy', 'Sevda xanım', 'Elşən bəy', 'Nərmin xanım',
    'Kamal bəy', 'Aygün xanım', 'Ramin bəy'];

  /* Bunlara BASILMIR: səhifədən çıxarır və ya panel dəyişir */
  const SKIP = /çıxış|cixis|logout|exit|geri qayıt|ana səhifəyə|admin panel|müəllim panelinə|abituriyent\.az|^$/i;

  const scan = (where) => {
    const t = document.body.innerText || '';
    if (/renderVals\(\):/.test(t)) {
      problems.push({ where, kind: 'RENDER XƏTASI', detail: t.slice(0, 160).replace(/\n+/g, ' | ') });
    }
    ['NaN', 'Invalid Date'].forEach((bad) => {
      const i = t.indexOf(bad);
      if (i >= 0) problems.push({ where, kind: bad,
        detail: t.slice(Math.max(0, i - 70), i + 40).replace(/\n+/g, ' | ') });
    });
    /* «undefined» yalnız söz kimi görünsə (mətn içində təsadüfən yox) */
    const u = t.match(/(^|[\s:>])undefined([\s<]|$)/);
    if (u) {
      const i = t.indexOf(u[0]);
      problems.push({ where, kind: 'undefined',
        detail: t.slice(Math.max(0, i - 70), i + 40).replace(/\n+/g, ' | ') });
    }
    GHOSTS.forEach((g) => { if (t.indexOf(g) >= 0) problems.push({ where, kind: 'UYDURMA AD', detail: g }); });
  };

  const clickables = () => {
    const out = [];
    document.querySelectorAll('button, [role="button"], [onclick]').forEach((el) => {
      const txt = (el.innerText || '').trim();
      if (!txt || txt.length > 40 || seen.has(txt)) return;
      if (SKIP.test(txt)) return;
      if (el.closest('a[href]:not([href^="#"])')) return;   /* xarici keçid */
      out.push({ el, txt });
    });
    return out;
  };

  const save = (r) => { try { sessionStorage.setItem(KEY, JSON.stringify(r)); } catch (e) {} };

  scan('başlanğıc');
  let clicked = 0;
  const href0 = location.href;
  for (let round = 0; round < 4 && clicked < MAX; round++) {
    const list = clickables();
    if (!list.length) break;
    for (const { el, txt } of list) {
      if (clicked >= MAX) break;
      seen.add(txt);
      if (!document.body.contains(el)) continue;
      try { el.click(); } catch (e) { errs.push('click «' + txt + '»: ' + e.message); }
      clicked++;
      await new Promise((r) => setTimeout(r, WAIT));
      if (location.href !== href0) {           /* naviqasiya baş verdi — dayan */
        errs.push('naviqasiya: «' + txt + '» səhifəni dəyişdi');
        const out = { gezilen: clicked, jsXetalari: errs, problemler: problems, dayandi: true };
        save(out); return out;
      }
      scan(txt);
      save({ gezilen: clicked, jsXetalari: errs, problemler: problems });
    }
  }

  /* təkrarları yığ */
  const ks = new Set(); const uniq = [];
  problems.forEach((p) => {
    const k = p.where + '|' + p.kind + '|' + p.detail;
    if (!ks.has(k)) { ks.add(k); uniq.push(p); }
  });

  const out = { gezilen: clicked, jsXetalari: errs, problemSayi: uniq.length, problemler: uniq.slice(0, 20) };
  save(out);
  return out;
})
