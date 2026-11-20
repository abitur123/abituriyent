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
  const sc2 = await regrade.scan('Q1', 'admin@x.test', 'test reject');
  const rj = regrade.reject(sc2.request.id, 'admin@x.test');
  ok('reject → rejected, bal dəyişmir', rj.ok && rj.request.status === 'rejected' && (await results.load(['a@x.test'], 10, false))[0].dim === dimA0, rj);

  /* 6) APPLY — təsdiq */
  const ap = await regrade.apply(sc.request.id, 'admin@x.test');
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

  /* 7+8) DUBLİKAT/təkrar — ikinci apply idempotent */
  const ap2 = await regrade.apply(sc.request.id, 'admin@x.test');
  ok('təkrar apply → not_pending (idempotent)', ap2.ok === false && ap2.err === 'not_pending', ap2);

  /* reject olunmuş sorğunu apply etmək olmaz */
  const ap3 = await regrade.apply(sc2.request.id, 'admin@x.test');
  ok('rədd edilmiş sorğu apply olunmur', ap3.ok === false && ap3.err === 'not_pending', ap3);

  /* 2) eyni sual başqa nəticədə də — artıq A/B iki ayrı attempt idi (əhatə olundu) */
  ok('çoxlu attempt bir scan-da əhatə olunur', sc.request.estCount === 2);

  console.log('──────────────────────────────────────────────────');
  console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
  if (fail) process.exit(1);
});
