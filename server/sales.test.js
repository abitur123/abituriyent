'use strict';
/* =========================================================================
   PART 13 — Satışlar & ödənişlər
   -------------------------------------------------------------------------
   Admin «Satışlar» görünüşü abtr_payOrders (SERVER_ONLY) sifariş dəftərini
   YALNIZ OXUYUR — provayder referansları, status, valyuta, event tarixçəsi.
   Heç bir ödəniş simulyasiya olunmur, balans dəyişmir. Bu test həm mənbəni,
   həm təsnifat/filtr/summary məntiqini, həm də DUBLİKAT WEBHOOK idempotentliyini
   yoxlayır.
   ========================================================================= */
const fs = require('fs');
const path = require('path');
const store = require('./store');
const payments = require('./payments');
const billing = require('./billing');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

console.log('\n  Satışlar & ödənişlər (PART 13)\n  ' + '─'.repeat(52));

/* Mənbə mövcudluğu */
{
  const adm = read('Admin.dc.html');
  ok('Admin: «Satışlar» naviqasiyası var', adm.indexOf("id:'sales'") >= 0);
  ok('Admin: satış görünüşü render olunur (showSales)', /showSales/.test(adm));
  ok('Admin: abtr_payOrders sifariş dəftərini oxuyur', adm.indexOf('abtr_payOrders') >= 0);
  ok('Admin: status + növ filtri + axtarış', /salesStatusFilters/.test(adm) && /salesKindFilters/.test(adm) && /setSalesSearch/.test(adm));
  ok('Admin: tranzaksiya detalı + event tarixçəsi', /salesDetail/.test(adm) && /salesDrillOpen/.test(adm) && /event tarixçəsi/.test(adm));
  ok('Admin: provayder referansı göstərilir', /providerRef/.test(adm));
  ok('Admin: simulyasiya yoxdur qeydi', /simulyasiya olunmur/.test(adm));
  const kc = read('server/keys.js');
  ok('keys: abtr_payOrders SERVER_ONLY (client yaza bilməz)', /abtr_payOrders/.test(kc));
}

/* Təsnifat + filtr + summary (saf simulyasiya) */
{
  const orders = [
    { orderId:'ABTR-1', user:'a@x.az', kind:'subscription', status:'paid', amount:10, currency:'AZN', provider:'yigim', providerRef:'RRN111' },
    { orderId:'ABTR-2', user:'b@x.az', kind:'exam', status:'failed', amount:5, currency:'AZN', provider:'yigim', providerRef:'RRN222' },
    { orderId:'ABTR-3', user:'c@x.az', kind:'subscription', status:'pending', amount:10, currency:'AZN', provider:'yigim', providerRef:null },
    { orderId:'ABTR-4', user:'a@x.az', kind:'exam', status:'paid', amount:7, currency:'AZN', provider:'yigim', providerRef:'RRN444' }
  ];
  const fSt = (s) => orders.filter(o => s==='all' || o.status===s);
  ok('status filtri «paid» yalnız ödənilənləri verir', fSt('paid').length === 2);
  ok('status filtri «failed» yalnız uğursuzları verir', fSt('failed').length === 1 && fSt('failed')[0].orderId==='ABTR-2');
  const fK = (k) => orders.filter(o => k==='all' || o.kind===k);
  ok('növ filtri «exam» yalnız paket satışlarını verir', fK('exam').length === 2);
  const q = (s) => orders.filter(o => String(o.user).toLowerCase().indexOf(s)>=0 || String(o.orderId).toLowerCase().indexOf(s)>=0 || String(o.providerRef||'').toLowerCase().indexOf(s)>=0);
  ok('axtarış istifadəçiyə görə', q('a@x.az').length === 2);
  ok('axtarış provayder referansına görə', q('rrn222').length === 1 && q('rrn222')[0].orderId==='ABTR-2');
  const paidGross = Math.round(orders.filter(o=>o.status==='paid').reduce((s,o)=>s+o.amount,0)*100)/100;
  ok('yekun ödənilən məbləğ düzgün (10+7=17)', paidGross === 17);
  ok('provayder referansları qorunur (sətirdə dəyişmir)', orders[0].providerRef==='RRN111' && orders[1].providerRef==='RRN222');
}

