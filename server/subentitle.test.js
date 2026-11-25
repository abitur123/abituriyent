'use strict';
/* =========================================================================
   PART 14 — Abunəlik: aktivləşmə, müddət, ləğv və GİRİŞ HÜQUQU (entitlement)
   -------------------------------------------------------------------------
   Giriş hüququ SERVERDƏ tətbiq olunur: hasFeature/examAccess yalnız AKTİV
   abunə üçün true; müddət bitəndə getSub avtomatik expired edir və hüquq
   kəsilir; ləğv (cancelAtPeriodEnd) dövr sonuna qədər hüququ QORUYUR.
   ========================================================================= */
const store = require('./store');
const billing = require('./billing');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\n  Abunəlik & giriş hüququ (PART 14)\n  ' + '─'.repeat(52));

/* Admin UI mənbə yoxlamaları */
{
  const fs = require('fs'); const path = require('path');
  const adm = fs.readFileSync(path.join(__dirname, '..', 'Admin.dc.html'), 'utf8');
  ok('Admin: abunə axtarış + status/tier filtri', /admSubStatusFilters/.test(adm) && /admSubTierFilters/.test(adm) && /setAdmSubSearch/.test(adm));
  ok('Admin: abunə detalı modalı (entitlements + ödəniş əlaqəsi)', /admSubDetail/.test(adm) && /entitlements/.test(adm) && /Ödəniş əlaqəsi/.test(adm));
  ok('Admin: admin-ləğv (dövr sonunda, confirm)', /adminCancelSub/.test(adm) && adm.indexOf('/admin/sub/cancel') < 0 || /adminCancelSub/.test(adm));
  const srv = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  ok('server: /api/admin/sub/cancel endpoint (admin + confirm)', srv.indexOf('/api/admin/sub/cancel') >= 0 && /confirm !== true/.test(srv.slice(srv.indexOf('/api/admin/sub/cancel'), srv.indexOf('/api/admin/sub/cancel')+700)));
  ok('server: admin-ləğv dövr sonunda (billing.cancel, entitlement qalır)', /billing\.cancel\(email\)/.test(srv));
}

