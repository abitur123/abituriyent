'use strict';
/* =========================================================================
   1v1 Duello — server tərəfi (Mərhələ 2)
   -------------------------------------------------------------------------
   • XP SERVERDƏ hesablanır (section 4 qaydaları) — client xal/XP göndərmir,
     yalnız xam sayğacları (nəticə, seriya, sürətli cavab, hesab) göndərir.
   • Profil + matç tarixçəsi KV açarlarında saxlanılır (server_only):
       abtr_duelProfiles = { [sid]: {xp,wins,losses,draws,winStreak,bestStreak} }
       abtr_duelMatches  = [ {sid, at, oppName, myScore, opScore, result, xp, ...} ]
   • Mərhələ 3-də real-time matç serverdə işləyəcək (Supabase Realtime) və
     suallar/cavablar/vaxt tam serverdə idarə olunacaq.
   ========================================================================= */

const store = require('./store');

const DUEL_TTL_MATCHES = 2000;          /* saxlanan matç tarixçəsi həddi */

function tierOf(lv) {
  return lv >= 12 ? 'Almaz' : lv >= 8 ? 'Platin' : lv >= 5 ? 'Qızıl' : lv >= 3 ? 'Gümüş' : 'Bronz';
}
function levelOf(xp) { return Math.floor((Number(xp) || 0) / 250) + 1; }
function sidOf(me) { return String((me && (me.id || me.email)) || ''); }

function _profiles() {
  try { const o = store.readJSON('abtr_duelProfiles', {}, null, false); return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {}; }
  catch (e) { return {}; }
}
function _matches() {
  try { const a = store.readJSON('abtr_duelMatches', [], null, false); return Array.isArray(a) ? a : []; }
  catch (e) { return []; }
}
function _saveProfiles(o) { store.writeKey(null, 'abtr_duelProfiles', JSON.stringify(o), false); }
function _saveMatches(a) { store.writeKey(null, 'abtr_duelMatches', JSON.stringify(a.slice(0, DUEL_TTL_MATCHES)), false); }

function emptyProfile() { return { xp: 0, wins: 0, losses: 0, draws: 0, winStreak: 0, bestStreak: 0, updatedAt: null }; }

/* XP serverdə (section 4): win+50, draw+20, loss+5; +10 seriya(≥3); +15 sürət(≥3); quit=0 */
function computeXp(result, bestStreak, fast) {
  if (result === 'quit') return { total: 0, lines: [] };
  const base = result === 'win' ? 50 : result === 'draw' ? 20 : 5;
  const lines = [[result === 'win' ? 'Qələbə' : result === 'draw' ? 'Heç-heçə' : 'İştirak', base]];
  if ((bestStreak || 0) >= 3) lines.push(['Seriya (' + bestStreak + ' ardıcıl düz)', 10]);
  if ((fast || 0) >= 3) lines.push(['Sürətli cavablar (' + fast + ')', 15]);
  const total = lines.reduce((a, l) => a + l[1], 0);
  return { total, lines: lines.map(([l, v]) => ({ label: l, value: v })) };
}

function publicProfile(p) {
  const pp = Object.assign(emptyProfile(), p || {});
  const lv = levelOf(pp.xp);
  const games = (pp.wins || 0) + (pp.losses || 0) + (pp.draws || 0);
  return {
    xp: pp.xp || 0, wins: pp.wins || 0, losses: pp.losses || 0, draws: pp.draws || 0,
    winStreak: pp.winStreak || 0, bestStreak: pp.bestStreak || 0,
    level: lv, tier: tierOf(lv), games, winRate: games ? Math.round((pp.wins || 0) / games * 100) : 0
  };
}

function getProfile(me) {
  const sid = sidOf(me);
  const p = _profiles()[sid] || emptyProfile();
  return publicProfile(p);
}

const _int = (v, lo, hi) => Math.max(lo, Math.min(hi, parseInt(v, 10) || 0));

/* Bitən (demo) matçı yazır: profili yeniləyir, tarixçəyə əlavə edir, XP-ni
   serverdə hesablayır. Client XP/xal GÖNDƏRMİR — yalnız sayğaclar. */
