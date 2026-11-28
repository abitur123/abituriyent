'use strict';
/* =========================================================================
   Billing — abunəlik / ödəniş / komissiya SERVER TƏRƏFİNDƏ
   -------------------------------------------------------------------------
   data-layer.js-dəki AbtrSub + AbtrEarn məntiqi ilə eynidir, lakin:
     • qiymət YALNIZ serverdəki plandan götürülür (AUDIT-003)
     • entitlement serverdə yoxlanılır (AUDIT-008)
     • payout: request → reserved, təsdiq → paid, rədd → available (AUDIT-005)
     • refund → komissiya reversal (AUDIT-006)
     • abunəlikdə priceAtStart snapshot-u (AUDIT-007)
     • idempotency açarı ilə dublikat ödəniş bloklanır
   ========================================================================= */

const crypto = require('crypto');
const store = require('./store');
const ledger_ = require('./ledger');
const subs_ = require('./subs');

const K = {
  plans: 'abtr_subPlans',
  subs: 'abtr_subs',
  pays: 'abtr_payTx',
  audit: 'abtr_subAudit',
  ledger: 'abtr_commTx',
  payouts: 'abtr_payouts',
  tiers: 'abtr_commTiers',
  set: 'abtr_commSettings',
  map: 'abtr_stuTeacher'
};

const iso = (d) => d.toISOString();
const addMonth = (d) => { const x = new Date(d); x.setMonth(x.getMonth() + 1); return x; };
const money = (x) => Math.round(Number(x) * 100) / 100;
const low = (x) => String(x || '').trim().toLowerCase();
const rid = (p) => p + Date.now().toString(36) + crypto.randomBytes(4).toString('hex');

const g = (key, fb) => store.readJSON(key, fb, null, false);
const p = (key, val) => store.writeJSON(key, val, null, false);

/* ---------------- planlar ---------------- */
function plans(role) {
  const all = g(K.plans, []).slice().sort((a, b) => (a.sort || 0) - (b.sort || 0));
  return role ? all.filter((x) => x.role === role) : all;
}
function plan(code) { return g(K.plans, []).find((x) => x.code === code) || null; }

/* ---------------- audit ---------------- */
/* Audit yazısı (PART 23 — genişləndirildi, dublikat sistem YARADILMADI).
   Geri-uyumlu: köhnə çağırış audit(admin,target,action,oldV,newV) olduğu kimi
   işləyir. 6-cı arqument `opts` ilə zəngin sahələr əlavə olunur:
     { module, targetType, targetId, targetName, status, details, meta, actorName, actorEmail }
   Hər yazı append-only-dir (abtr_subAudit SERVER_ONLY — admin edit/silə bilmir).
   Retention: böyük təcrübi hədd (storage təhlükəsizliyi), kiçik «arbitrary»
   limit DEYİL — tarixçə qorunur. */
function audit(admin, target, action, oldV, newV, opts) {
  const a = g(K.audit, []);
  const o = (opts && typeof opts === 'object') ? opts : {};
  const row = {
    id: rid('au'),
    admin: admin || 'system',
    actorName: o.actorName || null,
    actorEmail: o.actorEmail || (typeof admin === 'string' && admin.indexOf('@') > 0 ? admin : null),
    role: o.role || null,                       /* Section 12 — actor rolu */
    action: action,
    module: o.module || null,
    target: target,
    targetType: o.targetType || null,
    targetId: o.targetId || null,
    targetName: o.targetName || null,
    status: o.status || 'success',
    oldValue: oldV || null,
    newValue: newV || null,
    details: o.details || null,
    meta: o.meta || null,
    at: iso(new Date())
  };
  a.unshift(row);
  ledger_.save('audit', a.slice(0, ledger_.LIMITS.audit));
  return row;
}
/* Uğursuz/rədd edilmiş əməliyyat (icazə yoxdur, son-super rədd, eskalasiya cəhdi). */
function auditFail(admin, target, action, reason, opts) {
  const o = Object.assign({}, opts || {}, { status: 'failed', details: reason || null });
  return audit(admin, target, action, null, null, o);
}

