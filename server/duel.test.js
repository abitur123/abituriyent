'use strict';
/* =========================================================================
   1v1 Duello — server (Mərhələ 2): XP/profil/tarixçə/liderlik
   node server/duel.test.js  (müvəqqəti ABTR_DATA_DIR ilə, izolyasiya)
   ========================================================================= */
const os = require('os');
const path = require('path');
const fs = require('fs');
process.env.ABTR_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'abtr-duel-'));

const duel = require('./duel');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); return; }
  fail++; console.log('  ✗ ' + name + (extra !== undefined ? '\n      → ' + JSON.stringify(extra) : ''));
}

console.log('\n1v1 Duello — server (XP/profil/tarixçə/liderlik)');
console.log('──────────────────────────────────────────────────');

/* ---------- XP qaydaları (section 4) ---------- */
ok('XP: qələbə = 50', duel.computeXp('win', 0, 0).total === 50);
ok('XP: heç-heçə = 20', duel.computeXp('draw', 0, 0).total === 20);
ok('XP: məğlubiyyət = 5', duel.computeXp('lose', 0, 0).total === 5);
ok('XP: qələbə + seriya(3) + sürət(3) = 75', duel.computeXp('win', 3, 3).total === 75);
ok('XP: seriya 2 bonus vermir', duel.computeXp('win', 2, 2).total === 50);
ok('XP: quit = 0', duel.computeXp('quit', 5, 5).total === 0);

/* ---------- level/tier ---------- */
ok('level: 0 XP → 1', duel.levelOf(0) === 1);
ok('level: 1200 XP → 5 (Qızıl)', duel.levelOf(1200) === 5 && duel.tierOf(5) === 'Qızıl');

const me = { id: 's1', email: 's1@x.az', role: 'student' };

/* ---------- recordResult: profil + XP serverdə ---------- */
let r = duel.recordResult(me, { result: 'win', myScore: 320, opScore: 210, bestStreak: 3, fast: 1, n: 5, mode: 'quick', oppName: 'A B', oppIni: 'AB' });
ok('qələbə yazılır: XP=60 (50+10 seriya), wins=1', r.ok && r.xp.total === 60 && r.profile.wins === 1 && r.profile.xp === 60);
ok('qələbə seriyası artır (winStreak=1)', r.profile.winStreak === 1);

/* client XP/xal göndərə bilmir — body.xp IGNORE olunur */
let r2 = duel.recordResult(me, { result: 'lose', myScore: 100, opScore: 300, bestStreak: 0, fast: 0, n: 5, xp: 99999, points: 99999 });
ok('client-in uydurma xp/points-i NƏZƏRƏ ALINMIR (loss=+5)', r2.ok && r2.xp.total === 5 && r2.profile.xp === 65 && r2.profile.winStreak === 0 && r2.profile.losses === 1);

/* ---------- profil oxunur, tarixçə saxlanılır ---------- */
ok('getProfile cəmi göstərir (65 XP, 1Q/1M)', duel.getProfile(me).xp === 65 && duel.getProfile(me).wins === 1 && duel.getProfile(me).losses === 1);
const hist = duel.history(me, 30);
ok('tarixçə 2 matç (ən yeni öndə)', hist.length === 2 && hist[0].result === 'lose' && hist[1].result === 'win');
ok('tarixçə yalnız bu istifadəçinin', hist.every((m) => m.sid === 's1'));

/* başqa istifadəçinin matçı qarışmır */
duel.recordResult({ id: 's2', email: 's2@x.az', role: 'student' }, { result: 'win', myScore: 400, opScore: 100, bestStreak: 0, fast: 0, n: 3 });
ok('başqa oyunçu öz tarixçəsini görür', duel.history({ id: 's2' }, 30).length === 1);
ok('mənim tarixçəm dəyişmir', duel.history(me, 30).length === 2);

/* ---------- liderlik: qrup süzgəci + sıralama + «me» ---------- */
const accs = {
  s1: { firstName: 'Xəzər', lastName: 'B', group: 'I' },
  s2: { firstName: 'Aysel', lastName: 'M', group: 'I' },
  s3: { firstName: 'Tural', lastName: 'Q', group: 'II' }
};
duel.recordResult({ id: 's3', email: 's3@x.az', role: 'student' }, { result: 'win', myScore: 500, opScore: 0, bestStreak: 4, fast: 4, n: 5, group: 'II' });
const lb = duel.leaderboard(me, { period: 'all', sort: 'xp', group: 'I' }, (id) => accs[id] || null);
ok('liderlik yalnız I qrupu (s3/II kənarda, me daxil)', lb.rows.every((x) => x.group === 'I' || x.me) && !lb.rows.some((x) => x.sid === 's3'));
ok('liderlik XP üzrə sıralı + rank', lb.rows.length >= 2 && lb.rows[0].rank === 1 && lb.rows[0].xp >= lb.rows[1].xp);
ok('«me» sətri işarələnir', lb.me && lb.me.sid === 's1' && lb.me.me === true);

/* həftəlik dövr: köhnə matçları saymır (hamısı indi yazıldığı üçün cari dövrdədir) */
const lbW = duel.leaderboard(me, { period: 'week', sort: 'wr' }, (id) => accs[id] || null);
ok('həftəlik dövr işləyir (me var)', !!lbW.me && lbW.period === 'week' && lbW.sort === 'wr');

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