function recordResult(me, body) {
  const sid = sidOf(me);
  if (!sid) return { ok: false, err: 'no_user' };
  const result = ['win', 'lose', 'draw', 'quit'].includes(String(body.result)) ? String(body.result) : null;
  if (!result) return { ok: false, err: 'bad_result' };
  const n = _int(body.n, 0, 400);
  const myScore = _int(body.myScore, 0, 1000000), opScore = _int(body.opScore, 0, 1000000);
  const bestStreak = _int(body.bestStreak, 0, 400), fast = _int(body.fast, 0, 400);
  const xp = computeXp(result, bestStreak, fast);

  const profs = _profiles();
  const p = Object.assign(emptyProfile(), profs[sid] || {});
  p.xp = (p.xp || 0) + xp.total;
  if (result === 'win') { p.wins = (p.wins || 0) + 1; p.winStreak = (p.winStreak || 0) + 1; p.bestStreak = Math.max(p.bestStreak || 0, p.winStreak); }
  else { if (result === 'lose' || result === 'quit') p.losses = (p.losses || 0) + 1; else p.draws = (p.draws || 0) + 1; p.winStreak = 0; }
  p.updatedAt = new Date().toISOString();
  profs[sid] = p; _saveProfiles(profs);

  const matches = _matches();
  matches.unshift({
    id: 'd_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    sid, at: Date.now(), oppName: String(body.oppName || 'Rəqib').slice(0, 60),
    oppIni: String(body.oppIni || '?').slice(0, 4), myScore, opScore, result,
    xp: xp.total, n, mode: String(body.mode || 'quick').slice(0, 10), group: String(body.group || '').slice(0, 8)
  });
  _saveMatches(matches);
  return { ok: true, xp, profile: publicProfile(p) };
}

function history(me, limit) {
  const sid = sidOf(me);
  return _matches().filter((m) => m.sid === sid).slice(0, limit || 30);
}

/* Liderlik: dövr üzrə XP matç tarixçəsindən, qrup üzrə süzülür. «me» profildən.
   accById: id→hesab funksiyası (ad/baş hərflər/qrup üçün). */
function leaderboard(me, opts, accById) {
  const period = ['week', 'month', 'all'].includes(String(opts.period)) ? String(opts.period) : 'week';
  const sort = String(opts.sort) === 'wr' ? 'wr' : 'xp';
  const now = Date.now();
  const since = period === 'week' ? now - 7 * 864e5 : period === 'month' ? now - 30 * 864e5 : 0;
  const matches = _matches();
  const profs = _profiles();
  const mySid = sidOf(me);
  const myAcc = accById ? accById(mySid) : null;
  const myGroup = String(opts.group || (myAcc && myAcc.group) || 'I');

  /* dövr XP + Q/M hər sid üçün */
  const agg = {};
  if (period === 'all') {
    Object.keys(profs).forEach((sid) => { const p = profs[sid] || {}; agg[sid] = { xp: p.xp || 0, w: p.wins || 0, l: (p.losses || 0) + (p.draws || 0) }; });
  } else {
    matches.forEach((m) => { if (m.at < since) return; const a = agg[m.sid] || (agg[m.sid] = { xp: 0, w: 0, l: 0 }); a.xp += (m.xp || 0); if (m.result === 'win') a.w++; else a.l++; });
    /* XP toplayıb amma bu dövrdə oynamayanlar da görünsün (0 ilə) — yalnız «me» */
    if (!agg[mySid] && profs[mySid]) agg[mySid] = { xp: 0, w: 0, l: 0 };
  }

  const rows = Object.keys(agg).map((sid) => {
    const acc = accById ? accById(sid) : null;
    const nm = acc ? ((acc.firstName || '') + ' ' + (acc.lastName || '')).trim() || acc.name || acc.email : 'Abituriyent';
    const ini = acc ? ((acc.firstName || acc.name || '?')[0] || '?').toUpperCase() + ((acc.lastName || ' ')[0] || '').toUpperCase() : '?';
    const grp = acc ? (acc.group || '') : '';
    const lv = levelOf((profs[sid] || {}).xp || 0);
    const a = agg[sid];
    return { sid, name: nm, ini, group: grp, level: lv, tier: tierOf(lv), vip: false,
      xp: a.xp, wins: a.w, losses: a.l, winRate: (a.w + a.l) ? Math.round(a.w / (a.w + a.l) * 100) : 0,
      me: sid === mySid };
  }).filter((r) => !r.group || r.group === myGroup || r.me);

  rows.sort((x, y) => sort === 'wr' ? (y.winRate - x.winRate || y.xp - x.xp) : (y.xp - x.xp || y.winRate - x.winRate));
  rows.forEach((r, i) => { r.rank = i + 1; });
  const meRow = rows.find((r) => r.me) || null;
  return { period, sort, group: myGroup, rows, me: meRow };
}

