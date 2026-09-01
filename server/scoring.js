'use strict';
/* =========================================================================
   DİM bal hesablanması — SERVER TƏRƏFİ (AUDIT-004 həlli)
   -------------------------------------------------------------------------
   Formullar dim-scoring.js-dən HƏRFİ köçürülüb. DƏYİŞMƏ.

   I MƏRHƏLƏ — BURAXILIŞ (maks 300)
     Tədris dili (20 qapalı + 10 yazılı):  NB = (100/50) × (2×Dyazılı + Dqapalı)
     Riyaziyyat  (13 qapalı + 5 kod + 7 yazılı): NB = (100/25) × (2×Dyazılı + Dkod + Dqapalı)
     Xarici dil  (22 qapalı + 7 yazılı):   NB = (100/37) × (2×Dyazılı + Dqapalı)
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
const norm = (x) => String(x).trim().toLowerCase().replace(/\s+/g, ' ');

function gradeOne(q, a) {
  if (a === undefined || a === null || a === '') return false;
  const type = q.type || 'closed';
  if (type === 'closed') return Number(a) === Number(q.correct);
  if (type === 'coded') {
    const pa = parseFloat(String(a).replace(',', '.'));
    const pb = parseFloat(String(q.ans).replace(',', '.'));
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
    dimMax = STAGE2.max;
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
  I:   { math: 1.5, phys: 1.5, chem: 1 },
  II:  { math: 1.5, geo: 1.5, hist: 1 },
  III: { az: 1.5, hist: 1.5, lit: 1 },
  IV:  { bio: 1.5, chem: 1.5, phys: 1 }
};

function verifyRecord(rec) {
  const tc = (rec && rec.tc) || {};
  const stage = rec && rec.stage;
  let dim = 0;

  if (stage === 'blok') {
    BLOK_SUBS.forEach((id) => {
      const t = tc[id] || { c: 0, k: 0, w: 0 };
      dim += nbStage1(id, t.c || 0, t.k || 0, t.w || 0);
    });
  } else if (stage === 'main') {
    const w = MAIN_W[rec.group] || null;
    Object.keys(tc).forEach((id) => {
      const t = tc[id] || { c: 0, k: 0, w: 0, y: 0 };
      const wg = (w && w[id]) || 1;
      dim += nbStage2(t.c || 0, t.y || 0, t.k || 0, t.w || 0) * wg;
    });
  } else {
    Object.keys(tc).forEach((id) => {
      const t = tc[id] || { c: 0, k: 0, w: 0, y: 0 };
      dim += nbStage2(t.c || 0, t.y || 0, t.k || 0, t.w || 0);
    });
  }

  dim = round1(dim);
  const dimMax = stage === 'blok' ? 300 : stage === 'main' ? 400 : Math.max(100, Object.keys(tc).length * 100);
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

module.exports = {
  round1, STAGE1, STAGE1_MAX, STAGE2, TOTAL_MAX, GROUPS,
  nbStage1, nbStage2, gradeOne, scoreAttempt, stripAnswers,
  verifyRecord, BLOK_SUBS, MAIN_W
};
