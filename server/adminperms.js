'use strict';
/* =========================================================================
   Admin RBAC — server tərəfi icazə yoxlaması (Modul 15 + PART 22)
   -------------------------------------------------------------------------
   Rol overlay-i `abtr_admins` KV açarındadır (panel yazır): e-poçta görə
   [{email, role, active, locked, permsAdd?, permsRemove?}]. ROLES panel ilə
   eynidir; əlavə olaraq super adminin yaratdığı XÜSUSİ rollar
   `abtr_adminRoles`-dadır: [{id, name, perms:[...]}].

   GERİ-UYUMLULUQ / təhlükəsizlik:
     • `me.role !== 'admin'`              → heç nə (adi istifadəçi).
     • admin overlay-də YOXDUR            → super (tam) — mövcud tək-admin pozulmur.
     • overlay-də super                   → tam ('*').
     • overlay-də daxili alt-rol          → yalnız həmin rolun icazələri.
     • overlay-də XÜSUSİ rol (abtr_adminRoles) → həmin rolun SEÇİLMİŞ icazələri.
     • overlay-də NAMƏLUM rol id          → BOŞ (icazə yox). ƏVVƏL '*' idi —
       bu, mövcud olmayan/silinmiş rola düşən admini bilmədən TAM icazəli
       edirdi (privilege escalation). İndi naməlum rol = icazəsizdir.
     • fərdi override: entry.permsAdd əlavə, entry.permsRemove çıxır
       (super '*' override-dən təsirlənmir — tam qalır).
     • overlay-də active:false (super yox)→ icazə yoxdur (bloklu).
   ========================================================================= */

const store = require('./store');

const ROLE_PERMS = {
  super:   '*',
  finance: ['payments.read', 'payments.refund', 'subscriptions.manage', 'plans.update', 'payouts.approve', 'commissions.manage', 'expenses.manage', 'finance.read'],
  exam:    ['exams.manage', 'questions.approve', 'questions.create', 'results.read', 'regrade.approve', 'topics.manage'],
  content: ['materials.manage', 'blog.manage', 'questions.approve', 'questions.create'],
  support: ['users.read', 'support.reply', 'payments.read', 'notifications.send']
};

/* Bütün tanınan icazələr — panel icazə matrisi və yoxlama bundan qurulur.
   Qeyd: `admins.manage` YALNIZ super (və super-un açıq verdiyi xüsusi rol)
   üçün nəzərdə tutulub — admin/rol idarəetməsini qoruyur. */
const PERM_CATALOG = [
  /* İstifadəçilər */
  'users.read', 'users.manage', 'users.suspend', 'users.verify',
  /* Maliyyə */
  'payments.read', 'payments.refund', 'subscriptions.manage', 'plans.update',
  'payouts.approve', 'commissions.manage', 'expenses.manage', 'finance.read',
  /* İmtahan & suallar */
  'exams.manage', 'questions.approve', 'questions.create', 'results.read',
  'regrade.approve', 'topics.manage',
  /* Kontent & müəllimlər */
  'materials.manage', 'blog.manage', 'teachers.manage',
  /* Dəstək & bildiriş */
  'support.reply', 'notifications.send',
  /* Sistem */
  'reports.export', 'settings.configure', 'platform.flags',
  'audit.view', 'backup.manage', 'imports.run', 'ai.configure'
  /* QEYD: admin/rol idarəetməsi GRANT OLUNAN icazə DEYİL — yalnız super
     admində var (canManageAdmins = adminPerms==='*'). Ona görə kataloqda
     yoxdur: super heç bir rola/adminə onu verə bilməz (user tələbi:
     bütün icazələr yalnız super admində). */
];

function low(x) { return String(x || '').trim().toLowerCase(); }

function customRoles() {
  try { const v = store.readJSON('abtr_adminRoles', [], null, false); return Array.isArray(v) ? v : []; }
  catch (e) { return []; }
}

/* Qaytarır: '*' (tam) | Set(perms) | boş Set (icazə yox) */
function adminPerms(me) {
  if (!me || me.role !== 'admin') return new Set();
  let overlay = [];
  try { overlay = store.readJSON('abtr_admins', [], null, false) || []; } catch (e) {}
  const em = low(me.email);
  const entry = Array.isArray(overlay) ? overlay.find((a) => a && low(a.email) === em) : null;
  const roleId = entry && entry.role ? entry.role : 'super'; /* siyahıda yoxdursa super */
  if (entry && entry.active === false && roleId !== 'super') return new Set();

  if (roleId === 'super') return '*';

  /* ANTI-LOCKOUT: overlay-də başqa AKTİV super yoxdursa, cari admin super
     sayılır. Bu, owner-in öz hesabını super-dən aşağı salıb super-only
     idarəetmədən permanent kilitlənməsinin qarşısını alır. Panel (Admin.dc.html)
     eyni invariantı tətbiq edir. */
  const otherActiveSuper = (Array.isArray(overlay) ? overlay : []).some(
    (a) => a && low(a.email) !== em && a.role === 'super' && a.active !== false
  );
  if (!otherActiveSuper) return '*';

  /* Baza icazələri: daxili rol → xüsusi rol → (naməlum) BOŞ */
  let base;
  if (ROLE_PERMS[roleId]) base = ROLE_PERMS[roleId];
  else {
    const cr = customRoles().find((r) => r && r.id === roleId);
    base = (cr && Array.isArray(cr.perms)) ? cr.perms : []; /* naməlum rol = icazəsiz */
  }
  if (base === '*') return '*';
  const set = new Set(base);

  /* Fərdi override (super adminin açıq təyini) */
  if (entry) {
    if (Array.isArray(entry.permsAdd)) entry.permsAdd.forEach((pp) => set.add(pp));
    if (Array.isArray(entry.permsRemove)) entry.permsRemove.forEach((pp) => set.delete(pp));
  }
  return set;
}

function hasPerm(me, perm) {
  const r = adminPerms(me);
  return r === '*' || (r && typeof r.has === 'function' && r.has(perm));
}

/* Admin/rol idarəetməsi — YALNIZ super admin (tam icazə). İstifadəçi tələbi:
   heç bir admin (super-dən başqa) öz rolunu/funksiyasını və ya digər adminləri
   dəyişə bilməz. Ona görə burada `admins.manage` icazəsi deyil, birbaşa super
   (adminPerms === '*') yoxlanılır — super bu səlahiyyəti heç kimə verə bilməz. */
function canManageAdmins(me) { return adminPerms(me) === '*'; }

/* Aktiv super adminlərin sayı (son-super qoruması üçün). */
function activeSuperCount(list) {
  if (!Array.isArray(list)) return 0;
  return list.filter((a) => a && a.role === 'super' && a.active !== false).length;
}

module.exports = { ROLE_PERMS, PERM_CATALOG, adminPerms, hasPerm, canManageAdmins, activeSuperCount, customRoles };