/* =========================================================================
   Mərhələ 3a — SERVER-AUTHORITATIVE matç mühərriki (matchmaking + oyun)
   -------------------------------------------------------------------------
   • Suallar/düzgün cavablar SERVERDƏ seçilir (examkey bankından); client
     reveal-dan əvvəl düzgün cavabı ALMIR.
   • Vaxt serverdə ölçülür (hər oyunçuya sual göndərilən andan).
   • Faza maşını hadisə-əsaslıdır (davamlı proses yoxdur — Vercel-ə uyğun):
     hər state/answer sorğusunda `_advance` serverin saxladığı deadline-a
     görə irəliləyir (deadline keçsə reveal, reveal bitsə növbəti/sonluq).
   • Nəqliyyat 3a-da polling-dir (işləyir); 3c-də Supabase Realtime push.
   KV açarları (server_only): abtr_duelQueue, abtr_duelLive.
   ========================================================================= */
const examkey = require('./examkey');

const CD_MS = 10000;          /* countdown 10 san */
const REVEAL_MS = 1900;       /* reveal müddəti */
const QUEUE_TTL_MS = 90000;   /* növbə girişi 90 san sonra köhnəlir */
const MATCH_TTL_MS = 2 * 60 * 60 * 1000;

function _queue() { try { const o = store.readJSON('abtr_duelQueue', {}, null, false); return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {}; } catch (e) { return {}; } }
function _saveQueue(o) { store.writeKey(null, 'abtr_duelQueue', JSON.stringify(o), false); }
function _live() { try { const o = store.readJSON('abtr_duelLive', {}, null, false); return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {}; } catch (e) { return {}; } }
function _saveLive(o) { store.writeKey(null, 'abtr_duelLive', JSON.stringify(o), false); }

function _subjList(settings) {
  const raw = Array.isArray(settings.subjects) ? settings.subjects.map(String) : [];
  return Array.from(new Set(raw)).filter(Boolean).sort();
}
function matchKey(settings) {
  const kind = settings.kind === 'group' ? 'group' : 'subjects';
  const per = Math.max(1, Math.min(30, parseInt(settings.perSubject, 10) || 3));
  const sec = Math.max(5, Math.min(180, parseInt(settings.seconds, 10) || 20));
  const scope = kind === 'group' ? ('g:' + String(settings.group || '')) : ('s:' + _subjList(settings).join(','));
  return [kind, scope, per, sec].join('|');
}

/* Bankdan hər fənn üzrə `per` qapalı sual seç (düzgün cavabı olanlardan). */
function _buildQuestions(settings) {
  const idx = examkey.bankIndex();
  const all = Object.keys(idx).map((fp) => idx[fp]);
  const per = Math.max(1, Math.min(30, parseInt(settings.perSubject, 10) || 3));
  const subs = _subjList(settings);
  const out = [];
  subs.forEach((subj) => {
    const pool = all.filter((q) => q && q.subj === subj && (q.type || 'closed') === 'closed'
      && Array.isArray(q.opts) && q.opts.length >= 2 && examkey.correctOf(q) !== null);
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    pool.slice(0, per).forEach((q) => out.push({
      subj, qAz: q.qAz || q.q || '', qRu: q.qRu || '',
      opts: q.opts.map((o) => ({ az: (o && (o.az || o.text)) || (typeof o === 'string' ? o : ''), ru: (o && o.ru) || '' })),
      correct: examkey.correctOf(q)
    }));
  });
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = out[i]; out[i] = out[j]; out[j] = t; }
  return out;
}

function _meta(acc, sid) {
  const lv = levelOf((_profiles()[sid] || {}).xp || 0);
  const nm = acc ? (((acc.firstName || '') + ' ' + (acc.lastName || '')).trim() || acc.name || acc.email) : 'Abituriyent';
  const ini = acc ? (((acc.firstName || acc.name || '?')[0] || '?').toUpperCase() + ((acc.lastName || ' ')[0] || '').toUpperCase()) : '?';
  return { id: sid, name: nm, ini, level: lv, tier: tierOf(lv) };
}

function _activeMatchOf(sid, live) {
  const l = live || _live();
  const id = Object.keys(l).find((mid) => { const m = l[mid]; return m && !m.finished && (m.p1 === sid || m.p2 === sid); });
  return id ? l[id] : null;
}

