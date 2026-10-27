'use strict';
/* =========================================================================
   Supabase saxlama backend-i — PostgREST üzərindən, npm asılılığı YOXDUR
   -------------------------------------------------------------------------
   Vercel serverless-dir: fayl sistemi müvəqqətidir, ona görə data Postgres-də
   saxlanılır. store.js bu modulu backend kimi istifadə edir.

   İş prinsipi (mövcud SİNXRON kodu qorumaq üçün):
     sorğunun əvvəlində  → hydrate()  : bütün state yaddaşa çəkilir
     sorğu boyunca       → sinxron oxu/yazı (billing.js və s. dəyişmir)
     sorğunun sonunda    → flush()    : YALNIZ dəyişən açarlar geri yazılır

   service_role açarı RLS-i bypass edir və HEÇ VAXT brauzerə getmir.
   ========================================================================= */

const { cleanEnv, firstBadChar, describeBad } = require('./env-clean');

const URL_BASE = cleanEnv(process.env.SUPABASE_URL).replace(/[/]+$/, '');
const KEY = cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);
const BUCKET = cleanEnv(process.env.SUPABASE_BUCKET) || 'abtr-uploads';
/* Cədvəllər ayrıca schema-dadır — PostgREST-ə açıq şəkildə bildiririk ki,
   'Exposed schemas' siyahısındakı sıralamadan asılı olmayaq. */
const SCHEMA = cleanEnv(process.env.SUPABASE_SCHEMA) || 'abtr';

const BAD_KEY = firstBadChar(KEY);

/* Açar problemini aydın dildə qaytar (dəyərin özü HEÇ VAXT qaytarılmır) */
function keyProblem() {
  if (!KEY) return 'SUPABASE_SERVICE_ROLE_KEY verilməyib';
  if (BAD_KEY) return describeBad('SUPABASE_SERVICE_ROLE_KEY', BAD_KEY);
  if (!URL_BASE) return 'SUPABASE_URL verilməyib';
  return null;
}

function configured() { return !!(URL_BASE && KEY); }
function keyFormat() {
  if (!KEY) return 'yoxdur';
  if (KEY.startsWith('eyJ')) return 'jwt';
  if (KEY.startsWith('sb_secret_')) return 'sb_secret';
  if (KEY.startsWith('sb_publishable_')) return 'sb_publishable';
  return 'namelum';
}

function headers(extra) {
  return Object.assign({
    apikey: KEY,
    Authorization: 'Bearer ' + KEY,
    'Content-Type': 'application/json',
    'Accept-Profile': SCHEMA,   /* GET/HEAD üçün schema */
    'Content-Profile': SCHEMA   /* POST/PATCH/DELETE üçün schema */
  }, extra || {});
}

async function rest(path, opts) {
  const kp = keyProblem();
  if (kp) throw new Error(kp);
  const r = await fetch(URL_BASE + '/rest/v1' + path, opts);
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    throw new Error('supabase ' + r.status + ' ' + path + ' — ' + t.slice(0, 300));
  }
  if (r.status === 204) return null;
  const txt = await r.text();
  return txt ? JSON.parse(txt) : null;
}

