'use strict';
/* =========================================================================
   Store — sıfır asılılıqlı JSON fayl bazası (atomik yazı + debounce flush)
   -------------------------------------------------------------------------
   Dəyərlər STRING olaraq saxlanılır — frontend-in AbtrDB.getItem() tam
   olaraq nə gözləyirsə, o. Beləliklə heç bir shape uyğunsuzluğu yoxdur.

     db = {
       v: 1,
       global:   { <key>: <string> },
       users:    { <uid>: { <key>: <string> } },
       accounts: { <emailLower>: {id,email,role,name,salt,hash,createdAt,...} },
       sessions: { <token>: { uid, exp } }
     }
   ========================================================================= */

const fs = require('fs');
const path = require('path');

/* Data qovluğu env ilə dəyişdirilə bilər (test öz bazasında işləsin) */
const DATA_DIR = process.env.ABTR_DATA_DIR
  ? path.resolve(process.env.ABTR_DATA_DIR)
  : path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const TMP_FILE = path.join(DATA_DIR, 'db.json.tmp');
const LOCK_FILE = path.join(DATA_DIR, 'db.lock');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');

/* ---- Tək yazıçı zəmanəti (10-cu bənd) ----
   İki Node prosesi eyni bazaya yazsa data itər. Lock faylı ilə qarşısı alınır.
   Lock-da PID saxlanılır; proses ölübsə lock avtomatik təmizlənir. */
function acquireLock() {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) {}
  for (let i = 0; i < 2; i++) {
    try {
      const fd = fs.openSync(LOCK_FILE, 'wx');       /* atomik: mövcuddursa xəta */
      fs.writeSync(fd, String(process.pid));
      fs.closeSync(fd);
      const release = () => { try { fs.unlinkSync(LOCK_FILE); } catch (e) {} };
      process.on('exit', release);
      process.on('SIGINT', () => { release(); process.exit(0); });
      process.on('SIGTERM', () => { release(); process.exit(0); });
      return true;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      /* Lock var — sahibi hələ yaşayır? */
      let pid = 0;
      try { pid = Number(fs.readFileSync(LOCK_FILE, 'utf8').trim()); } catch (e2) {}
      let alive = false;
      if (pid > 0) { try { process.kill(pid, 0); alive = true; } catch (e3) { alive = false; } }
      if (alive) {
        throw new Error(
          'Baza artıq başqa proses tərəfindən istifadə olunur (PID ' + pid + ').\n' +
          '  Eyni anda yalnız BİR server işləyə bilər. Digərini dayandırın,\n' +
          '  və ya köhnə lock qalıbsa silin: ' + LOCK_FILE
        );
      }
      try { fs.unlinkSync(LOCK_FILE); } catch (e4) {}   /* ölü lock — təmizlə, yenidən cəhd */
    }
  }
  throw new Error('Baza lock-u alına bilmədi: ' + LOCK_FILE);
}

const EMPTY = { v: 1, global: {}, users: {}, accounts: {}, sessions: {} };

let db = null;
let flushTimer = null;
let flushing = false;
let dirty = false;

function normalizeDb(parsed) {
  const d = Object.assign({}, EMPTY, parsed);
  d.global = d.global || {};
  d.users = d.users || {};
  d.accounts = d.accounts || {};
  d.sessions = d.sessions || {};
  return d;
}

/* Baza korlanıbsa ən son sağlam yedəkdən bərpa et */
function restoreFromBackup() {
  try {
    const files = fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.json')).sort().reverse();
    for (const f of files) {
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, f), 'utf8'));
        console.warn('[store] baza yedəkdən bərpa olundu: ' + f);
        return normalizeDb(parsed);
      } catch (e) { /* bu yedək də korlanıb — növbətini yoxla */ }
    }
  } catch (e) {}
  return null;
}

function load(opts) {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) {}
  try { fs.mkdirSync(BACKUP_DIR, { recursive: true }); } catch (e) {}
  if (!(opts && opts.noLock)) acquireLock();

  let raw = null;
  try { raw = fs.readFileSync(DB_FILE, 'utf8'); } catch (e) { db = normalizeDb(null); return db; }

  try {
    db = normalizeDb(JSON.parse(raw));
  } catch (e) {
    /* Fayl var, amma parse olunmur — korlanma. Yedəkdən bərpa. */
    console.error('[store] db.json korlanıb: ' + e.message);
    try { fs.copyFileSync(DB_FILE, DB_FILE + '.corrupt.' + Date.now()); } catch (e2) {}
    db = restoreFromBackup() || normalizeDb(null);
    markDirty();
  }
  return db;
}

