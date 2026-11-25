'use strict';
/* =========================================================================
   DİM bal hesablanması — SERVER TƏRƏFİ (AUDIT-004 həlli)
   -------------------------------------------------------------------------
   Formullar dim-scoring.js-dən HƏRFİ köçürülüb. DƏYİŞMƏ.

   I MƏRHƏLƏ — BURAXILIŞ (maks 300)
     Tədris dili (20 qapalı + 10 yazılı):  NB = (100/40) × (2×Dyazılı + Dqapalı)
     Riyaziyyat  (13 qapalı + 5 kod + 7 yazılı): NB = (100/32) × (2×Dyazılı + Dkod + Dqapalı)
     Xarici dil  (23 qapalı + 7 yazılı):   NB = (100/37) × (2×Dyazılı + Dqapalı)
   II MƏRHƏLƏ — BLOK (maks 400): hər fən 22 qapalı + 5 kod + 3 yazılı
     NBq = (100/33) × (Dq − Yq/4); mənfidirsə 0
     NBa = (100/33) × (Dkod + 2×Dyazılı)
   ÜMUMİ = I + II, maks 700. Yuvarlaqlaşdırma 0.1.
   ========================================================================= */

/* Formullar layihənin kökündəki dim-scoring.js-dən gəlir — TƏK MƏNBƏ.
   Server və brauzer eyni faylı oxuyur, divergensiya riski yoxdur. */
const DIM = require('../dim-scoring.js');
const { round1, STAGE1, STAGE1_MAX, STAGE2, TOTAL_MAX, GROUPS, nbStage1, nbStage2 } = DIM;

/* ---- cavab yoxlanışı (gradeQ ilə eyni məntiq) ---- */
/* toLowerCase() Azərbaycan dilinin böyük «İ» hərfini «i» yox, «i̇» (i + U+0307
   birləşdirici nöqtə) edir — böyük hərflə «İ» yazan tələbənin düz cavabı səhv
   sayılırdı. Birləşdirici nöqtə silinir. Panelin _gradeText-i EYNİ qaydanı işlədir. */
const norm = (x) => String(x).trim().toLowerCase().replace(/\u0307/g, '').replace(/\s+/g, ' ');

function gradeOne(q, a) {
  if (a === undefined || a === null || a === '') return false;
  const type = q.type || 'closed';
  /* AÇARI OLMAYAN SUAL. `Number(null) === 0` olduğuna görə açarsız qapalı
     sualda A (0) cavabı DÜZGÜN sayılırdı. İdxal olunan bankda 450 sual
     açarsız olduğu üçün bu, birbaşa saxta bala çevrilirdi: A seçən tələbə
     bal alırdı. Açar rəqəm deyilsə, sual qiymətləndirilə bilməz. */
  if (type === 'closed') {
    if (q.correct === null || q.correct === undefined || q.correct === '') return false;
    const k = Number(q.correct);
    if (isNaN(k)) return false;
    return Number(a) === k;
  }
  /* Açıq/kodlu sualda da açar (ans) boşdursa qiymətləndirmə yoxdur. */
  if (q.ans === null || q.ans === undefined || q.ans === '') return false;
  if (type === 'coded') {
    /* Simvol klaviaturası riyazi minus (− U+2212) və ya tire (– U+2013)
       daxil edə bilər — parseFloat-dan əvvəl adi «-»-ə normallaşdırırıq ki,
       «−2,5» və «-2,5» eyni qiymətləndirilsin. */
    const _cn = (x) => String(x).replace(/[−–]/g, '-').replace(',', '.');
    const pa = parseFloat(_cn(a));
    const pb = parseFloat(_cn(q.ans));
    if (!isNaN(pa) && !isNaN(pb)) return pa === pb;
    return norm(a) === norm(q.ans);
  }
  return norm(a) === norm(q.ans);
}

/* =========================================================================
   scoreAttempt — imtahan cavablarını serverdə qiymətləndirir
     questions: [{ id, subj, type:'closed'|'coded'|'written', correct, ans }]
     answers:   { <questionId>: <cavab> }
     stage:     'stage1' | 'stage2'
     groupId:   stage2 üçün GROUPS.id
   ========================================================================= */
