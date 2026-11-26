'use strict';
/* =========================================================================
   PART 24 — Sistem tənzimləmələri & təhlükəsizlik
   -------------------------------------------------------------------------
   Redaktə oluna bilən platforma tənzimləmələri `abtr_admin.admSet`-də
   saxlanılır (mövcud regOpen/maintenance/notifEmail/aiGrading enforcement
   buradan oxuyur). Bu modul: SXEM + VALİDASİYA + TƏHLÜKƏSİZ GÖRÜNÜŞ.

   ⚠️ SECRET-LƏR heç vaxt frontend-ə getmir — yalnız «configured: true/false».
   ⚠️ Təhlükəsizlik siyasəti (sessiya, parol, rate-limit) env-mənbəlidir və
      YALNIZ-OXUMA göstərilir — panel onları zəiflədə bilməz (safe default).
   ========================================================================= */

function clampInt(v, min, max, dflt) {
  const n = parseInt(v, 10);
  if (isNaN(n)) return dflt;
  return Math.max(min, Math.min(max, n));
}
function str(v, maxLen, dflt) {
  if (v == null) return dflt;
  const s = String(v).trim();
  return s.slice(0, maxLen);
}
function boolOf(v, dflt) {
  if (v === true || v === false) return v;
  if (v === 'true' || v === 1 || v === '1') return true;
  if (v === 'false' || v === 0 || v === '0') return false;
  return dflt;
}

/* Redaktə oluna bilən sahələrin SXEMİ — safe default + validasiya qaydası. */
const SCHEMA = {
  brandName:          { type: 'str',  def: 'Abituriyent', max: 60 },
  brandTagline:       { type: 'str',  def: '', max: 120 },
  regOpen:            { type: 'bool', def: true },
  maintenance:        { type: 'bool', def: false },
  maintenanceMsg:     { type: 'str',  def: '', max: 200 },
  examDefaultMinutes: { type: 'int',  def: 180, min: 5, max: 600 },
  examMaxAttempts:    { type: 'int',  def: 0, min: 0, max: 50 },  /* 0 = limitsiz */
  notifEmail:         { type: 'bool', def: true },
  featDuel:           { type: 'bool', def: true },
  featLeaderboard:    { type: 'bool', def: true },
  aiGrading:          { type: 'bool', def: false }
};
const FIELDS = Object.keys(SCHEMA);

/* Cari admSet üzərindən effektiv (default + saxlanan) dəyərlər. */
function effective(admSet) {
  admSet = admSet && typeof admSet === 'object' ? admSet : {};
  const out = {};
  FIELDS.forEach((k) => {
    const sc = SCHEMA[k];
    const v = admSet[k];
    if (v === undefined) { out[k] = sc.def; return; }
    if (sc.type === 'bool') out[k] = boolOf(v, sc.def);
    else if (sc.type === 'int') out[k] = clampInt(v, sc.min, sc.max, sc.def);
    else out[k] = str(v, sc.max, sc.def);
  });
  return out;
}

/* Gələn patch-i validasiya + təmizlə. { clean, errors, changed } qaytarır.
   Naməlum sahələr ATILIR (frontend ixtiyari açar yaza bilməz). */
function sanitize(patch, current) {
  const cur = effective(current);
  const clean = {};
  const errors = [];
  const changed = [];
  patch = patch && typeof patch === 'object' ? patch : {};

  Object.keys(patch).forEach((k) => {
    if (!SCHEMA[k]) return; /* naməlum sahə — səssizcə atılır */
    const sc = SCHEMA[k];
    const raw = patch[k];
    let val;
    if (sc.type === 'bool') {
      val = boolOf(raw, null);
      if (val === null) { errors.push({ field: k, err: 'boolean olmalıdır' }); return; }
    } else if (sc.type === 'int') {
      const n = parseInt(raw, 10);
      if (isNaN(n)) { errors.push({ field: k, err: 'rəqəm olmalıdır' }); return; }
      if (n < sc.min || n > sc.max) { errors.push({ field: k, err: sc.min + '–' + sc.max + ' aralığında olmalıdır' }); return; }
      val = n;
    } else {
      val = str(raw, sc.max, sc.def);
      if (k === 'brandName' && val.length === 0) { errors.push({ field: k, err: 'boş ola bilməz' }); return; }
    }
    clean[k] = val;
    if (cur[k] !== val) changed.push({ field: k, from: cur[k], to: val });
  });

  return { clean, errors, changed };
}

/* Təhlükəsiz GÖRÜNÜŞ — secret dəyərlər YOXDUR, yalnız status.
   cfg: config obyekti; secrets: { aiKey:bool, googleId:bool, supabase:bool } */
function publicView(admSet, cfg, secrets) {
  const e = effective(admSet);
  cfg = cfg || {};
  secrets = secrets || {};
  return {
    branding: { name: e.brandName, tagline: e.brandTagline },
    registration: { open: e.regOpen },
    exam: { defaultMinutes: e.examDefaultMinutes, maxAttempts: e.examMaxAttempts },
    maintenance: { enabled: e.maintenance, message: e.maintenanceMsg },
    features: { duel: e.featDuel, leaderboard: e.featLeaderboard, aiGrading: e.aiGrading },
    notifications: { email: e.notifEmail },
    /* YALNIZ-OXUMA — env-mənbəli təhlükəsizlik siyasəti (panel dəyişə bilməz) */
    security: {
      readOnly: true,
      sessionTtlDays: Number(cfg.SESSION_TTL_DAYS || 30),
      userPasswordMin: 6,
      adminPasswordMin: 12,
      loginRateLimit: {
        max: Number(cfg.RL_LOGIN_MAX || 8),
        windowMin: Math.round(Number(cfg.RL_LOGIN_WINDOW_MS || 900000) / 60000),
        lockMin: Math.round(Number(cfg.RL_LOGIN_LOCK_MS || 900000) / 60000)
      },
      httpsForced: !!cfg.HTTPS,
      env: cfg.PROD ? 'production' : 'development'
    },
    /* Secret DƏYƏRLƏR yoxdur — yalnız konfiqurasiya olunub-olunmadığı */
    integrations: {
      aiConfigured: !!secrets.aiKey,
      googleConfigured: !!secrets.googleId,
      supabaseConfigured: !!secrets.supabase,
      paymentProvider: String(secrets.paymentProvider || cfg.PAYMENT_PROVIDER || 'none')
    }
  };
}

module.exports = { SCHEMA, FIELDS, effective, sanitize, publicView, boolOf, clampInt, str };