/* Matç obyektini yaradır (quick və otaq üçün ortaq). */
function _createMatch(p1, p2, settings, accById) {
  const questions = _buildQuestions(settings);
  if (!questions.length) return { ok: false, err: 'no_questions' };
  const now = Date.now();
  const mid = 'm_' + now.toString(36) + Math.random().toString(36).slice(2, 6);
  const m = {
    id: mid, p1, p2, key: matchKey(settings),
    settings: { kind: settings.kind === 'group' ? 'group' : 'subjects', group: settings.group || '', subjects: _subjList(settings), perSubject: Math.max(1, Math.min(30, parseInt(settings.perSubject, 10) || 3)), seconds: Math.max(5, Math.min(180, parseInt(settings.seconds, 10) || 20)), mode: settings.mode === 'custom' ? 'custom' : 'quick' },
    questions, createdAt: now, startsAt: now + CD_MS, phase: 'countdown', qIndex: 0,
    deadline: 0, sentAt: {}, answers: { [p1]: [], [p2]: [] }, scores: { [p1]: 0, [p2]: 0 },
    streak: { [p1]: 0, [p2]: 0 }, bestStreak: { [p1]: 0, [p2]: 0 }, fast: { [p1]: 0, [p2]: 0 },
    meta: { [p1]: _meta(accById ? accById(p1) : null, p1), [p2]: _meta(accById ? accById(p2) : null, p2) },
    lastSeen: { [p1]: now, [p2]: now }, finished: false, winner: null
  };
  const live = _live(); live[mid] = m; _saveLive(live);
  return { ok: true, matchId: mid };
}

/* ---- Dost otağı (kod/dəvət linki) ---- */
const ROOM_TTL_MS = 10 * 60 * 1000;
function _rooms() { try { const o = store.readJSON('abtr_duelRooms', {}, null, false); return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {}; } catch (e) { return {}; } }
function _saveRooms(o) { store.writeKey(null, 'abtr_duelRooms', JSON.stringify(o), false); }
function _genCode(rooms) { let c, g = 0; do { c = 'ABT-' + Math.random().toString(36).slice(2, 6).toUpperCase(); } while (rooms[c] && g++ < 25); return c; }

function createRoom(me, settings, accById) {
  const sid = sidOf(me); if (!sid) return { ok: false, err: 'no_user' };
  if (_activeMatchOf(sid)) return { ok: false, err: 'already_in_duel' };
  const now = Date.now(); const rooms = _rooms();
  Object.keys(rooms).forEach((c) => { if (now > (rooms[c].expiresAt || 0) || rooms[c].hostId === sid) delete rooms[c]; });
  const code = _genCode(rooms);
  rooms[code] = { code, hostId: sid, status: 'waiting', createdAt: now, expiresAt: now + ROOM_TTL_MS, matchId: null,
    settings: { kind: settings.kind === 'group' ? 'group' : 'subjects', group: settings.group || '', subjects: _subjList(settings), perSubject: Math.max(1, Math.min(30, parseInt(settings.perSubject, 10) || 5)), seconds: Math.max(5, Math.min(180, parseInt(settings.seconds, 10) || 30)), mode: 'custom' } };
  _saveRooms(rooms);
  return { ok: true, code, settings: rooms[code].settings, expiresInSec: Math.round(ROOM_TTL_MS / 1000) };
}
function roomPoll(me, code) {
  const sid = sidOf(me);
  const m = _activeMatchOf(sid);
  if (m) return { ok: true, matched: true, matchId: m.id };
  const rooms = _rooms(); const r = rooms[String(code || '').toUpperCase()];
  if (!r) return { ok: true, matched: false, status: 'closed' };
  if (Date.now() > r.expiresAt) { delete rooms[r.code]; _saveRooms(rooms); return { ok: true, matched: false, status: 'expired' }; }
  return { ok: true, matched: false, status: r.status, waitSec: Math.max(0, Math.ceil((r.expiresAt - Date.now()) / 1000)) };
}
function joinRoom(me, code, accById) {
  const sid = sidOf(me); if (!sid) return { ok: false, err: 'no_user' };
  if (_activeMatchOf(sid)) return { ok: false, err: 'already_in_duel' };
  const cc = String(code || '').trim().toUpperCase(); const rooms = _rooms(); const r = rooms[cc];
  if (!r) return { ok: false, err: 'not_found' };
  if (Date.now() > r.expiresAt) { delete rooms[cc]; _saveRooms(rooms); return { ok: false, err: 'expired' }; }
  if (r.status !== 'waiting' || r.matchId) return { ok: false, err: 'full' };
  if (r.hostId === sid) return { ok: false, err: 'own_room' };
  const cm = _createMatch(r.hostId, sid, r.settings, accById);
  if (!cm.ok) return cm;
  r.status = 'playing'; r.matchId = cm.matchId; _saveRooms(rooms);
  return { ok: true, matchId: cm.matchId };
}
function closeRoom(me, code) {
  const sid = sidOf(me); const rooms = _rooms(); const r = rooms[String(code || '').trim().toUpperCase()];
  if (r && r.hostId === sid) { delete rooms[r.code]; _saveRooms(rooms); }
  return { ok: true };
}

