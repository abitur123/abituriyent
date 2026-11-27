'use strict';
/* =========================================================================
   Regrade — Stage 4 yoxlaması (8 ssenari + data bütövlüyü)
   ========================================================================= */
const store = require('./store');
const results = require('./results');
const regrade = require('./regrade');
const scoring = require('./scoring');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nRegrade — admin təsdiqli yenidən-hesablama');
console.log('──────────────────────────────────────────────────');

/* Bir qapalı nəticə qur (tək fənn). a = tələbənin cavabı, keyCorrect = o vaxtkı açar. */
function mkResult(user, date, a, keyCorrect) {
  const okNow = (a !== '' && Number(a) === Number(keyCorrect));
  const tc = { math: { c: okNow ? 1 : 0, k: 0, w: 0, y: (!okNow && a !== '') ? 1 : 0 } };
  const subjects = { math: { c: okNow ? 1 : 0, w: (!okNow && a !== '') ? 1 : 0, t: 1 } };
  const rec = { user: user, date: date, stage: 'single', tc: tc, subjects: subjects,
    total: 1, answered: a === '' ? 0 : 1, correct: okNow ? 1 : 0, wrong: (!okNow && a !== '') ? 1 : 0,
    qd: [{ qid: 'Q1', subj: 'math', type: 'closed', a: a, cor: keyCorrect, ans: '', ok: okNow, ver: 1 }] };
  const v = scoring.verifyRecord(rec); rec.dim = v.dim; rec.dimMax = v.dimMax;
  return rec;
}

