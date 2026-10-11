'use strict';
/* =========================================================================
   Seed — ilk işə salmada baza məzmunu
   -------------------------------------------------------------------------
   • abunə planları (data-layer.js DEFAULT_PLANS ilə eyni)
   • komissiya pillələri və parametrləri
   • demo hesablar: admin + Məcid Bağırov (müəllim) + Xəzər Bağırlı (tələbə)
   Parol: ABTR_DEMO_PASSWORD env dəyişəni, yoxdursa 'Abituriyent2026'
   Production-da SEED_DEMO=0 ilə söndürülür.
   ========================================================================= */

const crypto = require('crypto');
const store = require('./store');
const auth = require('./auth');
const { config } = require('./config');

const DEMO_PASSWORD = config.DEMO_PASSWORD;
const SEED_DEMO = config.SEED_DEMO;

const DEFAULT_PLANS = [
  { code: 'student_silver', name: 'Student Silver', role: 'student', tier: 'silver', price: 12, currency: 'AZN', interval: 'monthly', active: true, sort: 1, trialDays: 0,
    desc: 'AI-sız aylıq paket — abunəliyə daxil sınaqlara pulsuz giriş',
    features: ['exam_access', 'standard_analytics', 'leaderboard', 'materials'] },
  { code: 'student_gold', name: 'Student Gold', role: 'student', tier: 'gold', price: 25, currency: 'AZN', interval: 'monthly', active: true, sort: 2, trialDays: 0,
    desc: 'AI daxil premium paket — analiz, tövsiyə, study plan',
    features: ['exam_access', 'standard_analytics', 'leaderboard', 'materials', 'ai_analysis', 'ai_recommendations', 'ai_study_plan', 'ai_chat'] },
  { code: 'teacher_silver', name: 'Teacher Silver', role: 'teacher', tier: 'silver', price: 20, currency: 'AZN', interval: 'monthly', active: true, sort: 3, trialDays: 0,
    desc: 'AI-sız müəllim paketi — sual bankı, imtahan yaratma, analitika',
    features: ['question_bank', 'exam_builder', 'student_management', 'group_management', 'teacher_analytics', 'reports', 'payments_tracking'] },
  { code: 'teacher_gold', name: 'Teacher Gold', role: 'teacher', tier: 'gold', price: 39, currency: 'AZN', interval: 'monthly', active: true, sort: 4, trialDays: 0,
    desc: 'Silver + bütün AI müəllim funksiyaları',
    features: ['question_bank', 'exam_builder', 'student_management', 'group_management', 'teacher_analytics', 'reports', 'payments_tracking', 'ai_question_generator', 'ai_teacher_analytics', 'ai_result_comments', 'ai_class_analysis'] }
];

const DEF_TIERS = [
  { id: 'starter', name: 'Starter', min: 1, max: 9, pct: 10, active: true, sort: 1 },
  { id: 'growth', name: 'Growth', min: 10, max: 24, pct: 12, active: true, sort: 2 },
  { id: 'pro', name: 'Pro', min: 25, max: 49, pct: 15, active: true, sort: 3 },
  { id: 'partner', name: 'Partner', min: 50, max: 99, pct: 20, active: true, sort: 4 },
  { id: 'elite', name: 'Elite', min: 100, max: null, pct: 25, active: true, sort: 5 }
];

const DEF_SET = { holdDays: 14, minPayout: 20, eligible: { subscription: true, exam: true } };

const DEMO = [
  { email: 'admin@abituriyent.az', role: 'admin', name: 'Sistem Admini' },
  { email: 'muellim@abituriyent.az', role: 'teacher', name: 'Məcid Bağırov',
    subject: 'Kimya', teacherCode: 'MCB-2481', phone: '+994 55 214 08 76', gender: 'm' },
  { email: 'abituriyent@abituriyent.az', role: 'student', name: 'Xəzər Bağırlı',
    group: 'I', phone: '+994 50 111 22 33', gender: 'm', teacherCode: 'MCB-2481' }
];

function setIfEmpty(key, value) {
  const cur = store.readKey(null, key, false);
  if (cur === null || cur === undefined || cur === '' || cur === 'null') {
    store.writeJSON(key, value, null, false);
    return true;
  }
  return false;
}