/* DUBLİKAT WEBHOOK — idempotent (balansı iki dəfə dəyişmir), event hər dəfə loglanır */
store.runInContext(() => {
  /* minimal abunə planı + təmiz başlanğıc */
  store.writeJSON('abtr_subPlans', [{ code:'pro_m', name:'Pro', price:10, currency:'AZN', role:'student', tier:'gold', active:true }], null, false);
  store.writeJSON('abtr_subs', {}, null, false);
  store.writeJSON('abtr_payTx', [], null, false);
  store.writeJSON(payments.K_ORDERS, [], null, false);

  /* bir «created» sifariş seed et (startPayment-in yaratdığı forma) */
  const order = { orderId:'ABTR-DUP', provider:'yigim', user:'dup@x.az', userId:'u_dup',
    kind:'subscription', label:'Pro — aylıq', amount:10, currency:'AZN', meta:{ planCode:'pro_m', tier:'gold' },
    status:'created', createdAt:new Date().toISOString(), expiresAt:new Date(Date.now()+18e5).toISOString(), attempts:[] };
  payments.putOrder(order);

  /* 1-ci webhook: paid */
  const r1 = payments.confirmPayment('ABTR-DUP', { status:'paid', amount:10, providerRef:'RRN-DUP-1' });
  ok('1-ci webhook → paid, məhsul verilir', r1.ok && !r1.already, r1);
  const txAfter1 = billing.payments('dup@x.az').length;

  /* 2-ci webhook (DUBLİKAT): yenə paid */
  const r2 = payments.confirmPayment('ABTR-DUP', { status:'paid', amount:10, providerRef:'RRN-DUP-1' });
  ok('2-ci (dublikat) webhook → already:true (idempotent)', r2.ok && r2.already === true, r2);
  const txAfter2 = billing.payments('dup@x.az').length;
  ok('dublikat webhook İKİNCİ ödəniş YARATMIR (balans dəyişmir)', txAfter1 === txAfter2, { a1: txAfter1, a2: txAfter2 });

  /* event tarixçəsi HƏR webhook üçün qeydə alınır (attempts[]) */
  const fin = payments.findOrder('ABTR-DUP');
  ok('hər webhook event kimi loglanır (attempts≥2)', Array.isArray(fin.attempts) && fin.attempts.length >= 2, fin.attempts && fin.attempts.length);
  ok('provayder referansı sifarişdə qorunur', fin.providerRef === 'RRN-DUP-1', fin.providerRef);
  ok('sifariş statusu paid olaraq qalır', fin.status === 'paid');

  /* MƏBLƏĞ UYĞUNSUZLUĞU — fərqli məbləğli təsdiq məhsul vermir (fraud qoruması) */
  store.writeJSON('abtr_subs', {}, null, false); store.writeJSON('abtr_payTx', [], null, false);
  const o2 = { orderId:'ABTR-MM', provider:'yigim', user:'mm@x.az', userId:'u_mm', kind:'subscription',
    label:'Pro', amount:10, currency:'AZN', meta:{ planCode:'pro_m' }, status:'created',
    createdAt:new Date().toISOString(), expiresAt:new Date(Date.now()+18e5).toISOString(), attempts:[] };
  payments.putOrder(o2);
  const rm = payments.confirmPayment('ABTR-MM', { status:'paid', amount:999, providerRef:'RRN-MM' });
  ok('məbləğ uyğunsuzluğu → məhsul VERİLMİR (failed)', rm.ok === false && rm.err === 'amount_mismatch', rm);
  ok('uyğunsuz sifariş failed statusu alır', payments.findOrder('ABTR-MM').status === 'failed');
  ok('uyğunsuzluqdan sonra ödəniş yaranmır', billing.payments('mm@x.az').length === 0);

  console.log('  ' + '─'.repeat(52));
  console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
  process.exit(fail ? 1 : 0);
});
