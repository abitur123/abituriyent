'use strict';
/* =========================================================================
   İmtahan nəticələri — vahid giriş nöqtəsi
   -------------------------------------------------------------------------
   Əvvəl bütün nəticələr `abtr_state`-də TƏK bir açarın (`abtr_results`)
   içində JSON massivi idi:
     • son 2000 yazı ilə kəsilirdi — QLOBAL limit, istifadəçi başına yox;
     • hər sorğu massivi bütövlükdə çəkib parse edirdi;
     • yazı «oxu → əlavə et → bütövlükdə geri yaz» idi, kilid yoxdu, yəni
       eyni anda imtahan bitirən iki tələbədən biri itirdi.

   Supabase rejimində indi `abtr_results` CƏDVƏLİ işlədilir (hər cəhd bir
   sətir). Yerli (fayl) rejimdə köhnə açar saxlanılır — inkişaf üçün kifayət.

   Panelin gördüyü forma DƏYİŞMİR: snapshot-a yenə `abtr_results` adlı JSON
   massivi düşür, sadəcə artıq oxucuya lazım olan dilim.
   ========================================================================= */

const store = require('./store');

const KEY = 'abtr_results';
const low = (v) => String(v == null ? '' : v).trim().toLowerCase();

/* Oxucuya görə hədlər — snapshot ölçüsü istifadəçi sayı ilə böyüməsin */
const LIMITS = {
  own: 300,        /* öz cəhdləri */
  klass: 800,      /* müəllimin bütün tələbələri */
  admin: 1000,     /* admin panelin siyahıları */
  board: 400       /* liderlik cədvəli üçün başqalarının yığcam yazıları */
};

function isRemote() { return store.isRemote(); }

/* ---------------- yerli (fayl) rejim ---------------- */

function localAll() {
  const v = store.readJSON(KEY, [], null, false);
  return Array.isArray(v) ? v : [];
}

function localWrite(list) {
  store.writeJSON(KEY, list.slice(-5000), null, false);
}

/* ---------------- sətir ↔ qeyd ---------------- */

/* Eyni istifadəçi + eyni tarix = eyni cəhd. id-ni bundan qururuq ki,
   təkrar göndəriş dublikat yaratmasın (upsert on conflict id). */
function idOf(rec) {
  const raw = low(rec && rec.user) + '|' + String((rec && rec.date) || '');
  let h = 5381;
  for (let i = 0; i < raw.length; i++) h = ((h * 33) ^ raw.charCodeAt(i)) >>> 0;
  return 'r_' + h.toString(36) + '_' + raw.length.toString(36);
}

function toRow(rec) {
  return {
    id: idOf(rec),
    user_email: low(rec.user),
    sid: String(rec.sid || ''),
    /* Yararsız tarix (client saatı, pozuq qeyd) birbaşa Postgres-ə gedirdi:
       timestamptz onu rədd edir, bütün yazı uğursuz olur və İMTAHAN NƏTİCƏSİ
       İTİR (istifadəçi 500 görür). İndi normallaşdırılır. */
    date: validDate(rec.date),
    dim: typeof rec.dim === 'number' ? rec.dim : null,
    dim_max: typeof rec.dimMax === 'number' ? rec.dimMax : null,
    payload: JSON.stringify(rec)
  };
}

/* Postgres timestamptz-i «2026-09-08T10:00:00+00:00» kimi qaytarır, qeydin
   içindəki tarix isə «2026-09-08T10:00:00.000Z»-dir. İki sətir eyni cəhd
   olsa da mətnləri fərqlidir — ona görə eyniləşdirməni TARİXƏ görə yox,
   cədvəlin id-sinə görə aparırıq. */
function fromRow(row) {
  if (!row) return null;
  const rid = row.id ? String(row.id) : null;
  if (row.payload) {
    try {
      const r = JSON.parse(row.payload);
      if (r && typeof r === 'object') {
        if (rid) r.__rid = rid;
        return r;
      }
    } catch (e) { /* aşağıdakı yığcam formaya düşür */ }
  }
  /* payload çəkilməyib (yığcam oxu) — liderlik üçün bu qədəri bəsdir */
  const out = {
    user: row.user_email, date: isoOf(row.date),
    dim: row.dim, dimMax: row.dim_max, role: 'student'
  };
  if (rid) out.__rid = rid;
  return out;
}

