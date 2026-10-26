'use strict';
/* =========================================================================
   1v1 Duello — Mərhələ 3a: server matç mühərriki (iki oyunçu simulyasiyası)
   node server/duel-match.test.js
   ========================================================================= */
const os = require('os');
const path = require('path');
const fs = require('fs');
process.env.ABTR_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'abtr-dm-'));

const store = require('./store');
const duel = require('./duel');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); return; }
  fail++; console.log('  ✗ ' + name + (extra !== undefined ? '\n      → ' + JSON.stringify(extra) : ''));
}

console.log('\n1v1 Duello — Mərhələ 3a (matç mühərriki)');
console.log('──────────────────────────────────────────────────');

/* Sual bankı: 'math' üzrə 5 qapalı sual, HAMISININ düzgün cavabı index 1 */
const bank = [];
for (let i = 0; i < 5; i++) bank.push({ subj: 'math', type: 'closed', qAz: 'Sual ' + i, opts: [{ az: 'A' }, { az: 'B' }, { az: 'C' }, { az: 'D' }], correct: 1 });
store.writeKey(null, 'abtr_qbank', JSON.stringify(bank), false);

const acc = { p1: { firstName: 'Bir', lastName: 'A', group: 'I' }, p2: { firstName: 'İki', lastName: 'B', group: 'I' } };
const accById = (id) => acc[id] || null;
const me1 = { id: 'p1', email: 'p1@x.az', role: 'student' };
const me2 = { id: 'p2', email: 'p2@x.az', role: 'student' };
const settings = { kind: 'subjects', subjects: ['math'], perSubject: 3, seconds: 20, mode: 'quick' };

/* ---------- matchmaking ---------- */
let j1 = duel.queueJoin(me1, settings, accById);
ok('1-ci oyunçu növbəyə düşür (matched=false)', j1.ok && j1.matched === false && j1.queued === true);
let j2 = duel.queueJoin(me2, settings, accById);
ok('2-ci oyunçu eyni açarla cütləşir (matched=true)', j2.ok && j2.matched === true && !!j2.matchId);
const mid = j2.matchId;

ok('növbə boşalır (hər ikisi matçda)', duel.queuePoll(me1).matched === true && duel.queuePoll(me2).matched === true);
ok('aktiv matç varkən yenidən qoşulmaq olmur', duel.queueJoin(me1, settings, accById).err === 'already_in_duel');

/* fərqli ayarlar cütləşmir */
let other = duel.queueJoin({ id: 'p9', role: 'student' }, { kind: 'subjects', subjects: ['math'], perSubject: 5, seconds: 30 }, accById);
ok('fərqli ayarlar cütləşmir (növbədə qalır)', other.matched === false);
duel.queueLeave({ id: 'p9' });

/* ---------- countdown ---------- */
let s1 = duel.matchState(me1, mid, Date.now());
ok('countdown fazası + startsAt + total=3', s1.ok && s1.phase === 'countdown' && s1.total === 3 && s1.startsAt > 0);
ok('rəqib məlumatı görünür', s1.opponent && s1.opponent.id === 'p2' && s1.me.id === 'p1');
ok('countdown-da sual GETMİR', !s1.question);
const startsAt = s1.startsAt;

/* ---------- play: hər sual üçün p1 düz (1), p2 səhv (0) ---------- */
let t = startsAt + 1;
for (let qi = 0; qi < 3; qi++) {
  let a = duel.matchState(me1, mid, t), b = duel.matchState(me2, mid, t);
  ok('sual ' + qi + ': play fazası, eyni qIndex', a.phase === 'play' && b.phase === 'play' && a.qIndex === qi && b.qIndex === qi);
  ok('sual ' + qi + ': hər ikisi eyni sualı görür', a.question.qAz === b.question.qAz);
  ok('sual ' + qi + ': düzgün cavab client-ə GETMİR', a.question.correct === undefined && !('correct' in a.question));
  /* p1 düz (tez), p2 səhv (gec) */
  let r1 = duel.answer(me1, mid, qi, 1, t + 1000);
  let r2 = duel.answer(me2, mid, qi, 0, t + 5000);
  ok('sual ' + qi + ': cavablar qəbul olundu', r1.ok && r2.ok);
  /* hər ikisi cavab verdi → reveal */
  let rv = duel.matchState(me1, mid, t + 5001);
  ok('sual ' + qi + ': reveal + düzgün cavab açıldı (1)', rv.phase === 'reveal' && rv.reveal && rv.reveal.correct === 1);
  ok('sual ' + qi + ': p1 düz, xal>100', rv.reveal.you.correct === true && rv.reveal.you.points >= 100);
  ok('sual ' + qi + ': p2 səhv (0 xal)', rv.reveal.opp.correct === false && rv.reveal.opp.points === 0);
  /* reveal bitsin → növbəti/sonluq */
  t = (t + 5000) + duel.REVEAL_MS + 2;
}

/* ---------- finish ---------- */
let f1 = duel.matchState(me1, mid, t);
let f2 = duel.matchState(me2, mid, t);
ok('matç bitdi (finished)', f1.phase === 'finished' && f2.phase === 'finished');
ok('p1 qalib (nəticə win), p2 məğlub', f1.result === 'win' && f2.result === 'lose');
ok('yekun hesab: p1 > p2', f1.final.you > f1.final.opp && f2.final.you < f2.final.opp);
ok('p1 XP > 0 (ən azı qələbə +50)', f1.xp.total >= 50);
ok('profil serverdə yeniləndi (p1 win)', duel.getProfile(me1).wins === 1 && duel.getProfile(me1).xp === f1.xp.total);
ok('profil serverdə yeniləndi (p2 loss)', duel.getProfile(me2).losses === 1);
ok('tarixçəyə hər iki oyunçu üçün yazıldı', duel.history(me1, 5).length === 1 && duel.history(me2, 5).length === 1);

/* ---------- vaxt bitməsi: heç kim cavab verməsə də irəliləyir ---------- */
duel.queueJoin({ id: 'q1', role: 'student' }, settings, accById);
let jj = duel.queueJoin({ id: 'q2', role: 'student' }, settings, accById);
const mid2 = jj.matchId;
let cs = duel.matchState({ id: 'q1' }, mid2, Date.now()); duel.matchState({ id: 'q2' }, mid2, Date.now());
let tt = cs.startsAt + 1;
duel.matchState({ id: 'q1' }, mid2, tt); duel.matchState({ id: 'q2' }, mid2, tt);   /* play — hər ikisi onlayn */
/* hər ikisi onlayn qalır (hər ~10 san poll), amma cavab vermir → deadline-timeout (grace yox) */
duel.matchState({ id: 'q1' }, mid2, tt + 10000); duel.matchState({ id: 'q2' }, mid2, tt + 10000);
const tOut = tt + settings.seconds * 1000 + 10;
duel.matchState({ id: 'q2' }, mid2, tOut);
let timedOut = duel.matchState({ id: 'q1' }, mid2, tOut);
ok('cavabsız deadline keçəndə reveal-a keçir', timedOut.phase === 'reveal' && timedOut.reveal.you.points === 0);

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