function scoreAttempt({ questions, answers, stage, groupId }) {
  const qs = Array.isArray(questions) ? questions : [];
  const ans = answers || {};

  /* fən üzrə sayğaclar */
  const bySubj = {};
  const detail = [];

  qs.forEach((q, i) => {
    const key = q.id != null ? String(q.id) : String(i);
    const given = ans[key];
    const type = q.type || 'closed';
    const ok = gradeOne(q, given);
    const answered = !(given === undefined || given === null || given === '');
    const s = q.subj || 'unknown';

    if (!bySubj[s]) bySubj[s] = { c: 0, w: 0, t: 0, dq: 0, yq: 0, dkod: 0, dw: 0, answered: 0 };
    const b = bySubj[s];
    b.t++;
    if (answered) b.answered++;
    if (ok) b.c++; else if (answered) b.w++;

    if (type === 'closed') { if (ok) b.dq++; else if (answered) b.yq++; }
    else if (type === 'coded') { if (ok) b.dkod++; }
    else { if (ok) b.dw++; }

    detail.push({ id: key, subj: s, type, correct: ok, answered, topic: q.topic || '' });
  });

  let dim = 0;
  let dimMax = 0;
  const subjects = {};

  if (stage === 'stage1' || stage === 'single' || stage === 'burax') {
    dimMax = STAGE1_MAX;
    Object.keys(bySubj).forEach((s) => {
      const b = bySubj[s];
      const nb = nbStage1(s, b.dq, b.dkod, b.dw);
      subjects[s] = { c: b.c, w: b.w, t: b.t, nb };
      dim += nb;
    });
    dim = round1(Math.min(STAGE1_MAX, dim));
  } else {
    dimMax = mainMax(groupId);
    const grp = GROUPS.find((g) => g.id === groupId) || null;
    Object.keys(bySubj).forEach((s) => {
      const b = bySubj[s];
      const nb = nbStage2(b.dq, b.yq, b.dkod, b.dw);
      const wConf = grp ? (grp.subjects.find((x) => x.id === s) || null) : null;
      const weight = wConf ? wConf.w : 1;
      subjects[s] = { c: b.c, w: b.w, t: b.t, nb, weight };
      dim += nb * weight;
    });
    dim = round1(Math.min(STAGE2.max, dim));
  }

  const total = qs.length;
  const correct = detail.filter((d) => d.correct).length;
  const answered = detail.filter((d) => d.answered).length;

  return {
    dim, dimMax, subjects,
    total, correct, wrong: answered - correct, answered,
    detail
  };
}

/* =========================================================================
   verifyRecord — panelin göndərdiyi nəticə yazısında DİM balını SERVERDƏ
   yenidən hesablayır. Client `dim` dəyərini saxtalaşdırsa, server düzəldir.

   Panelin konvensiyası (Student.dc.html ilə EYNİ olmalıdır):
     stage 'blok' → I mərhələ «Buraxılış» (300), fənlər az/math/eng
     stage 'main' → II mərhələ «Blok imtahanı» (400), qrup çəkiləri ilə
     tc[subj] = { c: qapalı düz, k: kod düz, w: yazılı düz, y: qapalı səhv }
   ========================================================================= */
const BLOK_SUBS = ['az', 'math', 'eng'];

/* Panelin EXAM_GROUPS.mainW dəyərləri — hərfi eyni */
const MAIN_W = {
  /* DİM-də I və III qrupun İKİ variantı var. Əvvəl panellərdə yalnız RK və
     DT variantları vardı, yəni informatika (I Rİ) və coğrafiya (III TC)
     istiqamətli abituriyent öz qrupunu seçə bilmirdi. Köhnə id-lər
     ('I', 'III') geriyə uyğunluq üçün RK/DT olaraq QALIR. */
  I:        { math: 1.5, phys: 1.5, chem: 1 },   /* I qrup (RK) */
  "I-Ri":   { math: 1.5, inf: 1, phys: 1.5 },    /* I qrup (Rİ) — DİM: fizika 1.5 */
  II:       { math: 1.5, geo: 1.5, hist: 1 },
  III:      { az: 1.5, hist: 1.5, lit: 1 },      /* III qrup (DT) */
  "III-Tc": { az: 1.5, geo: 1, hist: 1.5 },      /* III qrup (TC) — DİM: tarix 1.5 */
  IV:       { bio: 1.5, chem: 1.5, phys: 1 }
};

/* tc sayğacları CLIENT-DƏN gəlir. Əvvəl onlara hədd qoyulmurdu: tələbə
   tc:{math:{c:9999,k:9999,w:9999}} göndərib dim=257550 ala bilirdi (dimMax=400).
   Bu, liderlik cədvəlini, hədəf kartını və bütün reytinqi saxtalaşdırırdı.
   DİM formulları DƏYİŞMİR — sadəcə onların giriş sahəsi (sual sayları)
   dondurulmuş struktura görə tətbiq olunur. */
/* Qrupun tavanı = çəkilərin cəmi × 100 (hər fənnin maksimal NB-si 100).
   Qrup tanınmırsa köhnə davranış — STAGE2.max. */
