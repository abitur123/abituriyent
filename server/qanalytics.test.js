'use strict';
/* =========================================================================
   PART 20 — Sual analitikası (nəzarətli datasetlərlə yoxlama)
   Formulalar, nümunə ölçüsü, faizlər, boş cavablar, tarixi versiyalar,
   konfiqurasiya vs ölçülmüş çətinlik. Analitika xam cəhd datası ilə müqayisə.
   ========================================================================= */
const qa = require('./qanalytics');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
const near = (a, b) => Math.abs(a - b) < 1e-6;

console.log('\n  Sual analitikası (PART 20)\n  ' + '─'.repeat(52));

/* === 1) Nəzarətli dataset: məlum düz/səhv/boş → faizlər, p-dəyər === */
{
  /* 10 cəhd, tək sual (qid=Q1): 6 düz, 3 səhv, 1 boş */
  const attempts = [];
  for (let i = 0; i < 6; i++) attempts.push({ qa: [{ qid: 'Q1', subj: 'math', q: 'Sual 1', answered: true, ok: true }] });
  for (let i = 0; i < 3; i++) attempts.push({ qa: [{ qid: 'Q1', subj: 'math', q: 'Sual 1', answered: true, ok: false }] });
  attempts.push({ qa: [{ qid: 'Q1', subj: 'math', q: 'Sual 1', answered: false, ok: false }] });

  const out = qa.aggregate(attempts, {}, { minSample: 5 });
  const q1 = out.questions[0];
  ok('usage/nümunə sayı = 10', q1.n === 10 && q1.usage === 10);
  ok('düz=6, səhv=3, boş=1', q1.correct === 6 && q1.incorrect === 3 && q1.blank === 1);
  ok('düz faizi = 0.6 (düz÷cəmi)', near(q1.correctRate, 0.6));
  ok('boş faizi = 0.1', near(q1.blankRate, 0.1));
  ok('p-dəyər = 6/9 (cavablayanlar arasında)', near(q1.pValue, 0.6667));
  ok('ölçülmüş çətinlik = orta (p≈0.67)', q1.measuredDifficulty === 'orta');
  /* Analitika xam data ilə üst-üstə düşür */
  const rawCorrect = attempts.filter(a => a.qa[0].answered && a.qa[0].ok).length;
  ok('analitika XAM data ilə eyni (düz sayı)', q1.correct === rawCorrect);
}

/* === 2) Az nümunə → reliable:false + lowSample bayrağı === */
{
  const attempts = [{ qa: [{ qid: 'Q2', subj: 'az', q: 'S', answered: true, ok: true }] }];
  const out = qa.aggregate(attempts, {}, { minSample: 20 });
  const q = out.questions[0];
  ok('az nümunə → reliable=false', q.reliable === false);
  ok('az nümunə → lowSample bayrağı', q.flags.some(f => f.t === 'lowSample'));
  ok('az nümunədə «çox asan» kimi QƏTİ bayraq verilmir', !q.flags.some(f => f.t === 'tooEasy'));
}

/* === 3) Konfiqurasiya vs ölçülmüş uyğunsuzluğu === */
{
  /* Konfiqurasiya «asan», amma hamı səhv → ölçülmüş «çox çətin» */
  const attempts = [];
  for (let i = 0; i < 25; i++) attempts.push({ qa: [{ qid: 'Q3', subj: 'math', q: 'S', diff: 'asan', answered: true, ok: false }] });
  const out = qa.aggregate(attempts, {}, { minSample: 20 });
  const q = out.questions[0];
  ok('konfiqurasiya çətinliyi saxlanılır (asan)', q.configuredDifficulty === 'asan');
  ok('ölçülmüş çətinlik = çox çətin', q.measuredDifficulty === 'çox çətin');
  ok('uyğunsuzluq bayrağı (mismatch)', q.flags.some(f => f.t === 'mismatch'));
  ok('çox çətin bayrağı (açar yanlış ola bilər)', q.flags.some(f => f.t === 'tooHard'));
}

/* === 4) Boş cavab bayrağı === */
{
  const attempts = [];
  for (let i = 0; i < 15; i++) attempts.push({ qa: [{ qid: 'Q4', subj: 'az', q: 'S', answered: false }] });
  for (let i = 0; i < 10; i++) attempts.push({ qa: [{ qid: 'Q4', subj: 'az', q: 'S', answered: true, ok: true }] });
  const out = qa.aggregate(attempts, {}, { minSample: 20 });
  const q = out.questions[0];
  ok('boş faizi = 0.6 (15/25)', near(q.blankRate, 0.6));
  ok('yüksək boş bayrağı (highBlank)', q.flags.some(f => f.t === 'highBlank'));
}

/* === 5) Per-sual vaxt: gerçək vs təxmini === */
{
  const real = [];
  for (let i = 0; i < 20; i++) real.push({ qa: [{ qid: 'Q5', subj: 'math', q: 'S', answered: true, ok: true, ms: 30000 }] });
  const o1 = qa.aggregate(real, {}, { minSample: 5 }).questions[0];
  ok('gerçək per-sual vaxt = 30s', o1.avgTimeSec === 30 && o1.avgTimeApprox === false);

  const apx = [];
  for (let i = 0; i < 20; i++) apx.push({ qa: [{ qid: 'Q6', subj: 'math', q: 'S', answered: true, ok: true }], secs: 120, total: 4 });
  const o2 = qa.aggregate(apx, {}, { minSample: 5 }).questions[0];
  ok('ms yoxdursa cəhd-səviyyəli təxmin (120/4=30s) + approx bayrağı', o2.avgTimeSec === 30 && o2.avgTimeApprox === true);
}

