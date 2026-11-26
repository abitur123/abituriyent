'use strict';
/* =========================================================================
   PART 16 — Maliyyə uzlaşması (nəzarətli test qeydləri ilə)
   Uyğunlaşdırma, uyğunsuz qeydlər, dublikatlar, refund, reversal, komissiya,
   hesabat dəqiqliyi. Maliyyə qeydləri DƏYİŞMİR (yalnız-oxuma aşkarlama).
   ========================================================================= */
const R = require('./reconcile');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\n  Maliyyə uzlaşması (PART 16)\n  ' + '─'.repeat(52));

/* === 1) Təmiz uyğunluq === */
{
  const orders = [{ orderId: 'O1', user: 'a@x.az', amount: 10, status: 'paid', providerRef: 'R1', kind: 'subscription' }];
  const pays = [{ id: 'tx1', user: 'a@x.az', idemKey: 'O1', amount: 10, status: 'ok', type: 'subscription' }];
  const prov = [{ orderId: 'O1', reference: 'R1', amount: 10, status: 'paid' }];
  const res = R.reconcile(orders, pays, prov, {});
  ok('təmiz uyğunluq → 1 matched, 0 problem', res.matched.length === 1 && res.counts.issues === 0);
}

/* === 2) Uyğunsuz daxili (provayderdə yoxdur) === */
{
  const orders = [{ orderId: 'O2', user: 'b@x.az', amount: 15, status: 'paid' }];
  const pays = [{ id: 'tx2', user: 'b@x.az', idemKey: 'O2', amount: 15, status: 'ok' }];
  const res = R.reconcile(orders, pays, [], {});
  ok('daxili paid, provayder yox → unmatchedInternal', res.unmatchedInternal.length === 1 && res.counts.issues === 1);
}

/* === 3) Sifariş ödənildi, ledgerdə ödəniş yoxdur → status uyğunsuzluğu === */
{
  const orders = [{ orderId: 'O3', user: 'c@x.az', amount: 20, status: 'paid' }];
  const res = R.reconcile(orders, [], [], {});
  ok('paid sifariş, ödəniş yazısı yoxdur → noPayTx status discrepancy',
    res.statusDiscrepancies.some(d => d.ref === 'noPayTx:O3'));
}

/* === 4) Uyğunsuz provayder (daxili sifariş yox) === */
{
  const prov = [{ orderId: 'O4', amount: 30, status: 'paid' }];
  const res = R.reconcile([], [], prov, {});
  ok('provayder paid, daxili yox → unmatchedProvider', res.unmatchedProvider.length === 1);
  const prov2 = [{ orderId: 'O4', amount: 30, status: 'failed' }];
  ok('provayder FAILED, daxili yox → problem SAYILMIR', R.reconcile([], [], prov2, {}).unmatchedProvider.length === 0);
}

/* === 5) Dublikatlar === */
{
  const orders = [{ orderId: 'O5', user: 'd@x.az', amount: 10, status: 'paid', providerRef: 'R5' }];
  const pays = [
    { id: 't1', user: 'd@x.az', idemKey: 'O5', amount: 10, status: 'ok' },
    { id: 't2', user: 'd@x.az', idemKey: 'O5', amount: 10, status: 'ok' }
  ];
  const prov = [{ reference: 'R5', orderId: 'O5', amount: 10, status: 'paid' },
                { reference: 'R5', orderId: 'O5', amount: 10, status: 'paid' }];
  const res = R.reconcile(orders, pays, prov, {});
  ok('daxili dublikat (2 ödəniş, 1 sifariş)', res.duplicates.some(d => d.side === 'internal' && d.count === 2));
  ok('provayder dublikat (2 qeyd, 1 referans)', res.duplicates.some(d => d.side === 'provider' && d.count === 2));
}

/* === 6) Məbləğ uyğunsuzluğu === */
{
  const orders = [{ orderId: 'O6', user: 'e@x.az', amount: 10, status: 'paid' }];
  const pays = [{ id: 'tx6', idemKey: 'O6', amount: 10, status: 'ok' }];
  const prov = [{ orderId: 'O6', amount: 12.5, status: 'paid' }];
  const res = R.reconcile(orders, pays, prov, {});
  ok('məbləğ fərqi (10 ≠ 12.5)', res.amountDiscrepancies.length === 1 && res.amountDiscrepancies[0].diff === 2.5);
}

/* === 7) Status uyğunsuzluqları (iki istiqamət) === */
{
  const o1 = [{ orderId: 'O7', user: 'f@x.az', amount: 10, status: 'paid' }];
  const p1 = [{ id: 'tx7', idemKey: 'O7', amount: 10, status: 'ok' }];
  const prov1 = [{ orderId: 'O7', amount: 10, status: 'declined' }];
  ok('daxili paid, provayder failed → status discrepancy',
    R.reconcile(o1, p1, prov1, {}).statusDiscrepancies.some(d => d.ref === 'status:O7'));
  /* Provayder paid, daxili paid DEYİL — pul alınıb məhsul verilməyib */
  const o2 = [{ orderId: 'O8', user: 'g@x.az', amount: 10, status: 'pending' }];
  const prov2 = [{ orderId: 'O8', amount: 10, status: 'paid' }];
  ok('provayder paid, daxili pending → statusRev (pul alınıb?)',
    R.reconcile(o2, [], prov2, {}).statusDiscrepancies.some(d => d.ref === 'statusRev:O8'));
}

