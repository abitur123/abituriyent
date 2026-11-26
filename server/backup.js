'use strict';
/* =========================================================================
   PART 26 — Ehtiyat nüsxə & bərpa (backup & recovery)
   -------------------------------------------------------------------------
   DÜRÜSTLÜK ƏSASDIR:
     • Bu panel TAM Postgres/Supabase backup-u YARADA BİLMİR. O, yalnız KV
       data (bütün abtr_* açarları) snapshot-udur — real, admin-in endirdiyi
       fayl. Supabase avtomatik backup/PITR PLANDAN asılıdır (dashboard-dan).
     • SAXTA backup qeydi yaradılmır — tarixçə yalnız REAL endirmə/bərpa
       hadisələrini saxlayır.
     • Parol hash-ları `accounts`-dadır, `global`-da YOX — bu snapshot
       kredensial daşımır (data backup, auth backup deyil).
     • Bərpa DAĞIDICIDIR — yalnız açıq təsdiqlə.
   ========================================================================= */

const SNAP_VERSION = 1;
const SNAP_TYPE = 'abtr-kv-snapshot';

function bytesOf(obj) {
  try { return Buffer.byteLength(JSON.stringify(obj), 'utf8'); } catch (e) { return 0; }
}

/* globalObj: { key: jsonString } (store.get().global). Yalnız abtr_* açarlar. */
function build(globalObj, mode) {
  const keys = {};
  let n = 0;
  Object.keys(globalObj || {}).forEach((k) => {
    if (k.indexOf('abtr_') !== 0) return;
    keys[k] = globalObj[k];
    n++;
  });
  const snap = {
    v: SNAP_VERSION, type: SNAP_TYPE, at: new Date().toISOString(),
    mode: mode || 'file', keyCount: n, keys
  };
  snap.bytes = bytesOf(keys);
  return snap;
}

/* Snapshot faylını bərpadan ƏVVƏL yoxla (struktur bütövlüyü). */
function verify(obj) {
  const errors = [];
  if (!obj || typeof obj !== 'object') { return { valid: false, errors: ['fayl oxunmadı və ya obyekt deyil'], keyCount: 0 }; }
  if (obj.type !== SNAP_TYPE) errors.push('yanlış backup tipi (abtr-kv-snapshot gözlənilir)');
  if (!(obj.v >= 1)) errors.push('versiya sahəsi yoxdur');
  if (!obj.keys || typeof obj.keys !== 'object') errors.push('keys obyekti yoxdur');
  let keyCount = 0, badVals = 0, badNames = 0;
  if (obj.keys && typeof obj.keys === 'object') {
    Object.keys(obj.keys).forEach((k) => {
      keyCount++;
      if (k.indexOf('abtr_') !== 0) badNames++;
      if (typeof obj.keys[k] !== 'string') badVals++;
    });
  }
  if (badNames) errors.push(badNames + ' açar abtr_* ilə başlamır');
  if (badVals) errors.push(badVals + ' açarın dəyəri mətn (string) deyil');
  if (keyCount === 0) errors.push('snapshot boşdur (0 açar)');
  return { valid: errors.length === 0, errors, keyCount };
}

/* Bərpa PLANI — hansı açar YENİ, hansı ÜZƏRİNƏ YAZILACAQ (şəffaflıq:
   heç nə səssizcə dəyişmir). currentGlobal: {key:jsonString}. */
function restorePlan(currentGlobal, snapshot) {
  const cur = currentGlobal || {};
  const snapKeys = (snapshot && snapshot.keys) ? snapshot.keys : {};
  const add = [], replace = [], unchanged = [];
  Object.keys(snapKeys).forEach((k) => {
    if (!(k in cur)) add.push(k);
    else if (cur[k] !== snapKeys[k]) replace.push(k);
    else unchanged.push(k);
  });
  return { add, replace, unchanged, total: Object.keys(snapKeys).length,
    addCount: add.length, replaceCount: replace.length, unchangedCount: unchanged.length };
}

/* Provayder imkanları — DÜRÜST (uydurma yox). */
function providerInfo(isRemote) {
  if (isRemote) {
    return {
      mode: 'supabase',
      panelCanBackupDb: false,
      note: 'Bu panel TAM verilənlər bazası (Postgres) backup-u yarada BİLMİR. '
        + 'Avtomatik backup və point-in-time recovery Supabase PLANINDAN asılıdır '
        + '(adətən Pro+ planında gündəlik backup / PITR). Supabase dashboard → '
        + 'Database → Backups bölməsindən real vəziyyəti yoxlayın. '
        + 'Aşağıdakı snapshot yalnız tətbiqin KV datasını (abtr_* açarlar) əhatə edir.',
      autoBackup: 'provider-plan-dependent',
      pitr: 'provider-plan-dependent',
      kvSnapshot: true
    };
  }
  return {
    mode: 'file',
    panelCanBackupDb: true,
    note: 'Fayl rejimi: avtomatik planlı backup YOXDUR. Bu snapshot bütün KV '
      + 'datasını (abtr_* açarlar) əhatə edir — endirib təhlükəsiz saxlayın. '
      + 'Bərpa mövcuddur (dağıdıcı — yalnız təsdiqlə).',
    autoBackup: 'none',
    pitr: 'none',
    kvSnapshot: true
  };
}

module.exports = { SNAP_VERSION, SNAP_TYPE, build, verify, restorePlan, providerInfo, bytesOf };