function mainMax(groupId) {
  const w = MAIN_W[groupId];
  if (!w) return STAGE2.max;
  const sum = Object.keys(w).reduce((a, k) => a + w[k], 0);
  return round1(sum * 100);
}

function clampTc(stage, id, t) {
  const n = (v) => { const x = Math.floor(Number(v)); return isFinite(x) && x > 0 ? x : 0; };
  const lim = (stage === 'blok')
    ? (STAGE1[id] || { closed: 0, coded: 0, written: 0 })
    : { closed: STAGE2.closed, coded: STAGE2.coded, written: STAGE2.written };
  let c = Math.min(n(t && t.c), lim.closed);
  const k = Math.min(n(t && t.k), lim.coded);
  const w = Math.min(n(t && t.w), lim.written);
  let y = Math.min(n(t && t.y), lim.closed);
  /* düz + səhv qapalı sual sayı qapalı sual limitini keçə bilməz */
  if (c + y > lim.closed) y = Math.max(0, lim.closed - c);
  return { c: c, k: k, w: w, y: y };
}

/* Ən çox mümkün sual sayı: Buraxılış 3 fənn × 40, Blok 3 × 30 — geniş
   götürülüb ki, paket quruluşu dəyişsə də mane olmasın. */
const MAX_Q = 500;
const MAX_SECS = 24 * 60 * 60;

/* Sayğacları mənalı aralığa salır. Bal hesablanmasına TOXUNMUR —
   yalnız qeydin statistik sahələrini təmizləyir. */
/* Mətn sahələrini forma və uzunluq üzrə təmizləyir.
   Əvvəl yalnız rəqəmlər yoxlanılırdı; topicMiss/subjects/qa client-dən
   gəldiyi kimi bazaya düşür və oradan AI prompt-una keçirdi. */
function clipStr(v, n) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n);
}

function sanitizeRecord(rec) {
  const out = {};
  /* səhv mövzuları: ən çox 60 yazı, hər sahə hədlənir */
  if (Array.isArray(rec && rec.topicMiss)) {
    out.topicMiss = rec.topicMiss.slice(0, 60).map((m) => ({
      topic: clipStr(m && m.topic, 60),
      subj: clipStr(m && m.subj, 24)
    })).filter((m) => m.topic);
  }
  /* fənn dilimləri: açar adı da client-dəndir */
  if (rec && rec.subjects && typeof rec.subjects === 'object' && !Array.isArray(rec.subjects)) {
    const sj = {};
    Object.keys(rec.subjects).slice(0, 12).forEach((k) => {
      const key = clipStr(k, 24);
      if (!key) return;
      const v = rec.subjects[k] || {};
      const n = (x) => { const y = Math.floor(Number(x)); return isFinite(y) && y > 0 ? Math.min(y, 500) : 0; };
      sj[key] = { c: n(v.c), w: n(v.w), t: n(v.t) };
    });
    out.subjects = sj;
  }
  /* cavab jurnalı: mətnlər hədlənir, SVG isə tamamilə ATILIR —
     müəllim onu öz brauzerində açır, yəni bu, hücum vektoru idi. */
  if (Array.isArray(rec && rec.qa)) {
    out.qa = rec.qa.slice(0, 300).map((q) => ({
      n: Math.max(0, Math.floor(Number(q && q.n)) || 0),
      subj: clipStr(q && q.subj, 24),
      topic: clipStr(q && q.topic, 60),
      q: clipStr(q && q.q, 400),
      your: clipStr(q && q.your, 200),
      right: clipStr(q && q.right, 200),
      ok: !!(q && q.ok),
      answered: !!(q && q.answered)
    }));
  }
  return out;
}

function sanitizeCounts(rec) {
  const n = (v, max) => {
    const x = Math.floor(Number(v));
    if (!isFinite(x) || x <= 0) return 0;
    return Math.min(x, max);
  };
  const total = n(rec.total, MAX_Q);
  let correct = Math.min(n(rec.correct, MAX_Q), total);
  let wrong = Math.min(n(rec.wrong, MAX_Q), total);
  if (correct + wrong > total) wrong = Math.max(0, total - correct);
  let answered = rec.answered == null ? (correct + wrong) : n(rec.answered, MAX_Q);
  answered = Math.min(Math.max(answered, correct + wrong), total);
  return {
    total: total, correct: correct, wrong: wrong, answered: answered,
    secs: n(rec.secs, MAX_SECS)
  };
}

/* Panellərin göndərdiyi YEGANƏ mərhələ dəyərləri. Canlı bazada da
   yalnız 'blok' və 'main' var (27 qeyd yoxlanıldı). Tanınmayan dəyər
   `verifyRecord`-un ehtiyat qolunu açırdı — ora isə daha yüksək tavan
   verirdi. */
