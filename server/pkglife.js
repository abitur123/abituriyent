'use strict';
/* =========================================================================
   Modul 10 — Paket silmə / arxivləşdirmə / tarixi qoruma (saf qərar məntiqi)
   -------------------------------------------------------------------------
   PRİNSİP (həm müəllim, həm admin paneli üçün eyni):
     • BOŞ paket (sualı YOX + imtahan tarixçəsi YOX) → qalıcı silinə bilər.
     • Sualı OLAN və ya imtahan tarixçəsi OLAN paket → ARXİV (soft-delete).
       Arxiv paket yeni cəhdlər üçün əlçatan DEYİL, amma tamamlanmış/yarımçıq
       cəhdlər, tələbə cavabları, maliyyə/ödəniş qeydləri QALIR.
     • Kaskad silmə YOXDUR — imtahan tarixçəsini dağıdan heç nə.

   Bu modul YALNIZ qərar verir (saf funksiya, yan-təsirsiz). Faktiki
   arxiv/silmə client state-də (tPkgs/admPkgs) tətbiq olunur; arxiv =
   { status:'archived', published:false } → görünüş süzgəcləri yeni cəhdi
   bloklayır, qeyd İSƏ qalır ki, tarixi nəticə paket adını həll edə bilsin.
   ========================================================================= */

/* pkg: { qIds?, count?, status? }  hasHistory: bool (bu paketə istinad edən
   hər hansı imtahan nəticəsi varmı). Qaytarır: 'delete' | 'archive'. */
function decide(pkg, hasHistory) {
  pkg = pkg || {};
  const qCount = Array.isArray(pkg.qIds) ? pkg.qIds.length : (Number(pkg.count) || 0);
  const empty = qCount === 0;
  if (empty && !hasHistory) {
    return { action: 'delete', reason: 'empty_no_history' };
  }
  return {
    action: 'archive',
    reason: hasHistory ? 'has_exam_history' : 'has_questions',
    qCount: qCount
  };
}

/* Bir paketin imtahan tarixçəsi varmı — nəticələr massivindən yoxla.
   Nəticə paketə ya `pkgId` (dəqiq), ya da `pkg` adı (köhnə qeydlər) ilə
   bağlanır — hər iki forma yoxlanılır (client ilə eyni naxış). */
function hasHistory(pkg, results) {
  if (!pkg || !Array.isArray(results)) return false;
  const id = pkg.id != null ? String(pkg.id) : null;
  const nm = pkg.name ? String(pkg.name).trim() : '';
  for (let i = 0; i < results.length; i++) {
    const r = results[i]; if (!r) continue;
    if (id && r.pkgId != null && String(r.pkgId) === id) return true;
    if (nm && String(r.pkg || '').trim() === nm) return true;
  }
  return false;
}

/* Arxiv üçün paketin yeni halı — qeyd SİLİNMİR, yalnız işarələnir.
   published:false → tələbə görünüş süzgəci yeni cəhdi bloklayır. */
function archived(pkg, by, now) {
  return Object.assign({}, pkg, {
    status: 'archived', published: false, active: false,
    archivedAt: now || new Date().toISOString(),
    archivedBy: by || ''
  });
}

module.exports = { decide, hasHistory, archived };