store.runInContext(async () => {
  /* Bank: Q1 açarı ƏVVƏL 1 idi; indi admin 2-yə dəyişdi */
  store.writeJSON('abtr_qbank', [{ id: 'Q1', subj: 'math', type: 'closed', qAz: '2+2=?', correct: 2, ver: 1 }], null, false);
  store.writeJSON('abtr_teacher', {}, null, false);
  /* 3 tələbə fərqli cavab verib (açar o vaxt 1 idi):
     A=1 (o vaxt DÜZ), B=2 (o vaxt SƏHV), C='' (cavabsız) */
  store.writeJSON(results.KEY, [
    mkResult('a@x.test', '2026-11-01T10:00:00.000Z', 1, 1),
    mkResult('b@x.test', '2026-11-01T10:05:00.000Z', 2, 1),
    mkResult('c@x.test', '2026-11-01T10:10:00.000Z', '', 1)
  ], null, false);

  const dimA0 = (await results.load(['a@x.test'], 10, false))[0].dim;
  const dimB0 = (await results.load(['b@x.test'], 10, false))[0].dim;

  /* 1+3) SCAN — açar 1→2: A düz→səhv, B səhv→düz, C dəyişməz */
  const sc = await regrade.scan('Q1', 'admin@x.test', 'açar düzəldildi');
  ok('scan pending sorğu yaradır', sc.ok && sc.request.status === 'pending', sc);
  ok('təsirlənən say = 2 (A və B; C yox)', sc.ok && sc.request.estCount === 2, sc.request && sc.request.estCount);
  ok('scan heç nə DƏYİŞMİR (hələ bal köhnə)', (await results.load(['a@x.test'], 10, false))[0].dim === dimA0);

  /* 5) REJECT — ayrıca sorğu */
  const scpSc = await regrade.scan('Q1', 'admin@x.test', 'test reject');
  const rj = regrade.reject(scpSc.request.id, 'admin@x.test');
  ok('reject → rejected, bal dəyişmir', rj.ok && rj.request.status === 'rejected' && (await results.load(['a@x.test'], 10, false))[0].dim === dimA0, rj);

  /* PART 12: önizləmədə TƏKLİF olunan bal + delta + hesablama versiyası */
  ok('scan təklif balını göstərir (newDim)', typeof sc.request.affected[0].newDim === 'number', sc.request.affected[0]);
  ok('scan yekun delta hesablayır (totalDelta)', typeof sc.request.totalDelta === 'number', sc.request.totalDelta);
  ok('scan hesablama versiyasını yazır (calcVer+scoreVer)', sc.request.calcVer != null && !!sc.request.scoreVer, { v: sc.request.calcVer, s: sc.request.scoreVer });

  /* PART 12: PRODUKSİYA TƏSDİQİ — confirm olmadan HEÇ NƏ dəyişmir */
  const noConf = await regrade.apply(sc.request.id, 'admin@x.test');
  ok('confirm olmadan apply → confirm_required', noConf.ok === false && noConf.err === 'confirm_required', noConf);
  ok('confirm olmadan bal DƏYİŞMİR', (await results.load(['a@x.test'], 10, false))[0].dim === dimA0);

  /* 6) APPLY — təsdiq (confirm:true) */
  const ap = await regrade.apply(sc.request.id, 'admin@x.test', true);
  ok('apply → done, 2 nəticə dəyişdi', ap.ok && ap.changed === 2, ap);

  const rA = (await results.load(['a@x.test'], 10, false))[0];
  const rB = (await results.load(['b@x.test'], 10, false))[0];
  const rC = (await results.load(['c@x.test'], 10, false))[0];

  ok('A: düz→səhv (correct 1→0)', rA.correct === 0 && rA.dim < dimA0, { c: rA.correct, dim: rA.dim, was: dimA0 });
  ok('B: səhv→düz (correct 0→1)', rB.correct === 1 && rB.dim > dimB0, { c: rB.correct, dim: rB.dim, was: dimB0 });
  ok('C: cavabsız — dəyişməz', rC.correct === 0);

  /* 8 KRİTİK) ORİJİNAL CAVABLAR QORUNUR */
  ok('A-nın orijinal cavabı (1) toxunulmayıb', rA.qd[0].a === 1, rA.qd[0]);
  ok('B-nin orijinal cavabı (2) toxunulmayıb', rB.qd[0].a === 2, rB.qd[0]);
  ok('qd.ok yeniləndi (A artıq ok=false)', rA.qd[0].ok === false);

  /* köhnə bal audit-də saxlanılır */
  ok('regrade tarixçəsi (köhnə+yeni bal)', Array.isArray(rA.regrade) && rA.regrade[0].oldDim === dimA0 && rA.regrade[0].newDim === rA.dim, rA.regrade);
  /* PART 12: audit hesablama versiyasını + rollback snapshot-unu saxlayır */
  ok('regrade audit calcVer/scoreVer saxlayır', rA.regrade[0].calcVer != null && !!rA.regrade[0].scoreVer, rA.regrade[0]);
  ok('regrade audit rollback snapshot-u (before) saxlayır', rA.regrade[0].before && rA.regrade[0].before.dim === dimA0, rA.regrade[0].before);

  /* 7+8) DUBLİKAT/təkrar — ikinci apply idempotent */
  const ap2 = await regrade.apply(sc.request.id, 'admin@x.test');
  ok('təkrar apply → not_pending (idempotent)', ap2.ok === false && ap2.err === 'not_pending', ap2);

  /* reject olunmuş sorğunu apply etmək olmaz */
  const ap3 = await regrade.apply(scpSc.request.id, 'admin@x.test');
  ok('rədd edilmiş sorğu apply olunmur', ap3.ok === false && ap3.err === 'not_pending', ap3);

  /* 2) eyni sual başqa nəticədə də — artıq A/B iki ayrı attempt idi (əhatə olundu) */
  ok('çoxlu attempt bir scan-da əhatə olunur', sc.request.estCount === 2);

  /* === PART 12: ROLLBACK — balları əvvəlki vəziyyətə bərpa === */
  const rbNo = await regrade.rollback(sc.request.id, 'admin@x.test');
  ok('rollback confirm olmadan → confirm_required', rbNo.ok === false && rbNo.err === 'confirm_required', rbNo);
  const rb = await regrade.rollback(sc.request.id, 'admin@x.test', true);
  ok('rollback → 2 nəticə bərpa olundu', rb.ok && rb.restored === 2, rb);
  const rA2 = (await results.load(['a@x.test'], 10, false))[0];
  const rB2 = (await results.load(['b@x.test'], 10, false))[0];
  ok('rollback: A balı/correct bərpa (dimA0, 1)', rA2.dim === dimA0 && rA2.correct === 1, { dim: rA2.dim, was: dimA0, c: rA2.correct });
  ok('rollback: B balı/correct bərpa (dimB0, 0)', rB2.dim === dimB0 && rB2.correct === 0, { dim: rB2.dim, was: dimB0, c: rB2.correct });
  ok('rollback ORİJİNAL cavabı dəyişmir (A=1, B=2)', rA2.qd[0].a === 1 && rB2.qd[0].a === 2);
  ok('rollback tarixçəni POZMUR (regrade qeydi qalır, rolledBack)', Array.isArray(rA2.regrade) && rA2.regrade[0].rolledBack === true, rA2.regrade[0]);
  const rb2 = await regrade.rollback(sc.request.id, 'admin@x.test', true);
  ok('təkrar rollback → already_rolled_back', rb2.ok === false && rb2.err === 'already_rolled_back', rb2);

  /* === SCOPE İZOLYASİYASI (spec 5.4/5.5): admin regrade müəllim-paket
     cəhdinə TOXUNMUR, eyni mənbə sualı işlədilsə belə === */
  store.writeJSON('abtr_qbank', [{ id: 'QS', subj: 'math', type: 'closed', qAz: 'scope?', correct: 2, ver: 1 }], null, false);
  store.writeJSON('abtr_teacher', { 'm@x.test': { tPkgs: [{ id: 'TPKG1' }] } }, null, false);
  const mkScoped = (user, a, pkgId) => { const r = mkResult(user, '2026-11-02T10:00:00.000Z', a, 1); r.qd[0].qid = 'QS'; r.pkgId = pkgId; return r; };
  store.writeJSON(results.KEY, [
    mkScoped('adm1@x.test', 2, 'APKG1'),   /* admin paket cəhdi — DAXİL */
    mkScoped('adm2@x.test', 2, null),       /* pkgId yox (köhnə/admin əhatə) — DAXİL */
    mkScoped('tch1@x.test', 2, 'TPKG1')     /* MÜƏLLİM paket cəhdi — KƏNAR */
  ], null, false);
  const scpR = await regrade.scan('QS', 'admin@x.test', 'key fix');
  ok('scope: müəllim-paket cəhdi istisna (skippedTeacher=1)', scpR.request.skippedTeacher === 1, scpR.request);
  ok('scope: yalnız admin-əhatə cəhdlər təsirlənir (2)', scpR.request.estCount === 2, scpR.request);
  const _affUsers = (await regrade.computeAffected('QS')).affected.map(a => a.user);
  ok('scope: müəllim cəhdi (tch1) affected siyahısında YOX', _affUsers.indexOf('tch1@x.test') < 0, _affUsers);
  ok('scope: admin cəhdləri (adm1, adm2) daxildir', _affUsers.indexOf('adm1@x.test') >= 0 && _affUsers.indexOf('adm2@x.test') >= 0, _affUsers);
  /* Apply müəllim nəticəsini DƏYİŞMƏMƏLİDİR */
  const tchBefore = (await results.load(['tch1@x.test'], 10, false))[0].dim;
  await regrade.apply(scpR.request.id, 'admin@x.test', true);
  const tchAfter = (await results.load(['tch1@x.test'], 10, false))[0].dim;
  ok('scope: APPLY sonrası müəllim nəticəsi DƏYİŞMİR', tchBefore === tchAfter, { before: tchBefore, after: tchAfter });
  /* Spec 5.4(5): təsirlənən tələbə + paket sayı ayrıca */
  ok('scope: studentCount/packageCount hesablanır', scpR.request.studentCount === 2 && scpR.request.packageCount >= 1, scpR.request);
  /* 8.3: təsdiq ekranı üçün əvvəlki→yeni düzgün cavab */
  ok('8.3: req əvvəlki açarı (prevCorrect=1) göstərir', scpR.request.prevCorrect === 1, scpR.request.prevCorrect);
  ok('8.3: req yeni açarı (newCorrect=2) göstərir', scpR.request.newCorrect === 2, scpR.request.newCorrect);

  /* === 6.2 MÜƏLLİM regrade: yalnız öz paketi + öz tələbələri === */
  store.writeJSON('abtr_qbank', [], null, false);
  store.writeJSON('abtr_teacher', { 'tch@x.test': { tPkgs: [{ id: 'TP1' }], tQBank: [{ id: 'TQX', subj: 'chem', type: 'closed', qAz: 't?', correct: 2, ver: 1 }] } }, null, false);
  store.writeJSON('abtr_stuTeacher', { 'tstu@x.test': 'tch@x.test' }, null, false);
  const mkT = (user, a, pkgId) => { const r = mkResult(user, '2026-11-03T10:00:00.000Z', a, 1); r.qd[0].qid = 'TQX'; r.qd[0].subj = 'chem'; r.pkgId = pkgId; return r; };
  store.writeJSON(results.KEY, [
    mkT('tstu@x.test', 2, 'TP1'),        /* müəllimin tələbəsi + öz paketi — DAXİL */
    mkT('outsider@x.test', 2, 'TP1'),    /* müəllimin tələbəsi DEYİL — KƏNAR */
    mkT('tstu@x.test', 2, 'APKG')        /* müəllimin paketi DEYİL (admin) — KƏNAR */
  ], null, false);
  const tScan = await regrade.scan('TQX', 'tch@x.test', 'öz açarım', { teacher: 'tch@x.test' });
  ok('müəllim regrade: yalnız öz paketi+tələbəsi (1 cəhd)', tScan.request.estCount === 1, tScan.request);
  ok('müəllim regrade: scopeTeacher qeyd olunur', tScan.request.scopeTeacher === 'tch@x.test', tScan.request);
  const tAff = (await regrade.computeAffected('TQX', { teacher: 'tch@x.test' })).affected.map(a => a.user);
  ok('müəllim regrade: kənar tələbə (outsider) YOX', tAff.indexOf('outsider@x.test') < 0, tAff);
  ok('müəllim regrade: admin-paket cəhdi (APKG) YOX', tAff.length === 1 && tAff[0] === 'tstu@x.test', tAff);
  /* apply yalnız öz tələbəsinin cəhdini dəyişir */
  const outBefore = (await results.load(['outsider@x.test'], 10, false))[0].dim;
  await regrade.apply(tScan.request.id, 'tch@x.test', true);
  const outAfter = (await results.load(['outsider@x.test'], 10, false))[0].dim;
  ok('müəllim regrade: KƏNAR tələbənin nəticəsi dəyişmir', outBefore === outAfter, { before: outBefore, after: outAfter });

  console.log('──────────────────────────────────────────────────');
  console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
  if (fail) process.exit(1);
});