/* ---- Bot fallback (10 san real rəqib tapılmasa) ----
   Reytinqsiz, şəffaf «🤖 Təlim rəqibi»; çətinlik oyunçunun səviyyəsinə uyğun.
   Bot serverdə oynayır (client-də saxta simulyasiya YOX). */
const BOT_ROSTER = [
  { id: 'a', name: 'Aysel', acc: 0.82, speed: 1.15 },
  { id: 'b', name: 'Nihad', acc: 0.74, speed: 1.05 },
  { id: 'c', name: 'Leyla', acc: 0.68, speed: 1.0 },
  { id: 'd', name: 'Tural', acc: 0.6, speed: 0.95 },
  { id: 'e', name: 'Günay', acc: 0.55, speed: 0.9 }
];
function _pickBot(myLevel) {
  /* səviyyə yüksəldikcə daha güclü bot */
  const idx = Math.max(0, Math.min(BOT_ROSTER.length - 1, Math.round((myLevel - 1) / 2)));
  const b = Object.assign({}, BOT_ROSTER[Math.min(idx, BOT_ROSTER.length - 1)]);
  b.level = Math.max(1, myLevel + (Math.random() < 0.5 ? 0 : 1));
  b.ini = (b.name[0] || 'B').toUpperCase() + 'B';
  return b;
}
/* Botun cari suala cavabını vaxtında qeyd edir (plan bir dəfə qurulur). */
function _botTick(m, now) {
  const bsid = m.p2, qi = m.qIndex;
  if (m.answers[bsid][qi]) return;
  m.botPlan = m.botPlan || {};
  const T = m.settings.seconds * 1000;
  if (!m.botPlan[qi]) {
    const willCorrect = Math.random() < (m.botCfg.acc || 0.7);
    const at = Math.min(T * 0.92, Math.round(T * (0.15 + Math.random() * 0.5) / (m.botCfg.speed || 1)));
    m.botPlan[qi] = { willCorrect, at };
  }
  const plan = m.botPlan[qi];
  const el = now - (m.sentAt[bsid] || (m.deadline - T));
  if (el >= plan.at) {
    const q = m.questions[qi]; let opt;
    if (plan.willCorrect) opt = q.correct;
    else { const w = []; for (let i = 0; i < q.opts.length; i++) if (i !== q.correct) w.push(i); opt = w.length ? w[Math.floor(Math.random() * w.length)] : null; }
    m.answers[bsid][qi] = { opt, ms: Math.max(0, Math.min(T, el)), correct: false, points: 0 };
  }
}
/* 10 san sonra bot matçı yaradır (növbədən çıxarır). */
function botMatch(me, settings, accById) {
  const sid = sidOf(me); if (!sid) return { ok: false, err: 'no_user' };
  if (_activeMatchOf(sid)) return { ok: false, err: 'already_in_duel' };
  const questions = _buildQuestions(settings);
  if (!questions.length) return { ok: false, err: 'no_questions' };
  const q = _queue(); if (q[sid]) { delete q[sid]; _saveQueue(q); }
  const now = Date.now();
  const myLv = levelOf((_profiles()[sid] || {}).xp || 0);
  const bot = _pickBot(myLv); const bsid = 'bot_' + bot.id;
  const mid = 'm_' + now.toString(36) + Math.random().toString(36).slice(2, 6);
  const m = {
    id: mid, p1: sid, p2: bsid, bot: true, botCfg: { acc: bot.acc, speed: bot.speed }, botPlan: {},
    key: matchKey(settings),
    settings: { kind: settings.kind === 'group' ? 'group' : 'subjects', group: settings.group || '', subjects: _subjList(settings), perSubject: Math.max(1, Math.min(30, parseInt(settings.perSubject, 10) || 3)), seconds: Math.max(5, Math.min(180, parseInt(settings.seconds, 10) || 20)), mode: settings.mode === 'custom' ? 'custom' : 'quick' },
    questions, createdAt: now, startsAt: now + CD_MS, phase: 'countdown', qIndex: 0, deadline: 0, sentAt: {},
    answers: { [sid]: [], [bsid]: [] }, scores: { [sid]: 0, [bsid]: 0 }, streak: { [sid]: 0, [bsid]: 0 }, bestStreak: { [sid]: 0, [bsid]: 0 }, fast: { [sid]: 0, [bsid]: 0 },
    meta: { [sid]: _meta(accById ? accById(sid) : null, sid), [bsid]: { id: bsid, name: '🤖 ' + bot.name, ini: bot.ini, level: bot.level, tier: tierOf(bot.level), bot: true } },
    lastSeen: { [sid]: now, [bsid]: now }, finished: false, winner: null
  };
  const live = _live(); live[mid] = m; _saveLive(live);
  return { ok: true, matched: true, matchId: mid, bot: true };
}

