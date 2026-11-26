'use strict';
/* =========================================================================
   PART 27 — Data lifecycle (arxiv / soft-delete / bərpa)
   -------------------------------------------------------------------------
   PRİNSİPLƏR:
     • Hesab deaktiv/arxivləşəndə MALİYYƏ və İMTAHAN tarixçəsi SİLİNMİR —
       o qeydlər e-poçta görə açarlanır və qalır (əlaqə qorunur).
     • Arxiv SOFT-dur (geri qaytarıla bilər), retention metadata saxlanılır,
       amma İXTİYARİ retention müddəti tətbiq olunmur (avtomatik purge yox).
     • Dağıdıcı (hard) silmə açıq təsdiq tələb edir — ayrıca endpoint.
     • Lifecycle statusu `abtr_userOv['u:'+email]`-dən oxunur (suspend + archive).
   ========================================================================= */

function low(v) { return String(v == null ? '' : v).trim().toLowerCase(); }
function ovKey(email) { return 'u:' + low(email); }

/* Bir istifadəçinin lifecycle statusu. ov = abtr_userOv obyekti. */
function statusOf(ov, email) {
  const rec = (ov && typeof ov === 'object') ? (ov[ovKey(email)] || {}) : {};
  const archived = !!rec.archived;
  const suspended = !!rec.suspended;
  let state = 'active';
  if (archived) state = 'archived';
  else if (suspended) state = 'suspended';
  return {
    email: low(email), state, suspended, archived,
    archivedAt: rec.archivedAt || null, archivedBy: rec.archivedBy || null,
    reason: rec.reason || '', suspendedAt: rec.suspendedAt || null
  };
}

/* Arxivləşdir (soft) — qeyd SİLİNMİR, yalnız üst-qat işarələnir. İmmutabl. */
function archive(ov, email, by, reason, now) {
  const next = Object.assign({}, ov || {});
  const k = ovKey(email);
  next[k] = Object.assign({}, next[k] || {}, {
    archived: true, archivedAt: now || new Date().toISOString(),
    archivedBy: by || '', reason: reason || ''
  });
  return next;
}

/* Bərpa — arxiv işarəsini götür (digər sahələr qalır). */
function restore(ov, email) {
  const next = Object.assign({}, ov || {});
  const k = ovKey(email);
  if (next[k]) {
    const r = Object.assign({}, next[k]);
    delete r.archived; delete r.archivedAt; delete r.archivedBy; delete r.reason;
    next[k] = r;
  }
  return next;
}

/* Asılılıq yoxlaması — bu e-poçta BAĞLI qeydlərin sayı (qorunur, silinmir).
   Arraylar əvvəlcədən çəkilir (saf funksiya). */
function dependencies(email, data) {
  const em = low(email);
  data = data || {};
  const cnt = (arr, field) => (Array.isArray(arr) ? arr.filter((r) => r && low(r[field]) === em).length : 0);
  const results = cnt(data.results, 'user');
  const payments = (Array.isArray(data.payments) ? data.payments.filter((t) => t && low(t.user) === em) : []);
  const paid = payments.filter((t) => Number(t.amount) > 0).length;
  const refunds = payments.filter((t) => Number(t.amount) < 0 || low(t.status) === 'refunded').length;
  const commissions = cnt(data.commissions, 'teacher') + cnt(data.commissions, 'user');
  const subs = (data.subs && typeof data.subs === 'object' && data.subs[em]) ? 1 : 0;
  /* Müəllim-tələbə əlaqələri */
  let links = 0;
  if (data.stuTeacher && typeof data.stuTeacher === 'object') {
    Object.keys(data.stuTeacher).forEach((s) => { if (low(s) === em || low(data.stuTeacher[s]) === em) links++; });
  }
  const total = results + payments.length + commissions + subs + links;
  /* Hansıları QORUNUR (silmə zamanı belə) — maliyyə + imtahan */
  return {
    results, payments: payments.length, paid, refunds, commissions, subscriptions: subs, teacherLinks: links,
    total,
    preserved: { financial: payments.length + commissions, examHistory: results },
    note: 'Bu qeydlər e-poçta görə açarlanır — hesab arxivləşəndə və ya silinəndə belə SİLİNMİR (maliyyə + imtahan tarixçəsi qorunur).'
  };
}

module.exports = { statusOf, archive, restore, dependencies, ovKey };