/* ---------------- abunəliklər ---------------- */
function subs() { return g(K.subs, {}); }
function getSub(email) {
  const all = subs();
  const s = all[low(email)] || null;
  if (!s) return null;
  if (s.status === 'active' && s.periodEnd && new Date(s.periodEnd) < new Date()) {
    s.status = 'expired';
    all[low(email)] = s;
    subs_.save(all);
  }
  return s;
}
function putSub(email, sub) { const all = subs(); all[low(email)] = sub; subs_.save(all); }

function activePlan(email) {
  const s = getSub(email);
  if (!s || s.status !== 'active') return null;
  return plan(s.planCode);
}

function hasFeature(email, feature) {
  const pl = activePlan(email);
  if (!pl) return false;
  return (pl.features || []).indexOf(feature) >= 0;
}

/* Hansı paketlərin PULU ÖDƏNİB — yalnız öz ödəniş tarixçəsindən. */
function purchasedPkgIds(email) {
  return payments(email)
    .filter((t) => t.type === 'exam' && t.status === 'ok' && t.pkgId != null)
    .map((t) => String(t.pkgId));
}

function examAccess(email, pkg) {
  const price = Number(pkg && pkg.price) || 0;
  if (!pkg) return { hasAccess: false };
  if (pkg.isFree || price <= 0) return { hasAccess: true, source: 'free', subscriptionIncluded: false };
  /* Əvvəl «alınmış paketlər» siyahısı CLIENT-DƏN gəlirdi: tələbə
     `purchasedIds: ['<pkgId>']` göndərib istənilən pullu paketə
     ödənişsiz giriş ala bilirdi. İndi siyahı serverdə, öz ödəniş
     tarixçəsindən qurulur. */
  if (purchasedPkgIds(email).indexOf(String(pkg.id)) >= 0) return { hasAccess: true, source: 'purchase', subscriptionIncluded: false };
  const pl = activePlan(email);
  if (pl && pl.role === 'student' && (pl.features || []).indexOf('exam_access') >= 0) {
    const inc = pl.tier === 'gold' ? (pkg.goldAccess !== false) : (pkg.silverAccess === true);
    if (inc) return { hasAccess: true, source: 'subscription', subscriptionIncluded: true, price };
  }
  return { hasAccess: false, source: null, price, subscriptionIncluded: false };
}

/* ---------------- ödənişlər ---------------- */
function payments(email) {
  const all = g(K.pays, []);
  return email ? all.filter((t) => t.user === low(email)) : all;
}

/* idempotent ödəniş yazısı — eyni idemKey iki dəfə ödəniş yaratmır */
function pay(email, tx, idemKey) {
  const all = g(K.pays, []);
  if (idemKey) {
    /* Axtarış QLOBAL idi: başqasının idemKey-ini bilən (və ya təsadüfən
       eyni açar göndərən) istifadəçi cavabda YAD əməliyyatı alırdı —
       e-poçt, məbləğ, paket adı sızırdı, üstəlik öz ödənişi yaranmırdı.
       Eyniləşdirmə artıq istifadəçiyə bağlıdır. */
    const dup = all.find((t) => t.idemKey === idemKey && low(t.user) === low(email));
    if (dup) return dup;
  }
  const rec = Object.assign(
    { id: rid('tx_'), user: low(email), date: iso(new Date()), idemKey: idemKey || null },
    tx
  );
  all.unshift(rec);
  ledger_.save('pay', all.slice(0, ledger_.LIMITS.pay));
  onPayment(rec);
  return rec;
}

/* ---------------- komissiya ---------------- */
const DEF_TIERS = [
  { id: 'starter', name: 'Starter', min: 1, max: 9, pct: 10, active: true, sort: 1 },
  { id: 'growth', name: 'Growth', min: 10, max: 24, pct: 12, active: true, sort: 2 },
  { id: 'pro', name: 'Pro', min: 25, max: 49, pct: 15, active: true, sort: 3 },
  { id: 'partner', name: 'Partner', min: 50, max: 99, pct: 20, active: true, sort: 4 },
  { id: 'elite', name: 'Elite', min: 100, max: null, pct: 25, active: true, sort: 5 }
];
const DEF_SET = { holdDays: 14, minPayout: 20, eligible: { subscription: true, exam: true } };