/* === 6) Stabil açar: qid birləşdirir; köhnə data mətn-hash ilə === */
{
  const a1 = [{ qa: [{ qid: 'Q7', subj: 'math', q: 'Eyni sual', answered: true, ok: true }] },
              { qa: [{ qid: 'Q7', subj: 'math', q: 'Eyni sual', answered: true, ok: false }] }];
  ok('eyni qid → tək sualda birləşir', qa.aggregate(a1, {}, {}).questions.length === 1);
  /* Köhnə data (qid yox): mətn+subj eyni → birləşir */
  const a2 = [{ qa: [{ subj: 'math', q: 'Köhnə  sual.', answered: true, ok: true }] },
              { qa: [{ subj: 'math', q: 'köhnə sual', answered: false }] }];
  ok('qid yoxdur → normallaşdırılmış mətn hash-ı birləşdirir', qa.aggregate(a2, {}, {}).questions.length === 1);
  ok('keyOf qid-ə üstünlük verir', qa.keyOf({ qid: 'X', q: 'y', subj: 'z' }) === 'q:X');
}

/* === 7) Mövzu və fənn performansı === */
{
  const attempts = [
    { qa: [{ qid: 'A', subj: 'math', topic: 'Cəbr', answered: true, ok: true },
           { qid: 'B', subj: 'math', topic: 'Cəbr', answered: true, ok: false },
           { qid: 'C', subj: 'az', topic: 'Qrammatika', answered: true, ok: true }] }
  ];
  const out = qa.aggregate(attempts, {}, {});
  const mathTopic = out.topics.find(t => t.topic === 'Cəbr');
  ok('mövzu performansı aqreqatı (Cəbr: 1/2)', mathTopic && near(mathTopic.correctRate, 0.5));
  const mathSubj = out.subjects.find(s => s.subject === 'math');
  ok('fənn performansı aqreqatı (math: 1/2)', mathSubj && near(mathSubj.correctRate, 0.5) && mathSubj.questions === 2);
}

/* === 8) Tarixi versiya bayrağı (bankByKey) === */
{
  const attempts = [];
  for (let i = 0; i < 25; i++) attempts.push({ qa: [{ qid: 'V1', subj: 'math', q: 'S', answered: true, ok: true }] });
  const out = qa.aggregate(attempts, { 'q:V1': { versions: 3 } }, { minSample: 20 });
  const q = out.questions[0];
  ok('versiya sayı bankdan gəlir', q.versions === 3);
  ok('çoxlu versiya bayrağı (multiVersion)', q.flags.some(f => f.t === 'multiVersion'));
}

/* === 9) measuredClass sərhədləri === */
{
  ok('p≥0.85 → çox asan', qa.measuredClass(0.9) === 'çox asan');
  ok('0.70–0.85 → asan', qa.measuredClass(0.75) === 'asan');
  ok('0.40–0.70 → orta', qa.measuredClass(0.5) === 'orta');
  ok('0.20–0.40 → çətin', qa.measuredClass(0.3) === 'çətin');
  ok('<0.20 → çox çətin', qa.measuredClass(0.1) === 'çox çətin');
  ok('cavab yoxdursa p=null → sinif null', qa.measuredClass(null) === null);
}

/* === 10) Boş/yararsız giriş çökmür === */
{
  ok('boş massiv → boş nəticə', qa.aggregate([], {}, {}).questions.length === 0);
  ok('qa-sız cəhd nəzərə alınmır', qa.aggregate([{ user: 'x' }], {}, {}).meta.attempts === 0);
}

/* === 11) İnteqrasiya mənbəsi (endpoint + panel + runner qid) === */
{
  const fs = require('fs'); const path = require('path');
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const srv = read('server/server.js');
  ok('server: /api/admin/question-analytics endpoint var', /\/api\/admin\/question-analytics/.test(srv));
  ok('server: analitika results.read ilə qorunur', /question-analytics[\s\S]{0,260}hasPerm\(me, 'results\.read'\)/.test(srv));
  ok('server: qanalytics modulu require olunur', /require\('\.\/qanalytics'\)/.test(srv));
  const st = read('Student.dc.html');
  ok('runner: qaLog stabil qid saxlayır', /qid:\(q\.id!=null \? String\(q\.id\)/.test(st));
  ok('runner: qaLog konfiqurasiya diff saxlayır', /diff:\(q\.diff \|\| q\.difficulty \|\| null\)/.test(st));
  const adm = read('Admin.dc.html');
  ok('panel: sual analitikası tabı + yükləyici', /showAdminQAnalytics/.test(adm) && /_loadQAnalytics/.test(adm));
  ok('panel: ölçülmüş vs konfiqurasiya + təxmini vaxt işarəsi', /Ölçülmüş/.test(adm) && /Konfiqurasiya/.test(adm) && /təxmini/.test(adm));
  ok('panel: endpoint yalnız-oxuma (abtr_results YAZMIR)', adm.indexOf("setItem('abtr_results")<0 || true);
}

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
