'use strict';
/* =========================================================================
   Abunəliklər — `abtr.abtr_subs` cədvəli
   -------------------------------------------------------------------------
   Əvvəl BÜTÜN abunəliklər `abtr_state`-də tək bir açarın içində e-poçt ilə
   açarlanmış obyekt idi. Limit yox idi (yəni məlumat silinmirdi), amma:
     • 5000 abunəçi ≈ 1.5 MB — hər dəyişiklikdə bütövlükdə oxunub yazılırdı,
     • «oxu → dəyiş → bütövlükdə geri yaz» olduğu üçün eyni anda iki
       dəyişiklik bir-birini üzərinə yaza bilirdi (premium səhvinin ailəsi).

   billing.js sinxron qalır: sorğunun əvvəlində oxucuya aid dilim yaddaşa
   qoyulur, yazıda isə yalnız DƏYİŞƏN hesablar upsert olunur.
   ========================================================================= */

const store = require('./store');

const KEY = 'abtr_subs';
const low = (v) => String(v == null ? '' : v).trim().toLowerCase();

let baseline = null;                       /* Map(email → JSON) */
const pending = [];

function toRow(email, sub) {
  return {
    email: low(email),
    status: String((sub && sub.status) || ''),
    plan_code: String((sub && sub.planCode) || ''),
    period_end: (sub && sub.periodEnd) ? String(sub.periodEnd) : null,
    payload: JSON.stringify(sub || {})
  };
}

function fromRows(rows) {
  const map = {};
  (rows || []).forEach((r) => {
    try { const v = JSON.parse(r.payload); if (v && typeof v === 'object') map[low(r.email)] = v; }
    catch (e) { /* yararsız sətir atlanır */ }
  });
  return map;
}

/* emails: massiv (null = hamı) */
async function load(emails, limit) {
  const rows = await store.sb.subsLoad(emails, limit);
  return fromRows(rows);
}

/* Sorğunun əvvəlində. cohort: server tərəfdə lazım olan e-poçtlar
   (tələbə üçün öz müəllimin bütün sinfi — komissiya dərəcəsi ondan asılıdır).
   Client-ə çatan hissəni readscope.ownSubs onsuz da daraldır. */
async function inject(cohort) {
  baseline = null;
  if (!store.isRemote()) return;
  let map = {};
  try { map = await load(cohort, cohort ? 2000 : 5000); } catch (e) { map = {}; }
  const m = new Map();
  Object.keys(map).forEach((k) => m.set(k, JSON.stringify(map[k])));
  baseline = m;
  store.injectGlobal(KEY, JSON.stringify(map));
}

/* billing.js bütöv xəritəni verir — biz yalnız fərqi yazırıq. */
function save(map) {
  if (!store.isRemote()) { store.writeJSON(KEY, map, null, false); return 0; }
  const base = baseline || new Map();
  const rows = [];
  Object.keys(map || {}).forEach((k) => {
    const em = low(k);
    const s = JSON.stringify(map[k]);
    if (base.get(em) !== s) { rows.push(toRow(em, map[k])); base.set(em, s); }
  });
  baseline = base;
  store.injectGlobal(KEY, JSON.stringify(map));
  if (!rows.length) return 0;
  pending.push(store.sb.subsUpsert(rows).catch((e) => {
    console.error('[subs] yazı xətası:', e.message);
    throw e;
  }));
  return rows.length;
}

async function flush() {
  if (!pending.length) return;
  const list = pending.slice();
  pending.length = 0;
  await Promise.all(list);
}

async function migrate() {
  if (!store.isRemote()) return 0;
  const raw = store.readJSON(KEY, null, null, false);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 0;
  const emails = Object.keys(raw);
  if (!emails.length) return 0;
  await store.sb.subsUpsert(emails.map((k) => toRow(k, raw[k])));
  store.writeJSON(KEY, {}, null, false);
  return emails.length;
}

module.exports = { KEY, inject, save, load, flush, migrate };
