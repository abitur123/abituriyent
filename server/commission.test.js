'use strict';
/* =========================================================================
   PART 15 — Müəllim komissiyası: formul, uyğun tranzaksiya, reversal, payout,
   dublikat və ledger bütövlüyü. DUBLİKAT LEDGER YOX — mövcud billing.js.
   ========================================================================= */
const store = require('./store');
const billing = require('./billing');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\n  Müəllim komissiyası (PART 15)\n  ' + '─'.repeat(52));

/* Admin UI mənbə yoxlamaları */
{
  const fs = require('fs'); const path = require('path');
  const adm = fs.readFileSync(path.join(__dirname, '..', 'Admin.dc.html'), 'utf8');
  ok('Admin: «Müəllim komissiyası» naviqasiyası var', adm.indexOf("id:'commission'") >= 0);
  ok('Admin: komissiya ekranı render olunur', /showCommission/.test(adm));
  ok('Admin: komissiya ledger (abtr_commTx) oxunur', /abtr_commTx/.test(adm) && /commLedgerRows/.test(adm));
  ok('Admin: payout təsdiq/rədd (setPayout, mövcud axın)', /approvePayout/.test(adm) && /rejectPayout/.test(adm) && /AbtrEarn/.test(adm));
  ok('Admin: dublikat ledger YARATMIR (yalnız oxuma)', adm.indexOf("setItem('abtr_commTx") < 0);
  const srv = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  ok('server: payout/set payouts.approve icazəsi tələb edir',
    /payout\/set[\s\S]{0,300}payouts\.approve/.test(srv));
}

