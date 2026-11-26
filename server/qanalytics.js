'use strict';
/* =========================================================================
   PART 20 — Sual analitikası və keyfiyyət qiymətləndirməsi
   -------------------------------------------------------------------------
   Mövcud cəhd datası (`abtr_results` → hər yazının `qa` massivi) üzərindən
   HESABLAYIR — tarixi cəhd datasını DƏYİŞMİR (yalnız-oxuma aqreqasiya).

   Hər `qa` yazısı: { n, subj, topic, q, your, right, ok, answered, qid?, diff?, ms? }
     • qid — stabil sual açarı (PART 20-dən sonra runner yazır). Köhnə data üçün
       subj+mətn hash-ı fallback olur.
     • diff — KONFIQURASIYA çətinliyi (sual bankından; adminin təyin etdiyi).
     • ms  — per-sual sərf olunan vaxt (runner yazır; köhnə datada yoxdur → null).

   KONFİQURASİYA çətinliyi (admin təyin edir) ilə ÖLÇÜLMÜŞ çətinliyi (empirik
   p-dəyəri) AYIRIRIQ. Statistik etibarsız metrikalar (az nümunə) QƏTİ kimi
   təqdim olunmur — `reliable:false` + `lowSample` bayrağı ilə işarələnir.
   ========================================================================= */

/* Minimum etibarlı nümunə ölçüsü. Bundan az cəhd olan sualın metrikaları
   «təxmini» sayılır (lowSample xəbərdarlığı). */
const MIN_SAMPLE = 20;

function low(v) { return String(v == null ? '' : v).trim().toLowerCase(); }

