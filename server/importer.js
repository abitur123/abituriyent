'use strict';
/* =========================================================================
   PART 25 — Toplu idxal: validasiya / preview / dedup (saf nüvə)
   -------------------------------------------------------------------------
   CSV sətirlərini sxemə görə yoxlayır, dublikatları aşkarlayır, QISMƏN
   uğursuzluğu idarə edir (yararlı sətirlər keçir, yararsızlar hesabatda).
   HEÇ NƏ SƏSSİZCƏ ÜZƏRİNƏ YAZILMIR — dublikat SKIP (default) və ya açıq
   update seçimi. Idempotentlik: idemKey ilə təkrar idxal eyni nəticəni verir.

   Hesab yaradan idxallar (students/teachers) yalnız PREVIEW+validasiyadır —
   toplu hesab/kredensial yaratma təhlükəsizlik səbəbi ilə commit edilmir.
   ========================================================================= */

function low(v) { return String(v == null ? '' : v).trim().toLowerCase(); }
function nz(v) { return String(v == null ? '' : v).trim(); }
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/* Sahə adı sinonimlərini normallaşdır (AZ/EN başlıqlar) */
function pick(row, names) {
  for (const n of names) {
    for (const k of Object.keys(row)) { if (low(k) === low(n)) return nz(row[k]); }
  }
  return '';
}

const LBL = ['A', 'B', 'C', 'D', 'E'];

/* Sxemlər: hər biri row→{data|null, errors[], key} map edir. */
const SCHEMAS = {
  questions: {
    commit: true,
    map(row) {
      const errors = [];
      const subject = pick(row, ['subject', 'fənn', 'fenn', 'subj']);
      const q = pick(row, ['question', 'sual', 'q', 'qAz']);
      const opts = LBL.map((L) => pick(row, ['option' + L, 'variant' + L, L, 'opt' + L])).filter((x) => x !== '');
      const correctRaw = pick(row, ['correct', 'düzgün', 'duzgun', 'answer', 'cavab']);
      const topic = pick(row, ['topic', 'mövzu', 'movzu']);
      const diff = pick(row, ['difficulty', 'çətinlik', 'cetinlik', 'diff']);
      if (!subject) errors.push({ field: 'subject', msg: 'fənn boşdur' });
      if (!q) errors.push({ field: 'question', msg: 'sual mətni boşdur' });
      if (opts.length < 2) errors.push({ field: 'options', msg: 'ən azı 2 variant lazımdır' });
      /* correct: hərf (A..E) və ya indeks */
      let correct = null;
      if (correctRaw) {
        const up = correctRaw.toUpperCase();
        if (LBL.indexOf(up) >= 0) correct = LBL.indexOf(up);
        else if (/^\d+$/.test(correctRaw)) correct = parseInt(correctRaw, 10) - 1;
        if (correct == null || correct < 0 || correct >= opts.length) errors.push({ field: 'correct', msg: 'düzgün cavab A–' + LBL[opts.length - 1] + ' aralığında olmalıdır' });
      } else errors.push({ field: 'correct', msg: 'düzgün cavab göstərilməyib' });
      if (errors.length) return { data: null, errors, key: '' };
      const data = { subj: subject, qAz: q, opts, correct, topic: topic || '', diff: diff || '', type: 'closed' };
      /* Dedup açarı: fənn + normallaşdırılmış mətn */
      const key = 'q|' + low(subject) + '|' + low(q).replace(/\s+/g, ' ');
      return { data, errors: [], key };
    }
  },
  students: {
    commit: false,  /* hesab yaratma toplu idxalla COMMIT olunmur (təhlükəsizlik) */
    map(row) {
      const errors = [];
      const name = pick(row, ['name', 'ad', 'ad soyad', 'fullname']);
      const email = low(pick(row, ['email', 'e-poçt', 'eposta', 'mail']));
      const group = pick(row, ['group', 'qrup', 'class', 'sinif']);
      if (!name) errors.push({ field: 'name', msg: 'ad boşdur' });
      if (!email || !EMAIL_RE.test(email)) errors.push({ field: 'email', msg: 'e-poçt yanlışdır' });
      if (errors.length) return { data: null, errors, key: '' };
      return { data: { name, email, group: group || '', role: 'student' }, errors: [], key: 'u|' + email };
    }
  },
  teachers: {
    commit: false,
    map(row) {
      const errors = [];
      const name = pick(row, ['name', 'ad', 'ad soyad']);
      const email = low(pick(row, ['email', 'e-poçt', 'mail']));
      const subject = pick(row, ['subject', 'fənn', 'fenn']);
      if (!name) errors.push({ field: 'name', msg: 'ad boşdur' });
      if (!email || !EMAIL_RE.test(email)) errors.push({ field: 'email', msg: 'e-poçt yanlışdır' });
      if (errors.length) return { data: null, errors, key: '' };
      return { data: { name, email, subject: subject || '', role: 'teacher' }, errors: [], key: 'u|' + email };
    }
  }
};

/* idemKey — eyni məzmun eyni açar (təkrar idxal dublikat yaratmasın). */
function idemKeyOf(entity, rows) {
  const raw = entity + '|' + rows.length + '|' + rows.map((r) => Object.values(r).join('\u0001')).join('\u0002');
  let h = 5381; for (let i = 0; i < raw.length; i++) h = ((h * 33) ^ raw.charCodeAt(i)) >>> 0;
  return 'imp_' + h.toString(36);
}

/* Preview/validasiya — HEÇ NƏ YAZMIR. existingKeys: Set (dedup üçün). */
function validate(entity, rows, existingKeys, opts) {
  opts = opts || {};
  const sc = SCHEMAS[entity];
  if (!sc) return { ok: false, err: 'unknown_entity' };
  const exist = existingKeys instanceof Set ? existingKeys : new Set(existingKeys || []);
  const seen = new Set();
  const out = [];
  let okN = 0, errN = 0, dupN = 0, dupInFile = 0;

  (Array.isArray(rows) ? rows : []).forEach((row, i) => {
    const m = sc.map(row);
    const n = i + 1;
    if (m.errors.length) { out.push({ n, status: 'error', errors: m.errors, data: null }); errN++; return; }
    if (seen.has(m.key)) { out.push({ n, status: 'duplicate', scope: 'file', key: m.key, data: m.data }); dupInFile++; return; }
    seen.add(m.key);
    if (exist.has(m.key)) { out.push({ n, status: 'duplicate', scope: 'existing', key: m.key, data: m.data }); dupN++; return; }
    out.push({ n, status: 'ok', key: m.key, data: m.data }); okN++;
  });

  const idemKey = idemKeyOf(entity, rows);
  return {
    ok: true, entity, canCommit: !!sc.commit,
    total: (rows || []).length, rows: out,
    summary: { ok: okN, errors: errN, duplicates: dupN + dupInFile, dupExisting: dupN, dupInFile },
    idemKey
  };
}

/* Commit üçün yazılası yeni sətirlər (yalnız status ok). Dublikat/səhv ATILIR
   — ÜZƏRİNƏ YAZILMIR. */
function toApply(validation) {
  return (validation.rows || []).filter((r) => r.status === 'ok').map((r) => r.data);
}

module.exports = { SCHEMAS, validate, toApply, idemKeyOf, pick };
