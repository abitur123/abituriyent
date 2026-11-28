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
  'abtr_theme',
  /* Panellər bunları yazırdı, server isə tanımırdı: yazı səssizcə rədd
     olunurdu və tənzimləmə yalnız həmin brauzerdə qalırdı. */
  'abtr_user_teacher',   /* müəllimin öz profili */
  'abtr_user_admin',     /* adminin öz profili */
  'abtr_admNotifRead',   /* oxunmuş bildiriş nişanları */
  'abtr_payRemind',      /* müəllimin ödəniş xatırlatmaları */
  'abtr_tjoin',          /* müəllimin qoşulma qərarları */
  'abtr_annSeen',        /* oxunmuş admin elanları (per-user) — dublikat yox */
  'abtr_scoreCalc'       /* admin bal kalkulyatorunun iş sahəsi — yalnız fərdi,
                            bala/formula təsir ETMİR */
]);

/* Prefiksə görə per-user (dashboard fərdiləşdirmə) */
/* `abtr_visits_<e-poçt>` — həftəlik strayk üçün ziyarət günləri.
   Əvvəl bu prefiks tanınmırdı: server rejimində yazı RƏDD olunurdu və
   yeniləmədən sonra strayk itirdi (yalnız lokal localStorage işləyirdi). */
const PER_USER_PREFIX = ['abtr_dashW_', 'abtr_tdashW_', 'abtr_visits_'];

/* Prefiksli açarlar SƏRBƏST ADLIDIR: `isKnown` onların hər variantını
   tanıyır. Ölçüldü — giriş etmiş bir tələbə BİR sorğuda 300 uydurma
   `abtr_dashW_*` açarı yaratdı və hamısı yazıldı (hər biri 256 KB-a
   qədər, Supabase-də hər biri ayrıca sətir).
   Qanuni istifadə hər prefiks üçün CƏMİ BİR açardır:
     abtr_dashW_<öz e-poçtu>   /  abtr_tdashW_<öz e-poçtu>
   Hədd geniş götürülüb ki, e-poçt dəyişməsi kimi hallar pozulmasın. */
const MAX_PREFIX_KEYS = 10;

/* Bir sorğuda yazıla bilən açar sayı. Tanınan açarlar ~40-dır,
   oflayn növbə boşalanda hamısı bir yerdə gələ bilər — 80 geniş
   ehtiyatdır, 300-lük axını isə dayandırır. */
const MAX_KEYS_PER_WRITE = 80;

function isPerUserPrefix(key) {
  return PER_USER_PREFIX.some((p) => key.startsWith(p));
}

/* Yalnız admin yaza bilər */
const ADMIN_WRITE = new Set([
  'abtr_admin',
  'abtr_qbank',
  'abtr_subPlans',
  'abtr_commTiers',
  'abtr_commSettings',
  'abtr_moderation',
  'abtr_users',
  'abtr_seed_v',    /* dəyişəndə lokal açarlar silinir */
  'abtr_qbList',    /* qlobal siyahılar — panellər onları yazmır */
  'abtr_hwList',
  'abtr_notifs',
  'abtr_announce',  /* admin elanları (broadcast) — admin yazır, hər kəs oxuyur;
                       auditoriya (all/students/teachers) client-də süzülür */
  'abtr_teacherStudents',
  'abtr_admins',    /* admin siyahısı — YALNIZ görünüş, rol vermir */
  'abtr_tpls',      /* məktub şablonları */
  'abtr_vahidSinaq',/* vahid sınaqlar (Buraxılış+Blok) — admin yaradır, tələbə yalnız yayımlananı görür */
  'abtr_topics',    /* rəsmi fənn mövzuları (Modul 4) — yalnız admin idarə edir */
  'abtr_subjects',  /* xüsusi (DİM-dənkənar) fənlər — yalnız admin; bala təsir etmir */
  'abtr_userOv',    /* admin istifadəçi üst-qatı (suspend/ad override) — kimlik/e-poçt dəyişmir */
  'abtr_dupDecisions', /* dublikat aşkarlama qərarları (dublikat/fərqli) — audit; sual SİLİNMİR */
  'abtr_dimGroupCfg', /* DİM qrup idarəetmə üst-qatı — YALNIZ sıralama/görünmə/etiket override;
                        rəsmi çəki, fənn və id-lərə TOXUNMUR (dim-scoring.js kanonikdir) */
  'abtr_supportNotes', /* dəstək daxili qeydləri — yalnız admin yazır/oxuyur;
                         istifadəçi (SHARED support thread-dən fərqli) HEÇ VAXT görmür */
  'abtr_supportAssign', /* dəstək təyinatı {threadId: adminEmail} — yalnız admin;
                          istifadəçi görmür (daxili operativ məlumat) */
  'abtr_adminRoles' /* super adminin yaratdığı XÜSUSİ rollar [{id,name,perms[]}];
                       yazısı server.js-də `admins.manage` ilə qorunur (PART 22) */
]);

