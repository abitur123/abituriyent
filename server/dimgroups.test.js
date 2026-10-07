'use strict';
/* =========================================================================
   DİM qrup variantları — I(RK)/I(Rİ) və III(DT)/III(TC)
   -------------------------------------------------------------------------
   DİM-də I və III qrupun İKİ variantı var:
     I(RK)  riyaziyyat–fizika–kimya      I(Rİ)  riyaziyyat–informatika–fizika
     III(DT) az–tarix–ədəbiyyat          III(TC) az–coğrafiya–tarix

   Panellərdə yalnız RK və DT variantları vardı, yəni informatika və
   coğrafiya istiqamətli abituriyent öz qrupunu ümumiyyətlə seçə bilmirdi —
   I(RK) kimi, heç oxumadığı fizika+kimya üzrə qiymətləndirilirdi.

   Bu test qrupların hər üç paneldə, landing qeydiyyatında və server
   çəki xəritəsində EYNİ olduğunu yoxlayır.
   ========================================================================= */

const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

/* Paneldən EXAM_GROUPS massivini həqiqətən çıxarır (mətn axtarmır) */
function groupsOf(file, name) {
  const src = read(file);
  const a = src.indexOf('  ' + name + ' = [');
  if (a < 0) return null;
  const b = src.indexOf('\n  ];', a);
  if (b < 0) return null;
  const body = src.slice(a + ('  ' + name + ' = ').length, b + 4).trim().replace(/;\s*$/, '');
  try { return new Function('return ' + body + ';')(); } catch (e) { return null; }
}

console.log('\n  DİM qrup variantları\n  ' + '─'.repeat(52));

/* Gözlənilən quruluş — mənbə: dim-scoring.js (kanonik) */
const WANT = {
  'I':        { math: 1.5, phys: 1.5, chem: 1 },
  'I-Ri':     { math: 1.5, inf: 1, phys: 1.5 },
  'II':       { math: 1.5, geo: 1.5, hist: 1 },
  'III':      { az: 1.5, hist: 1.5, lit: 1 },
  'III-Tc':   { az: 1.5, geo: 1, hist: 1.5 },
  'IV':       { bio: 1.5, chem: 1.5, phys: 1 }
};
const IDS = Object.keys(WANT);

const PANELS = ['Student.dc.html', 'Teacher.dc.html', 'Admin.dc.html'];

PANELS.forEach((f) => {
  const short = f.replace('.dc.html', '');
  const gs = groupsOf(f, 'EXAM_GROUPS');
  if (!gs) { ok(short + ': EXAM_GROUPS oxunur', false, 'çıxarıla bilmədi'); return; }
  ok(short + ': EXAM_GROUPS oxunur', true);

  ok(short + ': altı qrup variantı var',
    gs.length === 6, gs.map((g) => g.id));
  ok(short + ': qrup id-ləri gözlənilənlə eynidir',
    JSON.stringify(gs.map((g) => g.id)) === JSON.stringify(IDS), gs.map((g) => g.id));

  IDS.forEach((id) => {
    const g = gs.find((x) => x.id === id);
    if (!g) { ok(short + ': ' + id + ' mövcuddur', false); return; }
    ok(short + ': ' + id + ' çəkiləri DİM-ə uyğundur',
      JSON.stringify(g.mainW) === JSON.stringify(WANT[id]), { alinan: g.mainW, gozlenilen: WANT[id] });
    ok(short + ': ' + id + ' blok fənləri çəkilərlə üst-üstə düşür',
      Array.isArray(g.main) && g.main.length === 3
      && g.main.every((s) => WANT[id][s] !== undefined), g.main);
    /* seçilən fənlər blok fənlərini əhatə etməlidir */
    ok(short + ': ' + id + ' fənn siyahısı blok fənlərini əhatə edir',
      Array.isArray(g.subs) && g.main.every((s) => g.subs.indexOf(s) >= 0), { subs: g.subs, main: g.main });
  });

  /* informatika fənni və ikonu */
  const src = read(f);
  ok(short + ': inf (İnformatika) fənni mövcuddur', src.indexOf("{id:'inf',") >= 0);
  ok(short + ': #i-code ikonu lövhədə var', src.indexOf('id="i-code"') >= 0);
});