function tiers() {
  return g(K.tiers, DEF_TIERS).filter((t) => t.active !== false).sort((a, b) => a.sort - b.sort);
}
function settings() { return Object.assign({}, DEF_SET, g(K.set, {})); }
/* abtr_stuTeacher dəyəri: tək müəllim = string (geriyə uyğun), fənn-spesifik
   çoxlu müəllim = array. _teachersArr hər iki formanı emal edir (6.4). */
function _teachersArr(val) {
  if (!val) return [];
  if (Array.isArray(val)) return val.map(low).filter(Boolean);
  return [low(val)];
}
function teacherOf(stuEmail) { return _teachersArr(g(K.map, {})[low(stuEmail)])[0] || null; }
function studentsOf(teacherEmail) {
  const m = g(K.map, {}); const t = low(teacherEmail);
  return Object.keys(m).filter((s) => _teachersArr(m[s]).indexOf(t) >= 0);
}
/* Tələbə YENİ müəllimə bağlananda mövcud bağlantılar QORUNUR (fərqli fənn
   müəllimi üzərinə yazmır). Tək müəllim string, çox müəllim array saxlanır. */
function linkStudent(stuEmail, teacherEmail) {
  const m = g(K.map, {}); const s = low(stuEmail); const t = low(teacherEmail);
  /* ƏN SON bağlanan müəllim ÖNDƏ (primary/teacherOf) — köhnə «son qalib»
     semantikası qorunur; əvvəlki bağlantılar İTMİR (6.4 çoxlu müəllim). */
  const cur = _teachersArr(m[s]).filter((x) => x !== t);
  cur.unshift(t);
  m[s] = (cur.length === 1 ? cur[0] : cur);
  p(K.map, m);
}

function activePayingStudents(teacherEmail) {
  const out = {};
  studentsOf(teacherEmail).forEach((st) => {
    const s = getSub(st);
    const subActive = !!(s && s.status === 'active');
    const pays = payments(st);
    const recent = pays.filter((x) => x.type === 'exam' && Number(x.amount) > 0 && (Date.now() - new Date(x.date).getTime()) < 30 * 864e5);
    if (subActive || recent.length) {
      const last = pays.filter((x) => Number(x.amount) > 0)[0];
      out[st] = {
        email: st, subActive, lastPay: last ? last.date : null,
        lastType: subActive ? (((activePlan(st) || {}).tier === 'gold') ? 'Gold abunə' : 'Silver abunə') : 'Paket'
      };
    }
  });
  return Object.keys(out).map((k) => out[k]);
}

function tierOf(count) {
  let cur = null;
  tiers().forEach((t) => { if (count >= t.min && (t.max == null || count <= t.max)) cur = t; });
  return cur;
}
function currentRate(teacherEmail) {
  const n = activePayingStudents(teacherEmail).length;
  const t = tierOf(n);
  return { count: n, tier: t, pct: t ? t.pct : 0 };
}

function ledger() { return g(K.ledger, []); }
function putLedger(l) { ledger_.save('comm', l); }

function onPayment(tx) {
  if (!tx || !(Number(tx.amount) > 0) || tx.status !== 'ok') return;
  const set = settings();
  if (tx.type === 'subscription' && !set.eligible.subscription) return;
  if (tx.type === 'exam' && !set.eligible.exam) return;
  if (tx.type !== 'subscription' && tx.type !== 'exam') return;
  const teacher = teacherOf(tx.user);
  if (!teacher || teacher === tx.user) return;
  const L = ledger();
  if (L.some((c) => c.paymentId === tx.id)) return; /* idempotent */
  const rate = currentRate(teacher);
  if (!rate.tier) return;
  const amt = money(Number(tx.amount) * rate.pct / 100);
  const av = new Date(); av.setDate(av.getDate() + (set.holdDays || 14));
  L.unshift({
    id: rid('c_'), teacher, student: tx.user, paymentId: tx.id, paymentType: tx.type,
    label: tx.label || '', gross: Number(tx.amount), pct: rate.pct, amount: amt,
    status: 'pending', availableAt: iso(av), createdAt: iso(new Date())
  });
  putLedger(L);
}

function refreshLedger() {
  const L = ledger(); let ch = false;
  L.forEach((c) => {
    if (c.status === 'pending' && new Date(c.availableAt) <= new Date()) { c.status = 'available'; ch = true; }
  });
  if (ch) putLedger(L);
  return L;
}

