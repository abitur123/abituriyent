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
/* =========================================================================
   PART 8 — DİM qrup idarəetmə üst-qatı (abtr_dimGroupCfg)
   -------------------------------------------------------------------------
   Admin yalnız SIRALAMANI, GÖRÜNMƏNİ və ETİKETİ dəyişə bilər. Çəkilər,
   fənlər və id-lər KİLİDLİDİR. Bu blok həm mənbə mövcudluğunu, həm də
   override məntiqinin struktura TOXUNMADIĞINI yoxlayır.
   ========================================================================= */
console.log('\n  DİM qrup idarəetmə (PART 8)\n  ' + '─'.repeat(52));

/* Mənbə mövcudluğu */
{
  const adm = read('Admin.dc.html');
  ok('Admin: _dimGroups helper var', /_dimGroups\s*=\s*\(/.test(adm));
  ok('Admin: abtr_dimGroupCfg oxunur/yazılır', adm.indexOf('abtr_dimGroupCfg') >= 0);
  ok('Admin: DİM qrupları naviqasiya elementi var', adm.indexOf("id:'dimgroups'") >= 0);
  ok('Admin: idarəetmə ekranı render olunur', /showDimGroups/.test(adm));
  ok('Admin: moveDimGroup/toggleDimGroup/saveDimLabel var',
    /moveDimGroup\s*=/.test(adm) && /toggleDimGroup\s*=/.test(adm) && /saveDimLabel\s*=/.test(adm));
  ok('Admin: çəkilər KİLİDLİ göstərilir (mainW dəyişmir)',
    adm.indexOf('weightRows') >= 0 && /çəki.*toxun|TOXUN|kilidli|KİLİDLİ/i.test(adm));
  const stu = read('Student.dc.html');
  ok('Student: qrup siyahısı _dimGroups()-dan gəlir',
    /examGroupsUI\s*=\s*this\._dimGroups\(\)/.test(stu));
  ok('Student: _dimGroups helper var', /_dimGroups\s*=\s*\(/.test(stu));
}

/* Override məntiqinin saf simulyasiyası — struktura TOXUNMUR */
{
  const BASE = [
    {id:'I', az:'Qrup I (RK)', subs:['az','math','eng','phys','chem'], mainW:{math:1.5,phys:1.5,chem:1}},
    {id:'I-Ri', az:'Qrup I (Rİ)', subs:['az','math','eng','inf','phys'], mainW:{math:1.5,inf:1,phys:1.5}},
    {id:'II', az:'Qrup II', subs:['az','math','eng','geo','hist'], mainW:{math:1.5,geo:1.5,hist:1}},
    {id:'III', az:'Qrup III (DT)', subs:['az','math','eng','lit','hist'], mainW:{az:1.5,hist:1.5,lit:1}},
    {id:'III-Tc', az:'Qrup III (TC)', subs:['az','math','eng','geo','hist'], mainW:{az:1.5,geo:1,hist:1.5}},
    {id:'IV', az:'Qrup IV', subs:['az','math','eng','bio','phys','chem'], mainW:{bio:1.5,chem:1.5,phys:1}}
  ];
  function apply(cfg, onlyEnabled) {
    const byId = {}; BASE.forEach(g => { byId[g.id]=g; });
    const ordered = [];
    (cfg.order||[]).forEach(id => { if (byId[id] && ordered.indexOf(byId[id])<0) ordered.push(byId[id]); });
    BASE.forEach(g => { if (ordered.indexOf(g)<0) ordered.push(g); });
    return ordered.map(g => { const ov=(cfg.groups||{})[g.id]||{};
      return { ...g, _enabled: ov.enabled!==false, _az:(ov.labelAz||'').trim()||g.az }; })
      .filter(g => onlyEnabled ? g._enabled : true);
  }

  /* Boş cfg → kanonik 6 qrup, dəyişməz */
  const d0 = apply({}, true);
  ok('cfg boşdursa altı qrup kanonik sıra ilə qayıdır',
    JSON.stringify(d0.map(g=>g.id)) === JSON.stringify(IDS), d0.map(g=>g.id));

  /* Sıralama override */
  const d1 = apply({ order:['IV','II'] }, true);
  ok('sıralama override tətbiq olunur (IV, II öndə)',
    d1[0].id==='IV' && d1[1].id==='II', d1.map(g=>g.id));
  ok('sıralama heç bir qrupu itirmir (yenə 6)', d1.length === 6, d1.length);

  /* Görünmə override — gizli qrup tələbə siyahısından çıxır, SİLİNMİR */
  const d2 = apply({ groups:{ 'I-Ri':{enabled:false} } }, true);
  ok('gizli qrup tələbə siyahısından çıxır', !d2.some(g=>g.id==='I-Ri'), d2.map(g=>g.id));
  ok('gizli qrup yalnız gizlədilir (admin görünüşündə qalır)',
    apply({ groups:{ 'I-Ri':{enabled:false} } }, false).some(g=>g.id==='I-Ri'));

  /* Etiket override — yalnız göstərilən ad dəyişir */
  const d3 = apply({ groups:{ 'I':{labelAz:'Mühəndislik qrupu'} } }, true);
  ok('etiket override göstərilən adı dəyişir', d3.find(g=>g.id==='I')._az === 'Mühəndislik qrupu');

  /* ƏN VACİB: override çəkiləri və fənləri HEÇ VAXT dəyişmir */
  const after = apply({ order:['IV'], groups:{ 'I':{labelAz:'X', enabled:true}, 'II':{labelAz:'Y'} } }, false);
  after.forEach(g => {
    const orig = BASE.find(b => b.id===g.id);
    ok('override sonrası ' + g.id + ' çəkiləri dəyişməyib',
      JSON.stringify(g.mainW) === JSON.stringify(orig.mainW), { after:g.mainW, orig:orig.mainW });
    ok('override sonrası ' + g.id + ' fənləri dəyişməyib',
      JSON.stringify(g.subs) === JSON.stringify(orig.subs));
  });
}

/* Fənn dəstəyi override (admin re-auth ilə) — ÇƏKİ KİLİDLİ, blok fənləri qorunur */
{
  const adm = read('Admin.dc.html');
  const srv = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  ok('server: /api/admin/reauth endpoint var', srv.indexOf('/api/admin/reauth') >= 0);
  ok('server: reauth admin parolunu verifyPassword ilə yoxlayır',
    /verifyPassword\(password/.test(srv) && srv.indexOf("err: 'bad_password'") >= 0);
  ok('server: reauth admin olmayana 403', /reauth[\s\S]{0,400}role !== 'admin'/.test(srv));
  ok('Admin: saveDimSubs/resetDimSubs var', /saveDimSubs\s*=/.test(adm) && /resetDimSubs\s*=/.test(adm));
  ok('Admin: checkbox auto-save körpüsü (change → __abtrDimSave)',
    adm.indexOf('window.__abtrDimSave') >= 0 && /addEventListener\('change'/.test(adm));
  ok('Admin: checkbox ilkin vəziyyət data-init/data-lock-dan sinxron',
    /data-init/.test(adm) && /data-lock/.test(adm) && /syncBox/.test(adm));
  ok('Admin: redaktə admin re-auth ilə açılır (submitDimReauth)', /submitDimReauth/.test(adm) && adm.indexOf('/api/admin/reauth') >= 0);
  ok('Admin: çəkili blok fənni kilidlidir (silinə bilmir)',
    /g\.main\|\|\[\]\)\.indexOf\(sid\)\s*>=\s*0/.test(adm.replace(/\s+/g,' ')) || /çəkili fən/.test(adm));
  const stu = read('Student.dc.html');
  ok('Student: fənn override tətbiq olunur (çəkili fənlər qorunur)',
    /ov\.subs/.test(stu) && /every\(m\s*=>\s*subsOv\.indexOf\(m\)\s*>=\s*0\)/.test(stu));

  /* Override məntiqi: blok fənlərinin saxlanması ŞƏRTdir, yoxsa kanonik */
  function applySubs(base, ov) {
    const subsOv = Array.isArray(ov.subs) ? ov.subs : null;
    const valid = subsOv && (base.main||[]).every(m => subsOv.indexOf(m) >= 0);
    return valid ? subsOv.slice() : base.subs;
  }
  const I = { id:'I', subs:['az','math','eng','phys','chem'], main:['math','phys','chem'], mainW:{math:1.5,phys:1.5,chem:1} };
  /* eng çıxarılır — blok fənləri qalır → keçərli */
  ok('qeyri-çəkili fən çıxarıla bilir (eng silinir)',
    JSON.stringify(applySubs(I, { subs:['az','math','phys','chem'] })) === JSON.stringify(['az','math','phys','chem']));
  /* çəkili fən (phys) çıxarılıbsa override RƏDD → kanonik qayıdır */
  ok('çəkili blok fənni çıxarılsa override rədd olunur (kanonikə qayıdır)',
    JSON.stringify(applySubs(I, { subs:['az','math','eng','chem'] })) === JSON.stringify(I.subs));
  /* override çəkiləri HEÇ VAXT dəyişmir (obyektə toxunulmur) */
  ok('fən override çəkiləri dəyişmir', JSON.stringify(I.mainW) === JSON.stringify({math:1.5,phys:1.5,chem:1}));
}

/* Yanlış konfiqurasiya aşkarlanması — orfan və uyğunsuz paket */
{
  const knownIds = IDS;
  const pkgs = [
    { id:'p1', name:'Düzgün', group:'I', subjIds:['math','phys','chem'] },
    { id:'p2', name:'Orfan', group:'ZZZ', subjIds:['math'] },
    { id:'p3', name:'Uyğunsuz', group:'I', subjIds:['math','bio'] } /* bio I-də yoxdur */
  ];
  const SUBS = { I:["math","phys","chem","az","eng"] };
  const orphans = pkgs.filter(p => p.group && knownIds.indexOf(p.group) < 0);
  ok('orfan paket aşkarlanır (naməlum qrup id)', orphans.length === 1 && orphans[0].id==='p2');
  const mismatch = pkgs.filter(p => {
    const subs = SUBS[p.group]; if (!subs || !Array.isArray(p.subjIds)) return false;
    return p.subjIds.some(s => subs.indexOf(s) < 0);
  });
  ok('uyğunsuz fənn kombinasiyası aşkarlanır', mismatch.length === 1 && mismatch[0].id==='p3');
}

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