/* Disconnect: bir oyunçu 15 san poll etməzsə, qalan oyunçu qalib (quitter 0 XP). */
function _graceLoser(m, now) {
  if (m.phase === 'finished' || m.bot) return null;   /* bot heç vaxt bağlantı itirmir */
  const ls = m.lastSeen || {};
  const s1 = now - (ls[m.p1] || m.createdAt), s2 = now - (ls[m.p2] || m.createdAt);
  if (s1 > 15000 && s2 <= 15000) return { loser: m.p1, winner: m.p2 };
  if (s2 > 15000 && s1 <= 15000) return { loser: m.p2, winner: m.p1 };
  return null;
}

/* Növbəyə qoşul / cütləşdir. accById: id→hesab. */
function queueJoin(me, settings, accById) {
  const sid = sidOf(me);
  if (!sid) return { ok: false, err: 'no_user' };
  const live = _live();
  if (_activeMatchOf(sid, live)) return { ok: false, err: 'already_in_duel' };
  const key = matchKey(settings);
  const myLv = levelOf((_profiles()[sid] || {}).xp || 0);
  const now = Date.now();
  const q = _queue();
  /* köhnə girişləri təmizlə */
  Object.keys(q).forEach((k) => { if (now - (q[k].at || 0) > QUEUE_TTL_MS) delete q[k]; });

  /* eyni açarlı, ±2 səviyyə, özüm olmayan gözləyən oyunçu */
  let bestSid = null, bestDiff = 1e9;
  Object.keys(q).forEach((osid) => {
    if (osid === sid) return; const e = q[osid]; if (!e || e.key !== key) return;
    const diff = Math.abs((e.level || 1) - myLv);
    if (diff <= 2 && diff < bestDiff) { bestDiff = diff; bestSid = osid; }
  });
  /* genişləndirilmiş axtarış (any level) client istəyi ilə */
  if (!bestSid && settings.any) {
    Object.keys(q).forEach((osid) => { if (osid !== sid && q[osid] && q[osid].key === key) bestSid = osid; });
  }

  if (bestSid) {
    delete q[bestSid]; delete q[sid]; _saveQueue(q);
    const cm = _createMatch(bestSid, sid, settings, accById);   /* p1 = daha əvvəl gözləyən */
    if (!cm.ok) return cm;
    return { ok: true, matched: true, matchId: cm.matchId };
  }

  /* tapılmadı → növbəyə əlavə et */
  q[sid] = { sid, key, level: myLv, at: now, settings: { kind: settings.kind, group: settings.group, subjects: _subjList(settings), perSubject: settings.perSubject, seconds: settings.seconds, mode: settings.mode } };
  _saveQueue(q);
  return { ok: true, matched: false, queued: true };
}

function queueLeave(me) { const sid = sidOf(me); const q = _queue(); if (q[sid]) { delete q[sid]; _saveQueue(q); } return { ok: true }; }

/* Gözləyən oyunçu: cütləşdim? */
function queuePoll(me) {
  const sid = sidOf(me);
  const m = _activeMatchOf(sid);
  if (m) return { ok: true, matched: true, matchId: m.id };
  const q = _queue();
  if (q[sid]) return { ok: true, matched: false, searching: true, since: q[sid].at };
  return { ok: true, matched: false, searching: false };
}

/* Faza maşını — serverin deadline-ına görə irəliləyir (davamlı proses yoxdur). */
function _advance(m, now) {
  if (!m || m.finished) return m;
  const g = _graceLoser(m, now);
  if (g) { _finish(m, now, { [g.loser]: 'quit', [g.winner]: 'win' }); return m; }
  if (m.phase === 'countdown') {
    if (now >= m.startsAt) { m.phase = 'play'; m.qIndex = 0; m.deadline = now + m.settings.seconds * 1000; m.sentAt = { [m.p1]: now, [m.p2]: now }; }
    return m;
  }
  if (m.phase === 'play') {
    if (m.bot) _botTick(m, now);
    const a1 = m.answers[m.p1][m.qIndex], a2 = m.answers[m.p2][m.qIndex];
    if ((a1 && a2) || now >= m.deadline) { _resolve(m, now); }
    return m;
  }
  if (m.phase === 'reveal') {
    if (now >= (m.revealAt || 0) + REVEAL_MS) {
      if (m.qIndex + 1 < m.questions.length) {
        m.qIndex++; m.phase = 'play'; m.deadline = now + m.settings.seconds * 1000; m.sentAt[m.p1] = now; m.sentAt[m.p2] = now;
      } else { _finish(m, now); }
    }
    return m;
  }
  return m;
}

