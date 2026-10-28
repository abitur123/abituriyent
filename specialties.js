/* Abituriyent — İxtisas seçimi client data loader.
   Data MƏNBƏYİ artıq bundle deyil: serverin `/api/specialty` endpoint-i
   (Supabase tipli cədvəllər → yoxdursa server bundle fallback). Bu modul
   həmin datanı çəkir və prototiplə EYNİ `window.AbtrSpecialties` API-sini qurur:
     meta, cutoffs, stats, byGroup(g), statFor(c), uniCount(c,s), match(S,C), compareCut(c,fund)
   Hazır olanda `abtr:spec-ready` hadisəsini yayımlayır (UI yenidən render olsun).
   Formulalar server/specialty.js ilə eynidir (vahid mənbə). */
(function () {
  function baseName(n) {
    return String(n || '')
      .replace(/\s*\((tədris|təhsil)[^)]*\)/gi, '')
      .replace(/\s*\([^)]*filialı\)/gi, '')
      .replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function uniCount(c, s) {
    if (!s || !s.universityDistribution) return null;
    var d = s.universityDistribution, u = c.universityName, i = d.indexOf(u);
    if (i < 0) return null;
    var m = d.slice(i + u.length).match(/^\s*\((\d+)\)/);
    return m ? +m[1] : null;
  }
  function match(S, C) {
    if (typeof S !== 'number' || typeof C !== 'number') return { cat: 'na', pct: 0, gap: 0 };
    var d = S - C, pct, cat;
    if (d >= 15) { cat = 'high'; pct = Math.min(99, 85 + Math.floor((d - 15) / 5)); }
    else if (d >= -10) { cat = 'mid'; pct = Math.round(50 + (d + 10) / 25 * 34); if (pct > 84) pct = 84; }
    else { cat = 'low'; pct = Math.max(2, Math.round(49 + (d + 10) * 0.8)); }
    return { cat: cat, pct: pct, gap: Math.round(d * 10) / 10 };
  }
  function compareCut(c, fund) {
    if (fund === 'paid') return c.cutoffScore;
    if (fund === 'sf') return c.stateFundedCutoffScore;
    return typeof c.stateFundedCutoffScore === 'number' ? c.stateFundedCutoffScore : c.cutoffScore;
  }

  var API = {
    meta: { year: 2026, groups: ['I', 'II', 'III', 'IV'], loaded: [], source: null, sample: false, count: 0 },
    cutoffs: [], stats: [], ready: false, loading: false, error: false,
    uniCount: uniCount, match: match, compareCut: compareCut,
    byGroup: function (g) { return API.cutoffs.filter(function (c) { return c.group === g; }); },
    statFor: function (c) { return API._statByName[c.group + '|' + baseName(c.specialtyName)] || null; },
    reload: function () { load(true); }
  };
  API._statByName = {};
  function rebuildIndex() {
    API._statByName = {};
    API.stats.forEach(function (s) { API._statByName[s.group + '|' + baseName(s.specialtyName)] = s; });
  }

  function apiBase() { return (window.AbtrSync && window.AbtrSync.base) ? window.AbtrSync.base : ''; }

  function load(force) {
    if (API.loading) return;
    if (API.ready && !force) return;
    API.loading = true;
    fetch(apiBase() + '/api/specialty', { credentials: 'include', headers: { Accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        API.loading = false;
        if (j && j.ok && Array.isArray(j.cutoffs)) {
          API.cutoffs = j.cutoffs;
          API.stats = Array.isArray(j.stats) ? j.stats : [];
          if (j.meta) { for (var k in j.meta) API.meta[k] = j.meta[k]; }
          rebuildIndex();
          API.ready = true; API.error = false;
        } else { API.error = true; }
        try { window.dispatchEvent(new Event('abtr:spec-ready')); } catch (e) {}
      })
      .catch(function () {
        API.loading = false; API.error = true;
        try { window.dispatchEvent(new Event('abtr:spec-ready')); } catch (e) {}
      });
  }

  window.AbtrSpecialties = API;
  if (document.readyState !== 'loading') load(); else document.addEventListener('DOMContentLoaded', function () { load(); });
})();
