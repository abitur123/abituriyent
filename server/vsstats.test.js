'use strict';
/* =========================================================================
   vsstats.test.js — Vahid sınaq satış/iştirak statistikası (REAL alqoritm)
   Qəbul meyarları C/D/E + qrup aqreqasiyası (A) realistik ssenari ilə:
   çoxlu qrup, çoxlu vahid sınaq, çoxlu alış, refund, pending/failed,
   yarımçıq və tamamlanmış cəhdlər, tarixi (pkgId) və ambiguity qeydləri.
   ========================================================================= */
const VS = require('../vsstats.js');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
console.log('\n  Vahid sınaq statistikası — realistik ssenari\n  ' + '─'.repeat(52));

/* === Vahid sınaqlar === */
const vsList = [
  { id: 'V1', group: 'I',  buraxilisPkgId: 'P1-blok-01', blokPkgId: 'P1-main-01' },  // Qrup I (RK)
  { id: 'V2', group: 'II', buraxilisPkgId: 'P2b',        blokPkgId: 'P2k' },         // Qrup II
  { id: 'V3', group: 'II', buraxilisPkgId: 'P3b',        blokPkgId: 'PSHARED' },     // PSHARED paylaşılır →
  { id: 'V4', group: 'II', buraxilisPkgId: 'P4b',        blokPkgId: 'PSHARED' }      // ambiguity (V3+V4)
];

/* === Ödənişlər (abtr_payTx) — type:'exam' === */
const pays = [
  { id: 't1',  type: 'exam', user: 'A@x.az', vsId: 'V1', amount: 30, status: 'ok',   date: '2026-01-01' }, // A paid
  { id: 't2',  type: 'exam', user: 'b@x.az', vsId: 'V1', amount: 30, status: 'ok',   date: '2026-01-01' }, // B paid
  { id: 't3',  type: 'exam', user: 'c@x.az', vsId: 'V1', amount: 0,  status: 'ok',   date: '2026-01-02', free: true }, // C free
  { id: 't3b', type: 'exam', user: 'a@x.az', vsId: 'V1', amount: 30, status: 'ok',   date: '2026-01-03' }, // A again (dup txn)
  { id: 'r1',  type: 'exam', user: 'a@x.az',             amount: -30, status: 'refunded', refundOf: 't1', date: '2026-01-04' }, // refund A
  { id: 't5',  type: 'exam', user: 'd@x.az', vsId: 'V2', amount: 40, status: 'pending', date: '2026-02-01' }, // pending
  { id: 't6',  type: 'exam', user: 'e@x.az', vsId: 'V2', amount: 40, status: 'failed',  date: '2026-02-01' }, // failed
  { id: 't7',  type: 'exam', user: 'f@x.az', vsId: 'V2', amount: 40, status: 'ok',   date: '2026-02-02' }, // F paid
  { id: 't8',  type: 'exam', user: 'g@x.az', pkgId: 'P2b', amount: 40, status: 'ok',  date: '2026-02-03' }, // tarixi: unikal pkgId → V2
  { id: 't9',  type: 'exam', user: 'h@x.az', pkgId: 'PSHARED', amount: 40, status: 'ok', date: '2026-02-04' }, // ambiguous → atfolunmur
  { id: 't10', type: 'subscription', user: 'a@x.az', amount: 9, status: 'ok', date: '2026-01-10' } // abunə — sayılmır
];

/* === Nəticələr (abtr_results) — role:'student', tamamlanmış hissə === */
const results = [
  { role: 'student', user: 'a@x.az', vsId: 'V1', pkgId: 'P1-blok-01', answered: 20, total: 20, dim: 150, date: '2026-01-05', name: 'Ayan', sid: 'S-A' },
  { role: 'student', user: 'a@x.az', vsId: 'V1', pkgId: 'P1-main-01', answered: 13, total: 13, dim: 200, date: '2026-01-06', name: 'Ayan', sid: 'S-A' },
  { role: 'student', user: 'b@x.az', vsId: 'V1', pkgId: 'P1-blok-01', answered: 20, total: 20, dim: 140, date: '2026-01-05', name: 'Bəhram', sid: 'S-B' },
  { role: 'student', user: 'f@x.az', vsId: 'V2', pkgId: 'P2b',        answered: 10, total: 20, dim: 50,  date: '2026-02-05', name: 'Fidan', sid: 'S-F' }
];

const SM = VS.statsMap(vsList, pays, results);
const v = (id) => VS.view(SM.byId[id]);