/* abtr_users açarını hesablardan törət — admin paneli oradan oxuyur */
function syncUsersKey(allowShrink) {
  const list = Object.values(store.accounts()).map((a) => ({
    id: a.id, email: a.email, role: a.role,
    first: a.firstName || (a.name || '').split(' ')[0] || '',
    last: a.lastName || (a.name || '').split(' ').slice(1).join(' ') || '',
    firstName: a.firstName || '', lastName: a.lastName || '',
    name: a.name || '', phone: a.phone || '', group: a.group || '',
    subject: a.subject || '', status: a.status || 'active',
    createdAt: a.createdAt
  }));
  /* QORUMA — məlumat itkisinin qarşısını alır.
     Serverless-də hidratasiya uğursuz olarsa store.accounts() natamam
     qalır; bu yazı isə siyahını sıfırdan qurduğu üçün REAL istifadəçiləri
     silirdi (7 → 1 hadisəsi). Siyahı qısalırsa yazmırıq: hesab silmə
     axını yoxdur, ona görə qısalma həmişə nasazlıq əlamətidir. */
  const prev = store.readJSON('abtr_users', null, null, false);
  /* allowShrink=true — QƏSDƏN silmə (admin wipe-users): qısalma gözləniləndir.
     Əks halda qısalma hidratasiya nasazlığı sayılıb yazı atlanır (data itkisi
     qorunması). */
  if (!allowShrink && Array.isArray(prev) && list.length < prev.length) {
    console.warn('[seed] abtr_users yazısı ATLANDI: ' + prev.length + ' → ' + list.length
      + ' (hesablar natamam yüklənib)');
    return prev;
  }
  store.writeJSON('abtr_users', list, null, false);
  return list;
}

/* Admin parolunu env-dən yenidən təyin et (unudulduqda).
   Parol artıq uyğundursa heç nə etmir — hər sorğuda təkrar yazmır. */
function adminPasswordReset() {
  if (!config.ADMIN_PASSWORD_RESET) return false;
  if (!config.ADMIN_PASSWORD || config.ADMIN_PASSWORD.length < 12) {
    console.error('  ABTR_ADMIN_PASSWORD_RESET aktivdir, lakin parol yoxdur və ya 12 simvoldan qısadır.');
    return false;
  }
  const acc = store.accountByEmail(config.ADMIN_EMAIL);
  if (!acc) return false;
  if (auth.verifyPassword(config.ADMIN_PASSWORD, acc.salt, acc.hash)) return false; /* artıq uyğundur */

  auth.setPassword(acc, config.ADMIN_PASSWORD);
  acc.emailVerified = true;
  store.putAccount(acc);
  console.log('  Admin parolu yeniləndi: ' + config.ADMIN_EMAIL);
  console.log('  ⚠ İndi ABTR_ADMIN_PASSWORD_RESET dəyişənini SİLİN.');
  return true;
}

/* Sual bankını abtr_admin-dən ayrıca abtr_qbank açarına köçür.
   Səbəb: abtr_admin bütün admin məzmununu tək JSON-da saxlayır və real
   məlumatla 97 KB-a çatmışdı — hər kiçik dəyişiklik bütün bankı yenidən
   yazırdı. Bir dəfə işləyir; abtr_qbank artıq varsa toxunmur. */
function migrateQBank() {
  try {
    const cur = store.readJSON('abtr_qbank', null, null, false);
    if (Array.isArray(cur) && cur.length) return false;   /* artıq köçürülüb */
    /* Boş açar yaratmırıq: yaratsaydıq, sonradan gələn köhnə məlumat
       «artıq köçürülüb» sayılıb köçürülməmiş qalardı. */
    const admin = store.readJSON('abtr_admin', null, null, false);
    if (!admin || !Array.isArray(admin.adminQList) || !admin.adminQList.length) return false;
    const n = admin.adminQList.length;
    store.writeJSON('abtr_qbank', admin.adminQList, null, false);
    delete admin.adminQList;
    store.writeJSON('abtr_admin', admin, null, false);
    console.log('  Sual bankı ayrıldı: ' + n + ' sual → abtr_qbank');
    return true;
  } catch (e) { return false; }
}

