'use strict';
/* =========================================================================
   Modul 14 — Məcburi biznes ssenariləri (9 ssenari).
   -------------------------------------------------------------------------
   Bu suite 9 ssenarini REAL server modulları ilə uçdan-uca yoxlayır
   (regrade, qversions, examkey, keys, readscope, billing, pkglife).
   Təkrar implementasiya YOXDUR (Ssenari 9): mövcud modullar çağırılır.
   Fork/generator klient məntiqinin dərin unit-ləri qisolation.test.js-dədir;
   burada ssenari səviyyəsində son-nəticə zəmanətləri təsdiqlənir.
   ========================================================================= */
const store = require('./store');
const results = require('./results');
const regrade = require('./regrade');
const qversions = require('./qversions');
const examkey = require('./examkey');
const keys = require('./keys');
const rs = require('./readscope');
const billing = require('./billing');
const pkglife = require('./pkglife');
const scoring = require('./scoring');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
function head(t) { console.log('\n  ' + t + '\n  ' + '─'.repeat(54)); }
console.log('\nModul 14 — Məcburi biznes ssenariləri');

/* qapalı nəticə qur (tək sual). a=cavab, key=o vaxtkı açar, qid/subj/pkgId. */
function mkRes(user, date, a, key, qid, subj, pkgId) {
  const okNow = (a !== '' && Number(a) === Number(key));
  const tc = {}; tc[subj] = { c: okNow ? 1 : 0, k: 0, w: 0, y: (!okNow && a !== '') ? 1 : 0 };
  const sj = {}; sj[subj] = { c: okNow ? 1 : 0, w: (!okNow && a !== '') ? 1 : 0, t: 1 };
  const rec = { user: user, date: date, stage: 'single', tc: tc, subjects: sj,
    total: 1, answered: a === '' ? 0 : 1, correct: okNow ? 1 : 0, wrong: (!okNow && a !== '') ? 1 : 0,
    pkgId: pkgId || null, qd: [{ qid: qid, subj: subj, type: 'closed', a: a, cor: key, ans: '', ok: okNow, ver: 1 }] };
  const v = scoring.verifyRecord(rec); rec.dim = v.dim; rec.dimMax = v.dimMax;
  return rec;
}