/* Dövri yedək — fırlanan (rotating), köhnələr silinir */
function backup() {
  if (REMOTE) return null;       /* Supabase öz yedəyini saxlayır */
  if (!db) return null;
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const f = path.join(BACKUP_DIR, 'db-' + stamp + '.json');
    fs.writeFileSync(f, JSON.stringify(db), 'utf8');
    const keep = Number(process.env.BACKUP_KEEP || 10);
    const files = fs.readdirSync(BACKUP_DIR).filter((x) => x.startsWith('db-') && x.endsWith('.json')).sort();
    while (files.length > keep) {
      try { fs.unlinkSync(path.join(BACKUP_DIR, files.shift())); } catch (e) {}
    }
    return f;
  } catch (e) { console.error('[store] yedək xətası:', e.message); return null; }
}

function get() {
  if (!db) {
    if (REMOTE) { db = normalizeDb(null); }   /* hydrate() doldurur */
    else load();
  }
  return db;
}

/* Atomik yazı: tmp fayla yaz → rename. Yarımçıq fayl riski yoxdur. */
function flushNow() {
  if (REMOTE) return;            /* remote: pushChanges() istifadə olunur */
  if (!db || flushing) return;
  flushing = true;
  dirty = false;
  try {
    const json = JSON.stringify(db);
    /* Yazmazdan əvvəl bütövlüyü yoxla — pozuq JSON diskə düşməsin */
    JSON.parse(json);
    const fd = fs.openSync(TMP_FILE, 'w');
    try {
      fs.writeFileSync(fd, json, 'utf8');
      fs.fsyncSync(fd);              /* diskə fiziki yazılsın (elektrik kəsilməsi) */
    } finally { fs.closeSync(fd); }
    fs.renameSync(TMP_FILE, DB_FILE);
  } catch (e) {
    console.error('[store] flush error:', e.message);
    dirty = true;
  } finally {
    flushing = false;
  }
}

function markDirty() {
  if (REMOTE) return;
  dirty = true;
  if (flushTimer) return;
  flushTimer = setTimeout(() => { flushTimer = null; flushNow(); }, 250);
}

/* ---------- state oxu/yazı ---------- */

function readKey(uid, key, perUser) {
  const d = get();
  if (perUser) {
    if (!uid) return null;
    const bag = d.users[uid];
    return bag && Object.prototype.hasOwnProperty.call(bag, key) ? bag[key] : null;
  }
  return Object.prototype.hasOwnProperty.call(d.global, key) ? d.global[key] : null;
}

function writeKey(uid, key, value, perUser) {
  const d = get();
  if (perUser) {
    if (!uid) return false;
    if (!d.users[uid]) d.users[uid] = {};
    if (value === null) delete d.users[uid][key];
    else d.users[uid][key] = String(value);
  } else {
    if (value === null) delete d.global[key];
    else d.global[key] = String(value);
  }
  /* remote: dəyişikliyi qeyd et — sorğunun sonunda toplu yazılacaq */
  if (REMOTE) markChanged(perUser ? uid : 'global', key, value === null ? null : String(value));
  else markDirty();
  return true;
}

/* İstifadəçi üçün tam state: qlobal + öz per-user açarları */
function snapshotFor(uid) {
  const d = get();
  const out = {};
  for (const k of Object.keys(d.global)) out[k] = d.global[k];
  if (uid && d.users[uid]) {
    for (const k of Object.keys(d.users[uid])) out[k] = d.users[uid][k];
  }
  return out;
}

/* ---------- JSON köməkçiləri (server məntiqi üçün) ---------- */

/* SORĞU ƏHATƏSİNDƏ parse keşi.
   Əvvəl hər çağırış blobu yenidən parse edirdi. billing.js-də `g(key)`
   məhz budur və dövrlərin içindən çağırılır (activePayingStudents hər
   tələbə üçün abtr_subs və abtr_payTx bloblarını tam parse edirdi) —
   100 tələbəli müəllimdə 200 tam parse, hər ödənişdə isə O(n²) keçid.
   Keş hydrate()-də və HƏR yazıda təmizlənir, ona görə köhnə dəyər
   oxunmur. Nəticə mutasiya oluna bildiyi üçün keşdə DƏYƏRİN ÖZÜ yox,
   xam mətnlə birlikdə saxlanılır və mətn dəyişəndə yenidən parse olunur. */
const parseCache = new Map();            /* "scope key" → { raw, val } */
function clearParseCache() { parseCache.clear(); }