/* Səhifələnmiş tam oxu (PostgREST defolt 1000 sətir qaytarır) */
async function selectAll(path) {
  const out = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const rows = await rest(path + (path.includes('?') ? '&' : '?') + 'limit=' + PAGE + '&offset=' + from, {
      method: 'GET', headers: headers()
    });
    if (!rows || !rows.length) break;
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

/* ---------------- state ---------------- */

/* Qlobal + (varsa) bir istifadəçinin açarlarını çək */
/* Ağır açarlar: onlarla-yüzlərlə KB. Hər sorğuya lazım deyil. */
const HEAVY_KEYS = ['abtr_admin', 'abtr_qbank', 'abtr_teacher'];

/* `skipHeavy` rejimində belə YÜKLƏNƏN açar.
   Səbəb: platforma açarları (Admin → «Qeydiyyat açıq», «Texniki fasilə
   rejimi») məhz `abtr_admin.admSet`-dədir. `/api/auth/` yolu isə
   LIGHT_PATHS siyahısındadır, yəni orada ağır açarlar yüklənmir —
   nəticədə `regOpen: false` İSTEHSALATDA heç vaxt oxunmazdı
   (yerli fayl rejimində hər şey yükləndiyi üçün problem görünmürdü).
   Ölçü: canlı bazada abtr_admin 14 KB, abtr_qbank isə 133 KB —
   yəni optimallaşdırmanın əsas faydası qalır. */
const ALWAYS_KEYS = ['abtr_admin'];

async function loadState(uid, opts) {
  const scopes = uid ? "in.(global,\"" + uid + "\")" : 'eq.global';
  let q = '/abtr_state?select=scope,key,value&scope=' + scopes;
  if (opts && opts.skipHeavy) {
    const skip = HEAVY_KEYS.filter((k) => ALWAYS_KEYS.indexOf(k) === -1);
    if (skip.length) q += '&key=not.in.(' + skip.join(',') + ')';
  }
  const rows = await selectAll(q);
  const global = {}; const user = {};
  for (const r of rows) {
    if (r.scope === 'global') global[r.key] = r.value;
    else user[r.key] = r.value;
  }
  return { global, user };
}

/* Yalnız dəyişən açarları yaz (upsert) və silinənləri sil */
async function saveState(changes) {
  const upserts = [];
  const deletes = [];
  for (const c of changes) {
    if (c.value === null || c.value === undefined) deletes.push(c);
    else upserts.push({ scope: c.scope, key: c.key, value: String(c.value), updated_at: new Date().toISOString() });
  }

  const failed = [];
  const put = (rows) => rest('/abtr_state?on_conflict=scope,key', {
    method: 'POST',
    headers: headers({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify(rows)
  });

  if (upserts.length) {
    /* 200-lük paketlərlə — çox böyük gövdə göndərməmək üçün */
    for (let i = 0; i < upserts.length; i += 200) {
      const batch = upserts.slice(i, i + 200);
      try { await put(batch); }
      catch (e) {
        /* Bir açar uğursuz olanda BÜTÜN yığın itirdi: məsələn nəhəng
           abtr_admin sorğunu partladır, yanındakı kiçik abtr_subs də
           yazılmır («ləğv etdim, premium geri qayıdır»).
           Ona görə yığın sınanda açarları tək-tək yazırıq. */
        for (const row of batch) {
          try { await put([row]); }
          catch (e2) { failed.push(row.scope + ' ' + row.key + ': ' + e2.message); }
        }
      }
    }
  }

  for (const d of deletes) {
    try {
      await rest('/abtr_state?scope=eq.' + encodeURIComponent(d.scope) + '&key=eq.' + encodeURIComponent(d.key), {
        method: 'DELETE', headers: headers({ Prefer: 'return=minimal' })
      });
    } catch (e) { failed.push(d.scope + ' ' + d.key + ': ' + e.message); }
  }
  if (failed.length) throw new Error('yazılmadı — ' + failed.join('; '));
  return upserts.length + deletes.length;
}

/* ---------------- imtahan nəticələri ----------------
   Hər cəhd AYRI sətirdir: qlobal limit yoxdur, yazı INSERT-dir (itki yoxdur),
   oxu isə user_email indeksi ilə yalnız lazım olan sətirləri gətirir. */

function resultCols(compact) {
  return compact ? 'id,user_email,date,dim,dim_max' : 'id,user_email,sid,date,dim,dim_max,payload';
}

async function resultsUpsert(rows) {
  if (!rows || !rows.length) return 0;
  for (let i = 0; i < rows.length; i += 200) {
    await rest('/abtr_results?on_conflict=id', {
      method: 'POST',
      headers: headers({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify(rows.slice(i, i + 200))
    });
  }
  return rows.length;
}

/* emails: massiv (boşdursa hamı). limit: son N cəhd. */
async function resultsLoad(emails, limit, compact) {
  const n = Math.max(1, Math.min(Number(limit) || 500, 5000));
  let q = '/abtr_results?select=' + resultCols(compact) + '&order=date.desc&limit=' + n;
  if (Array.isArray(emails)) {
    if (!emails.length) return [];
    const list = emails.map((e) => '"' + String(e).replace(/"/g, '') + '"').join(',');
    q += '&user_email=in.(' + list + ')';
  }
  const rows = await rest(q, { method: 'GET', headers: headers() });
  return Array.isArray(rows) ? rows : [];
}

async function resultsCount() {
  const r = await rest('/abtr_results?select=id&limit=1', { method: 'GET', headers: headers({ Prefer: 'count=exact' }) });
  return Array.isArray(r) ? r.length : 0;
}

/* ---------------- abunəliklər ---------------- */

async function subsUpsert(rows) {
  if (!rows || !rows.length) return 0;
  const withTs = rows.map((r) => Object.assign({}, r, { updated_at: new Date().toISOString() }));
  for (let i = 0; i < withTs.length; i += 200) {
    await rest('/abtr_subs?on_conflict=email', {
      method: 'POST',
      headers: headers({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify(withTs.slice(i, i + 200))
    });
  }
  return withTs.length;
}

async function subsLoad(emails, limit) {
  let q = '/abtr_subs?select=email,payload&limit=' + Math.max(1, Math.min(Number(limit) || 5000, 20000));
  if (Array.isArray(emails)) {
    if (!emails.length) return [];
    q += '&email=in.(' + emails.map((e) => '"' + String(e).replace(/"/g, '') + '"').join(',') + ')';
  }
  const rows = await selectAll(q);
  return Array.isArray(rows) ? rows : [];
}

/* ---------------- maliyyə jurnalı ---------------- */

async function ledgerUpsert(rows) {
  if (!rows || !rows.length) return 0;
  for (let i = 0; i < rows.length; i += 200) {
    await rest('/abtr_ledger?on_conflict=id', {
      method: 'POST',
      headers: headers({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify(rows.slice(i, i + 200))
    });
  }
  return rows.length;
}

async function ledgerLoad(kind, emails, limit) {
  const n = Math.max(1, Math.min(Number(limit) || 1000, 5000));
  let q = '/abtr_ledger?select=id,kind,user_email,date,payload&order=date.desc&limit=' + n
    + '&kind=eq.' + encodeURIComponent(kind);
  if (Array.isArray(emails)) {
    if (!emails.length) return [];
    q += '&user_email=in.(' + emails.map((e) => '"' + String(e).replace(/"/g, '') + '"').join(',') + ')';
  }
  const rows = await rest(q, { method: 'GET', headers: headers() });
  return Array.isArray(rows) ? rows : [];
}

/* ---------------- ixtisas seçimi (specialty) ---------------- */
/* DİM keçid balları + dövlət sifarişi statistikası + tələbə hədəfləri.
   Tipli cədvəllər (abtr.specialty_cutoffs / _state_stats / student_specialty_targets).
   Server yalnız OXUYUR (cutoffs/stats) və hədəfləri yazır. */

const SPEC_CUT_COLS = 'id,group_code,section,university_name,specialty_code,specialty_name,'
  + 'education_form,aptitude,cutoff_score,state_funded_cutoff_score,sf_status';
const SPEC_STAT_COLS = 'group_code,specialty_cipher,specialty_name,plan_seats,enrolled_count,'
  + 'fill_rate_percentage,university_distribution';

/* camelCase-ə çevir ki, client/köhnə bundled data ilə eyni formatda olsun */
function cutRowToObj(r) {
  return {
    id: r.id, group: r.group_code, section: r.section, universityName: r.university_name,
    specialtyCode: r.specialty_code, specialtyName: r.specialty_name, educationForm: r.education_form,
    aptitude: !!r.aptitude,
    cutoffScore: r.cutoff_score == null ? null : Number(r.cutoff_score),
    stateFundedCutoffScore: r.state_funded_cutoff_score == null ? null : Number(r.state_funded_cutoff_score),
    sfStatus: r.sf_status
  };
}
function statRowToObj(r) {
  return {
    group: r.group_code, specialtyCipher: r.specialty_cipher, specialtyName: r.specialty_name,
    planSeats: Number(r.plan_seats) || 0, enrolledCount: Number(r.enrolled_count) || 0,
    fillRatePercentage: Number(r.fill_rate_percentage) || 0,
    universityDistribution: r.university_distribution || ''
  };
}

async function specialtyCutoffsLoad() {
  const rows = await selectAll('/specialty_cutoffs?select=' + SPEC_CUT_COLS + '&order=group_code,university_name,specialty_code');
  return rows.map(cutRowToObj);
}
async function specialtyStatsLoad() {
  const rows = await selectAll('/specialty_state_stats?select=' + SPEC_STAT_COLS);
  return rows.map(statRowToObj);
}
async function specialtyTargetsLoad(studentId) {
  const rows = await rest('/student_specialty_targets?select=cutoff_id&student_id=eq.'
    + encodeURIComponent(studentId) + '&limit=2000', { method: 'GET', headers: headers() });
  return Array.isArray(rows) ? rows.map((r) => r.cutoff_id) : [];
}
async function specialtyTargetAdd(studentId, cutoffId) {
  await rest('/student_specialty_targets?on_conflict=student_id,cutoff_id', {
    method: 'POST', headers: headers({ Prefer: 'resolution=ignore-duplicates,return=minimal' }),
    body: JSON.stringify([{ student_id: studentId, cutoff_id: cutoffId }])
  });
}
async function specialtyTargetRemove(studentId, cutoffId) {
  await rest('/student_specialty_targets?student_id=eq.' + encodeURIComponent(studentId)
    + '&cutoff_id=eq.' + encodeURIComponent(cutoffId), { method: 'DELETE', headers: headers() });
}

/* ---------------- hesablar ---------------- */

const ACC_COLS = 'id,email,role,requested_role,name,first_name,last_name,phone,grp,gender,subject,school,grade,teacher_code,status,salt,hash,created_at,email_verified,verify_hash,verify_exp,verified_at,reset_hash,reset_exp';

function rowToAccount(r) {
  if (!r) return null;
  return {
    id: r.id, email: r.email, role: r.role,
    requestedRole: r.requested_role || '', name: r.name || '',
    firstName: r.first_name || '', lastName: r.last_name || '',
    phone: r.phone || '', group: r.grp || '', gender: r.gender || 'm',
    subject: r.subject || '', school: r.school || '', grade: r.grade || '',
    teacherCode: r.teacher_code || '', status: r.status || 'active',
    salt: r.salt, hash: r.hash, createdAt: r.created_at,
    emailVerified: r.email_verified === true,
    verifyHash: r.verify_hash || null,
    verifyExp: r.verify_exp == null ? null : Number(r.verify_exp),
    verifiedAt: r.verified_at || null,
    resetHash: r.reset_hash || null,
    resetExp: r.reset_exp == null ? null : Number(r.reset_exp)
  };
}

function accountToRow(a) {
  return {
    id: a.id, email: String(a.email).toLowerCase(), role: a.role,
    requested_role: a.requestedRole || '',
    name: a.name || '', first_name: a.firstName || '', last_name: a.lastName || '',
    phone: a.phone || '', grp: a.group || '', gender: a.gender || 'm',
    subject: a.subject || '', school: a.school || '', grade: a.grade || '',
    teacher_code: a.teacherCode || '', status: a.status || 'active',
    salt: a.salt, hash: a.hash,
    created_at: a.createdAt || new Date().toISOString(),
    email_verified: a.emailVerified === true,
    verify_hash: a.verifyHash || null,
    verify_exp: a.verifyExp == null ? null : Number(a.verifyExp),
    verified_at: a.verifiedAt || null,
    reset_hash: a.resetHash || null,
    reset_exp: a.resetExp == null ? null : Number(a.resetExp)
  };
}

async function loadAccounts() {
  const rows = await selectAll('/abtr_accounts?select=' + ACC_COLS);
  const map = {};
  for (const r of rows) map[String(r.email).toLowerCase()] = rowToAccount(r);
  return map;
}

async function upsertAccount(acc) {
  const row = accountToRow(acc);
  const send = (r) => rest('/abtr_accounts?on_conflict=id', {
    method: 'POST',
    headers: headers({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify([r])
  });
  try {
    await send(row);
  } catch (e) {
    /* Köhnə bazada `requested_role` sütunu hələ əlavə olunmayıbsa PostgREST
       yazını bütövlükdə rədd edir və qeydiyyat sınır. Sütun tapılmasa onu
       çıxarıb təkrar cəhd edirik — sxem yenilənəndə (schema.sql) rol istəyi
       özü saxlanmağa başlayır. Digər xətalar olduğu kimi qalxır. */
    if (/requested_role/.test(String(e && e.message))) {
      const { requested_role, ...rest0 } = row;
      await send(rest0);
    } else {
      throw e;
    }
  }
}

async function deleteAccount(id) {
  if (!id) return;
  await rest('/abtr_accounts?id=eq.' + encodeURIComponent(id), {
    method: 'DELETE', headers: headers({ Prefer: 'return=minimal' })
  });
}

/* ---------------- sessiyalar ---------------- */

async function getSession(token) {
  const rows = await rest('/abtr_sessions?select=token,uid,exp&token=eq.' + encodeURIComponent(token), {
    method: 'GET', headers: headers()
  });
  const s = rows && rows[0];
  if (!s) return null;
  if (Number(s.exp) < Date.now()) { dropSession(token).catch(() => {}); return null; }
  return { uid: s.uid, exp: Number(s.exp) };
}

async function putSession(token, uid, exp) {
  await rest('/abtr_sessions?on_conflict=token', {
    method: 'POST',
    headers: headers({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify([{ token, uid, exp }])
  });
}

async function dropSession(token) {
  await rest('/abtr_sessions?token=eq.' + encodeURIComponent(token), {
    method: 'DELETE', headers: headers({ Prefer: 'return=minimal' })
  });
}

/* Bir istifadəçinin BÜTÜN sessiyaları — parol dəyişimi/reset üçün.
   Remote-da yaddaşda yalnız cari token olur, ona görə uid üzrə birbaşa
   silmə lazımdır (əvvəl `store.sessions()` boş idi və heç nə bağlanmırdı). */
async function dropSessionsByUid(uid) {
  await rest('/abtr_sessions?uid=eq.' + encodeURIComponent(uid), {
    method: 'DELETE', headers: headers({ Prefer: 'return=minimal' })
  });
}

async function pruneSessions() {
  /* 1) vaxtı bitmişlər */
  await rest('/abtr_sessions?exp=lt.' + Date.now(), {
    method: 'DELETE', headers: headers({ Prefer: 'return=minimal' })
  });
  /* 2) SAHİBSİZ sətirlər — hesab silinəndə sessiyası qalırdı.
     Giriş vermir (hesab tapılmır), amma cədvəldə aylarla qalırdı. */
  try {
    const ses = await rest('/abtr_sessions?select=token,uid&limit=1000', { headers: headers() });
    if (!ses || !ses.length) return;
    const accs = await loadAccounts();
    const list = Array.isArray(accs) ? accs : Object.values(accs || {});
    if (!list.length) return;                 /* ehtiyat: hesablar oxunmadısa heç nə silmə */
    const ids = new Set(list.map((a) => a && a.id));
    const orphan = ses.filter((x) => x && !ids.has(x.uid)).map((x) => x.token);
    if (!orphan.length) return;
    const inList = '(' + orphan.map((t) => '"' + String(t).replace(/"/g, '') + '"').join(',') + ')';
    await rest('/abtr_sessions?token=in.' + inList, {
      method: 'DELETE', headers: headers({ Prefer: 'return=minimal' })
    });
  } catch (e) { /* təmizlik kritik deyil — sorğuları bloklamamalıdır */ }
}

/* ---------------- Storage (şəkil/audio) ---------------- */

async function uploadFile(name, buffer, mime) {
  const r = await fetch(URL_BASE + '/storage/v1/object/' + BUCKET + '/' + encodeURIComponent(name), {
    method: 'POST',
    headers: {
      apikey: KEY,
      Authorization: 'Bearer ' + KEY,
      'Content-Type': mime,
      'x-upsert': 'true'          /* eyni hash → təkrar yazma zərərsizdir */
    },
    body: buffer
  });
  if (!r.ok && r.status !== 409) {
    const t = await r.text().catch(() => '');
    throw new Error('storage ' + r.status + ' — ' + t.slice(0, 200));
  }
  return publicUrl(name);
}

function publicUrl(name) {
  return URL_BASE + '/storage/v1/object/public/' + BUCKET + '/' + encodeURIComponent(name);
}

async function statFiles() {
  try {
    const r = await fetch(URL_BASE + '/storage/v1/object/list/' + BUCKET, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ limit: 1000, prefix: '' })
    });
    if (!r.ok) return { count: 0, bytes: 0 };
    const list = await r.json();
    let bytes = 0;
    for (const f of list) bytes += (f.metadata && f.metadata.size) || 0;
    return { count: list.length, bytes };
  } catch (e) { return { count: 0, bytes: 0 }; }
}

module.exports = {
  HEAVY_KEYS, ALWAYS_KEYS,
  resultsUpsert, resultsLoad, resultsCount,
  ledgerUpsert, ledgerLoad,
  subsUpsert, subsLoad,
  configured, publicUrl, BUCKET, SCHEMA, keyProblem, keyFormat, cleanEnv,
  loadState, saveState,
  loadAccounts, upsertAccount, deleteAccount,
  specialtyCutoffsLoad, specialtyStatsLoad, specialtyTargetsLoad, specialtyTargetAdd, specialtyTargetRemove,
  getSession, putSession, dropSession, dropSessionsByUid, pruneSessions,
  uploadFile, statFiles,
  _rest: rest
};