/* Etibarlı ISO tarix qaytarır; yararsızdırsa indiki an. */
function validDate(v) {
  const d = new Date(v);
  return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function isoOf(v) {
  const d = new Date(v);
  return isNaN(d.getTime()) ? String(v || '') : d.toISOString();
}

/* ---------------- ictimai API ---------------- */

async function add(rec) {
  if (!isRemote()) {
    const all = localAll();
    if (!all.some((r) => low(r.user) === low(rec.user) && r.date === rec.date)) all.push(rec);
    localWrite(all);
    return rec;
  }
  await store.sb.resultsUpsert([toRow(rec)]);
  return rec;
}

/* Mövcud nəticəni id-ə görə YENİLƏ (regrade üçün). Orijinal cavablar
   (payload.qd) saxlanılır — yalnız bal/sayğaclar yenidən hesablanır. */
async function update(rec) {
  if (!isRemote()) {
    const all = localAll();
    const id = idOf(rec);
    const i = all.findIndex((r) => idOf(r) === id);
    if (i >= 0) all[i] = rec; else all.push(rec);
    localWrite(all);
    return rec;
  }
  await store.sb.resultsUpsert([toRow(rec)]);
  return rec;
}

/* emails: massiv (null = hamı). */
async function load(emails, limit, compact) {
  if (!isRemote()) {
    const all = localAll();
    const set = Array.isArray(emails) ? new Set(emails.map(low)) : null;
    const out = set ? all.filter((r) => set.has(low(r && r.user))) : all;
    return out.slice(-(limit || LIMITS.admin));
  }
  const rows = await store.sb.resultsLoad(emails, limit, compact);
  return rows.map(fromRow).filter(Boolean).reverse();   /* köhnədən yeniyə */
}

/* Yığcam oxuda payload çəkilmir, ona görə sətirdə AD və QRUP olmur.
   Liderlik cədvəli isə məhz onlara görə qruplaşdırır (name) və süzür
   (group) — nəticədə başqa tələbələr cədvəldə ümumiyyətlə görünmürdü.
   Kimliyi hesabdan tamamlayırıq; e-poçt readscope-da onsuz da silinir. */
function withIdentity(rows) {
  return rows.map((r) => {
    if (!r || (r.name && r.group)) return r;
    const acc = store.accountByEmail(low(r.user));
    if (!acc) return r;
    const c = Object.assign({}, r);
    if (!c.name) c.name = String(acc.name || '').trim() || String(acc.email || '').split('@')[0];
    if (!c.group) c.group = acc.group || '';
    return c;
  });
}

/* Başqalarının yazısı liderlik üçün lazımdır, amma şəxsi məlumat yox.
   Yığcam oxuda `payload` ümumiyyətlə çəkilmir — trafik minimaldır. */
function stripOther(r, meEmail) {
  if (low(r && r.user) === low(meEmail)) return r;
  const c = Object.assign({}, r);
  delete c.qa;
  delete c.sid;
  return c;
}

/* Oxucuya görə snapshot dilimi. me: { email, role } | null */
async function snapshotFor(me, studentEmails) {
  if (!me) return [];
  const email = low(me.email);

  if (me.role === 'admin') return load(null, LIMITS.admin, false);

  if (me.role === 'teacher') {
    const mine = Array.from(new Set([email].concat((studentEmails || []).map(low))));
    const own = await load(mine, LIMITS.klass, false);
    const board = await load(null, LIMITS.board, true);
    return finish(own, board, mine, email);
  }

  const own = await load([email], LIMITS.own, false);
  const board = await load(null, LIMITS.board, true);
  return finish(own, board, [email], email);
}

/* Tam yazısı olan cəhdlər liderlik dilimindən ÇIXARILIR: əks halda tələbənin
   öz imtahanı siyahıda İKİ dəfə görünürdü (biri tam, biri yığcam) — panel
   «24 sınaq» yazır, yığcam nüsxədə total/correct olmadığı üçün isə dəqiqlik
   NaN olurdu. Eyniləşdirmə cədvəl id-sinə görədir. */
function finish(own, board, mineEmails, meEmail) {
  const seen = new Set();
  own.forEach((r) => { const k = keyOf(r); if (k) seen.add(k); });
  const mine = new Set((mineEmails || []).map(low));
  const rest = withIdentity(board).filter((r) => {
    const k = keyOf(r);
    if (k && seen.has(k)) return false;
    return !mine.has(low(r && r.user));
  });
  return dedupe(own.concat(rest.map((r) => stripOther(r, meEmail))))
    .map((r) => { const c = Object.assign({}, r); delete c.__rid; return c; });
}

/* Cədvəl id-si varsa ona, yoxsa (yerli rejim) istifadəçi+tarixə görə */
function keyOf(r) {
  if (r && r.__rid) return 'r:' + r.__rid;
  return r ? idOf(r) : '';
}

/* Eyni cəhd həm «öz», həm «liderlik» siyahısına düşə bilər — tam olanı saxla */
function dedupe(list) {
  const byId = new Map();
  list.forEach((r) => {
    const k = keyOf(r);
    const cur = byId.get(k);
    /* Tam yazı ƏVVƏL gəlir (öz/sinif dilimi), yığcam yazı sonra. Yalnız
       yığcam olanı tam ilə əvəz edirik — əks istiqamətdə yox, yoxsa
       istifadəçi öz cavab jurnalını itirir. */
    if (!cur) { byId.set(k, r); return; }
    if (!cur.qa && r.qa) byId.set(k, r);
  });
  return Array.from(byId.values())
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
}

/* Köhnə açardan cədvələ köçürmə — bir dəfə, boot-da. */
async function migrate() {
  if (!isRemote()) return 0;
  const raw = store.readJSON(KEY, null, null, false);
  if (!Array.isArray(raw) || !raw.length) return 0;
  const rows = raw.filter((r) => r && r.user && r.date).map(toRow);
  if (rows.length) await store.sb.resultsUpsert(rows);
  /* Açarı boşaldırıq ki, hər sorğuda yenidən çəkilməsin və ikiqat sayılmasın */
  store.writeJSON(KEY, [], null, false);
  return rows.length;
}

module.exports = { add, update, load, snapshotFor, migrate, idOf, KEY, LIMITS };