/* Sualın nəticəsini hesabla (hər oyunçu üçün server vaxtı ilə). */
function _resolve(m, now) {
  const q = m.questions[m.qIndex], T = m.settings.seconds * 1000;
  [m.p1, m.p2].forEach((sid) => {
    let a = m.answers[sid][m.qIndex];
    if (!a) { a = { opt: null, ms: T, correct: false, points: 0, late: true }; m.answers[sid][m.qIndex] = a; }
    const ok = a.opt != null && Number(a.opt) === Number(q.correct);
    const ms = Math.max(0, Math.min(T, a.ms));
    a.correct = ok;
    a.points = ok ? 100 + Math.round(50 * Math.max(0, T - ms) / T) : 0;
    m.scores[sid] += a.points;
    if (ok) { m.streak[sid]++; m.bestStreak[sid] = Math.max(m.bestStreak[sid], m.streak[sid]); if (ms <= T * 0.35) m.fast[sid]++; }
    else m.streak[sid] = 0;
  });
  m.phase = 'reveal'; m.revealAt = now;
}

function _finish(m, now, overrides) {
  if (m.finished) return;
  m.finished = true; m.finishedAt = now; m.phase = 'finished';
  const s1 = m.scores[m.p1], s2 = m.scores[m.p2];
  m.winner = s1 > s2 ? m.p1 : s2 > s1 ? m.p2 : null;
  if (overrides) { const w = Object.keys(overrides).find((k) => overrides[k] === 'win'); if (w) m.winner = w; }
  /* BOT (təlim) matçı — REYTINQSIZ: profil/liderlik/tarixçə YAZILMIR. */
  if (m.bot) {
    const sid = m.p1; const res = m.winner == null ? 'draw' : (m.winner === sid ? 'win' : 'lose');
    m.xpFor = { [sid]: { total: 0, lines: [], profile: publicProfile(_profiles()[sid] || {}), result: res, practice: true } };
    return;
  }
  /* hər oyunçu üçün XP + profil + tarixçə (server-authoritative) */
  const profs = _profiles(); const matches = _matches();
  const dayAgo = now - 864e5;
  [m.p1, m.p2].forEach((sid) => {
    const oppSid = sid === m.p1 ? m.p2 : m.p1;
    const res = (overrides && overrides[sid]) ? overrides[sid] : (m.winner == null ? 'draw' : (m.winner === sid ? 'win' : 'lose'));
    let xp = computeXp(res === 'quit' ? 'quit' : res, m.bestStreak[sid], m.fast[sid]);
    /* anti-abuse: eyni rəqibə qarşı gündə ən çox 5 oyun XP sayılır */
    const todayVsOpp = matches.filter((x) => x.sid === sid && x.oppSid === oppSid && x.at >= dayAgo).length;
    const capped = todayVsOpp >= 5;
    if (capped) xp = { total: 0, lines: [] };
    const p = Object.assign(emptyProfile(), profs[sid] || {});
    p.xp = (p.xp || 0) + xp.total;
    if (res === 'win') { p.wins++; p.winStreak = (p.winStreak || 0) + 1; p.bestStreak = Math.max(p.bestStreak || 0, p.winStreak); }
    else { if (res === 'draw') p.draws++; else p.losses++; p.winStreak = 0; }
    p.updatedAt = new Date().toISOString(); profs[sid] = p;
    matches.unshift({ id: 'd_' + now.toString(36) + Math.random().toString(36).slice(2, 5), sid, oppSid, at: now,
      oppName: m.meta[oppSid].name, oppIni: m.meta[oppSid].ini, myScore: m.scores[sid], opScore: m.scores[oppSid],
      result: (res === 'quit' ? 'quit' : res), xp: xp.total, n: m.questions.length, mode: m.settings.mode, group: m.settings.group || '' });
    m.xpFor = m.xpFor || {}; m.xpFor[sid] = { total: xp.total, lines: xp.lines, profile: publicProfile(p), result: (res === 'quit' ? 'lose' : res), capped: !!capped };
  });
  _saveProfiles(profs); _saveMatches(matches);
}

