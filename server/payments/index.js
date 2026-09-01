'use strict';
/* =========================================================================
   Ödəniş nüvəsi — provayderdən ASILI OLMAYAN qat
   -------------------------------------------------------------------------
   Düzgün vəziyyət maşını (provayderdən asılı olmayaraq eynidir):

     created ──▶ pending ──▶ paid       (provayder TƏSDİQLƏYİR → abunəlik açılır)
                    │
                    ├──────▶ failed     (uğursuz / imtina)
                    └──────▶ expired    (vaxt bitdi)
                 paid ──────▶ refunded  (geri qaytarma)

   ƏSAS QAYDA: abunəlik/paket YALNIZ provayderin təsdiqindən sonra açılır.
   Client-in «ödədim» deməsi heç nə ifadə etmir.

   Provayder adapteri (məs. yigim.js) yalnız 3 şey bilir:
     createPayment()  — provayderdə ödəniş yaradır, ödəniş səhifəsinin URL-i
     verifyCallback() — gələn callback-in İMZASINI yoxlayır
     parseCallback()  — callback-i {orderId, status, amount} formasına çevirir
   ========================================================================= */

const crypto = require('crypto');
const store = require('../store');
const billing = require('../billing');
const { config } = require('../config');

const K_ORDERS = 'abtr_payOrders';

const iso = (d) => d.toISOString();
const money = (x) => Math.round(Number(x) * 100) / 100;
const low = (x) => String(x || '').trim().toLowerCase();

/* ---------------- provayder registri ---------------- */
const providers = {
  /* Ödəniş söndürülüb — pullu axınlar bağlıdır */
  none: require('./none'),
  /* Provayder qoşulana qədər inkişaf/demo rejimi (dərhal təsdiq) */
  manual: require('./manual'),
  /* Yığım (yigim.az) — müqavilədən sonra doldurulacaq */
  yigim: require('./yigim')
};

function provider() {
  const name = config.PAYMENT_PROVIDER || 'none';
  const p = providers[name];
  if (!p) throw new Error('Naməlum ödəniş provayderi: ' + name);
  return p;
}
function providerName() { return config.PAYMENT_PROVIDER || 'none'; }

/* ---------------- sifarişlər ---------------- */
function orders() { return store.readJSON(K_ORDERS, [], null, false) || []; }
function saveOrders(list) { store.writeJSON(K_ORDERS, list.slice(0, 5000), null, false); }
function findOrder(orderId) { return orders().find((o) => o.orderId === orderId) || null; }

function putOrder(order) {
  const list = orders();
  const i = list.findIndex((o) => o.orderId === order.orderId);
  if (i >= 0) list[i] = order; else list.unshift(order);
  saveOrders(list);
  return order;
}

function newOrderId() {
  /* Provayderə göndərilən sifariş nömrəsi — təxmin edilə bilməz */
  return 'ABTR-' + Date.now().toString(36).toUpperCase() + '-' + crypto.randomBytes(4).toString('hex').toUpperCase();
}

/* ---------------- 1) Ödəniş başlat ----------------
   Qiymət SERVERDƏ hesablanır — client-dən heç vaxt qəbul edilmir. */
async function startPayment({ user, kind, planCode, pkgId, returnUrl }) {
  if (!user) return { ok: false, err: 'unauthorized' };

  let amount = 0, label = '', currency = 'AZN', meta = {};

  if (kind === 'subscription') {
    const pl = billing.plan(planCode);
    if (!pl || !pl.active) return { ok: false, err: 'plan_inactive' };
    if (pl.role !== user.role && user.role !== 'admin') return { ok: false, err: 'plan_role_mismatch' };
    amount = money(pl.price);
    currency = pl.currency || 'AZN';
    label = pl.name + ' — aylıq abunə';
    meta = { planCode: pl.code, tier: pl.tier };
  } else if (kind === 'exam') {
    const admin = store.readJSON('abtr_admin', {}, null, false) || {};
    const pkg = (admin.admPkgs || []).find((x) => String(x.id) === String(pkgId));
    if (!pkg) return { ok: false, err: 'pkg_not_found' };
    amount = money(pkg.price);
    if (!(amount > 0)) return { ok: false, err: 'pkg_is_free' };
    label = pkg.title || pkg.name || 'Sınaq paketi';
    meta = { pkgId: pkg.id };
  } else {
    return { ok: false, err: 'bad_kind' };
  }

  if (!(amount > 0)) return { ok: false, err: 'zero_amount' };

  const order = {
    orderId: newOrderId(),
    provider: providerName(),
    user: low(user.email),
    userId: user.id,
    kind, label, amount, currency, meta,
    status: 'created',
    createdAt: iso(new Date()),
    /* 30 dəqiqə ərzində ödənilməzsə expired */
    expiresAt: iso(new Date(Date.now() + 30 * 60 * 1000)),
    attempts: []
  };
  putOrder(order);

  let res;
  try {
    res = await provider().createPayment(order, { returnUrl });
  } catch (e) {
    console.error('[pay] createPayment xətası:', e.message);
    order.status = 'failed';
    order.error = 'provider_error';
    putOrder(order);
    return { ok: false, err: 'provider_error' };
  }

  if (!res || !res.ok) {
    order.status = 'failed';
    order.error = (res && res.err) || 'provider_rejected';
    putOrder(order);
    return { ok: false, err: order.error };
  }

  order.status = 'pending';
  order.providerRef = res.providerRef || null;
  order.payUrl = res.payUrl || null;
  putOrder(order);

  return {
    ok: true,
    orderId: order.orderId,
    payUrl: order.payUrl,          /* client bu URL-ə yönləndirilir */
    amount: order.amount,
    currency: order.currency,
    /* Provayder yoxdursa (manual) dərhal təsdiqlənə bilər */
    autoConfirmed: !!res.autoConfirm
  };
}