/* Mətni normallaşdırıb stabil açar (köhnə, qid-siz data üçün). */
function normText(s) {
  return low(s).replace(/\s+/g, ' ').replace(/[«»"'`.,;:!?()\[\]{}]/g, '').trim();
}
function hashKey(subj, qtext) {
  const raw = low(subj) + '|' + normText(qtext);
  let h = 5381;
  for (let i = 0; i < raw.length; i++) h = ((h * 33) ^ raw.charCodeAt(i)) >>> 0;
  return 'qh_' + h.toString(36);
}
/* qa yazısı üçün stabil açar: əvvəl qid, sonra mətn hash-ı. */
function keyOf(qa) {
  if (qa && qa.qid) return 'q:' + String(qa.qid);
  return hashKey(qa && qa.subj, qa && qa.q);
}

/* Empirik p-dəyərinə görə ÖLÇÜLMÜŞ çətinlik sinfi (p = cavablayanlar
   arasında düz nisbəti; yüksək p = asan). */
function measuredClass(p) {
  if (p == null) return null;
  if (p >= 0.85) return 'çox asan';
  if (p >= 0.70) return 'asan';
  if (p >= 0.40) return 'orta';
  if (p >= 0.20) return 'çətin';
  return 'çox çətin';
}

/* Konfiqurasiya çətinliyini (müxtəlif formatlar) normallaşdırır. */
function normConfigured(diff) {
  if (diff == null || diff === '') return null;
  const d = low(diff);
  if (/(asan|easy|1)/.test(d) && !/çox|very/.test(d)) return 'asan';
  if (/(çox asan|very easy)/.test(d)) return 'çox asan';
  if (/(orta|medium|normal|2)/.test(d)) return 'orta';
  if (/(çox çətin|very hard)/.test(d)) return 'çox çətin';
  if (/(çətin|hard|3)/.test(d)) return 'çətin';
  return String(diff);
}

/* Konfiqurasiya və ölçülmüş çətinlik uyğunsuzluğu (kobud müqayisə). */
const _rank = { 'çox asan':0, 'asan':1, 'orta':2, 'çətin':3, 'çox çətin':4 };
function configMismatch(configured, measured) {
  const a = _rank[configured], b = _rank[measured];
  if (a == null || b == null) return false;
  return Math.abs(a - b) >= 2; /* 2 pillədən çox fərq = diqqət */
}

/* =========================================================================
   Əsas aqreqasiya — SAF funksiya (test nəzarətli data ilə yoxlayır).
   attempts: [{ qa:[...], secs?, total? }, ...]
   bankByKey: { key → { diff?, topic?, subject?, versions? } } (opsional)
   ========================================================================= */
function aggregate(attempts, bankByKey, opts) {
  opts = opts || {};
  const minSample = opts.minSample || MIN_SAMPLE;
  bankByKey = bankByKey || {};
  const B = new Map();        /* key → bucket */
  let totalAnswers = 0, attemptsN = 0;

  (Array.isArray(attempts) ? attempts : []).forEach((rec) => {
    const qa = rec && Array.isArray(rec.qa) ? rec.qa : null;
    if (!qa || !qa.length) return;
    attemptsN++;
    /* Per-sual vaxt yoxdursa, cəhd səviyyəli təxmin: ümumi vaxt ÷ sual sayı. */
    const apxMs = (typeof rec.secs === 'number' && rec.total > 0)
      ? (rec.secs * 1000) / rec.total : null;
    qa.forEach((e) => {
      if (!e) return;
      const key = keyOf(e);
      let b = B.get(key);
      if (!b) {
        b = { key, qid: (e.qid != null ? String(e.qid) : null),
          subj: e.subj || 'other', topic: (e.topic || '').trim() || '(mövzusuz)',
          q: String(e.q || '').trim(), configured: normConfigured(e.diff),
          n: 0, correct: 0, incorrect: 0, blank: 0, timeSum: 0, timeN: 0, apxSum: 0, apxN: 0 };
        B.set(key, b);
      }
      b.n++;
      totalAnswers++;
      const answered = !!e.answered;
      if (!answered) b.blank++;
      else if (e.ok) b.correct++;
      else b.incorrect++;
      if (typeof e.ms === 'number' && e.ms > 0) { b.timeSum += e.ms; b.timeN++; }
      else if (apxMs != null) { b.apxSum += apxMs; b.apxN++; }
    });
  });

  /* Sual səviyyəli yekun metrikalar */
  const questions = [];
  B.forEach((b) => {
    const bank = bankByKey[b.key] || bankByKey['q:' + b.qid] || {};
    const configured = b.configured || normConfigured(bank.diff);
    const topic = b.topic !== '(mövzusuz)' ? b.topic : ((bank.topic || '').trim() || '(mövzusuz)');
    const subj = bank.subject || b.subj;
    const answeredN = b.correct + b.incorrect;
    const correctRate = b.n ? b.correct / b.n : 0;
    const incorrectRate = b.n ? b.incorrect / b.n : 0;
    const blankRate = b.n ? b.blank / b.n : 0;
    const pValue = answeredN ? b.correct / answeredN : null;          /* empirik çətinlik */
    const measured = measuredClass(pValue);
    const realTime = b.timeN > 0;
    const avgTimeSec = realTime ? (b.timeSum / b.timeN) / 1000
      : (b.apxN > 0 ? (b.apxSum / b.apxN) / 1000 : null);
    const reliable = b.n >= minSample;
    const versions = (bank.versions != null) ? bank.versions : null;

    const flags = [];
    if (!reliable) flags.push({ t: 'lowSample', msg: 'Az nümunə (' + b.n + '<' + minSample + ') — metrikalar təxminidir' });
    if (reliable && pValue != null && pValue >= 0.95) flags.push({ t: 'tooEasy', msg: 'Çox asan (düz ' + Math.round(pValue * 100) + '%) — ayırıcılığı aşağı ola bilər' });
    if (reliable && pValue != null && pValue <= 0.10) flags.push({ t: 'tooHard', msg: 'Çox çətin (düz ' + Math.round(pValue * 100) + '%) — açar yanlış ola bilər' });
    if (reliable && blankRate >= 0.5) flags.push({ t: 'highBlank', msg: 'Yarıdan çoxu boş buraxıb (' + Math.round(blankRate * 100) + '%)' });
    if (reliable && configMismatch(configured, measured)) flags.push({ t: 'mismatch', msg: 'Konfiqurasiya «' + configured + '» ≠ ölçülmüş «' + measured + '»' });
    if (versions != null && versions > 1) flags.push({ t: 'multiVersion', msg: versions + ' versiya — analitika versiyaları qarışdıra bilər' });

    questions.push({
      key: b.key, qid: b.qid, subject: subj, topic, q: b.q,
      n: b.n, usage: b.n, answered: answeredN, blank: b.blank,
      correct: b.correct, incorrect: b.incorrect,
      correctRate: r4(correctRate), incorrectRate: r4(incorrectRate), blankRate: r4(blankRate),
      pValue: pValue == null ? null : r4(pValue),
      measuredDifficulty: measured, configuredDifficulty: configured || null,
      avgTimeSec: avgTimeSec == null ? null : Math.round(avgTimeSec * 10) / 10,
      avgTimeApprox: !realTime,          /* true = cəhd-səviyyəli təxmin, gerçək per-sual deyil */
      versions, reliable, flags
    });
  });

  questions.sort((a, b) => b.n - a.n);

  /* Mövzu və fənn performansı (yalnız etibarlı məcmu üzərində aqreqat) */
  const topics = rollup(questions, (q) => q.subject + ' · ' + q.topic, (q) => ({ subject: q.subject, topic: q.topic }));
  const subjects = rollup(questions, (q) => q.subject, (q) => ({ subject: q.subject }));

  return {
    meta: { attempts: attemptsN, questions: questions.length, totalAnswers, minSample },
    questions, topics, subjects
  };
}

function rollup(questions, keyFn, metaFn) {
  const M = new Map();
  questions.forEach((q) => {
    const k = keyFn(q);
    let g = M.get(k);
    if (!g) { g = Object.assign({ key: k, n: 0, correct: 0, answered: 0, questions: 0 }, metaFn(q)); M.set(k, g); }
    g.n += q.n; g.correct += q.correct; g.answered += q.answered; g.questions++;
  });
  const out = [];
  M.forEach((g) => {
    g.correctRate = g.answered ? r4(g.correct / g.answered) : 0;
    g.reliable = g.n >= MIN_SAMPLE;
    out.push(g);
  });
  out.sort((a, b) => b.n - a.n);
  return out;
}

function r4(x) { return Math.round(x * 10000) / 10000; }

/* =========================================================================
   Endpoint üçün yüklə-və-hesabla (results + qbank + qversions birləşdirir).
   Tarixi datanı YALNIZ OXUYUR.
   ========================================================================= */
async function compute(deps, opts) {
  const { results, store, qversions } = deps;
  opts = opts || {};
  const limit = opts.limit || 5000;
  let attempts = [];
  try { attempts = await results.load(null, limit, false); } catch (e) { attempts = []; }

  /* Sual bankı → key üzrə konfiqurasiya (diff/topic/subject + versiya sayı) */
  const bankByKey = {};
  try {
    const qb = store.readJSON('abtr_qbank', [], null, false);
    const arr = Array.isArray(qb) ? qb : (qb && Array.isArray(qb.questions) ? qb.questions : []);
    arr.forEach((q) => {
      if (!q) return;
      const text = q.qAz || q.q || q.text || '';
      const subj = q.subj || q.subject || 'other';
      const kId = (q.id != null) ? ('q:' + q.id) : null;
      const kHash = hashKey(subj, text);
      let versions = null;
      if (qversions && typeof qversions.history === 'function' && q.id != null) {
        try { const h = qversions.history(q.id); versions = Array.isArray(h) ? h.length : null; } catch (e) {}
      }
      const entry = { diff: q.diff, topic: q.topic, subject: subj, versions };
      if (kId) bankByKey[kId] = entry;
      bankByKey[kHash] = entry;
    });
  } catch (e) { /* bank yoxdursa, yalnız empirik metrikalar */ }

  return aggregate(attempts, bankByKey, opts);
}

module.exports = {
  MIN_SAMPLE, aggregate, compute,
  keyOf, hashKey, measuredClass, normConfigured, configMismatch
};
