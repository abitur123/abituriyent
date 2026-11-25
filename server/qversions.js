'use strict';
/* =========================================================================
   Sual versiyalaşdırma (Stage 4b) — rəsmi bankda sualın qiymətləndirmə
   məzmunu dəyişəndə KÖHNƏ versiya `abtr_qversions`-da saxlanılır.
   -------------------------------------------------------------------------
   TƏHLÜKƏSİZLİK: bu YALNIZ yan-təsirdir. State-write-də try/catch ilə
   çağırılır — versiyalaşdırma xəta versə belə sualın yazılması POZULMUR.
   Sual massivinin özü dəyişmir; yalnız ayrı açara tarixçə yazılır.
   ========================================================================= */

const store = require('./store');
const QVKEY = 'abtr_qversions';

/* Qiymətləndirmə baxımından sualın "barmaq izi" — yalnız bal/cavaba təsir
   edən sahələr (açar, variantlar, mətn, tip). Dəyişsə yeni versiyadır. */
function gfp(q) {
  try {
    return JSON.stringify({
      c: q.correct, a: q.ans, ty: q.type || 'closed',
      o: (q.opts || []).map((o) => (o && typeof o === 'object') ? [o.text || o.az || '', !!o.correct] : String(o)),
      t: String(q.qAz || q.q || '').trim()
    });
  } catch (e) { return ''; }
}

function snapOf(q, ver) {
  return { ver: ver, qAz: q.qAz || q.q || '', qRu: q.qRu || '', opts: q.opts || [],
    correct: q.correct, ans: q.ans || '', type: q.type || 'closed', subtype: q.subtype || '',
    topic: q.topic || '', diff: q.diff || '', image: q.image || '', at: new Date().toISOString() };
}

/* Köhnə və yeni bank massivlərini tutuşdur; dəyişən sualların KÖHNƏ (və yeni)
   məzmununu abtr_qversions[qid]-ə əlavə et. İlk dəyişiklikdə köhnə = V1. */
function captureQbank(oldArr, newArr) {
  if (!Array.isArray(oldArr) || !Array.isArray(newArr)) return 0;
  const oldById = {};
  oldArr.forEach((q) => { if (q && q.id != null) oldById[String(q.id)] = q; });
  let vers = store.readJSON(QVKEY, {}, null, false) || {};
  if (typeof vers !== 'object' || Array.isArray(vers)) vers = {};
  let changed = 0;
  newArr.forEach((nq) => {
    if (!nq || nq.id == null) return;
    const id = String(nq.id);
    const oq = oldById[id];
    if (!oq) return;                     /* yeni sual — hələ tarixçə yoxdur */
    if (gfp(oq) === gfp(nq)) return;     /* qiymətləndirmə məzmunu dəyişməyib */
    const hist = Array.isArray(vers[id]) ? vers[id] : (vers[id] = []);
    if (!hist.length) hist.push(snapOf(oq, 1));          /* köhnəni V1 kimi sabitlə */
    const newVer = hist.length + 1;
    hist.push(snapOf(nq, newVer));                        /* yeni versiya tarixçəyə */
    /* CANLI sualın versiya nömrəsini bump et — snapshot/attempt bu nömrəni
       dondurur, yəni dərc olunmuş imtahanın hansı versiyaya əsaslandığı
       izlənilir. Tarixi məzmun DƏYİŞMİR; yalnız metadata artır. */
    nq.ver = newVer;
    if (hist.length > 50) vers[id] = hist.slice(-50);
    changed++;
  });
  if (changed) store.writeJSON(QVKEY, vers, null, false);
  return changed;
}

function history(qid) {
  const vers = store.readJSON(QVKEY, {}, null, false) || {};
  return Array.isArray(vers[String(qid)]) ? vers[String(qid)] : [];
}

module.exports = { captureQbank, history, gfp, QVKEY };
