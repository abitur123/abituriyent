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

module.exports = { getProfile, recordResult, history, leaderboard, publicProfile, computeXp, tierOf, levelOf };