/* ---------------- 2) Təsdiq (callback / webhook) ----------------
   İdempotentdir: eyni sifariş iki dəfə təsdiqlənsə ikinci dəfə heç nə etmir. */
function confirmPayment(orderId, { status, amount, providerRef, raw }) {
  const order = findOrder(orderId);
  if (!order) return { ok: false, err: 'order_not_found' };

  order.attempts.push({ at: iso(new Date()), status, amount, providerRef });

  /* Artıq yekunlaşıb — idempotent cavab */
  if (order.status === 'paid') { putOrder(order); return { ok: true, already: true, order }; }
  if (order.status === 'refunded') { putOrder(order); return { ok: true, already: true, order }; }

  if (status !== 'paid') {
    order.status = status === 'expired' ? 'expired' : 'failed';
    order.closedAt = iso(new Date());
    putOrder(order);
    return { ok: true, order };
  }

  /* Məbləğ uyğunluğu — provayder fərqli məbləğ təsdiqləyibsə qəbul etmə */
  if (amount != null && money(amount) !== money(order.amount)) {
    order.status = 'failed';
    order.error = 'amount_mismatch';
    order.closedAt = iso(new Date());
    putOrder(order);
    billing.audit('system', order.user, 'payment_amount_mismatch',
      { expected: order.amount }, { got: amount, orderId });
    return { ok: false, err: 'amount_mismatch' };
  }

  /* --- BURADA və yalnız burada məhsul verilir --- */
  order.status = 'paid';
  order.paidAt = iso(new Date());
  order.providerRef = providerRef || order.providerRef;
  putOrder(order);

  let result;
  if (order.kind === 'subscription') {
    /* idemKey = orderId → təkrar webhook dublikat ödəniş yaratmır */
    result = billing.subscribe(order.user, order.meta.planCode, order.orderId);
  } else {
    result = billing.buyPackage(order.user, order.meta.pkgId, order.orderId);
  }

  billing.audit('system', order.user, 'payment_confirmed',
    null, { orderId, provider: order.provider, amount: order.amount, kind: order.kind });

  return { ok: true, order, result };
}

/* ---------------- 3) Vaxtı keçmiş sifarişləri bağla ---------------- */
function expireStale() {
  const list = orders();
  const now = Date.now();
  let n = 0;
  list.forEach((o) => {
    if ((o.status === 'pending' || o.status === 'created') && new Date(o.expiresAt).getTime() < now) {
      o.status = 'expired';
      o.closedAt = iso(new Date());
      n++;
    }
  });
  if (n) saveOrders(list);
  return n;
}

/* ---------------- 4) Sorğu ---------------- */
function orderStatus(user, orderId) {
  const o = findOrder(orderId);
  if (!o) return { ok: false, err: 'not_found' };
  if (o.user !== low(user.email) && user.role !== 'admin') return { ok: false, err: 'forbidden' };
  return {
    ok: true,
    orderId: o.orderId, status: o.status, amount: o.amount,
    currency: o.currency, kind: o.kind, label: o.label,
    payUrl: o.payUrl, createdAt: o.createdAt, paidAt: o.paidAt || null
  };
}

function listOrders(filter) {
  let list = orders();
  if (filter && filter.user) list = list.filter((o) => o.user === low(filter.user));
  if (filter && filter.status) list = list.filter((o) => o.status === filter.status);
  return list;
}

module.exports = {
  providers, provider, providerName,
  startPayment, confirmPayment, expireStale,
  orderStatus, listOrders, findOrder, orders, putOrder, newOrderId,
  K_ORDERS
};