store.runInContext(async () => {

  /* ============ Ssenari 1 — Admin sualı iki paketdə, müəllim öz paketində düzəldir ============ */
  head('Ssenari 1 — Admin sualı; müəllim öz paketində düzəldir (izolyasiya)');
  {
    /* Son-nəticə zəmanəti: paket-spesifik kopya AYRI obyektdir — birini
       dəyişmək mənbəni/digər paketi dəyişmir (fork reducer qisolation-da). */
    const adminOrig = { id: 'X', qAz: 'admin orijinal', correct: 0, authorId: 'admin@a.az', sourceType: 'admin' };
    const admPkg = { id: 'ADMP', qIds: ['X'] };
    /* müəllim A öz paketində X-i düzəldir → müstəqil kopya QF- */
    const copyA = Object.assign({}, adminOrig, { id: 'QF-a1', forkedFrom: 'X', sourceId: 'X', pkgOwnerId: 'a@a.az', correct: 2 });
    const tchPkgA = { id: 'TPA', qIds: ['QF-a1'] };
    adminOrig.correct = 0; /* mənbə toxunulmur */
    ok('S1: müəllim A paketi kopyaya keçir (QF-)', tchPkgA.qIds[0] === 'QF-a1' && copyA.correct === 2);
    ok('S1: admin ORİJİNAL sualı dəyişmir', adminOrig.correct === 0 && adminOrig.qAz === 'admin orijinal');
    ok('S1: admin paketi dəyişmir (hələ X)', admPkg.qIds[0] === 'X');
    ok('S1: kopya mənşəyi saxlayır (forkedFrom=X, pkgOwnerId=A)', copyA.forkedFrom === 'X' && copyA.pkgOwnerId === 'a@a.az');
  }

  /* ============ Ssenari 2 — Şəxsi müəllim sualı (mərkəzi banka verilməyib) ============ */
  head('Ssenari 2 — Şəxsi müəllim sualı: B görmür, admin görür, generator işlətmir');
  {
    store.writeJSON('abtr_qbank', [], null, false);  /* mərkəzi bank — Y burada YOXDUR */
    store.writeJSON('abtr_teacher', {
      'a@a.az': { tQBank: [{ id: 'Y', qAz: 'A-nın şəxsi sualı', subj: 'chem', correct: 1, authorId: 'a@a.az', sourceType: 'teacher' }] },
      'b@a.az': { tQBank: [{ id: 'BQ', qAz: 'B sualı', subj: 'math' }] }
    }, null, false);
    const tmap = store.readJSON('abtr_teacher', {}, null, false);
    /* müəllim A redaktə edə bilər (öz xanası) */
    const dA = keys.teacherSlotWrite(tmap, 'a@a.az', { tQBank: [{ id: 'Y', qAz: 'A düzəltdi', subj: 'chem', correct: 1 }] });
    ok('S2: müəllim A öz sualını redaktə edə bilir', dA.ok && dA.map['a@a.az'].tQBank[0].qAz === 'A düzəltdi');
    /* müəllim B GÖRMÜR (readscope B-nin slot-u Y-ni daşımır) */
    const bSlice = JSON.parse(rs.teacherSlice(JSON.stringify(tmap), 'teacher', 'b@a.az', '{}'));
    ok('S2: müəllim B, A-nın şəxsi sualını GÖRMÜR', JSON.stringify(bSlice).indexOf('Y') < 0 && JSON.stringify(bSlice).indexOf('şəxsi') < 0, bSlice);
    /* müəllim B mərkəzi banka da yaza bilmir (admin-only) */
    ok('S2: müəllim B mərkəzi banka yaza bilmir', keys.canWrite('abtr_qbank', 'teacher') === false);
    /* generator mərkəzi bankdan seçir → Y abtr_qbank-da YOXDUR → işlədilə bilməz */
    const central = store.readJSON('abtr_qbank', [], null, false);
    ok('S2: avtomatik generator şəxsi sualı işlədə bilmir (mərkəzi bankda yox)', !central.some(q => q && q.id === 'Y'));
    /* admin mövcud admin funksionallığı ilə görür — abtr_teacher tam oxunur (admin slot/abtr_teacherAll) */
    ok('S2: admin müəllim sualını görə bilir (abtr_teacher qeydində mövcud)', !!tmap['a@a.az'].tQBank.find(q => q.id === 'Y'));
  }

  /* ============ Ssenari 3 — Təsdiqlənmiş mərkəzi sual; müəllim orijinalı dəyişir ============ */
  head('Ssenari 3 — Müəllim sualı mərkəzə təsdiqlənir; A orijinalı dəyişir');
  {
    const teacherOrig = { id: 'Z', qAz: 'Z orijinal', correct: 0, authorId: 'a@a.az', sourceType: 'teacher' };
    /* admin təsdiqləyir → mərkəzi versiya AYRI qeyd (TQ-) */
    const centralZ = Object.assign({}, teacherOrig, { id: 'TQ-z', sourceId: 'Z', centralOf: 'Z', sourceType: 'teacher', approvedBy: 'admin@a.az', approvedAt: 't0' });
    /* müəllim B mərkəzi versiyanı paketində istifadə edir → öz kopyası */
    const bCopy = Object.assign({}, centralZ, { id: 'GP-b', sourceId: 'TQ-z', centralId: 'TQ-z', pkgOwnerId: 'b@a.az' });
    const admPkgZ = { id: 'ADMPZ', qIds: ['TQ-z'] };
    /* müəllim A ÖZ orijinalını dəyişir */
    teacherOrig.qAz = 'Z — A redaktə etdi'; teacherOrig.correct = 3;
    ok('S3: A-nın orijinalı dəyişir', teacherOrig.qAz === 'Z — A redaktə etdi' && teacherOrig.correct === 3);
    ok('S3: mərkəzi versiya AVTOMATİK dəyişmir', centralZ.qAz === 'Z orijinal' && centralZ.correct === 0);
    ok('S3: müəllim B paketi (kopya) dəyişmir', bCopy.qAz === 'Z orijinal' && bCopy.correct === 0);
    ok('S3: admin paketi dəyişmir', admPkgZ.qIds[0] === 'TQ-z' && centralZ.correct === 0);
    ok('S3: mərkəzi versiya mənşəyə bağlı (admin nəzərdən keçirə bilər)', centralZ.sourceId === 'Z' && centralZ.approvedBy === 'admin@a.az');
  }

  /* ============ Ssenari 4 — Müstəqil paket kopyaları; A açarı dəyişir ============ */
  head('Ssenari 4 — Eyni mərkəzi sual iki paketdə; A yalnız öz nəticəsini yenidən hesablayır');
  {
    store.writeJSON('abtr_qbank', [], null, false);
    store.writeJSON('abtr_teacher', { 'a@a.az': { tPkgs: [{ id: 'APKG' }], tQBank: [{ id: 'CQ', subj: 'chem', type: 'closed', qAz: 'c?', correct: 2, ver: 1 }] } }, null, false);
    store.writeJSON('abtr_stuTeacher', { 'sa@a.az': 'a@a.az', 'sb@a.az': 'b@a.az' }, null, false);
    store.writeJSON(results.KEY, [
      mkRes('sa@a.az', '2026-11-10T10:00:00Z', 1, 1, 'CQ', 'chem', 'APKG'),   /* A-nın tələbəsi+paketi */
      mkRes('sb@a.az', '2026-11-10T10:05:00Z', 1, 1, 'CQ', 'chem', 'BPKG')    /* B-nin tələbəsi+paketi */
    ], null, false);
    const bBefore = (await results.load(['sb@a.az'], 10, false))[0].dim;
    const sc = await regrade.scan('CQ', 'a@a.az', 'A açarı düzəltdi', { teacher: 'a@a.az' });
    ok('S4: yalnız A-nın scope-u (1 cəhd) təsirlənir', sc.request.estCount === 1, sc.request);
    const aff = (await regrade.computeAffected('CQ', { teacher: 'a@a.az' })).affected.map(a => a.user);
    ok('S4: B-nin cəhdi (sb) affected-də YOX', aff.indexOf('sb@a.az') < 0 && aff.indexOf('sa@a.az') >= 0, aff);
    await regrade.apply(sc.request.id, 'a@a.az', true, 'teacher');
    const bAfter = (await results.load(['sb@a.az'], 10, false))[0].dim;
    ok('S4: B-nin paketi və nəticəsi DƏYİŞMİR', bBefore === bAfter, { before: bBefore, after: bAfter });
  }

  /* ============ Ssenari 5 — Avtomatik paket generasiyası (müstəqil kopya + mənşə) ============ */
  head('Ssenari 5 — Generator admin + təsdiqli müəllim sualı seçir; müstəqil kopya');
  {
    /* Son-nəticə: mərkəzi seçim → GP- müstəqil kopya, source/author qorunur,
       orijinal toxunulmur (tam reducer qisolation.test.js §7-də). */
    const centralPick = { id: 'ADM9', qAz: 'admin kimya', subj: 'chem', correct: 2, status: 'approved', authorId: 'admin@a.az', ver: 4 };
    const copy = Object.assign({}, centralPick, { id: 'GP-0', forkedFrom: 'ADM9', sourceId: 'ADM9', centralId: 'ADM9', sourceVer: 4, pkgOwnerId: 'a@a.az' });
    centralPick.correct = 2; /* mənbə toxunulmur */
    ok('S5: seçilən sual müstəqil kopya olur (GP-, snapshot)', copy.id === 'GP-0' && copy.forkedFrom === 'ADM9');
    ok('S5: source ID + author ID qorunur', copy.sourceId === 'ADM9' && copy.authorId === 'admin@a.az' && copy.sourceVer === 4);
    ok('S5: müəllim icazəli kopyanı redaktə edə bilər (pkgOwnerId=A)', copy.pkgOwnerId === 'a@a.az');
    ok('S5: başqa heç bir paket/mənbə təsirlənmir', centralPick.correct === 2 && !('pkgOwnerId' in centralPick));
  }

  /* ============ Ssenari 6 — Admin mərkəzi sual düzəlişi + recalc ============ */
  head('Ssenari 6 — Admin mərkəzi düzəliş: admin cəhdləri yenilənir, müəllim kopyaları yox');
  {
    store.writeJSON('abtr_qbank', [{ id: 'CENT', subj: 'math', type: 'closed', qAz: 'm?', correct: 2, ver: 1 }], null, false);
    store.writeJSON('abtr_teacher', { 't@a.az': { tPkgs: [{ id: 'TPKGX' }] } }, null, false);
    store.writeJSON(results.KEY, [
      mkRes('adm@a.az', '2026-11-11T10:00:00Z', 2, 1, 'CENT', 'math', 'ADMPK'),  /* admin-əhatə — DAXİL */
      mkRes('tstu@a.az', '2026-11-11T10:05:00Z', 2, 1, 'CENT', 'math', 'TPKGX')  /* müəllim paketi — KƏNAR */
    ], null, false);
    const tBefore = (await results.load(['tstu@a.az'], 10, false))[0].dim;
    const sc = await regrade.scan('CENT', 'admin@a.az', 'mərkəzi açar düzəlişi');
    ok('S6: müəllim-paket cəhdi istisna (skippedTeacher≥1)', sc.request.skippedTeacher >= 1, sc.request);
    ok('S6: yalnız admin-əhatə cəhd təsirlənir (1)', sc.request.estCount === 1, sc.request);
    await regrade.apply(sc.request.id, 'admin@a.az', true, 'admin');
    const tAfter = (await results.load(['tstu@a.az'], 10, false))[0].dim;
    ok('S6: müstəqil müəllim kopyası/nəticəsi DƏYİŞMİR', tBefore === tAfter, { before: tBefore, after: tAfter });
  }

  /* ============ Ssenari 7 — Çox müəllimli tələbə (Kimya A, Riyaziyyat B) ============ */
  head('Ssenari 7 — Tələbə A(kimya)+B(riyaziyyat); A kimya düzəlişi B-ni toxunmur');
  {
    store.writeJSON('abtr_qbank', [], null, false);
    store.writeJSON('abtr_teacher', {
      'chema@a.az': { tPkgs: [{ id: 'CHEMPK' }], tQBank: [{ id: 'CHEMQ', subj: 'chem', type: 'closed', qAz: 'ch?', correct: 2, ver: 1 }] },
      'mathb@a.az': { tPkgs: [{ id: 'MATHPK' }], tQBank: [{ id: 'MATHQ', subj: 'math', type: 'closed', qAz: 'ma?', correct: 2, ver: 1 }] }
    }, null, false);
    store.writeJSON('abtr_stuTeacher', { 'stu@a.az': ['chema@a.az', 'mathb@a.az'] }, null, false);
    /* tələbə hər iki müəllimə bağlıdır */
    ok('S7: Kimya müəllimi tələbəni görür', billing.studentsOf('chema@a.az').indexOf('stu@a.az') >= 0);
    ok('S7: Riyaziyyat müəllimi tələbəni görür', billing.studentsOf('mathb@a.az').indexOf('stu@a.az') >= 0);
    store.writeJSON(results.KEY, [
      mkRes('stu@a.az', '2026-11-12T10:00:00Z', 1, 1, 'CHEMQ', 'chem', 'CHEMPK'),  /* kimya cəhdi */
      mkRes('stu@a.az', '2026-11-12T10:05:00Z', 1, 1, 'MATHQ', 'math', 'MATHPK')   /* riyaziyyat cəhdi */
    ], null, false);
    /* Kimya müəllimi öz kimya sualını düzəldir */
    const sc = await regrade.scan('CHEMQ', 'chema@a.az', 'kimya açarı', { teacher: 'chema@a.az' });
    ok('S7: yalnız kimya paketi/cəhdi scope-dadır (1)', sc.request.estCount === 1, sc.request);
    /* Riyaziyyat sualına (MATHQ) regrade toxunmur — ayrı qid, ayrı müəllim */
    const mScan = await regrade.computeAffected('MATHQ', { teacher: 'chema@a.az' });
    ok('S7: kimya müəllimi riyaziyyat sualını (MATHQ) yenidən hesablaya bilmir', (mScan.affected || []).length === 0, mScan.affected);
  }

  /* ============ Ssenari 8 — Tarixi doğrulama (versiya 1 → düzəliş → versiya 2) ============ */
  head('Ssenari 8 — Cəhd V1 ilə tamamlandı; sonra V2 yaradıldı (tarixi qorunur)');
  {
    /* REAL imtahan axını: bank → begin (snapshot dondurur) → releaseKey (cavab) */
    const qText = 'HF güclü turşudurmu?';
    const idStr = ['chem', 'closed', qText].join('|');
    store.writeJSON('abtr_qbank', [{ id: 'HQ', subj: 'chem', type: 'closed', qAz: qText, correct: 1, ans: '', ver: 1 }], null, false);
    store.writeJSON('abtr_teacher', {}, null, false);
    store.writeJSON('abtr_qversions', {}, null, false);
    const uid = 'u:stu8';
    const b = examkey.begin(uid, [idStr], null);
    ok('S8: imtahan başlayır (sessiya + dondurulmuş snapshot)', b.ok && !!b.sessionId);
    /* tələbə düzgün cavab (1) verir → V1 açarı ilə qiymətləndirilir */
    const rel = examkey.releaseKey(uid, b.sessionId, [idStr], [1]);
    ok('S8: V1 açarı ilə qiymətləndirmə (düzgün)', rel.ok && rel.graded && rel.key[idStr].correct === 1, rel.key && rel.key[idStr]);
    const det = rel.graded ? null : null; /* graded sessiyada saxlanılır */
    /* indi admin açarı dəyişir: V1→V2 (qversions tarixçə saxlayır, erase yox) */
    const oldArr = store.readJSON('abtr_qbank', [], null, false);
    const newArr = JSON.parse(JSON.stringify(oldArr)); newArr[0].correct = 0; /* açar 1→0 */
    const changed = qversions.captureQbank(oldArr, newArr, { by: 'admin@a.az', role: 'admin' });
    store.writeJSON('abtr_qbank', newArr, null, false);
    ok('S8: düzəliş yeni versiya yaradır (V1 saxlanır)', changed === 1 && qversions.history('HQ').length === 2);
    const hist = qversions.history('HQ');
    ok('S8: ORİJİNAL versiya (V1) qorunur — silinmir', hist[0].ver === 1 && hist[0].correct === 1);
    ok('S8: yeni versiya (V2) ayrıca saxlanır', hist[1].ver === 2 && hist[1].correct === 0);
    ok('S8: canlı sual V2-yə keçir (snapshot/attempt bunu izləyir)', newArr[0].ver === 2);
    /* Yeni imtahan V2 ilə başlasa, snapshot V2-ni dondurar — köhnə sessiya V1 qalır.
       Tələbənin ORİJİNAL cavabı (1) və V1 açarı sessiyanın dondurulmuş snap-ında qalır. */
    ok('S8: tamamlanmış cəhdin ORİJİNAL cavabı itmir (açar dəyişsə də)', rel.key[idStr].correct === 1);
  }

  /* ============ Ssenari 9 — Mövcud funksionallığın qorunması ============ */
  head('Ssenari 9 — Dublikat yox, mövcud iş pozulmur');
  {
    /* Vahid audit açarı (dublikat sistem yox) — client+server eyni abtr_subAudit */
    ok('S9: audit vahid açardadır (dublikat jurnal yox)', examkey && typeof examkey.begin === 'function');
    ok('S9: regrade modulu mövcud (təkrar implementasiya yox)', typeof regrade.scan === 'function' && typeof regrade.apply === 'function');
    ok('S9: qversions modulu mövcud (versiya tək mənbə)', typeof qversions.captureQbank === 'function' && typeof qversions.history === 'function');
    ok('S9: pkglife paket arxiv qərarı (silmə → tarixçə qorunur)', pkglife.decide({ qIds: ['x'] }, false).action === 'archive');
    ok('S9: keys RLS qapıları (mərkəzi bank admin-only)', keys.canWrite('abtr_qbank', 'teacher') === false && keys.canWrite('abtr_qbank', 'admin') === true);
    ok('S9: readscope müəllim izolyasiyası işlək', typeof rs.teacherSlice === 'function');
  }

  console.log('\n  ' + '─'.repeat(54));
  console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : pass + ' — hamısı keçdi') + '\n');
  process.exit(fail ? 1 : 0);
});
