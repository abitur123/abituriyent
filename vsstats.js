/* =========================================================================
   vsstats.js — Vahid sınaq SATIŞ + İŞTİRAK statistikası (TƏK MƏNBƏ)
   Həm brauzerdə (window.AbtrVsStats), həm Node-da (require) işləyir ki,
   eyni alqoritm həm Admin panelində istifadə olunsun, həm də test edilsin.

   Mənbə: payTx (alış/gəlir — vsId ştampı ilə) + results (iştirak — vsId və ya
   alt-paket pkgId ilə). Gəlir = yalnız uğurlu 'ok' alışlar; refund ('refunded'
   və ya mənfi amount, refundOf→orijinal vsId) toplanmış gəlirdən ÇIXILIR;
   pending/failed ayrıca. Tarixi qeyd YALNIZ paket TƏK bir vahid sınağa aiddirsə
   bağlanır (ambiguity → bağlama; uydurma əlaqə yox). İştirak ≠ alış: tələbə
   yalnız tamamlanmış hissə NƏTİCƏSİ ilə iştirakçı sayılır.
   ========================================================================= */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.AbtrVsStats = api;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';
  var num = function (x) { return Number(x) || 0; };
  var low = function (x) { return String(x || '').toLowerCase(); };

  /* Xam aqreqat: vsId → {buyers, purchases, gross, collected, refunded, pending,
     pendingAmt, failed, _pay, _part, _pd, students}. */
  function statsMap(vsList, pays, results) {
    vsList = vsList || []; pays = pays || []; results = results || [];
    var txVs = {};
    pays.forEach(function (t) { if (t && t.id) txVs[String(t.id)] = t.vsId || (t.meta && t.meta.vsId) || null; });
    /* pkgId → onu işlədən vahid sınaq(lar); TƏK sahib olanda etibarlı bağlanır */
    var pkgOwners = {};
    vsList.forEach(function (v) {
      [['buraxilis', v.buraxilisPkgId], ['blok', v.blokPkgId]].forEach(function (pr) {
        if (pr[1]) { var k = String(pr[1]); (pkgOwners[k] || (pkgOwners[k] = [])).push({ id: v.id, part: pr[0] }); }
      });
    });
    var uPkg = function (pid) { var a = pkgOwners[String(pid)]; return (a && a.length === 1) ? a[0] : null; };
    var byId = {};
    vsList.forEach(function (v) {
      byId[v.id] = { buyers: new Set(), purchases: 0, gross: 0, collected: 0, refunded: 0,
        pending: 0, pendingAmt: 0, failed: 0, _pay: {}, _part: {}, _pd: {}, students: {} };
    });
    /* === ödənişlər === */
    pays.forEach(function (t) {
      if (!t || t.type !== 'exam') return;
      var vid = t.vsId || (t.meta && t.meta.vsId) || (t.refundOf ? txVs[String(t.refundOf)] : null)
        || (t.pkgId ? (uPkg(t.pkgId) || {}).id : null) || null;
      if (!vid || !byId[vid]) return;
      var S = byId[vid], u = low(t.user), st = low(t.status);
      if (st === 'refunded' || num(t.amount) < 0) { S.refunded += Math.abs(num(t.amount)); return; }
      if (st === 'pending') { S.pending++; S.pendingAmt += num(t.amount); if (u) S._pay[u] = 'pending'; return; }
      if (st === 'failed' || st === 'cancelled') { S.failed++; if (u && !S._pay[u]) S._pay[u] = 'failed'; return; }
      /* uğurlu alış (ok) */
      S.purchases++; S.gross += num(t.amount); S.collected += num(t.amount);
      if (u) { S.buyers.add(u); S._pay[u] = t.free ? 'free' : 'paid';
        if (!S._pd[u] || String(t.date) < String(S._pd[u])) S._pd[u] = t.date; }
    });
    /* === iştirak (results) === */
    results.forEach(function (r) {
      if (!r || r.role !== 'student') return;
      var hit = (r.vsId && byId[r.vsId]) ? { id: r.vsId, part: (/-blok-/.test(String(r.pkgId || '')) ? 'blok' : 'buraxilis') }
        : (r.pkgId ? uPkg(r.pkgId) : null);
      if (!hit || !byId[hit.id]) return;
      var S = byId[hit.id], u = low(r.user);
      var P = S._part[u] || (S._part[u] = { parts: {}, incomplete: false, start: '', done: '', dim: 0 });
      P.parts[hit.part] = true;
      if (num(r.answered) < num(r.total)) P.incomplete = true;
      P.dim += num(r.dim);
      if (!P.start || String(r.date) < P.start) P.start = r.date;
      if (!P.done || String(r.date) > P.done) P.done = r.date;
      if (!S.students[u]) S.students[u] = { name: r.name || u, sid: r.sid || u };
      else if (!S.students[u].name && r.name) S.students[u].name = r.name;
    });
    return { byId: byId, raw: { pays: pays, results: results } };
  }

  /* Xam aqreqat → təqdim oluna bilən statistika (iştirak qrupları + tələbə sətirləri). */
  function view(S) {
    if (!S) return { buyers: 0, purchases: 0, gross: 0, collected: 0, refunded: 0, pending: 0, pendingAmt: 0, failed: 0,
      notStarted: 0, inProgress: 0, completed: 0, abandoned: 0, students: [] };
    var users = new Set();
    S.buyers.forEach(function (u) { users.add(u); });
    Object.keys(S._part || {}).forEach(function (u) { users.add(u); });
    var notStarted = 0, inProgress = 0, completed = 0, abandoned = 0;
    var students = [];
    users.forEach(function (u) {
      var P = (S._part || {})[u] || null;
      var partsDone = P ? Object.keys(P.parts).length : 0;
      var isBuyer = S.buyers.has(u);
      var status;
      if (partsDone >= 2) { status = 'completed'; completed++; }
      else if (P && P.incomplete) { status = 'abandoned'; abandoned++; }
      else if (partsDone >= 1) { status = 'inProgress'; inProgress++; }
      else { status = 'notStarted'; if (isBuyer) notStarted++; }
      var meta = (S.students || {})[u] || {};
      students.push({ email: u, name: meta.name || u, sid: meta.sid || u,
        purchaseDate: (S._pd || {})[u] || '', payStatus: (S._pay || {})[u] || (isBuyer ? 'paid' : 'none'),
        attemptStatus: status, startDate: (P && P.start) || '', doneDate: (status === 'completed' ? (P && P.done) : '') || '',
        dim700: (P ? Math.round((P.dim || 0) * 10) / 10 : 0), partsDone: partsDone });
    });
    return { buyers: S.buyers.size, purchases: S.purchases, gross: Math.round(S.gross * 100) / 100,
      collected: Math.round((S.collected - S.refunded) * 100) / 100, refunded: Math.round(S.refunded * 100) / 100,
      pending: S.pending, pendingAmt: Math.round(S.pendingAmt * 100) / 100, failed: S.failed,
      notStarted: notStarted, inProgress: inProgress, completed: completed, abandoned: abandoned, students: students };
  }

  return { statsMap: statsMap, view: view };
});