/* abtr_teacher-i müəllim başına xəritəyə çevir: { email: {düz qeyd} }.
   Əvvəl açar QLOBAL idi — ikinci müəllim birincinin bankını, admin isə
   hər ikisinin məlumatını üzərinə yazırdı. Bir dəfə işləyir. */
function migrateTeacherMap() {
  try {
    const cur = store.readJSON('abtr_teacher', null, null, false);
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return false;
    const ks = Object.keys(cur);
    if (!ks.length) return false;
    if (ks.every((k) => k.indexOf('@') > 0)) return false;   /* artıq xəritədir */

    /* Sahibi tap: qeyddəki email, yoxsa yeganə müəllim hesabı */
    let owner = String(cur.email || '').toLowerCase();
    const accs = Object.values(store.accounts());
    if (!owner || !accs.some((a) => String(a.email).toLowerCase() === owner)) {
      const t = accs.filter((a) => a.role === 'teacher');
      owner = t.length ? String(t[0].email).toLowerCase() : '';
    }
    if (!owner) return false;              /* müəllim yoxdur — sonraya saxla */

    store.writeJSON('abtr_teacher', { [owner]: cur }, null, false);
    console.log('  abtr_teacher xəritəyə çevrildi → ' + owner);
    return true;
  } catch (e) { return false; }
}

function ensure() {
  let created = false;

  /* planlar: mövcud olanlar qorunur, çatışmayanlar əlavə olunur */
  const curPlans = store.readJSON('abtr_subPlans', null, null, false);
  if (!curPlans || !curPlans.length) {
    store.writeJSON('abtr_subPlans', DEFAULT_PLANS, null, false);
  } else {
    const codes = curPlans.map((x) => x.code);
    const add = DEFAULT_PLANS.filter((x) => codes.indexOf(x.code) < 0);
    if (add.length) store.writeJSON('abtr_subPlans', curPlans.concat(add), null, false);
  }

  setIfEmpty('abtr_commTiers', DEF_TIERS);
  setIfEmpty('abtr_commSettings', DEF_SET);
  setIfEmpty('abtr_stuTeacher', {});
  setIfEmpty('abtr_results', []);
  setIfEmpty('abtr_payTx', []);
  setIfEmpty('abtr_commTx', []);
  setIfEmpty('abtr_payouts', []);
  setIfEmpty('abtr_subs', {});
  setIfEmpty('abtr_moderation', {});
  setIfEmpty('abtr_qReports', []);
  setIfEmpty('abtr_subAudit', []);

  /* Production: demo hesab YOX — yalnız bir admin, parolu env-dən.
     Parol verilməyibsə təsadüfi yaradılır və BİR DƏFƏ konsola yazılır. */
  if (!SEED_DEMO) {
    if (!store.accountByEmail(config.ADMIN_EMAIL)) {
      let pw = config.ADMIN_PASSWORD;
      let generated = false;
      if (!pw) { pw = crypto.randomBytes(15).toString('base64url'); generated = true; }
      const r = auth.createAccount({
        email: config.ADMIN_EMAIL, password: pw, name: 'Administrator'
      }, 'admin');
      if (r.ok) {
        r.account.emailVerified = true;
        store.putAccount(r.account);
        created = true;
        console.log('  Admin hesabı yaradıldı: ' + config.ADMIN_EMAIL);
        if (generated) {
          console.log('  ⚠ TƏSADÜFİ PAROL (indi saxlayın, bir daha göstərilməyəcək):');
          console.log('    ' + pw);
        }
      }
    }
    syncUsersKey();
    store.flushNow();
    return created;
  }

  if (SEED_DEMO) {
    for (const d of DEMO) {
      if (store.accountByEmail(d.email)) continue;
      const r = auth.createAccount(Object.assign({}, d, { password: DEMO_PASSWORD }), d.role);
      if (r.ok) {
        /* Seed hesabları özümüz yaradırıq — e-poçt təsdiqi tələb olunmur */
        r.account.emailVerified = true;
        store.putAccount(r.account);
        created = true;
      }
    }
    /* Xəzər → Məcid bağlantısı */
    const map = store.readJSON('abtr_stuTeacher', {}, null, false) || {};
    if (!map['abituriyent@abituriyent.az']) {
      map['abituriyent@abituriyent.az'] = 'muellim@abituriyent.az';
      store.writeJSON('abtr_stuTeacher', map, null, false);
    }
    /* müəllim profili (panellər abtr_teacher-dən oxuyur) */
    setIfEmpty('abtr_teacher', { subject: 'Kimya', code: 'MCB-2481', name: 'Məcid Bağırov', email: 'muellim@abituriyent.az' });
  }

  migrateQBank();
  syncUsersKey();
  store.flushNow();

  if (created) {
    console.log('  Demo hesablar yaradıldı (parol: ' + DEMO_PASSWORD + ')');
    DEMO.forEach((d) => console.log('    ' + d.role.padEnd(8) + ' ' + d.email));
    console.log('  Dəyişmək üçün: ABTR_DEMO_PASSWORD=... , söndürmək üçün SEED_DEMO=0');
  }
  return created;
}

