'use strict';
/* =========================================================================
   PART 16 — Maliyyə uzlaşması (financial reconciliation)
   -------------------------------------------------------------------------
   Daxili qeydləri (sifarişlər `abtr_payOrders`, ödənişlər `abtr_payTx`,
   komissiya `abtr_commTx`, payout `abtr_payouts`) PROVAYDER qeydləri ilə
   tutuşdurur və UYĞUNSUZLUQLARI aşkarlayır.

   ⚠️ MALİYYƏ QEYDLƏRİNİ DƏYİŞMİR. Yalnız-oxuma aşkarlama + ayrıca saxlanan
   baxış/təsdiq qərarları (`abtr_reconReview`). Balanslar HEÇ VAXT avtomatik
   dəyişmir — təsdiqlənmiş düzəlişlər belə yalnız AYRI qeyd kimi saxlanılır.

   Etibarlı uyğunlaşdırma açarı: orderId (sifariş ↔ payTx.idemKey ↔ provayder),
   sonra providerRef/reference.
   ========================================================================= */

function low(v) { return String(v == null ? '' : v).trim().toLowerCase(); }
function money(x) { return Math.round((Number(x) || 0) * 100) / 100; }

/* Provayder/daxili statusu normal formaya salır. */
function normStatus(s) {
  const t = low(s);
  if (/(paid|ok|success|completed|confirmed)/.test(t)) return 'paid';
  if (/(refund|reversed|chargeback|returned)/.test(t)) return 'refunded';
  if (/(fail|declin|error|cancel|expired|void)/.test(t)) return 'failed';
  if (/(pending|created|processing|hold)/.test(t)) return 'pending';
  return t || 'unknown';
}

/* Provayder qeydinin açarı. */
function provKey(r) {
  return String((r && (r.orderId || r.order_id)) || (r && (r.reference || r.providerRef || r.ref)) || '');
}
/* Sifariş ↔ provayder referansı. */
function orderRefs(o) {
  const out = [];
  if (o && o.orderId) out.push(String(o.orderId));
  if (o && o.providerRef) out.push(String(o.providerRef));
  return out;
}

/* Stabil baxış referansı (review açarı üçün). */
function refId(type, key) { return type + ':' + String(key || ''); }

/* =========================================================================
   Əsas uzlaşma — SAF funksiya (test nəzarətli data ilə yoxlayır).
   orders:   [{ orderId, user, amount, status, providerRef, kind, ... }]
   payments: [{ id, user, idemKey, amount, status, refundOf?, type, date }]
   provider: [{ orderId?|reference?, amount, status, date }]
   ========================================================================= */