store.runInContext(() => {
  const T = 'teach@x.az', S = 'stud@x.az';
  store.writeJSON('abtr_commTiers', [{ id:'t1', name:'T1', min:1, max:null, pct:10, active:true, sort:1 }], null, false);
  store.writeJSON('abtr_commSettings', { holdDays:0, minPayout:1, eligible:{ subscription:true, exam:true } }, null, false);
  store.writeJSON('abtr_stuTeacher', { [S]: T }, null, false);
  store.writeJSON('abtr_subPlans', [{ code:'gold_s', name:'Gold', price:20, currency:'AZN', role:'student', tier:'gold', active:true, features:['exam_access'] }], null, false);
  store.writeJSON('abtr_subs', {}, null, false);
  store.writeJSON('abtr_payTx', [], null, false);
  store.writeJSON('abtr_commTx', [], null, false);
  store.writeJSON('abtr_payouts', [], null, false);

  /* Saxlama müddətini geri çəkmək üçün köməkçi (billing holdDays=0-ı 14 sayır) */
  const makeAvailable = () => { const raw = store.readJSON('abtr_commTx', [], null, false);
    raw.forEach(c => { if (c.status==='pending') c.availableAt = new Date(0).toISOString(); });
    store.writeJSON('abtr_commTx', raw, null, false); };

  /* UYĞUN TRANZAKSİYA → komissiya (abunə 20 ₼ × 10% = 2 ₼) */
  const sub = billing.subscribe(S, 'gold_s', 'idem-sub1');
  ok('abunə ödənişi yaranır', sub.ok && sub.payment);
  let L = billing.commissions(T);
  ok('uyğun tranzaksiya komissiya yaradır', L.length === 1, L.length);
  ok('FORMUL: 20 × 10% = 2 ₼', L[0] && L[0].amount === 2, L[0] && L[0].amount);
  ok('komissiya müəllimə bağlıdır', L[0].teacher === T && L[0].student === S);
  ok('yeni komissiya başda PENDING (saxlama müddəti)', L[0].status === 'pending', L[0].status);

  /* DUBLİKAT — eyni idemKey ikinci ödəniş/komissiya yaratmır (idempotent) */
  billing.subscribe(S, 'gold_s', 'idem-sub1');
  ok('dublikat idemKey ikinci komissiya YARATMIR', billing.commissions(T).length === 1);

  /* Saxlama müddəti keçir → pending → available */
  makeAvailable();
  L = billing.commissions(T);
  ok('saxlama müddəti keçəndə pending → available', L[0].status === 'available', L[0].status);

  /* BALANS aqreqatı */
  const bal = billing.balance(T);
  ok('balans: available = 2 ₼', bal.available === 2, bal);

  /* PAYOUT: available → reserved → paid */
  const po = billing.requestPayout(T, 2);
  ok('payout sorğusu komissiyanı reserved edir', po.ok && billing.commissions(T)[0].status === 'reserved', po);
  ok('payout statusu pending', billing.payouts(T)[0].status === 'pending');
  const setP = billing.setPayout(po.payout.id, 'paid', 'admin@x.az');
  ok('payout «paid» → komissiya paid', setP.ok && billing.commissions(T)[0].status === 'paid');
  ok('paid komissiya balansda paid-ə düşür', billing.balance(T).paid === 2);

  /* PAID komissiya REVERSAL-dan QORUNUR (pul köçürülüb) */
  const rev1 = billing.reverseByPayment(sub.payment.id, 'refund-test');
  ok('paid komissiya reversal-da BLOKLANIR', Array.isArray(rev1) && rev1.some(x => x.blocked === true), rev1);
  ok('paid komissiya reversal-dan sonra PAID qalır', billing.commissions(T)[0].status === 'paid');

  /* İKİNCİ komissiya (available) — REVERSAL geri alır */
  const sub2 = billing.subscribe(S, 'gold_s', 'idem-sub2');
  let L2 = billing.commissions(T);
  ok('ikinci ödəniş yeni komissiya yaradır', L2.length === 2);
  const newC = L2.find(c => c.paymentId === sub2.payment.id);
  ok('yeni komissiya reversal-a uyğun (pending/available)', newC && (newC.status === 'pending' || newC.status === 'available'), newC && newC.status);
  const rev2 = billing.reverseByPayment(sub2.payment.id, 'refund-2');
  ok('available komissiya REVERSAL ilə geri alınır', rev2.some(x => !x.blocked));
  const afterRev = billing.commissions(T).find(c => c.paymentId === sub2.payment.id);
  ok('geri alınan komissiya status=reversed', afterRev && afterRev.status === 'reversed');
  ok('reversed komissiya lifetime-dan çıxır', billing.balance(T).lifetime === 2, billing.balance(T));

  /* PAYOUT REJECT: reserved → available (pul köçürülmür) */
  store.writeJSON('abtr_commTx', [{ id:'c_rej', teacher:T, student:S, paymentId:'p_rej', paymentType:'exam', gross:10, pct:10, amount:1, status:'available', availableAt:new Date(0).toISOString(), createdAt:new Date().toISOString() }], null, false);
  store.writeJSON('abtr_payouts', [], null, false);
  const po2 = billing.requestPayout(T, 1);
  ok('ikinci payout sorğusu (yeni available)', po2.ok);
  const rej = billing.setPayout(po2.payout.id, 'rejected', 'admin@x.az');
  ok('payout rədd → komissiya yenidən available', rej.ok && billing.commissions(T).find(c=>c.id==='c_rej').status === 'available');

  /* ADMIN HƏDİYYƏSİ komissiya YARATMIR (0 ₼ ödəniş — real pul yoxdur) */
  const cBefore = billing.commissions(T).length;
  billing.subscribe(S, 'gold_s', 'admin_grant_1', { grantedBy: 'admin@x.az' });
  ok('admin grant (0 ₼) müəllimə komissiya YARATMIR', billing.commissions(T).length === cBefore, { before: cBefore, after: billing.commissions(T).length });

  /* LEDGER BÜTÖVLÜYÜ: unikal id, mənfi balans yox */
  const all = store.readJSON('abtr_commTx', [], null, false);
  const ids = all.map(c => c.id);
  ok('ledger id-ləri unikaldır', new Set(ids).size === ids.length);
  ok('bütün komissiya məbləğləri mənfi deyil', all.every(c => (Number(c.amount)||0) >= 0));

  console.log('  ' + '─'.repeat(52));
  console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
  process.exit(fail ? 1 : 0);
});