const STAGES = ['blok', 'main', 'single'];
function isStage(v) { return STAGES.indexOf(v) !== -1; }

/* Nəticə qeydində CLIENT-dən qəbul edilən sahələr.
   Əvvəl `Object.assign({}, src, …)` ilə qeyd OLDUĞU KİMİ götürülürdü:
   istənilən uydurma sahə (ölçülüb — 5000 simvolluq sətir) bazaya düşür,
   oradan müəllim panelinə və AI prompt-una gedirdi.
   Siyahı canlı bazadakı 27 qeydin sahələrindən çıxarılıb, yəni mövcud
   heç bir məlumat itmir. `user`, `sid`, `role`, `name`, `dim`, `dimMax`,
   `scoredBy` client-dən DEYİL, sessiyadan/serverdən qoyulur. */
const RECORD_FIELDS = [
  'stage', 'group', 'tc', 'attempt', 'hours', 'pkg', 'pkgId', 'pkgNo',
  'total', 'correct', 'wrong', 'answered', 'secs', 'date',
  'qa', 'subjects', 'topicMiss'
];

function pickRecord(src) {
  const out = {};
  if (!src || typeof src !== 'object') return out;
  RECORD_FIELDS.forEach((k) => { if (src[k] !== undefined) out[k] = src[k]; });
  return out;
}

function verifyRecord(rec) {
  const tc = (rec && rec.tc) || {};
  const stage = rec && rec.stage;
  let dim = 0;

  if (stage === 'blok') {
    BLOK_SUBS.forEach((id) => {
      const t = clampTc('blok', id, tc[id]);
      dim += nbStage1(id, t.c, t.k, t.w);
    });
  } else if (stage === 'main') {
    const w = MAIN_W[rec.group] || null;
    /* Qrup bəllidirsə YALNIZ onun fənləri sayılır — əks halda uydurma
       fən adları əlavə edib balı istənilən qədər böyütmək olurdu. */
    const ids = w ? Object.keys(w) : Object.keys(tc).slice(0, 3);
    ids.forEach((id) => {
      const t = clampTc('main', id, tc[id]);
      const wg = (w && w[id]) || 1;
      dim += nbStage2(t.c, t.y, t.k, t.w) * wg;
    });
  } else {
    /* 'single' = TƏK FƏNLİ imtahan (müəllim paketi). Panel `tc`-ni sualların
       `subj` sahəsindən qurur, ona görə burada həmişə BİR açar olur.
       Əvvəl 3 açara icazə verilirdi və tavan 300 olurdu — yəni tələbə
       uydurma üç fən göndərib 300 bal ala bilirdi. Halbuki qüsursuz
       Buraxılış işi 300 verir (əvvəl düstur səhvi ilə 277.3 idi), yəni bu, liderlik cədvəlində
       heç bir dürüst tələbənin çata bilmədiyi bal idi. */
    Object.keys(tc).slice(0, 1).forEach((id) => {
      const t = clampTc('single', id, tc[id]);
      dim += nbStage2(t.c, t.y, t.k, t.w);
    });
  }

  const dimMax = stage === 'blok' ? STAGE1_MAX
    : stage === 'main' ? mainMax(rec.group)
    : 100;                              /* 'single' = bir fən = 100 */
  /* Son qoruma: bal heç bir halda mərhələ maksimumunu keçə bilməz. */
  dim = round1(Math.max(0, Math.min(dim, dimMax)));
  const claimed = Number(rec && rec.dim);
  return { dim, dimMax, tampered: !(Math.abs(claimed - dim) < 0.05), claimed };
}

/* Sualları client-ə göndərməzdən əvvəl düzgün cavabları silir (AUDIT-004) */
function stripAnswers(questions) {
  return (questions || []).map((q) => {
    const c = Object.assign({}, q);
    delete c.correct;
    delete c.ans;
    delete c.explain;
    return c;
  });
}

/* DİM hesablama formullarının versiyası — formul dəyişəndə (CLAUDE.md-də
   dondurulub) bump olunur. Regrade audit-i bu versiyanı qeyd edir ki, hər
   yenidən-hesablamanın hansı formul nəsli ilə aparıldığı izlənsin.
   2026.09 = DİM rəsmi düzəlişi (5/2, 25/8, 100/37). */
const SCORING_VERSION = 'dim-2026.09';

module.exports = {
  round1, STAGE1, STAGE1_MAX, STAGE2, TOTAL_MAX, GROUPS, mainMax, sanitizeCounts, sanitizeRecord,
  nbStage1, nbStage2, gradeOne, scoreAttempt, stripAnswers,
  verifyRecord, BLOK_SUBS, MAIN_W, STAGES, isStage, RECORD_FIELDS, pickRecord, SCORING_VERSION
};