function readJSON(key, fallback, uid, perUser) {
  const raw = readKey(uid || null, key, !!perUser);
  if (raw === null || raw === undefined) return fallback;
  const ck = (perUser ? (uid || '') : '') + ' ' + key;
  const hit = parseCache.get(ck);
  if (hit && hit.raw === raw) return hit.val === null ? fallback : hit.val;
  try {
    const v = JSON.parse(raw);
    parseCache.set(ck, { raw: raw, val: v });
    return v === null ? fallback : v;
  } catch (e) { return fallback; }
}

function writeJSON(key, val, uid, perUser) {
  return writeKey(uid || null, key, JSON.stringify(val), !!perUser);
}

/* ---------- hesablar ---------- */

function accounts() { return get().accounts; }
function accountByEmail(email) {
  const e = String(email || '').trim().toLowerCase();
  return get().accounts[e] || null;
}
/* id → hesab indeksi. Əvvəl bu funksiya BÜTÜN hesablar üzrə xətti
   axtarış idi və auth.currentUser() onu hər sorğuda (ən azı iki dəfə)
   çağırır — 5000 hesabda sorğu başına 10000 addım. */
let idIndex = null;
let idIndexFor = null;
function accountById(id) {
  const d = get();
  if (idIndexFor !== d.accounts || !idIndex) {
    idIndex = new Map();
    Object.keys(d.accounts).forEach((e) => {
      const a = d.accounts[e];
      if (a && a.id) idIndex.set(a.id, a);
    });
    idIndexFor = d.accounts;
  }
  return idIndex.get(id) || null;
}
function putAccount(acc) {
  const d = get();
  d.accounts[String(acc.email).trim().toLowerCase()] = acc;
  if (idIndex && acc && acc.id) idIndex.set(acc.id, acc);   /* indeksi cari saxla */
  if (REMOTE) track(sb.upsertAccount(acc));
  else markDirty();
  return acc;
}

/* ---------- sessiyalar ---------- */

function sessions() { return get().sessions; }
function putSession(token, uid, ttlMs) {
  const exp = Date.now() + ttlMs;
  get().sessions[token] = { uid, exp };
  if (REMOTE) return track(sb.putSession(token, uid, exp));
  markDirty();
}
function getSession(token) {
  if (!token) return null;
  const s = get().sessions[token];
  if (!s) return null;
  if (s.exp < Date.now()) { delete get().sessions[token]; markDirty(); return null; }
  return s;
}
function dropSession(token) {
  if (token) delete get().sessions[token];
  if (REMOTE) return track(sb.dropSession(token));
  markDirty();
}
function pruneSessions() {
  if (REMOTE) { sb.pruneSessions().catch(() => {}); return 0; }
  const d = get(); const now = Date.now(); let n = 0;
  for (const t of Object.keys(d.sessions)) if (d.sessions[t].exp < now) { delete d.sessions[t]; n++; }
  if (n) markDirty();
  return n;
}

/* =========================================================================
   SUPABASE REJİMİ (Vercel / serverless)
   -------------------------------------------------------------------------
   Vercel-də fayl sistemi müvəqqətidir, ona görə data Postgres-dədir.
   Mövcud SİNXRON API dəyişmir:
     sorğunun əvvəlində  await hydrate(uid)  → state yaddaşa çəkilir
     sorğu boyunca       sinxron oxu/yazı    → billing.js və s. TOXUNULMUR
     sorğunun sonunda    await pushChanges() → yalnız dəyişənlər geri yazılır
   ========================================================================= */
const sb = require('./db-supabase');
const REMOTE = sb.configured();

let remoteUid = null;                 /* cari sorğunun istifadəçisi */
/* Serverless-də "fire-and-forget" yazılar itir: funksiya cavab verən kimi
   dondurulur. Ona görə hesab/sessiya yazılarını izləyirik və sorğunun
   sonunda pushChanges() onları gözləyir. */
const pendingWrites = [];
function track(p) {
  if (p && typeof p.then === 'function') {
    /* ƏVVƏL burada .catch() VARDI və PUSH OLUNAN promise MƏHZ O idi —
       yəni saxlanan promise HƏMİŞƏ uğurla bitirdi və flushWrites() heç
       vaxt xəta ata bilmirdi. Nəticədə sessiya/hesab yazısı bazaya
       düşməsə belə giriş 200 + Set-Cookie qaytarırdı: isti nüsxə
       istifadəçini yaddaşdan tanıyır, növbəti soyuq nüsxə isə YOX.
       server.js-dəki dörd «catch → 503 db_write_failed» bloku ölü kod idi.
       İndi xam promise saxlanılır, xətalar flushWrites-də yığılır. */
    pendingWrites.push(p);
  }
  return p;
}
const changed = new Map();            /* "scope key" → value|null */