/* Landing qeydiyyatı — qrup seçimi.
   QEYD (Premium landing, Okt 2026): yeni landing qeydiyyatda yalnız BAZA
   qrupları (I/II/III/IV) təklif edir; DİM variantı (I-Rİ / III-TC) tələbə
   panelindəki imtahan qurğusunda seçilir (orada EXAM_GROUPS hələ 6-dır,
   yuxarıda yoxlanıldı). Köhnə landing-də tam `GROUPS` massivi var idi; artıq
   yoxdur. Mövcud olduqda köhnə tam yoxlama, olmadıqda baza qrupları yoxlanır. */
{
  const gs = groupsOf('Landing Page.dc.html', 'GROUPS');
  if (gs) {
    ok('Landing: qeydiyyatda altı qrup var', gs.length === 6, gs.map((g) => g.id));
    ok('Landing: qrup id-ləri panellərlə eynidir',
      JSON.stringify(gs.map((g) => g.id)) === JSON.stringify(IDS), gs.map((g) => g.id));
    const ri = gs.find((g) => g.id === 'I-Ri');
    ok('Landing: I(Rİ) fənlərində İnformatika var',
      !!ri && (ri.subs || []).some((s) => /nformatika/.test(s.az || '')), ri && ri.subs);
    const tc = gs.find((g) => g.id === 'III-Tc');
    ok('Landing: III(TC) fənlərində Coğrafiya var',
      !!tc && (tc.subs || []).some((s) => /o.rafiya/.test(s.az || '')), tc && tc.subs);
  } else {
    const src = read('Landing Page.dc.html');
    const m = src.match(/groupOpts:\s*\[([^\]]*)\]/);
    const opts = m ? m[1] : '';
    ok('Landing: qeydiyyatda baza qrupları var (I/II/III/IV)',
      !!m && ['I', 'II', 'III', 'IV'].every((g) => new RegExp("'" + g + "'").test(opts)), opts);
    ok('Landing: qeydiyyat formu real backend-ə bağlıdır (AbtrBackend)',
      src.indexOf('window.AbtrBackend') >= 0 && /B\.register\(/.test(src) && /B\.login\(/.test(src));
    ok('Landing: panelə keçid SERVER roluna görədir (byRole)',
      /byRole\s*=\s*\{/.test(src) && src.indexOf('r.user.role') >= 0);
  }
}

/* Server çəki xəritəsi — bal SERVERDƏ yenidən hesablanır, ona görə orada
   qrup yoxdursa yeni variantın balı SIFIR olur. */
{
  const scoring = require('./scoring.js');
  const src = fs.readFileSync(path.join(__dirname, 'scoring.js'), 'utf8');
  IDS.forEach((id) => {
    ok('server: ' + id + ' çəki xəritəsindədir',
      src.indexOf(id === 'I-Ri' ? '"I-Ri"' : (id === 'III-Tc' ? '"III-Tc"' : (id + ':'))) >= 0);
  });

  /* həqiqi hesablama: yeni qrupda tam bal 400 olmalıdır */
  const full = (gid, subs) => {
    const tc = {};
    subs.forEach((s) => { tc[s] = { c: 22, k: 5, w: 3, y: 0 }; });
    return scoring.verifyRecord({ stage: 'main', group: gid, tc: tc, dim: 0 });
  };
  /* DONDURULMUŞ çəkilərin CƏMİ qrupa görə fərqlidir:
       1.5+1.5+1 = 4.0 → maks 400   (I RK, II, III DT, IV)
       (əvvəl 1.5+1.0+1 = 3.5 → 350 idi; DİM-ə görə I Rİ və III TC də 1.5+1.5+1 = 4.0 → 400)
     Yəni bu iki variantda da tam bal indi 400-dür. Çəkilər CLAUDE.md-də
     dondurulub, ona görə testin gözləntisi onlara uyğunlaşdırılıb —
     düstur və ya çəki dəyişdirilmir. */
  const a = full('I-Ri', ['math', 'inf', 'phys']);
  ok('server: I(Rİ) tam bal 400 verir (DİM: riyaziyyat 1.5, fizika 1.5, informatika 1)', Math.round(a.dim) === 400, a);
  const b = full('III-Tc', ['az', 'geo', 'hist']);
  ok('server: III(TC) tam bal 400 verir (DİM: tədris dili 1.5, tarix 1.5, coğrafiya 1)', Math.round(b.dim) === 400, b);
  /* TAVAN qrupun ÖZ çəkilərindən gəlməlidir: sabit 400 olanda çəkiləri
     3.5 olan qrupda tam bal «350 / 400» kimi görünürdü, yəni tam bal yığan
     tələbə 50 bal itirmiş sayılırdı. */
  const MAXES = { I:400, "I-Ri":400, II:400, III:400, "III-Tc":400, IV:400 };
  const SUBS = { I:["math","phys","chem"], "I-Ri":["math","inf","phys"],
    II:["math","geo","hist"], III:["az","hist","lit"],
    "III-Tc":["az","geo","hist"], IV:["bio","chem","phys"] };
  IDS.forEach((id) => {
    const r = full(id, SUBS[id]);
    ok('server: ' + id + ' tavanı çəkilərdən hesablanır (' + MAXES[id] + ')',
      Math.round(r.dimMax) === MAXES[id], { dimMax: r.dimMax, gozlenilen: MAXES[id] });
    ok('server: ' + id + ' tam cavabda faiz 100% olur',
      Math.round(r.dim / r.dimMax * 100) === 100, { dim: r.dim, dimMax: r.dimMax });
  });

  const c = full('I', ['math', 'phys', 'chem']);
  ok('server: köhnə I qrupu hələ də 400 verir (geriyə uyğunluq)',
    Math.round(c.dim) === 400, c);
}

/* Sabit kodlanmış qrup siyahısı qalmamalıdır — yoxsa yeni variantlar
   süzgəclərdə və liderlik bölgüsündə görünmür. */
['Student.dc.html', 'Teacher.dc.html', 'Admin.dc.html', 'Landing Page.dc.html'].forEach((f) => {
  const src = read(f);
  ok(f.replace('.dc.html', '') + ': sabit qrup siyahısı yoxdur',
    src.indexOf("['I','II','III','IV']") < 0);
});

/* Nəticə sayğaclarının təmizlənməsi (fuzz tapıntısı): bal serverdə
   hesablanırdı, amma total/correct/wrong client-dən gəldiyi kimi bazaya
   düşürdü — total:1e9, correct:-5 kimi sətirlər ortalamaları saxtalaşdırırdı. */
{
  const sc = require("./scoring.js");
  const c = sc.sanitizeCounts({ total: 1e9, correct: -5, wrong: 999999915, secs: 99999999 });
  ok('absurd sayğaclar mənalı aralığa salınır',
    c.total <= 500 && c.correct >= 0 && c.wrong <= c.total && c.secs <= 86400, c);
  ok('düz+səhv ümumi sual sayını keçmir',
    c.correct + c.wrong <= c.total, c);
  const ok2 = sc.sanitizeCounts({ total: 85, correct: 60, wrong: 25, answered: 85, secs: 3600 });
  ok('qanuni qeyd DƏYİŞMİR',
    ok2.total === 85 && ok2.correct === 60 && ok2.wrong === 25 && ok2.answered === 85 && ok2.secs === 3600, ok2);
  const junk = sc.sanitizeCounts({ total: "abc", correct: NaN, wrong: Infinity, secs: "x" });
  ok('yararsız tip sıfıra düşür (NaN qalmır)',
    Object.values(junk).every((v) => typeof v === "number" && isFinite(v)), junk);
  const srv = fs.readFileSync(path.join(__dirname, "server.js"), "utf8");
  ok('submit yolunda təmizləyici işlədilir',
    srv.indexOf("scoring.sanitizeCounts(src)") >= 0);
}
console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