function commissions(teacherEmail) {
  const t = low(teacherEmail);
  return refreshLedger().filter((c) => c.teacher === t);
}

function balance(teacherEmail) {
  const cs = commissions(teacherEmail);
  let pending = 0, available = 0, reserved = 0, paid = 0, lifetime = 0;
  cs.forEach((c) => {
    if (c.status === 'pending') pending += c.amount;
    else if (c.status === 'available') available += c.amount;
    else if (c.status === 'reserved') reserved += c.amount;
    else if (c.status === 'paid') paid += c.amount;
    if (c.status !== 'reversed') lifetime += c.amount;
  });
  return { pending: money(pending), available: money(available), reserved: money(reserved), paid: money(paid), lifetime: money(lifetime) };
}

function reverseByPayment(paymentId, reason) {
  const L = ledger(); let ch = false; const out = [];
  L.forEach((c) => {
    if (c.paymentId === paymentId && c.status !== 'reversed') {
      if (c.status === 'paid') { out.push({ id: c.id, blocked: true }); return; }
      c.status = 'reversed'; c.reversedAt = iso(new Date()); c.reverseReason = reason || 'refund';
      ch = true; out.push({ id: c.id, blocked: false });
    }
  });
  if (ch) putLedger(L);
  return out;
}

/* ---------------- əməliyyatlar ---------------- */

function subscribe(email, planCode, idemKey, opts) {
  const pl = plan(planCode);
  if (!pl || !pl.active) return { ok: false, err: 'plan_inactive' };
  const now = new Date();
  const cur = getSub(email);
  /* ADMIN HƏDİYYƏSİ: admin premiumu əl ilə verəndə REAL pul hərəkəti YOXDUR.
     Ödəniş 0 ₼ yazılır, grantedByAdmin işarələnir — tələbə tarixçəsində və
     maliyyə hesabatında «25 ₼ · Uğurlu» kimi yox, «0 ₼ · Admin verib» kimi
     görünür və gəlirə/komissiyaya SAYILMIR. */
  const grantedBy = opts && opts.grantedBy ? String(opts.grantedBy).toLowerCase() : null;
  const listPrice = Number(pl.price) || 0;
  const paidAmount = grantedBy ? 0 : listPrice;
  const sub = {
    planCode,
    priceAtStart: paidAmount,                      /* AUDIT-007; admin hədiyyəsində 0 */
    currency: pl.currency || 'AZN',
    status: 'active',
    startedAt: (cur && cur.startedAt) || iso(now),
    periodStart: iso(now),
    periodEnd: iso(addMonth(now)),
    cancelAtPeriodEnd: false, cancelledAt: null,
    grantedByAdmin: !!grantedBy, grantedBy: grantedBy, listPrice: listPrice,
    prevPlan: (cur && cur.status === 'active' && cur.planCode !== planCode) ? cur.planCode : null,
    nextPlan: null
  };
  putSub(email, sub);
  /* qiymət client-dən DEYİL, plandan (AUDIT-003) */
  const txRec = { type: 'subscription',
    label: pl.name + (grantedBy ? ' — admin tərəfindən verildi' : ' — aylıq abunə'),
    amount: paidAmount, status: 'ok' };
  if (grantedBy) { txRec.grantedByAdmin = true; txRec.grantedBy = grantedBy; txRec.listPrice = listPrice; }
  const tx = pay(email, txRec, idemKey);
  audit('system', low(email), 'subscribe', cur || null, { planCode, price: paidAmount, grantedBy: grantedBy });
  return { ok: true, sub, payment: tx };
}

function buyPackage(email, pkgId, idemKey) {
  const admin = g('abtr_admin', {}) || {};
  const pkgs = admin.admPkgs || [];
  const pkg = pkgs.find((x) => String(x.id) === String(pkgId));
  if (!pkg) return { ok: false, err: 'pkg_not_found' };
  const price = Number(pkg.price) || 0;
  if (price <= 0) return { ok: true, free: true };
  const tx = pay(email, { type: 'exam', label: (pkg.title || pkg.name || 'Paket'), amount: price, status: 'ok', pkgId: pkg.id }, idemKey);
  return { ok: true, payment: tx, pkg: { id: pkg.id, price } };
}

