'use strict';
/* =========================================================================
   Admin RBAC — server tərəfi icazə yoxlaması (Modul 15)
   -------------------------------------------------------------------------
   Rol overlay-i `abtr_admins` KV açarındadır (panel yazır): e-poçta görə
   [{email, role, active, locked}]. ROLES panel ilə eynidir.

   GERİ-UYUMLULUQ / təhlükəsizlik:
     • `me.role !== 'admin'`              → heç nə (adi istifadəçi).
     • admin overlay-də YOXDUR            → super (tam) — mövcud tək-admin pozulmur.
     • overlay-də super                   → tam.
     • overlay-də alt-rol (finance/exam…) → yalnız həmin rolun icazələri.
     • overlay-də active:false (super yox)→ icazə yoxdur (bloklu).
   Yəni enforcement YALNIZ açıq təyin edilmiş alt-admin üçün işləyir.
   ========================================================================= */

const store = require('./store');

const ROLE_PERMS = {
  super:   '*',
  finance: ['payments.read', 'payments.refund', 'plans.update', 'payouts.approve'],
  exam:    ['exams.manage', 'questions.approve', 'results.read'],
  content: ['materials.manage', 'blog.manage', 'questions.approve'],
  support: ['users.read', 'support.reply', 'payments.read']
};

function low(x) { return String(x || '').trim().toLowerCase(); }

/* Qaytarır: '*' (tam) | Set(perms) | boş Set (icazə yox) */
function adminPerms(me) {
  if (!me || me.role !== 'admin') return new Set();
  let overlay = [];
  try { overlay = store.readJSON('abtr_admins', [], null, false) || []; } catch (e) {}
  const em = low(me.email);
  const entry = Array.isArray(overlay) ? overlay.find((a) => a && low(a.email) === em) : null;
  const roleId = entry && entry.role ? entry.role : 'super'; /* siyahıda yoxdursa super */
  if (entry && entry.active === false && roleId !== 'super') return new Set();
  const p = ROLE_PERMS[roleId];
  if (p === '*' || !p) return '*'; /* super, və ya naməlum rol → təhlükəsiz tam */
  return new Set(p);
}

function hasPerm(me, perm) {
  const r = adminPerms(me);
  return r === '*' || (r && typeof r.has === 'function' && r.has(perm));
}

module.exports = { ROLE_PERMS, adminPerms, hasPerm };