function markChanged(scope, key, value) {
  parseCache.clear();                    /* yazıdan sonra köhnə parse qalmasın */
  changed.set(scope + ' ' + key, value);
}

/* Sorğunun əvvəlində çağırılır */
async function hydrate(token, opts) {
  if (!REMOTE) return get();
  changed.clear();
  parseCache.clear();                    /* yeni snapshot — köhnə parse etibarsızdır */
  idIndex = null; idIndexFor = null;
  pendingWrites.length = 0;

  /* 1) sessiya → uid (auth.currentUser() bundan sonra SİNXRON işləyir) */
  let sess = null;
  if (token) { try { sess = await sb.getSession(token); } catch (e) {} }
  remoteUid = sess ? sess.uid : null;

  /* 2) state + hesablar */
  const [state, accounts] = await Promise.all([
    sb.loadState(remoteUid, opts),
    sb.loadAccounts()
  ]);

  db = normalizeDb(null);
  db.global = state.global;
  if (remoteUid) db.users[remoteUid] = state.user;
  db.accounts = accounts;
  if (token && sess) db.sessions[token] = sess;
  return db;
}

/* Sorğuya AİD dilimi yaddaşa qoyur, amma DƏYİŞİKLİK kimi işarələmir.
   Vacibdir: abtr_results artıq öz cədvəlindədir və snapshot-a yalnız
   oxucuya aid dilim düşür — bunu geri yazsaq bazadakı açar kəsilmiş
   siyahı ilə əvəz olunardı. */
function injectGlobal(key, value) {
  const d = get();
  d.global[key] = String(value);
}

/* Hesab və sessiya yazıları track() ilə yığılırdı, amma HEÇ VAXT
   gözlənilmirdi. Vercel cavabı göndərəndən sonra funksiyanı dondura bilir —
   uçuşdakı fetch kəsilir. Nəticə: giriş edirsən, sessiya sətri Supabase-ə
   düşmür; isti nüsxə səni yaddaşdan tanıyır, o nüsxə söndükdən sonra isə
   profildən çıxmış olursan. Eyni şey qeydiyyat/təsdiq/şifrə yazılarına da
   aiddir. İndi sorğunun sonunda gözlənilir. */
async function flushWrites() {
  if (!pendingWrites.length) return 0;
  const list = pendingWrites.slice();
  pendingWrites.length = 0;
  /* allSettled: BÜTÜN yazılar gözlənilir, sonra ilk xəta qaldırılır.
     Promise.all olsaydı, ilk rədd digərlərini yarımçıq qoyardı. */
  const res = await Promise.allSettled(list);
  const bad = res.filter((x) => x.status === 'rejected');
  if (bad.length) {
    const msg = bad.map((x) => (x.reason && x.reason.message) || String(x.reason)).join('; ');
    console.error('[store] yazı xətası:', msg);
    const err = new Error('db_write_failed: ' + msg.slice(0, 200));
    err.writeFailures = bad.length;
    throw err;
  }
  return list.length;
}

/* Sorğunun sonunda çağırılır — yalnız dəyişənləri yazır */
async function pushChanges() {
  if (!REMOTE || !changed.size) return 0;
  const list = [];
  for (const [k, v] of changed) {
    const i = k.indexOf(' ');
    list.push({ scope: k.slice(0, i), key: k.slice(i + 1), value: v });
  }
  changed.clear();
  try { return await sb.saveState(list); }
  catch (e) {
    /* ƏVVƏL xəta udulurdu: yazı Supabase-ə çatmasa da endpoint ok:true
       qaytarırdı — istifadəçi «oldu» görür, sonrakı snapshot isə köhnə
       dəyəri gətirir («ləğv etdim, premium geri qayıdır»).
       İndi dəyişikliklər növbəyə qaytarılır və xəta yuxarı ötürülür. */
    for (const c of list) changed.set(c.scope + ' ' + c.key, c.value);
    console.error('[store] supabase yazı xətası:', e.message);
    throw e;
  }
}

function isRemote() { return REMOTE; }

if (!REMOTE) {
  process.on('exit', () => { if (dirty) flushNow(); });
  process.on('SIGINT', () => { flushNow(); process.exit(0); });
  process.on('SIGTERM', () => { flushNow(); process.exit(0); });
}

module.exports = {
  load, get, flushNow, markDirty, backup, acquireLock,
  hydrate, pushChanges, flushWrites, isRemote, sb, markChanged, injectGlobal,
  BACKUP_DIR, LOCK_FILE,
  readKey, writeKey, snapshotFor, readJSON, writeJSON,
  accounts, accountByEmail, accountById, putAccount, clearParseCache,
  sessions, putSession, getSession, dropSession, pruneSessions,
  DB_FILE
};