function reconcile(orders, payments, provider, opts) {
  opts = opts || {};
  const eps = opts.amountEps != null ? opts.amountEps : 0.01;
  orders = Array.isArray(orders) ? orders : [];
  payments = Array.isArray(payments) ? payments : [];
  provider = Array.isArray(provider) ? provider : [];

  /* İndekslər */
  const ordById = new Map();
  orders.forEach((o) => { if (o && o.orderId) ordById.set(String(o.orderId), o); });

  /* payTx-i orderId-ə görə qrupla (idemKey = orderId). Müsbət ödəniş və refund ayrı. */
  const payByOrder = new Map();   /* orderId → { paid:[], refunds:[] } */
  payments.forEach((t) => {
    if (!t) return;
    const oid = String(t.idemKey || t.orderId || '');
    if (!oid) return;
    let g = payByOrder.get(oid);
    if (!g) { g = { paid: [], refunds: [] }; payByOrder.set(oid, g); }
    if (Number(t.amount) < 0 || t.refundOf || normStatus(t.status) === 'refunded') g.refunds.push(t);
    else g.paid.push(t);
  });

  /* Provayderi açara görə indeksləşdir + DUBLİKAT aşkar et */
  const provByKey = new Map();    /* key → [recs] */
  provider.forEach((r) => {
    const k = provKey(r);
    if (!k) return;
    let a = provByKey.get(k); if (!a) { a = []; provByKey.set(k, a); }
    a.push(r);
  });

  const matched = [];
  const unmatchedInternal = [];
  const unmatchedProvider = [];
  const duplicates = [];
  const amountDiscrepancies = [];
  const statusDiscrepancies = [];
  const seenProvKeys = new Set();

  /* 1) Daxili PAID sifarişlərdən get */
  orders.forEach((o) => {
    const st = normStatus(o.status);
    const oid = String(o.orderId || '');
    const pg = payByOrder.get(oid) || { paid: [], refunds: [] };

    /* Daxili dublikat: eyni orderId üçün >1 müsbət ödəniş */
    if (pg.paid.length > 1) {
      duplicates.push({ ref: refId('dupInternal', oid), orderId: oid, user: o.user,
        count: pg.paid.length, amount: money(o.amount), side: 'internal',
        detail: 'Eyni sifariş üçün ' + pg.paid.length + ' ödəniş yazısı' });
    }

    /* Provayder qeydini tap (orderId və ya providerRef) */
    let prov = null, usedKey = null;
    for (const k of orderRefs(o)) {
      const a = provByKey.get(k);
      if (a && a.length) { prov = a[0]; usedKey = k; if (a.length > 1) {
        duplicates.push({ ref: refId('dupProvider', k), orderId: oid, user: o.user,
          count: a.length, amount: money(o.amount), side: 'provider',
          detail: 'Provayderdə ' + a.length + ' qeyd (eyni referans)' }); }
        break; }
    }
    if (usedKey) seenProvKeys.add(usedKey);

    if (st === 'paid') {
      if (!prov) {
        /* Daxili paid, amma provayderdə yoxdur → uyğunsuz (daxili) */
        unmatchedInternal.push({ ref: refId('unmatchedInternal', oid), orderId: oid, user: o.user,
          amount: money(o.amount), status: st, kind: o.kind || '',
          detail: 'Daxili «ödənildi», provayderdə uyğun qeyd yoxdur' });
        /* Həm də ödəniş yazısı yoxdursa — status uyğunsuzluğu */
        if (!pg.paid.length) statusDiscrepancies.push({ ref: refId('noPayTx', oid), orderId: oid,
          user: o.user, amount: money(o.amount), internal: 'paid', ledger: 'missing',
          detail: 'Sifariş ödənildi, amma ödəniş ledgerində yazı yoxdur' });
        return;
      }
      const pst = normStatus(prov.status);
      /* Məbləğ uyğunsuzluğu */
      if (prov.amount != null && Math.abs(money(prov.amount) - money(o.amount)) > eps) {
        amountDiscrepancies.push({ ref: refId('amount', oid), orderId: oid, user: o.user,
          internalAmount: money(o.amount), providerAmount: money(prov.amount),
          diff: money(money(prov.amount) - money(o.amount)),
          detail: 'Məbləğ fərqi: daxili ' + money(o.amount) + ' ≠ provayder ' + money(prov.amount) });
      }
      /* Status uyğunsuzluğu */
      if (pst !== 'paid') {
        statusDiscrepancies.push({ ref: refId('status', oid), orderId: oid, user: o.user,
          amount: money(o.amount), internal: 'paid', provider: pst,
          detail: 'Daxili «ödənildi», provayder «' + pst + '»' });
      } else {
        matched.push({ ref: refId('matched', oid), orderId: oid, user: o.user,
          amount: money(o.amount), providerAmount: money(prov.amount != null ? prov.amount : o.amount) });
      }
    } else {
      /* Daxili paid DEYİL, amma provayder paid deyirsə → status uyğunsuzluğu */
      if (prov && normStatus(prov.status) === 'paid') {
        statusDiscrepancies.push({ ref: refId('statusRev', oid), orderId: oid, user: o.user,
          amount: money(prov.amount != null ? prov.amount : o.amount), internal: st, provider: 'paid',
          detail: 'Provayder «ödənildi», daxili «' + st + '» — pul alınıb, məhsul verilməyib?' });
      }
    }
  });

  /* 2) Provayderdə paid, amma heç bir daxili sifarişə bağlanmayan qeydlər */
  provByKey.forEach((recs, k) => {
    if (seenProvKeys.has(k)) return;
    recs.forEach((r) => {
      if (normStatus(r.status) !== 'paid') return;
      unmatchedProvider.push({ ref: refId('unmatchedProvider', k), key: k,
        amount: money(r.amount), status: normStatus(r.status), date: r.date || null,
        detail: 'Provayderdə «ödənildi», uyğun daxili sifariş yoxdur' });
    });
  });

  const issues = unmatchedInternal.length + unmatchedProvider.length + duplicates.length
    + amountDiscrepancies.length + statusDiscrepancies.length;

  return {
    matched, unmatchedInternal, unmatchedProvider, duplicates,
    amountDiscrepancies, statusDiscrepancies,
    counts: {
      orders: orders.length, payments: payments.length, provider: provider.length,
      matched: matched.length, unmatchedInternal: unmatchedInternal.length,
      unmatchedProvider: unmatchedProvider.length, duplicates: duplicates.length,
      amountDiscrepancies: amountDiscrepancies.length, statusDiscrepancies: statusDiscrepancies.length,
      issues
    }
  };
}

/* =========================================================================
   Maliyyə xülasəsi — brutto satış, refund, NET gəlir, öhdəliklər AYRILIR.
   ========================================================================= */
