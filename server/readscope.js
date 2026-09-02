'use strict';
/* =========================================================================
   OXUMA İCAZƏLƏRİ — /api/state hansı açarı kimə verir
   -------------------------------------------------------------------------
   Panellər bütöv kolleksiyaları oxuyub client-də süzür (dondurulmuş
   frontend belə qurulub). Ona görə süzgəci SERVERDƏ tətbiq edirik:
   istifadəçi yalnız görməli olduğu sətirləri alır.

   ⚠ Bu fayl olmadan qonaq bütün ödənişləri, istifadəçiləri və nəticələri
   oxuya bilirdi. Dəyişiklikdən sonra mütləq: node server/readscope.test.js
   ========================================================================= */

const low = (x) => String(x || '').trim().toLowerCase();

/* Qonaq (giriş etməmiş) yalnız bunları görür — Landing qiymətləri üçün */
const GUEST_KEYS = new Set(['abtr_subPlans']);

/* Yalnız admin görə bilər */
const ADMIN_ONLY = new Set([
  'abtr_commTx',      /* komissiya ledgeri */
  'abtr_payouts',     /* payout sorğuları */
  'abtr_subAudit',    /* audit jurnalı */
  'abtr_regs',        /* qeydiyyat yazıları */
  'abtr_payOrders',   /* ödəniş sifarişləri */
  'abtr_moderation',  /* bloklama/silmə siyahıları */
  'abtr_commTiers',
  'abtr_commSettings'
]);

/* Müəllim və admin görə bilər (tələbə yox) */
const STAFF_ONLY = new Set(['abtr_stuTeacher']);

/* --------------------------------------------------------------------- */

function parse(v, fb) {
  if (v == null) return fb;
  try { const p = JSON.parse(v); return p == null ? fb : p; } catch (e) { return fb; }
}

/* Ödənişlər: yalnız öz sətirlər */
function ownPayments(raw, email) {
  const all = parse(raw, []);
  if (!Array.isArray(all)) return raw;
  return JSON.stringify(all.filter((t) => low(t && t.user) === low(email)));
}

/* Abunəliklər: yalnız öz yazı */
function ownSubs(raw, email) {
  const all = parse(raw, {});
  if (!all || typeof all !== 'object') return raw;
  const k = low(email);
  return JSON.stringify(all[k] ? { [k]: all[k] } : {});
}

/* İstifadəçi siyahısı: əlaqə məlumatları gizlədilir.
   Ad/rol/qrup qalır — liderlik cədvəli və siyahılar üçün lazımdır. */
function publicUsers(raw, email) {
  const all = parse(raw, []);
  if (!Array.isArray(all)) return raw;
  const me = low(email);
  return JSON.stringify(all.map((u) => {
    if (!u) return u;
    if (low(u.email) === me) return u;            /* özünü tam görür */
    const c = Object.assign({}, u);
    delete c.phone;
    delete c.email;
    return c;
  }));
}

/* Nəticələr: liderlik üçün hamısı lazımdır, amma e-poçt gizlədilir */
function publicResults(raw, email) {
  const all = parse(raw, []);
  if (!Array.isArray(all)) return raw;
  const me = low(email);
  return JSON.stringify(all.map((r) => {
    if (!r) return r;
    if (low(r.user) === me) return r;             /* öz nəticəsi tam */
    const c = Object.assign({}, r);
    delete c.user;
    delete c.sid;
    delete c.qa;                                  /* cavab jurnalı başqasına lazım deyil */
    return c;
  }));
}

/* Sual reportları: yalnız özününkü */
function ownReports(raw, email) {
  const all = parse(raw, []);
  if (!Array.isArray(all)) return raw;
  return JSON.stringify(all.filter((r) => low(r && r.by) === low(email)));
}

/* =========================================================================
   Əsas funksiya: snapshot-u istifadəçiyə görə süz
   ========================================================================= */
function scopeSnapshot(snap, user) {
  const role = user ? user.role : null;
  const email = user ? user.email : '';
  const out = {};

  for (const key of Object.keys(snap)) {
    /* qonaq: yalnız ictimai açarlar */
    if (!user) {
      if (GUEST_KEYS.has(key)) out[key] = snap[key];
      continue;
    }

    if (role === 'admin') { out[key] = snap[key]; continue; }

    if (ADMIN_ONLY.has(key)) continue;
    if (STAFF_ONLY.has(key) && role !== 'teacher') continue;

    switch (key) {
      case 'abtr_payTx':  out[key] = ownPayments(snap[key], email); break;
      case 'abtr_subs':   out[key] = ownSubs(snap[key], email); break;
      case 'abtr_users':  out[key] = publicUsers(snap[key], email); break;
      case 'abtr_results': out[key] = publicResults(snap[key], email); break;
      case 'abtr_qReports': out[key] = ownReports(snap[key], email); break;
      default: out[key] = snap[key];
    }
  }
  return out;
}

module.exports = {
  scopeSnapshot, GUEST_KEYS, ADMIN_ONLY, STAFF_ONLY,
  ownPayments, ownSubs, publicUsers, publicResults, ownReports
};
