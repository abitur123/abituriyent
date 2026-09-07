'use strict';
/* =========================================================================
   Açar sahələri (key scoping)
   -------------------------------------------------------------------------
   Frontend hər zaman eyni açar adını istəyir (məs. 'abtr_examDone').
   Server onu ya QLOBAL (hamı üçün ortaq), ya da İSTİFADƏÇİYƏ AİD saxlayır.
   Bu bölgü mövcud localStorage semantikasını qoruyur:
     - bugünkü davranışda hər şey bir brauzerdə ortaq idi
     - ona görə DEFAULT = qlobal; yalnız şəxsi irəliləyiş per-user
   ========================================================================= */

/* Yalnız istifadəçinin öz irəliləyişi / şəxsi tənzimləməsi */
const PER_USER = new Set([
  'abtr_user_student',
  'abtr_examPaused',
  'abtr_examDone',
  'abtr_taskDone',
  'abtr_hwDone',
  'abtr_hwSeen',
  'abt-reg',
  'abt-landing-theme',
  'abtr_theme'
]);

/* Prefiksə görə per-user (dashboard fərdiləşdirmə) */
const PER_USER_PREFIX = ['abtr_dashW_', 'abtr_tdashW_'];

/* Yalnız admin yaza bilər */
const ADMIN_WRITE = new Set([
  'abtr_admin',
  'abtr_qbank',
  'abtr_subPlans',
  'abtr_commTiers',
  'abtr_commSettings',
  'abtr_moderation',
  'abtr_users'
]);

/* Client heç vaxt birbaşa yaza bilməz — yalnız server məntiqi yazır.
   (ödəniş, komissiya, payout, audit, nəticə) */
const SERVER_ONLY = new Set([
  'abtr_payTx',
  'abtr_commTx',
  'abtr_payouts',
  'abtr_subs',
  'abtr_subAudit',
  'abtr_results',
  'abtr_aiUsage'
]);

/* Bilinən açarlar (naməlum açar yazışı rədd edilir) */
const KNOWN = new Set([
  'abtr_admin', 'abtr_teacher', 'abtr_user_student', 'abtr_results',
  'abt-reg', 'abtr_regs', 'abtr_users', 'abtr_teacherStudents',
  'abtr_subPlans', 'abtr_subs', 'abtr_payTx', 'abtr_commTx', 'abtr_payouts',
  'abtr_commTiers', 'abtr_commSettings', 'abtr_stuTeacher',
  'abtr_moderation', 'abtr_qReports', 'abtr_subAudit', 'abtr_supportThreads',
  'abtr_examPaused', 'abtr_examDone', 'abtr_taskDone', 'abtr_hwDone', 'abtr_hwSeen',
  'abtr_joinReqs', 'abtr_seed_v', 'abt-landing-theme', 'abtr_theme',
  'abtr_qbList', 'abtr_hwList', 'abtr_notifs', 'abtr_qbank', 'abtr_aiUsage'
]);

function isPerUser(key) {
  if (PER_USER.has(key)) return true;
  return PER_USER_PREFIX.some((p) => key.startsWith(p));
}

function isKnown(key) {
  if (KNOWN.has(key)) return true;
  return PER_USER_PREFIX.some((p) => key.startsWith(p));
}

/* Dəyər müəllim-xəritəsi formasındadırmı (bütün açarlar e-poçt)? */
function isTeacherMapLike(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return false;
  const ks = Object.keys(o);
  if (!ks.length) return true;
  return ks.every((k) => k.indexOf('@') > 0);
}

function isServerOnly(key) { return SERVER_ONLY.has(key); }
function isAdminWrite(key) { return ADMIN_WRITE.has(key); }

/* Yazma icazəsi: rol + açar */
function canWrite(key, role) {
  if (!isKnown(key)) return false;
  if (isServerOnly(key)) return false;
  if (isAdminWrite(key)) return role === 'admin';
  /* abtr_teacher / sual bankı: müəllim və admin */
  if (key === 'abtr_teacher' || key === 'abtr_qbList' || key === 'abtr_hwList') {
    return role === 'teacher' || role === 'admin';
  }
  return true;
}

module.exports = {
  isTeacherMapLike, PER_USER, PER_USER_PREFIX, isPerUser, isKnown, isServerOnly, isAdminWrite, canWrite };