/* Serverless: hər sorğuda çağırılır, amma yalnız BİR DƏFƏ real iş görür.
   Plan/tier/admin yoxdursa yaradır, varsa dərhal qayıdır. */
let _seeded = false;
let _qbMigrated = false;
let _resMigrated = false;
let _usersChecked = false;
async function ensureAsync() {
  /* Parol sıfırlaması seed-dən asılı deyil — hər cold start-da yoxlanılır */
  if (adminPasswordReset() && store.isRemote()) {
    try { await store.pushChanges(); } catch (e) {}
  }
  /* Sual bankı miqrasiyası seed-dən ASILI DEYİL: qurulmuş sistemdə aşağıdakı
     erkən return işə düşür və ensure() heç vaxt çağırılmır. */
  /* Öz-özünü bərpa: abtr_users hesablardan qısadırsa yenidən qurulur
     (əvvəlki nasazlıqdan qalan qısa siyahılar üçün). */
  if (!_usersChecked) {
    _usersChecked = true;
    try {
      const accN = Object.keys(store.accounts()).length;
      const cur = store.readJSON('abtr_users', [], null, false);
      if (accN > 0 && (!Array.isArray(cur) || cur.length < accN)) {
        console.log('[seed] abtr_users bərpa olunur: '
          + (Array.isArray(cur) ? cur.length : 0) + ' → ' + accN);
        syncUsersKey();
        if (store.isRemote()) { try { await store.pushChanges(); } catch (e) {} }
      }
    } catch (e) {}
  }

  if (!_qbMigrated) {
    let moved = false;
    try { moved = migrateQBank(); } catch (e) {}
    let moved2 = false;
    try { moved2 = migrateTeacherMap(); } catch (e) {}
    _qbMigrated = true;
    if ((moved || moved2) && store.isRemote()) { try { await store.pushChanges(); } catch (e) {} }
  }

  /* Nəticələr köhnə tək açardan öz cədvəlinə — bir dəfə. Açar yalnız
     köçürmə uğurlu olandan SONRA boşaldılır, yəni yarımçıq qalsa məlumat
     yerində qalır və növbəti sorğuda yenidən cəhd olunur. */
  if (!_resMigrated && store.isRemote()) {
    try {
      const n = await require('./results').migrate()
        + await require('./ledger').migrate()
        + await require('./subs').migrate();
      _resMigrated = true;
      if (n) { console.log('[seed] nəticələr cədvələ köçürüldü: ' + n);
        try { await store.pushChanges(); } catch (e) {} }
    } catch (e) { console.error('[seed] nəticə köçürməsi:', e.message); }
  }

  if (_seeded) return false;
  const plans = store.readJSON('abtr_subPlans', null, null, false);
  const hasAdmin = Object.values(store.accounts()).some((a) => a.role === 'admin');
  if (plans && plans.length && hasAdmin) { _seeded = true; return false; }
  const created = ensure();
  if (store.isRemote()) { try { await store.pushChanges(); } catch (e) {} }
  _seeded = true;
  return created;
}

/* Köçürmələr hələ işləməyibsə ağır açarlar mütləq yüklənməlidir —
   yoxsa migrateQBank boş məlumat görüb «köçürüləsi yoxdur» deyər və
   bir daha cəhd etməz. */
function pendingMigration() { return !_qbMigrated || !_resMigrated; }

module.exports = { ensure, ensureAsync, pendingMigration, adminPasswordReset, syncUsersKey, DEFAULT_PLANS, DEF_TIERS, DEF_SET };