/* === 8) Refund/reversal: summarize düzgün ayırır === */
{
  const pays = [
    { id: 'p1', amount: 100, status: 'ok' },
    { id: 'p2', amount: 50, status: 'ok' },
    { id: 'rf1', amount: -30, status: 'refunded', refundOf: 'p1' } /* reversal */
  ];
  const comm = [
    { amount: 10, status: 'pending' }, { amount: 5, status: 'available' },
    { amount: 8, status: 'paid' }, { amount: 4, status: 'reversed' }
  ];
  const payouts = [{ amount: 20, status: 'pending' }, { amount: 15, status: 'paid' }];
  const s = R.summarize(pays, comm, payouts);
  ok('brutto satış = 150', s.grossSales === 150);
  ok('refund = 30', s.refunds === 30);
  ok('NET gəlir = 120 (brutto − refund)', s.netRevenue === 120);
  ok('komissiya öhdəliyi = 15 (pending+available, paid/reversed yox)', s.commissionPayable === 15);
  ok('gözləyən payout = 20 (paid yox)', s.pendingPayouts === 20);
  ok('ümumi öhdəlik = 35 (komissiya + payout)', s.liabilities === 35);
}

/* === 9) Hesabat dəqiqliyi: summarize XAM data ilə üst-üstə === */
{
  const pays = [{ amount: 12.34, status: 'ok' }, { amount: 7.66, status: 'ok' }, { amount: -5, status: 'refunded' }];
  const rawGross = pays.filter(p => p.amount > 0).reduce((a, p) => a + p.amount, 0);
  const s = R.summarize(pays, [], []);
  ok('summarize brutto XAM cəmi ilə eyni', s.grossSales === Math.round(rawGross * 100) / 100);
  ok('net = brutto − refund (dəqiq)', s.netRevenue === R.money(s.grossSales - s.refunds));
}

/* === 10) Baxış qərarları yapışır (maliyyə qeydi dəyişmir) === */
{
  const res = R.reconcile([{ orderId: 'O9', amount: 10, status: 'paid' }], [{ idemKey: 'O9', amount: 10, status: 'ok' }], [], {});
  const reviews = [{ ref: 'unmatchedInternal:O9', decision: 'approved', note: 'Əl ilə yoxlanıldı', by: 'boss@x.az', at: '2026-02-01', adjustAmount: 0 }];
  R.applyReviews(res, reviews);
  const it = res.unmatchedInternal.find(x => x.ref === 'unmatchedInternal:O9');
  ok('baxış qərarı uyğunsuzluğa yapışır', it && it.review && it.review.decision === 'approved' && it.review.by === 'boss@x.az');
}

/* === 11) normStatus xəritəsi === */
{
  ok('normStatus: paid/ok/success → paid', R.normStatus('SUCCESS') === 'paid' && R.normStatus('ok') === 'paid');
  ok('normStatus: refund/reversed → refunded', R.normStatus('Reversed') === 'refunded');
  ok('normStatus: declined/expired → failed', R.normStatus('declined') === 'failed' && R.normStatus('expired') === 'failed');
  ok('normStatus: pending/created → pending', R.normStatus('created') === 'pending');
}

/* === 12) Boş giriş çökmür === */
{
  const res = R.reconcile([], [], [], {});
  ok('boş → 0 problem, çökmür', res.counts.issues === 0 && res.matched.length === 0);
  ok('summarize boş → sıfırlar', R.summarize([], [], []).netRevenue === 0);
}

/* === 13) İnteqrasiya: endpoint + açarlar + panel (maliyyə qeydi qorunur) === */
{
  const fs = require('fs'); const path = require('path');
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const srv = read('server/server.js');
  ok('server: /api/admin/reconcile endpoint (payments.read)', /\/api\/admin\/reconcile'[\s\S]{0,200}hasPerm\(me, 'payments\.read'\)/.test(srv));
  ok('server: review endpoint payments.refund ilə', /reconcile\/review'[\s\S]{0,220}hasPerm\(me, 'payments\.refund'\)/.test(srv));
  ok('server: review YALNIZ abtr_reconReview-ə yazır (maliyyə qeydi yox)', /writeKey\(null, 'abtr_reconReview'/.test(srv) && !/writeKey\([^)]*'abtr_payTx'/.test(srv));
  ok('server: provider statement idxalı endpoint', /reconcile\/import-provider/.test(srv) && /writeKey\(null, 'abtr_providerTx'/.test(srv));
  const keys = require('./keys'); const rs = require('./readscope');
  ok('keys: yeni açarlar SERVER_ONLY + KNOWN', keys.isServerOnly('abtr_reconReview') && keys.isServerOnly('abtr_providerTx') && keys.isKnown('abtr_reconReview') && keys.isKnown('abtr_providerTx'));
  const SNAP = { abtr_reconReview: JSON.stringify([{ ref: 'x', decision: 'approved' }]), abtr_providerTx: JSON.stringify([]) };
  ok('readscope: uzlaşma qeydləri yalnız admin', rs.scopeSnapshot(SNAP, { role: 'student', email: 's@x.az' }).abtr_reconReview === undefined && rs.scopeSnapshot(SNAP, { role: 'admin', email: 'a@x.az' }).abtr_reconReview !== undefined);
  const adm = read('Admin.dc.html');
  ok('panel: maliyyə uzlaşması tabı + yükləyici', /showAdminReconcile/.test(adm) && /_loadReconcile/.test(adm));
  ok('panel: brutto/refund/net/öhdəlik xülasəsi', /recSummary/.test(adm) && /NET gəlir/.test(adm) && /Öhdəliklər/.test(adm));
  ok('panel: baxış (təsdiq/rədd) + «maliyyə qeydləri dəyişmir» qeydi', /_reconReview/.test(adm) && /maliyyə qeydləri DƏYİŞMİR|qeydləri DƏYİŞMİR|qeydlər dəyişmir/i.test(adm));
}

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