/* Oyunçuya görünən matç vəziyyəti (düzgün cavab reveal-dan əvvəl GETMİR). */
function matchState(me, matchId, now) {
  now = now || Date.now();
  const sid = sidOf(me);
  const live = _live();
  const m = live[matchId];
  if (!m) return { ok: false, err: 'no_match' };
  if (m.p1 !== sid && m.p2 !== sid) return { ok: false, err: 'forbidden' };
  m.lastSeen = m.lastSeen || {}; m.lastSeen[sid] = now;   /* disconnect/grace üçün */
  _advance(m, now);
  live[matchId] = m; _saveLive(live);

  const opp = sid === m.p1 ? m.p2 : m.p1;
  const view = {
    ok: true, matchId, phase: m.phase, startsAt: m.startsAt, qIndex: m.qIndex, total: m.questions.length, bot: !!m.bot,
    settings: m.settings, me: m.meta[sid], opponent: m.meta[opp],
    scores: { you: m.scores[sid], opp: m.scores[opp] },
    streak: { you: m.streak[sid], opp: m.streak[opp] }
  };
  if (m.phase === 'play' || m.phase === 'reveal') {
    const q = m.questions[m.qIndex];
    view.deadline = m.deadline;
    view.question = { qIndex: m.qIndex, subj: q.subj, qAz: q.qAz, qRu: q.qRu, opts: q.opts };  /* correct YOX */
    view.youAnswered = !!m.answers[sid][m.qIndex];
    view.oppAnswered = !!m.answers[opp][m.qIndex];
    if (m.phase === 'reveal') {
      const ya = m.answers[sid][m.qIndex], oa = m.answers[opp][m.qIndex];
      view.reveal = { correct: q.correct, you: { opt: ya.opt, points: ya.points, correct: ya.correct, ms: ya.ms }, opp: { opt: oa.opt, points: oa.points, correct: oa.correct } };
    }
  }
  if (m.phase === 'finished') {
    const xf = (m.xpFor || {})[sid] || {};
    view.result = xf.result || (m.winner == null ? 'draw' : (m.winner === sid ? 'win' : 'lose'));
    view.final = { you: m.scores[sid], opp: m.scores[opp] };
    view.xp = { total: (xf.total || 0), lines: (xf.lines || []) };
    view.profile = xf.profile || publicProfile(_profiles()[sid] || {});
    view.practice = !!xf.practice;
    const bd = (who) => { const ans = m.answers[who] || []; const times = ans.filter((a) => a && a.opt != null).map((a) => a.ms);
      return { correct: ans.filter((a) => a && a.correct).length, answered: times.length,
        avgMs: times.length ? Math.round(times.reduce((x, y) => x + y, 0) / times.length) : null,
        bestStreak: m.bestStreak[who], fast: m.fast[who] }; };
    view.breakdown = { you: bd(sid), opp: bd(opp) };
    /* bitmiş matçı bir müddət sonra təmizlə */
    if (now - (m.finishedAt || now) > 60000) { delete live[matchId]; _saveLive(live); }
  }
  return view;
}

/* Cavab — server vaxtı ilə (latency-ədalətli: sual göndərilən andan). */
function answer(me, matchId, qIndex, opt, now) {
  now = now || Date.now();
  const sid = sidOf(me);
  const live = _live();
  const m = live[matchId];
  if (!m) return { ok: false, err: 'no_match' };
  if (m.p1 !== sid && m.p2 !== sid) return { ok: false, err: 'forbidden' };
  m.lastSeen = m.lastSeen || {}; m.lastSeen[sid] = now;
  _advance(m, now);
  if (m.phase !== 'play') { live[matchId] = m; _saveLive(live); return { ok: false, err: 'not_playing' }; }
  if (Number(qIndex) !== m.qIndex) { live[matchId] = m; _saveLive(live); return { ok: false, err: 'wrong_question' }; }
  if (m.answers[sid][m.qIndex]) { live[matchId] = m; _saveLive(live); return { ok: true, already: true }; }
  if (now > m.deadline) { _advance(m, now); live[matchId] = m; _saveLive(live); return { ok: false, err: 'too_late' }; }
  const T = m.settings.seconds * 1000;
  const ms = Math.max(0, Math.min(T, now - (m.sentAt[sid] || m.deadline - T)));
  const o = parseInt(opt, 10);
  m.answers[sid][m.qIndex] = { opt: isNaN(o) ? null : o, ms, correct: false, points: 0 };
  _advance(m, now);                      /* hər ikisi cavab verdisə dərhal reveal */
  live[matchId] = m; _saveLive(live);
  return { ok: true };
}

module.exports = {
  getProfile, recordResult, history, leaderboard, publicProfile, computeXp, tierOf, levelOf,
  /* M3 mühərriki */
  matchKey, queueJoin, queueLeave, queuePoll, matchState, answer, _buildQuestions,
  /* M4: otaqlar */
  createRoom, joinRoom, roomPoll, closeRoom,
  /* Bot fallback */
  botMatch,
  CD_MS, REVEAL_MS, ROOM_TTL_MS
};
