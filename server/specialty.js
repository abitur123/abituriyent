'use strict';
/* =========================================================================
   İxtisas seçimi & şans kalkulyatoru — server modulu (Mərhələ 2)
   -------------------------------------------------------------------------
   • DİM keçid balları (specialty_cutoffs) + dövlət sifarişi statistikası
     (specialty_state_stats) OXUNUR — Supabase tipli cədvəllərdən, Supabase
     yoxdursa `server/data/specialty-cutoffs.json` bundle-dan (oflayn/dev).
   • Tələbə hədəfləri (student_specialty_targets) OXUNUR/YAZILIR.
   • Şans hesablaması (match), müqayisə balı (compareCut), ad əlaqəsi
     (baseName/statFor) — client ilə EYNİ formuladır (vahid mənbə).
   Qeyd: cutoffs/stats STATIK referans datadır — prosesdə keşlənir.
   ========================================================================= */
const fs = require('fs');
const path = require('path');
const store = require('./store');
const db = require('./db-supabase');

const YEAR = 2026;
const GROUPS = ['I', 'II', 'III', 'IV'];
/* Bundle fallback — yalnız Supabase yoxdursa (lokal/dev) oxunur; repo-da izlənir.
   Prod-da (Vercel) mənbə Supabase tipli cədvəllərdir. */
const DATA_FILE = path.join(__dirname, '..', 'scripts', 'specialty-cutoffs.json');
const STATS_FILE = path.join(__dirname, '..', 'scripts', 'specialty-stats.json');
const TARGETS_KEY = 'abtr_spec_targets';   /* oflayn fallback — qlobal KV: { [studentId]: [cutoffId] } */

let _cache = null;        /* { cutoffs, stats, statByName, source, loadedAt } */
let _loading = null;

/* ---- saf köməkçilər (client ilə eyni) ---- */
function baseName(n) {
  return String(n || '')
    .replace(/\s*\((tədris|təhsil)[^)]*\)/gi, '')
    .replace(/\s*\([^)]*filialı\)/gi, '')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}
function uniCount(c, s) {
  if (!s || !s.universityDistribution) return null;
  const d = s.universityDistribution, u = c.universityName, i = d.indexOf(u);
  if (i < 0) return null;
  const m = d.slice(i + u.length).match(/^\s*\((\d+)\)/);
  return m ? +m[1] : null;
}
/* S = tələbənin balı, C = keçid balı.
   Yüksək: S ≥ C+15 (85–99%) · Orta: C−10 ≤ S < C+15 (50–84%) · Aşağı: S < C−10 (<50%) */
function match(S, C) {
  if (typeof S !== 'number' || typeof C !== 'number') return { cat: 'na', pct: 0, gap: 0 };
  const d = S - C; let pct, cat;
  if (d >= 15) { cat = 'high'; pct = Math.min(99, 85 + Math.floor((d - 15) / 5)); }
  else if (d >= -10) { cat = 'mid'; pct = Math.round(50 + (d + 10) / 25 * 34); if (pct > 84) pct = 84; }
  else { cat = 'low'; pct = Math.max(2, Math.round(49 + (d + 10) * 0.8)); }
  return { cat, pct, gap: Math.round(d * 10) / 10 };
}
/* Müqayisə ediləcək keçid balı: 'sf' → d.s., 'paid' → ümumi; 'all' → d.s. varsa d.s., yoxdursa ümumi */
function compareCut(c, fund) {
  if (fund === 'paid') return c.cutoffScore;
  if (fund === 'sf') return c.stateFundedCutoffScore;
  return typeof c.stateFundedCutoffScore === 'number' ? c.stateFundedCutoffScore : c.cutoffScore;
}
function buildStatIndex(stats) {
  const idx = {};
  (stats || []).forEach((s) => { idx[s.group + '|' + baseName(s.specialtyName)] = s; });
  return idx;
}
function statFor(index, c) { return index[c.group + '|' + baseName(c.specialtyName)] || null; }

/* ---- data yüklə (Supabase → bundle fallback), keşlə ---- */
function loadBundle() {
  try {
    const rows = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    return Array.isArray(rows) ? rows : [];
  } catch (e) { return []; }
}
function loadStatsBundle() {
  try {
    const rows = JSON.parse(fs.readFileSync(STATS_FILE, 'utf8'));
    return Array.isArray(rows) ? rows : [];
  } catch (e) { return []; }
}
async function ensureLoaded() {
  if (_cache) return _cache;
  if (_loading) return _loading;
  _loading = (async () => {
    let cutoffs = [], stats = [], source = 'bundle';
    if (db.configured()) {
      try {
        cutoffs = await db.specialtyCutoffsLoad();
        stats = await db.specialtyStatsLoad();
        source = 'supabase';
      } catch (e) { cutoffs = []; stats = []; }
    }
    if (!cutoffs.length) { cutoffs = loadBundle(); source = db.configured() ? 'bundle-fallback' : 'bundle'; }
    if (!stats.length) { stats = loadStatsBundle(); }   /* dövlət-sifarişi stats — Supabase boşdursa bundle */
    const statByName = buildStatIndex(stats);
    _cache = { cutoffs, stats, statByName, source, loadedAt: Date.now() };
    _loading = null;
    return _cache;
  })();
  return _loading;
}
function _resetCache() { _cache = null; _loading = null; }   /* test üçün */

/* ---- /api/specialty cavabı: bütün cutoffs + stats + meta ---- */
async function catalog() {
  const c = await ensureLoaded();
  const present = {};
  c.cutoffs.forEach((r) => { present[r.group] = true; });
  return {
    ok: true,
    meta: { year: YEAR, groups: GROUPS, loaded: GROUPS.filter((g) => present[g]), source: c.source, count: c.cutoffs.length },
    cutoffs: c.cutoffs,
    stats: c.stats
  };
}

/* ---- hədəflər ---- */
function _localTargets() { return store.readJSON(TARGETS_KEY, {}, null, false) || {}; }
async function targetsGet(studentId) {
  if (!studentId) return [];
  if (db.configured()) {
    try { return await db.specialtyTargetsLoad(studentId); } catch (e) { /* fallback */ }
  }
  const all = _localTargets();
  return Array.isArray(all[studentId]) ? all[studentId] : [];
}
async function targetToggle(studentId, cutoffId, on) {
  if (!studentId || !cutoffId) return { ok: false, err: 'bad_request' };
  /* cutoffId mövcud ixtisasa aid olmalıdır (uydurma id-ləri rədd et) */
  const c = await ensureLoaded();
  const exists = c.cutoffs.some((r) => r.id === cutoffId);
  if (!exists) return { ok: false, err: 'unknown_specialty' };
  if (db.configured()) {
    try {
      if (on) await db.specialtyTargetAdd(studentId, cutoffId);
      else await db.specialtyTargetRemove(studentId, cutoffId);
      return { ok: true, targets: await db.specialtyTargetsLoad(studentId) };
    } catch (e) { /* fallback */ }
  }
  const all = _localTargets();
  const cur = Array.isArray(all[studentId]) ? all[studentId] : [];
  const next = on ? (cur.indexOf(cutoffId) < 0 ? [cutoffId].concat(cur) : cur) : cur.filter((x) => x !== cutoffId);
  all[studentId] = next;
  store.writeJSON(TARGETS_KEY, all, null, false);
  return { ok: true, targets: next };
}

module.exports = {
  baseName, uniCount, match, compareCut, buildStatIndex, statFor,
  ensureLoaded, catalog, targetsGet, targetToggle, _resetCache,
  YEAR, GROUPS
};
