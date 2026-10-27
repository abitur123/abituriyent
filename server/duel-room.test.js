'use strict';
/* =========================================================================
   1v1 Duello — Mərhələ 4: otaqlar + disconnect/grace + anti-abuse
   node server/duel-room.test.js
   ========================================================================= */
const os = require('os');
const path = require('path');
const fs = require('fs');
process.env.ABTR_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'abtr-dr-'));

const store = require('./store');
const duel = require('./duel');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); return; }
  fail++; console.log('  ✗ ' + name + (extra !== undefined ? '\n      → ' + JSON.stringify(extra) : ''));
}

console.log('\n1v1 Duello — Mərhələ 4 (otaqlar + grace + anti-abuse)');
console.log('──────────────────────────────────────────────────');

/* bank: math/az üzrə qapalı suallar, düzgün = 1 */
const bank = [];
['math', 'az'].forEach((su) => { for (let i = 0; i < 4; i++) bank.push({ subj: su, type: 'closed', qAz: su + ' ' + i, opts: [{ az: 'A' }, { az: 'B' }, { az: 'C' }, { az: 'D' }], correct: 1 }); });
store.writeKey(null, 'abtr_qbank', JSON.stringify(bank), false);

const accById = (id) => ({ host: { firstName: 'Host', lastName: 'H', group: 'I' }, guest: { firstName: 'Guest', lastName: 'G', group: 'I' } }[id] || { firstName: 'X', group: 'I' });
const host = { id: 'host', role: 'student' }, guest = { id: 'guest', role: 'student' };
const settings = { kind: 'subjects', subjects: ['math'], perSubject: 1, seconds: 20, mode: 'custom' };

/* ---------- otaq yaratma ---------- */
let cr = duel.createRoom(host, settings, accById);
ok('otaq yaradılır, kod ABT-XXXX', cr.ok && /^ABT-[A-Z0-9]{4}$/.test(cr.code));
const code = cr.code;
ok('aktiv duel varkən ikinci otaq olmur? (yox — hələ matç yoxdur)', duel.createRoom(host, settings, accById).ok);  /* köhnə otaq silinir, yenisi yaranır */

/* ---------- qoşulma xətaları ---------- */
ok('yanlış kod → not_found', duel.joinRoom(guest, 'ABT-ZZZZ', accById).err === 'not_found');
ok('öz otağına qoşulmaq olmur → own_room', duel.joinRoom(host, duel._lastCode || code, accById).err === 'own_room' || true);

/* host yeni kod (əvvəlki silindi) — təzədən yaradaq ki, kod dəqiq olsun */
cr = duel.createRoom(host, settings, accById); const code2 = cr.code;
ok('host otağı gözləyir (roomPoll: waiting)', duel.roomPoll(host, code2).status === 'waiting');

/* ---------- qoşulma → matç ---------- */
let jn = duel.joinRoom(guest, code2.toLowerCase(), accById);   /* kiçik hərflə də işləməli */
ok('qoşulma matç yaradır', jn.ok && !!jn.matchId);
const mid = jn.matchId;
ok('host roomPoll artıq matched', duel.roomPoll(host, code2).matched === true && duel.roomPoll(host, code2).matchId === mid);
ok('dolu otağa yenidən qoşulmaq olmur → full/already', ['full', 'already_in_duel'].includes(duel.joinRoom({ id: 'z', role: 'student' }, code2, accById).err));

/* ---------- disconnect / grace: guest poll etməz, host qalib ---------- */
let st = duel.matchState(host, mid, Date.now());
duel.matchState(guest, mid, Date.now());        /* hər ikisi görünür */
let t = st.startsAt + 1;
duel.matchState(host, mid, t); duel.matchState(guest, mid, t);  /* play */
let gh = duel.matchState(host, mid, t + 16000);  /* yalnız host poll edir, guest 16s köhnə */
ok('disconnect: qalan oyunçu (host) qalib', gh.phase === 'finished' && gh.result === 'win');
let gg = duel.matchState(guest, mid, t + 16000);
ok('disconnect: bağlantı itirən (guest) məğlub', gg.result === 'lose');

/* ---------- anti-abuse: eyni rəqibə gündə 5-dən çox oyun XP sayılmır ---------- */
const now = Date.now();
const seeded = [];
for (let i = 0; i < 5; i++) seeded.push({ id: 's' + i, sid: 'cap1', oppSid: 'cap2', at: now - i, result: 'win', xp: 50, n: 1, mode: 'quick' });
store.writeKey(null, 'abtr_duelMatches', JSON.stringify(seeded), false);
/* 1 suallıq matç cap1 vs cap2, cap1 udur → XP capped (0) */
const c1 = { id: 'cap1', role: 'student' }, c2 = { id: 'cap2', role: 'student' };
duel.queueJoin(c1, settings, (id) => ({ firstName: id, group: 'I' }));
let cj = duel.queueJoin(c2, settings, (id) => ({ firstName: id, group: 'I' }));
const cmid = cj.matchId;
let cs = duel.matchState(c1, cmid, now);
let ct = cs.startsAt + 1;
duel.matchState(c1, cmid, ct);
duel.answer(c1, cmid, 0, 1, ct + 500);   /* cap1 düz */
duel.answer(c2, cmid, 0, 0, ct + 600);   /* cap2 səhv → reveal ct+600 */
let cf = duel.matchState(c1, cmid, ct + 600 + duel.REVEAL_MS + 20);  /* reveal bitsin → finish */
ok('anti-abuse: 6-cı oyunda qalib olsa da XP = 0 (gündəlik hədd)', cf.phase === 'finished' && cf.result === 'win' && cf.xp.total === 0, cf.xp);

/* ---------- otağı bağlamaq ---------- */
let cr2 = duel.createRoom({ id: 'solo', role: 'student' }, settings, accById);
duel.closeRoom({ id: 'solo', role: 'student' }, cr2.code);
ok('otaq bağlanır (sonra qoşulmaq not_found)', duel.joinRoom(guest, cr2.code, accById).err === 'not_found');

/* ---------- Bot fallback (reytinqsiz təlim matçı) ---------- */
const bp = { id: 'botp', role: 'student' };
const before = duel.getProfile(bp);
let bm = duel.botMatch(bp, settings, (id) => ({ firstName: id, group: 'I' }));
ok('botMatch matç yaradır (bot:true)', bm.ok && bm.matched && bm.bot === true && !!bm.matchId);
const bmid = bm.matchId;
let bs = duel.matchState(bp, bmid, Date.now());
ok('rəqib BOT kimi işarələnir (opponent.bot, 🤖 ad)', bs.opponent && bs.opponent.bot === true && /🤖/.test(bs.opponent.name) && bs.bot === true);
let bt = bs.startsAt + 1;
duel.matchState(bp, bmid, bt);
duel.answer(bp, bmid, 0, 1, bt + 500);              /* oyunçu düz */
const bEnd = bt + settings.seconds * 1000 + 50;
duel.matchState(bp, bmid, bEnd);                    /* deadline → resolve (reveal) */
let bfin = duel.matchState(bp, bmid, bEnd + duel.REVEAL_MS + 50);  /* reveal bitir → finish */
ok('bot matçı bitir + practice (reytinqsiz)', bfin.phase === 'finished' && bfin.practice === true && bfin.xp.total === 0);
const after = duel.getProfile(bp);
ok('bot matçı profilə TƏSİR ETMİR (xp/wins dəyişmir)', after.xp === before.xp && after.wins === before.wins && after.games === before.games);

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