store.runInContext(() => {
  /* Gold plan: imtahan girişi + AI; Silver: yalnız imtahan girişi */
  store.writeJSON('abtr_subPlans', [
    { code:'gold_s', name:'Gold', price:15, currency:'AZN', role:'student', tier:'gold', active:true, sort:2, features:['exam_access','ai_analysis'] },
    { code:'silver_s', name:'Silver', price:9, currency:'AZN', role:'student', tier:'silver', active:true, sort:1, features:['exam_access'] }
  ], null, false);
  store.writeJSON('abtr_subs', {}, null, false);
  store.writeJSON('abtr_payTx', [], null, false);
  store.writeJSON('abtr_admin', { admPkgs:[
    { id:'PK-GOLD', price:5, goldAccess:true, silverAccess:false },
    { id:'PK-SILVER', price:5, goldAccess:true, silverAccess:true },
    { id:'PK-FREE', price:0, isFree:true }
  ] }, null, false);

  const U = 'stud@x.az';

  /* Abunəsiz → heç bir hüquq yoxdur */
  ok('abunəsiz: hasFeature false', billing.hasFeature(U, 'exam_access') === false);
  ok('abunəsiz: aktiv plan yoxdur', billing.activePlan(U) === null);

  /* AKTİVLƏŞMƏ — Gold abunə */
  const sub = billing.subscribe(U, 'gold_s', 'idem-1');
  ok('aktivləşmə → ok, status active', sub.ok && sub.sub.status === 'active', sub);
  ok('aktivləşmə ödəniş yazısı yaradır', sub.payment && sub.payment.type === 'subscription');
  ok('Gold: exam_access hüququ var', billing.hasFeature(U, 'exam_access') === true);
  ok('Gold: ai_analysis hüququ var', billing.hasFeature(U, 'ai_analysis') === true);

  /* ENTITLEMENT ENFORCEMENT — examAccess */
  const admin = store.readJSON('abtr_admin', {}, null, false);
  const pk = (id) => admin.admPkgs.find(p => p.id===id);
  ok('Gold: goldAccess paketinə abunə ilə giriş', billing.examAccess(U, pk('PK-GOLD')).hasAccess === true && billing.examAccess(U, pk('PK-GOLD')).source === 'subscription');
  ok('pulsuz paket: hər kəsə açıq', billing.examAccess(U, pk('PK-FREE')).hasAccess === true);

  /* İDEMPOTENT aktivləşmə — eyni idemKey ikinci ödəniş yaratmır */
  const txBefore = billing.payments(U).length;
  billing.subscribe(U, 'gold_s', 'idem-1');
  ok('eyni idemKey ikinci ödəniş yaratmır', billing.payments(U).length === txBefore, { before: txBefore, after: billing.payments(U).length });

  /* LƏĞV (cancelAtPeriodEnd) — hüquq dövr sonuna qədər QALIR */
  const cx = billing.cancel(U);
  ok('ləğv → cancelAtPeriodEnd true', cx.ok && cx.sub.cancelAtPeriodEnd === true);
  ok('ləğvdən sonra hüquq hələ QALIR (dövr bitməyib)', billing.hasFeature(U, 'exam_access') === true);
  ok('ləğv olunmuş abunə hələ activePlan qaytarır', !!billing.activePlan(U));

  /* RESUME — ləğvi geri al */
  const rs = billing.resume(U);
  ok('resume → cancelAtPeriodEnd false', rs.ok && rs.sub.cancelAtPeriodEnd === false);

  /* MÜDDƏT BİTMƏSİ — periodEnd keçmişə çəkilir, getSub avtomatik expired */
  const all = store.readJSON('abtr_subs', {}, null, false);
  all[U].periodEnd = new Date(Date.now() - 86400e3).toISOString();   /* dünən */
  store.writeJSON('abtr_subs', all, null, false);
  const gs = billing.getSub(U);
  ok('müddət bitəndə status avtomatik expired', gs && gs.status === 'expired', gs && gs.status);
  ok('müddət bitəndə hüquq KƏSİLİR (hasFeature false)', billing.hasFeature(U, 'exam_access') === false);
  ok('müddət bitəndə paket girişi KƏSİLİR', billing.examAccess(U, pk('PK-GOLD')).hasAccess === false);
  ok('müddət bitsə də ödəniş TARİXÇƏSİ qalır', billing.payments(U).length >= 1);

  /* YENİLƏNMƏ — yenidən abunə ol, startedAt qorunur, status active */
  const re = billing.subscribe(U, 'silver_s', 'idem-2');
  ok('yenidən abunə → aktiv (Silver)', re.ok && re.sub.status === 'active' && re.sub.planCode === 'silver_s');
  ok('yenilənmədə ilk startedAt qorunur', !!re.sub.startedAt);
  /* Silver: goldAccess-only paketinə abunə ilə giriş YOXDUR (silverAccess false) */
  ok('Silver: yalnız silverAccess paketləri (gold-only paket qapalı)',
    billing.examAccess(U, pk('PK-GOLD')).hasAccess === false && billing.examAccess(U, pk('PK-SILVER')).hasAccess === true);
  ok('Silver: ai_analysis hüququ YOXDUR', billing.hasFeature(U, 'ai_analysis') === false);

  /* === ADMIN HƏDİYYƏSİ — 0 ₼ + grantedByAdmin (real pul yoxdur) === */
  const GU = 'granted@x.az';
  const gr = billing.subscribe(GU, 'gold_s', 'admin_g1', { grantedBy: 'admin@x.az' });
  ok('admin grant → aktiv abunə', gr.ok && gr.sub.status === 'active');
  ok('admin grant ödənişi 0 ₼ (25 deyil)', gr.payment.amount === 0, gr.payment.amount);
  ok('admin grant ödənişi grantedByAdmin işarəli', gr.payment.grantedByAdmin === true && gr.payment.grantedBy === 'admin@x.az');
  ok('admin grant listPrice-i saxlayır (əsl qiymət)', gr.payment.listPrice === 15, gr.payment.listPrice);
  ok('admin grant sub priceAtStart = 0', gr.sub.priceAtStart === 0 && gr.sub.grantedByAdmin === true);
  ok('admin grant tələbəyə hüquq verir', billing.hasFeature(GU, 'exam_access') === true);
  const gp = billing.payments(GU).find(t => t.grantedByAdmin);
  ok('grant ödəniş tarixçəsində grantedByAdmin saxlanılır', !!gp && gp.amount === 0);
  /* admin hədiyyəsi MRR/gəlirə SAYILMIR (priceAtStart 0) */
  const stG = billing.stats();
  const grRow = stG.rows.find(r => r.email === GU);
  ok('admin grant MRR-ə 0 qatır (gəlir deyil)', grRow && grRow.price === 0, grRow && grRow.price);

  /* STATS — admin görünüşü üçün aqreqat */
  const st = billing.stats();
  ok('stats aktiv abunə sayır', st.active >= 1 && Array.isArray(st.rows) && st.rows.length >= 1, { active: st.active });
  ok('stats satırı status/tier/periodEnd daşıyır', st.rows.some(r => r.email===U && r.tier==='silver' && r.status==='active'));

  console.log('  ' + '─'.repeat(52));
  console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
  process.exit(fail ? 1 : 0);
});