function summarize(payments, commissions, payouts) {
  payments = Array.isArray(payments) ? payments : [];
  commissions = Array.isArray(commissions) ? commissions : [];
  payouts = Array.isArray(payouts) ? payouts : [];

  let grossSales = 0, refunds = 0, salesN = 0, refundN = 0;
  payments.forEach((t) => {
    const amt = Number(t.amount) || 0;
    const st = normStatus(t.status);
    if (amt > 0 && st !== 'refunded' && st !== 'failed') { grossSales += amt; salesN++; }
    else if (amt < 0 || st === 'refunded') { refunds += Math.abs(amt); refundN++; }
  });
  grossSales = money(grossSales); refunds = money(refunds);
  const netRevenue = money(grossSales - refunds);

  /* Öhdəliklər: ödənilməmiş komissiya (pending+available+reserved) + gözləyən payout */
  let commissionPayable = 0;
  commissions.forEach((c) => {
    const s = low(c.status);
    if (s === 'pending' || s === 'available' || s === 'reserved') commissionPayable += Number(c.amount) || 0;
  });
  commissionPayable = money(commissionPayable);

  let pendingPayouts = 0;
  payouts.forEach((p) => {
    const s = low(p.status);
    if (s === 'pending' || s === 'requested' || s === 'approved') pendingPayouts += Number(p.amount) || 0;
  });
  pendingPayouts = money(pendingPayouts);

  const liabilities = money(commissionPayable + pendingPayouts);

  return {
    grossSales, refunds, netRevenue,
    commissionPayable, pendingPayouts, liabilities,
    counts: { sales: salesN, refunds: refundN, commissions: commissions.length, payouts: payouts.length }
  };
}

/* Baxış qərarlarını (abtr_reconReview) nəticəyə yapışdır — hər uyğunsuzluğa
   təsdiq/rədd/düzəliş statusu əlavə et. Maliyyə qeydlərini DƏYİŞMİR. */
function applyReviews(result, reviews) {
  const byRef = new Map();
  (Array.isArray(reviews) ? reviews : []).forEach((rv) => { if (rv && rv.ref) byRef.set(rv.ref, rv); });
  const tag = (arr) => arr.forEach((it) => { const rv = byRef.get(it.ref);
    if (rv) { it.review = { decision: rv.decision, note: rv.note || '', by: rv.by || '', at: rv.at || '',
      adjustAmount: (rv.adjustAmount != null ? money(rv.adjustAmount) : null) }; } });
  ['unmatchedInternal', 'unmatchedProvider', 'duplicates', 'amountDiscrepancies', 'statusDiscrepancies']
    .forEach((k) => tag(result[k] || []));
  return result;
}

/* =========================================================================
   Yüklə-və-hesabla — daxili + provayder qeydlərini çəkir (yalnız-oxuma).
   provider: aktiv adapterin getStatus-u (varsa) + idxal olunmuş statement
   (abtr_providerTx). Maliyyə qeydlərinə TOXUNMUR.
   ========================================================================= */
async function compute(deps, opts) {
  const { ledger, payProviders, store, billing } = deps;
  opts = opts || {};

  let orders = [], payments = [], commissions = [], payouts = [];
  try { orders = payProviders.orders() || []; } catch (e) {}
  try { payments = await ledger.load('pay', null, ledger.LIMITS.pay); } catch (e) {}
  try { commissions = await ledger.load('comm', null, ledger.LIMITS.comm); } catch (e) {}
  try { payouts = await ledger.load('payout', null, ledger.LIMITS.payout); } catch (e) {}

  /* Provayder qeydləri: əvvəl idxal olunmuş statement, sonra aktiv adapter. */
  let provider = [];
  try { const imp = store.readJSON('abtr_providerTx', [], null, false); if (Array.isArray(imp)) provider = imp.slice(); } catch (e) {}

  const adapter = (() => { try { return payProviders.provider(); } catch (e) { return null; } })();
  if (opts.live && adapter && typeof adapter.getStatus === 'function' && adapter.configured && adapter.configured()) {
    /* Canlı: yalnız açıq/gözləyən sifarişlər üçün avtoritativ status sorğusu. */
    const want = orders.filter((o) => o && o.providerRef && ['pending', 'paid', 'created'].includes(low(o.status)));
    for (const o of want.slice(0, opts.liveMax || 50)) {
      try {
        const resp = await adapter.getStatus(o.providerRef);
        if (resp) provider.push({ orderId: o.orderId, reference: o.providerRef,
          amount: (resp.amount != null ? Number(resp.amount) / 100 : o.amount),
          status: adapter.mapStatus ? adapter.mapStatus(resp.status) : resp.status, date: resp.date || null, live: true });
      } catch (e) {}
    }
  }

  const result = reconcile(orders, payments, provider, opts);
  result.summary = summarize(payments, commissions, payouts);

  let reviews = [];
  try { reviews = store.readJSON('abtr_reconReview', [], null, false) || []; } catch (e) {}
  applyReviews(result, Array.isArray(reviews) ? reviews : []);
  result.meta = { providerConfigured: !!(adapter && adapter.configured && adapter.configured()),
    providerName: (adapter && adapter.name) || 'none', providerRecords: provider.length,
    importedStatement: provider.filter((p) => !p.live).length };
  return result;
}

module.exports = {
  reconcile, summarize, applyReviews, compute,
  normStatus, provKey, refId, money
};