/* ===== C — Satış & gəlir ===== */
const V1 = v('V1');
ok('C: V1 uğurlu alış sayı = 4 (t1,t2,t3,t3b)', V1.purchases === 4, V1.purchases);
ok('C: V1 unikal alıcı = 3 (a,b,c) — əməliyyatdan AYRI', V1.buyers === 3, V1.buyers);
ok('C: V1 brutto = 90', V1.gross === 90, V1.gross);
ok('C: V1 toplanmış = 60 (90 − 30 refund)', V1.collected === 60, V1.collected);
ok('C: V1 refund = 30', V1.refunded === 30, V1.refunded);
const V2 = v('V2');
ok('C: V2 pending = 1 (ayrıca)', V2.pending === 1 && V2.pendingAmt === 40, [V2.pending, V2.pendingAmt]);
ok('C: V2 failed = 1 (ayrıca)', V2.failed === 1, V2.failed);
ok('C: V2 alış = 2 (t7 + tarixi t8)', V2.purchases === 2, V2.purchases);
ok('C: V2 toplanmış = 80 (pending/failed daxil deyil)', V2.collected === 80, V2.collected);

/* ===== D — İştirak (alış ≠ iştirak) ===== */
ok('D: V1 tamamlandı = 1 (A iki hissə)', V1.completed === 1, V1.completed);
ok('D: V1 davam edir = 1 (B bir hissə)', V1.inProgress === 1, V1.inProgress);
ok('D: V1 başlanmayıb = 1 (C alıб, cəhd yox)', V1.notStarted === 1, V1.notStarted);
ok('D: V1 yarımçıq = 0', V1.abandoned === 0, V1.abandoned);
ok('D: V2 yarımçıq = 1 (F answered<total)', V2.abandoned === 1, V2.abandoned);
ok('D: V2 başlanmayıb = 1 (G tarixi alıб, cəhd yox)', V2.notStarted === 1, V2.notStarted);
ok('D: alış ≠ iştirak — V1 alıcı(3) ≠ tamamlayan(1)', V1.buyers !== V1.completed);
/* tələbə-səviyyə detalları */
const aRow = V1.students.find(r => r.email === 'a@x.az');
ok('D: A tələbə sətri — tamamlandı + nəticə 350', aRow && aRow.attemptStatus === 'completed' && aRow.dim700 === 350, aRow);
ok('D: A bitmə tarixi = 2026-01-06 (son hissə)', aRow && aRow.doneDate === '2026-01-06', aRow && aRow.doneDate);
const cRow = V1.students.find(r => r.email === 'c@x.az');
ok('D: C — pulsuz alıcı, başlanmayıb, bitmə tarixi yox', cRow && cRow.payStatus === 'free' && cRow.attemptStatus === 'notStarted' && cRow.doneDate === '', cRow);

/* ===== E — Tarixi data & bütövlük ===== */
ok('E: ambiguous PSHARED alışı (t9) HEÇ bir vahid sınağa atfolunmur', v('V3').purchases === 0 && v('V4').purchases === 0, [v('V3').purchases, v('V4').purchases]);
const totalAttributed = ['V1','V2','V3','V4'].reduce((a,id)=>a+v(id).purchases,0);
ok('E: ambiguous + abunə kənarda — atfolunan alış = 6 (bütün ok exam 7, t9 xaric)', totalAttributed === 6, totalAttributed);
ok('E: xam qeydlər TOXUNULMUR (pays 11, results 4 qalır)', SM.raw.pays.length === 11 && SM.raw.results.length === 4, [SM.raw.pays.length, SM.raw.results.length]);
ok('E: refund ikiqat saymır — gross(90) dəyişməz, yalnız collected azalır', V1.gross === 90 && V1.collected === 60);
ok('E: e-poçt reqistri fərq etmir (A@ və a@ eyni alıcı)', V1.buyers === 3);

/* ===== A — Qrup-səviyyə aqreqasiya ===== */
const groupAgg = (gid) => vsList.filter(x => x.group === gid).reduce((acc, x) => {
  const s = v(x.id); acc.purchases += s.purchases; acc.collected += s.collected; return acc; }, { purchases: 0, collected: 0 });
const gI = groupAgg('I'), gII = groupAgg('II');
ok('A: Qrup I aqreqat — alış 4, gəlir 60 (yalnız V1)', gI.purchases === 4 && gI.collected === 60, gI);
ok('A: Qrup II aqreqat — alış 2, gəlir 80 (V2+V3+V4)', gII.purchases === 2 && gII.collected === 80, gII);
ok('A: qrup statistikası yalnız o qrupun vahid sınaqlarından', gI.purchases + gII.purchases === totalAttributed);

/* ===== Kənar hallar ===== */
ok('boş S → sıfır view (crash yox)', VS.view(null).buyers === 0 && VS.view(null).students.length === 0);
const empty = VS.statsMap([], [], []);
ok('boş giriş → boş byId', Object.keys(empty.byId).length === 0);

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi (' + pass + ')') + '\n');
process.exit(fail ? 1 : 0);