/* Client heç vaxt birbaşa yaza bilməz — yalnız server məntiqi yazır.
   (ödəniş, komissiya, payout, audit, nəticə) */
const SERVER_ONLY = new Set([
  'abtr_payTx',
  'abtr_commTx',
  'abtr_payouts',
  'abtr_providerTx',   /* PART 16: idxal olunmuş provayder statement (uzlaşma referansı) */
  'abtr_reconReview',  /* PART 16: uzlaşma baxış/təsdiq qərarları — maliyyə qeydindən AYRI */
  'abtr_importLog',    /* PART 25: toplu idxal tarixçəsi (job tracking, idempotentlik) */
  'abtr_backupLog',    /* PART 26: REAL backup/bərpa hadisələri (saxta qeyd yox) */
  'abtr_lifecycleLog', /* PART 27: arxiv/bərpa/silmə hadisələri (admin audit) */
  'abtr_healthAlerts', /* PART 28: real metrikadan yaranan alert/incident tarixçəsi */
  'abtr_subs',
  'abtr_subAudit',
  'abtr_results',
  'abtr_aiUsage',
  /* Tələbə→müəllim sahiblik xəritəsi. Client yaza bilirdi: müəllim
     istənilən tələbəni özünə yazıb onun məlumatını və AI analizini
     aça bilirdi. Bağlanma yalnız /api/teacher/join və qeydiyyatdan. */
  'abtr_stuTeacher',
  'abtr_myTeacher'   /* tələbənin öz müəllimi — serverdə qurulur */,
  /* Qoşulma sorğuları: tələbə uydura, müəllim isə özünə əlavə edə
     bilməsin — yalnız /api/teacher/join və join-decide yazır. */
  'abtr_joinReqs',
  /* 1v1 Duello — XP/profil və matç tarixçəsi. Client xal/XP göndərə
     bilməsin: yalnız /api/duel/* serverdə hesablayıb yazır. */
  'abtr_duelProfiles',
  'abtr_duelMatches',
  'abtr_duelQueue',
  'abtr_duelLive',
  'abtr_duelRooms',
  'abtr_regrade',    /* regrade sorğuları/audit — yalnız server yazır */
  'abtr_qversions',  /* sual versiya tarixçəsi — yalnız server (state-write hook) yazır */
  'abtr_payOrders'   /* ödəniş sifarişləri (provayder referansı, status, event log) —
                        yalnız server (payments/index.js) yazır; admin OXUYA bilir */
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
  'abtr_qbList', 'abtr_hwList', 'abtr_notifs', 'abtr_announce', 'abtr_qbank', 'abtr_aiUsage',
  'abtr_user_teacher', 'abtr_user_admin', 'abtr_admNotifRead',
  'abtr_payRemind', 'abtr_tjoin', 'abtr_admins', 'abtr_tpls', 'abtr_myTeacher',
  'abtr_vahidSinaq', 'abtr_duelProfiles', 'abtr_duelMatches', 'abtr_duelQueue', 'abtr_duelLive', 'abtr_duelRooms',
  'abtr_topics', 'abtr_regrade', 'abtr_qversions', 'abtr_subjects', 'abtr_userOv', 'abtr_dupDecisions',
  'abtr_dimGroupCfg', 'abtr_payOrders', 'abtr_scoreCalc', 'abtr_annSeen', 'abtr_supportNotes', 'abtr_supportAssign',
  'abtr_providerTx', 'abtr_reconReview', 'abtr_importLog', 'abtr_backupLog', 'abtr_lifecycleLog', 'abtr_healthAlerts',
  'abtr_adminRoles'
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

/* Modul 11.1 — abtr_teacher yazısının SƏTİR SƏVİYYƏLİ təhlükəsizliyi (saf,
   test oluna bilən). Yazıçı HƏR nə göndərsə də YALNIZ öz xanası (email)
   dəyişir — Teacher A, Teacher B-nin bankına/paketlərinə TOXUNA BİLMİR.
   curMap = mövcud abtr_teacher (xəritə), incoming = gələn dəyər (parse olunmuş).
   Qaytarır: { ok:true, map } və ya { ok:false, why }. */
function teacherSlotWrite(curMap, email, incoming) {
  if (!email) return { ok: false, why: 'auth_required' };
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
    return { ok: false, why: 'bad_shape' };
  }
  const em = String(email).toLowerCase();
  const slot = (incoming[em] && typeof incoming[em] === 'object') ? incoming[em] : incoming;
  const map = isTeacherMapLike(curMap) ? Object.assign({}, curMap) : {};
  map[em] = slot;                    /* YALNIZ öz xanası — digərləri qorunur */
  return { ok: true, map: map };
}

/* Giriş ETMƏDƏN yazıla bilən YEGANƏ ortaq siyahı: landing səhifəsindəki
   qeydiyyat/əlaqə sorğusu. Qalan ortaq siyahılar sessiya tələb edir. */
const GUEST_WRITABLE = new Set(['abtr_regs']);

function isServerOnly(key) { return SERVER_ONLY.has(key); }
function isAdminWrite(key) { return ADMIN_WRITE.has(key); }

/* Yazma icazəsi: rol + açar */
function canWrite(key, role) {
  if (!isKnown(key)) return false;
  if (isServerOnly(key)) return false;
  if (isAdminWrite(key)) return role === 'admin';
  /* abtr_teacher: müəllim və admin (yazı öz xanası ilə məhdudlaşır) */
  if (key === 'abtr_teacher') return role === 'teacher' || role === 'admin';
  /* AĞ SİYAHI: buradan aşağı icazə YOXDUR. Əvvəl burada «return true» idi —
     tanınan hər açar hamıya açıq qalırdı və siyahıya yeni açar əlavə
     edən hər kəs onu bilmədən hamıya yazıla bilən edirdi. */
  if (isPerUser(key)) return true;          /* öz nüsxəsi */
  /* Ortaq siyahılar: QONAQ yaza bilməz. Əvvəl rola baxılmırdı və giriş
     etməmiş hər kəs dəstək yazışması, sual şikayəti və qeydiyyat sorğusu
     əlavə edə bilirdi — həm anonim məzmun, həm də 500-lük həddi doldurub
     qanuni qeydləri sıxışdırma yolu. GUEST_WRITABLE istisnadır:
     landing-dən qeydiyyat sorğusu giriş etmədən göndərilir. */
  if (isSharedList(key)) {
    if (role === 'guest' || !role) return GUEST_WRITABLE.has(key);
    return true;
  }
  return false;
}

/* Hamıya açıq ORTAQ siyahılar: yazıçı yalnız ÖZ yazısını dəyişə/silə
   bilər, başqasınınkına toxuna bilmir. Tam əvəzləmə yalnız adminə. */
const SHARED_LIST = new Set([
  'abtr_regs', 'abtr_qReports', 'abtr_supportThreads'
]);
function isSharedList(key) { return SHARED_LIST.has(key); }

module.exports = {
  isTeacherMapLike, teacherSlotWrite, isSharedList, SHARED_LIST, PER_USER, PER_USER_PREFIX, isPerUser, isKnown,
  isServerOnly, isAdminWrite, canWrite, isPerUserPrefix, MAX_PREFIX_KEYS, MAX_KEYS_PER_WRITE };
