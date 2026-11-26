'use strict';
/* =========================================================================
   Maliyyə jurnalı — ödənişlər, komissiyalar, audit, payout
   -------------------------------------------------------------------------
   Bunlar da `abtr_state`-də tək-tək açarların içində JSON massivi idi və
   QLOBAL limitlə kəsilirdi: ödənişlər 1000, komissiya/audit 300. 5000
   abunəçi aylıq ödəniş etsə maliyyə tarixçəsi günlərlə silinərdi.

   İndi hər yazı `abtr_ledger` cədvəlində bir sətirdir.

   billing.js SİNXRON qalır — bilərəkdən: pul kodunu async-a çevirmək
   böyük riskdir. Bunun əvəzinə anbar qatı dəyişir:
     • sorğunun əvvəlində oxucuya aid dilim yaddaşa qoyulur (inject),
     • billing həmişəki kimi massivi oxuyub dəyişdirir,
     • yazıda isə massiv BÜTÖV yazılmır — ilkin vəziyyətlə fərq alınır və
       yalnız dəyişən/yeni sətirlər upsert olunur.
   Beləliklə siyahıdan düşən köhnə yazılar SİLİNMİR (limitin ziyanı yoxdur)
   və paralel yazılar bir-birini üzərinə yazmır.
   ========================================================================= */

const store = require('./store');

/* jurnal növü → köhnə açar adı */
const KINDS = {
  pay: 'abtr_payTx',
  comm: 'abtr_commTx',
  audit: 'abtr_subAudit',
  payout: 'abtr_payouts'
};

/* PART 23: audit tarixçəsi qorunur — 300-lük kiçik «arbitrary» hədd 10000-ə
   qaldırıldı (storage təhlükəsizliyi bəndi, retention siyasəti deyil). */
const LIMITS = { pay: 1000, comm: 1000, audit: 10000, payout: 300 };

const low = (v) => String(v == null ? '' : v).trim().toLowerCase();

/* Sorğu başlayanda yaddaşa qoyulan ilkin vəziyyət: kind → Map(id → JSON) */
const baseline = Object.create(null);

function keyOf(kind) { return KINDS[kind]; }

/* Məzmundan sabit hash — massivdəki MÖVQEDƏN asılı olmamalıdır */
function hash(str) {
  let h = 5381;
  for (let k = 0; k < str.length; k++) h = ((h * 33) ^ str.charCodeAt(k)) >>> 0;
  return h.toString(36) + '_' + str.length.toString(36);
}

function idOf(item, i) {
  if (item && item.id != null && String(item.id) !== '') return String(item.id);
  /* Audit yazılarının öz id-si yoxdur. Əvvəl açara massiv İNDEKSİ də
     qatılırdı — yeni yazı siyahının BAŞINA əlavə olunduğu üçün bütün
     köhnə yazıların indeksi sürüşür, deməli hamısının id-si dəyişir və
     hər dəfə YENİDƏN sətir kimi yazılırdı: N yazıdan sonra cədvəldə
     ~N²/2 sətir yığılırdı. İndi açar yalnız MƏZMUNDAN qurulur. */
  try { return 'h_' + hash(JSON.stringify(item) + '|' + low(item && item.at)); }
  catch (e) { return 'h_i' + i; }
}

function ownerOf(item) {
  if (!item || typeof item !== 'object') return '';
  return low(item.user || item.teacher || item.target || item.email || '');
}

function toRow(kind, item, i) {
  return {
    id: kind + ':' + idOf(item, i),
    kind: kind,
    user_email: ownerOf(item),
    date: item && (item.date || item.at) ? String(item.date || item.at) : new Date().toISOString(),
    payload: JSON.stringify(item)
  };
}

/* ---------------- oxu ---------------- */

async function load(kind, emails, limit) {
  const rows = await store.sb.ledgerLoad(kind, emails, limit || LIMITS[kind]);
  const out = [];
  rows.forEach((r) => {
    try { const v = JSON.parse(r.payload); if (v && typeof v === 'object') out.push(v); }
    catch (e) { /* yararsız sətir — atlanır */ }
  });
  return out;                              /* yenidən köhnəyə — massivlərin öz sırası */
}

/* Sorğunun əvvəlində: oxucuya aid dilimi yaddaşa qoy və ilkin vəziyyəti yadda saxla */
async function inject(me, studentEmails) {
  for (const kind of Object.keys(KINDS)) baseline[kind] = null;
  if (!store.isRemote()) return;

  const email = me ? low(me.email) : '';
  const role = me ? me.role : null;
  let emails = null;                        /* null = hamı (admin) */
  if (role === 'student') emails = [email];
  else if (role === 'teacher') emails = Array.from(new Set([email].concat((studentEmails || []).map(low))));
  else if (role !== 'admin') emails = [];   /* qonaq */

  for (const kind of Object.keys(KINDS)) {
    let list = [];
    try { list = await load(kind, emails, LIMITS[kind]); } catch (e) { list = []; }
    const m = new Map();
    list.forEach((x, i) => m.set(idOf(x, i), JSON.stringify(x)));
    baseline[kind] = m;
    store.injectGlobal(keyOf(kind), JSON.stringify(list));
  }
}

/* ---------------- yazı ---------------- */

/* billing.js massivi bütövlükdə verir; biz yalnız FƏRQİ yazırıq. */
function save(kind, list) {
  const key = keyOf(kind);
  if (!store.isRemote()) { store.writeJSON(key, list, null, false); return 0; }

  const base = baseline[kind] || new Map();
  const rows = [];
  (Array.isArray(list) ? list : []).forEach((x, i) => {
    const id = idOf(x, i);
    const s = JSON.stringify(x);
    if (base.get(id) !== s) { rows.push(toRow(kind, x, i)); base.set(id, s); }
  });
  baseline[kind] = base;
  /* Yaddaşdakı nüsxə də yenilənsin ki, eyni sorğuda sonrakı oxu düz olsun.
     DİQQƏT: injectGlobal `changed`-ə düşmür — açar bazaya geri yazılmır. */
  store.injectGlobal(key, JSON.stringify(list));
  if (!rows.length) return 0;
  /* Yazı fon prosesidir: sorğunun sonundakı pushChanges kimi gözlənilir */
  const pr = store.sb.ledgerUpsert(rows).catch((e) => {
    console.error('[ledger] yazı xətası:', e.message);
    throw e;
  });
  pending.push(pr);
  return rows.length;
}

const pending = [];

/* Sorğunun sonunda çağırılır — yazıların bitməsini gözləyir */
async function flush() {
  if (!pending.length) return;
  const list = pending.slice();
  pending.length = 0;
  await Promise.all(list);
}

/* Köhnə açarlardan cədvələ köçürmə — bir dəfə */
async function migrate() {
  if (!store.isRemote()) return 0;
  let n = 0;
  for (const kind of Object.keys(KINDS)) {
    const raw = store.readJSON(keyOf(kind), null, null, false);
    if (!Array.isArray(raw) || !raw.length) continue;
    const rows = raw.map((x, i) => toRow(kind, x, i));
    await store.sb.ledgerUpsert(rows);
    store.writeJSON(keyOf(kind), [], null, false);
    n += rows.length;
  }
  return n;
}

module.exports = { KINDS, LIMITS, inject, save, load, flush, migrate, idOf };