function cancel(email) {
  const s = getSub(email);
  if (!s || s.status !== 'active') return { ok: false, err: 'no_active_sub' };
  s.cancelAtPeriodEnd = true; s.cancelledAt = iso(new Date());
  putSub(email, s);
  audit('system', low(email), 'cancel', null, { at: s.cancelledAt });
  return { ok: true, sub: s };
}

/* Adminin «Ləğv» düyməsi DƏRHAL təsir etməlidir (təsdiq mətni də bunu vəd edir).
   cancel() isə dövr sonuna planlaşdırır — status «active» qalır, ona görə
   panel yenilənəndə premium geri qayıdırdı. */
function cancelNow(email) {
  const s = getSub(email);
  if (!s || s.status !== 'active') return { ok: false, err: 'no_active_sub' };
  const now = iso(new Date());
  s.status = 'cancelled'; s.cancelAtPeriodEnd = false;
  s.cancelledAt = now; s.periodEnd = now;
  putSub(email, s);
  audit('system', low(email), 'cancel_now', null, { at: now });
  return { ok: true, sub: s };
}

/* Bərpa YALNIZ planlaşdırılmış ləğvi geri alır. Abunəlik artıq bitibsə
   (status 'cancelled' / 'expired') bayrağı götürmək HEÇ NƏ dəyişmir —
   əvvəl bu halda da { ok: true } qaytarılırdı və istifadəçi bərpa
   olunduğunu sanırdı, premium isə bağlı qalırdı. */
function resume(email) {
  const s = getSub(email);
  if (!s) return { ok: false, err: 'no_sub' };
  if (s.status !== 'active') return { ok: false, err: 'sub_ended', status: s.status };
  if (!s.cancelAtPeriodEnd) return { ok: true, sub: s };      /* onsuz da aktivdir */
  s.cancelAtPeriodEnd = false; s.cancelledAt = null;
  putSub(email, s);
  audit('system', low(email), 'resume', null, { at: iso(new Date()) });
  return { ok: true, sub: s };
}

function scheduleDowngrade(email, planCode) {
  const s = getSub(email);
  if (!s || s.status !== 'active') return { ok: false };
  s.nextPlan = planCode; putSub(email, s);
  return { ok: true, sub: s };
}

/* refund — komissiya reversal-ı işə salır (AUDIT-006) */
function refund(paymentId, reason, adminId, partialAmount) {
  const all = g(K.pays, []);
  const src = all.find((t) => t.id === paymentId);
  if (!src || src.refunded) return { ok: false, err: 'not_found_or_refunded' };
  const full = Math.abs(Number(src.amount) || 0);
  const amt = (partialAmount != null && Number(partialAmount) > 0) ? Math.min(Number(partialAmount), full) : full;
  const isPartial = amt < full;

  src.refunded = true; src.refundedAt = iso(new Date());
  src.refundPartial = isPartial; src.refundAmount = amt;
  all.unshift({
    id: rid('rf_'), user: src.user, date: iso(new Date()), type: src.type,
    label: (isPartial ? 'Qismən refund — ' : 'Refund — ') + (src.label || ''),
    amount: -amt, status: 'refunded', refundOf: paymentId, partial: isPartial, reason: reason || ''
  });
  ledger_.save('pay', all.slice(0, ledger_.LIMITS.pay));

  const reversed = reverseByPayment(paymentId, reason);
  audit(adminId || 'admin', src.user, 'refund', { paymentId, amount: src.amount }, { reason: reason || '', commissionsReversed: reversed.length });

  if (src.type === 'subscription' && !isPartial) {
    const s = getSub(src.user);
    if (s && s.status === 'active') { s.status = 'refunded'; s.cancelledAt = iso(new Date()); putSub(src.user, s); }
  }
  return { ok: true, reversed };
}

/* payout: sorğu → komissiyalar 'reserved' (AUDIT-005)
   Status adları data-layer.js/UI ilə eynidir: 'pending' | 'paid' | 'rejected' */
function payouts(teacherEmail) {
  const t = low(teacherEmail);
  return g(K.payouts, []).filter((x) => x.teacher === t);
}

