'use strict';
/* =========================================================================
   Sual versiyalaşdırma + tarixçə (Modul 9) — rəsmi bankda sual dəyişəndə
   KÖHNƏ versiya `abtr_qversions`-da saxlanılır və HEÇ VAXT silinmir.
   -------------------------------------------------------------------------
   TƏHLÜKƏSİZLİK: bu YALNIZ yan-təsirdir. State-write-də try/catch ilə
   çağırılır — versiyalaşdırma xəta versə belə sualın yazılması POZULMUR.
   Sual massivinin özü dəyişmir; yalnız ayrı açara tarixçə yazılır.

   SAXLANAN SAHƏLƏR (Section 9): sual ID, versiya ID, köhnə+yeni məzmun,
   köhnə+yeni variantlar, köhnə+yeni açar, köhnə+yeni izah, orijinal müəllif
   ID, redaktə edən ID + rolu, dəyişiklik tarixi, dəyişiklik tipi (eval/
   content), əlaqəli paket ID-ləri, yenidən-hesablama statusu.
   • Köhnə↔yeni cütü ardıcıl snapshot-larla saxlanır (hist[n-1] = köhnə,
     hist[n] = yeni) — heç bir versiya ÜZƏRİNƏ YAZILMIR, SİLİNMİR.
   • Tamamlanmış imtahanda işlənmiş versiya examkey snapshot-unda (begin)
     `ver` ilə dondurulur — tarixçə kəsilsə belə cəhd öz versiyasını saxlayır.
   ========================================================================= */

const store = require('./store');
const QVKEY = 'abtr_qversions';

/* Qiymətləndirmə (EVAL) barmaq izi — yalnız bal/cavaba təsir edən sahələr
   (açar, variantlar, mətn, tip). Dəyişsə qiymətləndirmə dəyişib → recalc. */
function gfp(q) {
  try {
    return JSON.stringify({
      c: q.correct, a: q.ans, ty: q.type || 'closed',
      o: (q.opts || []).map((o) => (o && typeof o === 'object') ? [o.text || o.az || '', !!o.correct] : String(o)),
      t: String(q.qAz || q.q || '').trim()
    });
  } catch (e) { return ''; }
}

/* Məzmun (CONTENT) barmaq izi — EVAL + izah + mövzu + şəkil. Bu dəyişsə
   «mənalı dəyişiklik» sayılır (Section 9: hər mənalı dəyişiklik → yeni
   versiya), amma açar/variant toxunulmayıbsa recalc LAZIM DEYİL. */
function expOf(q) { return String(q.explain || q.explanation || q.exp || q.expAz || '').trim(); }
function cfp(q) {
  try { return gfp(q) + '\u0001' + expOf(q) + '\u0001' + String(q.topic || '').trim() + '\u0001' + String(q.image || '').trim(); }
  catch (e) { return gfp(q); }
}

function snapOf(q, ver, extra) {
  const base = {
    ver: ver, qAz: q.qAz || q.q || '', qRu: q.qRu || '', opts: q.opts || [],
    correct: q.correct, ans: q.ans || '', type: q.type || 'closed', subtype: q.subtype || '',
    topic: q.topic || '', diff: q.diff || '', image: q.image || '',
    explanation: expOf(q), authorId: q.authorId || q.author || '',
    at: new Date().toISOString()
  };
  return extra ? Object.assign(base, extra) : base;
}

/* Köhnə və yeni bank massivlərini tutuşdur; məzmunu dəyişən sualların KÖHNƏ
   (və yeni) versiyasını abtr_qversions[qid]-ə əlavə et. İlk dəyişiklikdə
   köhnə = V1. meta (ixtiyari): { by, role, pkgs:[{id,qIds}] } — redaktor
   kimliyi/rolu + əlaqəli paketlər. Geri-uyumlu: meta verilməsə də işləyir. */
function captureQbank(oldArr, newArr, meta) {
  if (!Array.isArray(oldArr) || !Array.isArray(newArr)) return 0;
  meta = meta || {};
  const editorId = meta.by || '';
  const editorRole = meta.role || '';
  const allPkgs = Array.isArray(meta.pkgs) ? meta.pkgs : [];
  const pkgsFor = (id) => allPkgs
    .filter((p) => p && Array.isArray(p.qIds) && p.qIds.map(String).indexOf(String(id)) >= 0)
    .map((p) => p.id).filter((x) => x != null).map(String);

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
    if (cfp(oq) === cfp(nq)) return;     /* heç bir mənalı dəyişiklik yoxdur */
    const evalChanged = gfp(oq) !== gfp(nq);
    const changeType = evalChanged ? 'eval' : 'content';
    const hist = Array.isArray(vers[id]) ? vers[id] : (vers[id] = []);
    /* köhnəni V1 kimi sabitlə (müəllif ID orijinal sualdan) */
    if (!hist.length) hist.push(snapOf(oq, 1, { changeType: 'original' }));
    const newVer = hist.length + 1;
    hist.push(snapOf(nq, newVer, {
      changeType: changeType,
      editorId: editorId, editorRole: editorRole,
      packageIds: pkgsFor(id),
      /* yalnız qiymətləndirmə dəyişəndə yenidən-hesablama gözlənilir */
      recalc: evalChanged ? 'pending' : 'none'
    }));
    /* CANLI sualın versiya nömrəsini bump et — snapshot/attempt bu nömrəni
       dondurur, yəni dərc olunmuş imtahanın hansı versiyaya əsaslandığı
       izlənilir. Tarixi məzmun DƏYİŞMİR; yalnız metadata artır. */
    nq.ver = newVer;
    /* HEÇ BİR versiya silinmir (Section 9: tamamlanmış imtahanda işlənmiş
       versiya qorunmalıdır) — slice/kəsmə YOXDUR. */
    /* Section 12 — audit üçün dəyişiklik təsviri (server audit yazır). */
    if (typeof meta.onChange === 'function') {
      try { meta.onChange({ qid: id, changeType: changeType, prevVer: newVer - 1, newVer: newVer,
        packageIds: pkgsFor(id), recalc: evalChanged ? 'pending' : 'none', editorId: editorId, editorRole: editorRole }); } catch (eC) {}
    }
    changed++;
  });
  if (changed) store.writeJSON(QVKEY, vers, null, false);
  return changed;
}

function history(qid) {
  const vers = store.readJSON(QVKEY, {}, null, false) || {};
  return Array.isArray(vers[String(qid)]) ? vers[String(qid)] : [];
}

/* Yenidən-hesablama (regrade) tətbiq olunanda sualın ƏN SON versiyasının
   recalc statusunu yenilə. Tarixi versiyalar TOXUNULMUR; yalnız cari
   versiyanın metadata-sı 'pending' → 'done' olur. Geri-uyumlu, yan-təsir. */
function markRecalc(qid, status, by) {
  try {
    let vers = store.readJSON(QVKEY, {}, null, false) || {};
    const hist = Array.isArray(vers[String(qid)]) ? vers[String(qid)] : null;
    if (!hist || !hist.length) return false;
    const last = hist[hist.length - 1];
    last.recalc = status || 'done';
    last.recalcAt = new Date().toISOString();
    if (by) last.recalcBy = by;
    store.writeJSON(QVKEY, vers, null, false);
    return true;
  } catch (e) { return false; }
}

module.exports = { captureQbank, history, markRecalc, gfp, cfp, expOf, QVKEY };