function requestPayout(teacherEmail, amount) {
  const t = low(teacherEmail);
  const set = settings();
  const b = balance(t);
  if (b.available < (set.minPayout || 20)) return { ok: false, err: 'min', min: set.minPayout };

  const all = g(K.payouts, []);
  if (all.some((x) => x.teacher === t && x.status === 'pending')) return { ok: false, err: 'pending_exists' };

  const want = amount != null ? money(Math.min(Number(amount), b.available)) : b.available;
  if (want <= 0) return { ok: false, err: 'no_balance' };

  const pid = 'po' + Date.now();
  const L = ledger();
  let acc = 0;
  L.forEach((c) => {
    if (c.teacher !== t || c.status !== 'available') return;
    if (acc >= want) return;
    c.status = 'reserved'; c.payoutId = pid; acc = money(acc + c.amount);
  });
  putLedger(L);

  all.unshift({ id: pid, teacher: t, amount: money(acc), status: 'pending', requestedAt: iso(new Date()) });
  ledger_.save('payout', all);
  audit('system', t, 'payout_request', null, { amount: money(acc) });
  return { ok: true, amount: money(acc), payout: all[0] };
}

/* admin təsdiq/rədd (AUDIT-005) */
function setPayout(id, status, adminId) {
  const all = g(K.payouts, []);
  const po = all.find((x) => x.id === id);
  if (!po) return { ok: false, err: 'not_found' };
  if (po.status !== 'pending') return { ok: false, err: 'already_' + po.status };
  if (!['paid', 'rejected', 'cancelled'].includes(status)) return { ok: false, err: 'bad_status' };

  po.status = status;
  po[status + 'At'] = iso(new Date());
  po.adminId = adminId || 'admin';

  const L = ledger(); let ch = false;
  L.forEach((c) => {
    if (c.payoutId !== id) return;
    if (status === 'paid' && c.status === 'reserved') { c.status = 'paid'; c.paidAt = iso(new Date()); ch = true; }
    else if ((status === 'rejected' || status === 'cancelled') && c.status === 'reserved') {
      /* rədd → komissiyalar available-a QAYIDIR, pul yoxa çıxmır */
      c.status = 'available'; c.payoutId = null; ch = true;
    }
  });
  if (ch) putLedger(L);
  ledger_.save('payout', all);
  audit(adminId || 'admin', po.teacher, 'payout_' + status, null, { amount: po.amount });
  return { ok: true, payout: po };
}

function stats() {
  const all = subs();
  const out = { active: 0, mrr: 0, byTier: { silver: 0, gold: 0 }, byRole: { student: 0, teacher: 0 }, cancelling: 0, expired: 0, rows: [] };
  Object.keys(all).forEach((em) => {
    const s = all[em];
    const pl = plan(s.planCode);
    if (!pl) return;
    const active = s.status === 'active' && (!s.periodEnd || new Date(s.periodEnd) >= new Date());
    const price = (s.priceAtStart != null ? Number(s.priceAtStart) : Number(pl.price)) || 0;
    if (active) {
      out.active++; out.mrr += price;
      out.byTier[pl.tier] = (out.byTier[pl.tier] || 0) + 1;
      out.byRole[pl.role] = (out.byRole[pl.role] || 0) + 1;
      if (s.cancelAtPeriodEnd) out.cancelling++;
    } else if (s.status === 'expired') out.expired++;
    out.rows.push({
      email: em, plan: pl.name, code: pl.code, tier: pl.tier, role: pl.role,
      startedAt: s.startedAt || null, price, status: active ? 'active' : s.status,
      periodEnd: s.periodEnd, cancelAtPeriodEnd: !!s.cancelAtPeriodEnd
    });
  });
  out.mrr = money(out.mrr);
  return out;
}

module.exports = {
  K, plans, plan, getSub, putSub, activePlan, hasFeature, examAccess, purchasedPkgIds,
  payments, pay, subscribe, buyPackage, cancel, cancelNow, resume, scheduleDowngrade, refund,
  tiers, settings, teacherOf, studentsOf, linkStudent, activePayingStudents,
  tierOf, currentRate, commissions, balance, reverseByPayment,
  payouts, requestPayout, setPayout, stats, audit, auditFail, refreshLedger
};
