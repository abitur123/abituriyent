'use strict';
const crypto = require('crypto');
/* =========================================================================
   OXUMA İCAZƏLƏRİ — /api/state hansı açarı kimə verir
   -------------------------------------------------------------------------
   Panellər bütöv kolleksiyaları oxuyub client-də süzür (dondurulmuş
   frontend belə qurulub). Ona görə süzgəci SERVERDƏ tətbiq edirik:
   istifadəçi yalnız görməli olduğu sətirləri alır.

   ⚠ Bu fayl olmadan qonaq bütün ödənişləri, istifadəçiləri və nəticələri
   oxuya bilirdi. Dəyişiklikdən sonra mütləq: node server/readscope.test.js
   ========================================================================= */

const low = (x) => String(x || '').trim().toLowerCase();

/* Qonaq (giriş etməmiş) yalnız bunları görür — Landing qiymətləri üçün */
const GUEST_KEYS = new Set(['abtr_subPlans']);

/* Yalnız admin görə bilər */
const ADMIN_ONLY = new Set([
  'abtr_commTx',      /* komissiya ledgeri */
  'abtr_payouts',     /* payout sorğuları */
  'abtr_providerTx',  /* PART 16: provayder statement (yalnız admin) */
  'abtr_reconReview', /* PART 16: uzlaşma baxış qərarları (yalnız admin) */
  'abtr_importLog',   /* PART 25: idxal tarixçəsi (yalnız admin) */
  'abtr_backupLog',   /* PART 26: backup/bərpa tarixçəsi (yalnız admin) */
  'abtr_lifecycleLog',/* PART 27: lifecycle hadisələri (yalnız admin) */
  'abtr_healthAlerts',/* PART 28: sağlamlıq alertləri (yalnız admin) */
  'abtr_subAudit',    /* audit jurnalı */
  'abtr_regs',        /* qeydiyyat yazıları */
  'abtr_payOrders',   /* ödəniş sifarişləri */
  'abtr_moderation',  /* bloklama/silmə siyahıları */
  'abtr_commTiers',
  'abtr_commSettings',
  'abtr_admins',      /* admin siyahısı — adları/e-poçtları açmırıq */
  'abtr_tpls',        /* məktub şablonları */
  'abtr_supportNotes', /* dəstək DAXİLİ qeydləri — istifadəçi HEÇ VAXT görmür */
  'abtr_supportAssign', /* dəstək təyinatı — istifadəçi görmür */
  'abtr_adminRoles'    /* xüsusi admin rolları (ad/icazə matrisi) — daxili, yalnız admin */
]);

/* Müəllim və admin görə bilər (tələbə yox) */
const STAFF_ONLY = new Set(['abtr_stuTeacher']);

/* --------------------------------------------------------------------- */

function parse(v, fb) {
  if (v == null) return fb;
  try { const p = JSON.parse(v); return p == null ? fb : p; } catch (e) { return fb; }
}

/* Ödənişlər: yalnız öz sətirlər */
function ownPayments(raw, email) {
  const all = parse(raw, []);
  if (!Array.isArray(all)) return raw;
  return JSON.stringify(all.filter((t) => low(t && t.user) === low(email)));
}

/* Abunəliklər: yalnız öz yazı */
function ownSubs(raw, email) {
  const all = parse(raw, {});
  if (!all || typeof all !== 'object') return raw;
  const k = low(email);
  return JSON.stringify(all[k] ? { [k]: all[k] } : {});
}

/* İstifadəçi siyahısı: əlaqə məlumatları gizlədilir.
   Ad/rol/qrup qalır — liderlik cədvəli və siyahılar üçün lazımdır. */
/* TƏLƏBƏ üçün istifadəçi siyahısı.
   Əvvəl yalnız e-poçt və telefon silinirdi, QALAN HƏR ŞEY göndərilirdi:
   platformadakı hər kəsin adı, soyadı, rolu, qrupu, id-si və qeydiyyat
   tarixi. Ölçüldü: 157 hesabda tələbəyə 157 TAM qeyd gedirdi — həm
   məxfilik məsələsi, həm də yükün ən böyük hissəsi.
   Panelin bu siyahıdan YEGANƏ ehtiyacı reytinq məxrəci üçün tələbə
   SAYIDIR, siyahının özü deyil. Ona görə başqaları yalnız { role } kimi
   verilir: say dəqiq qalır, şəxsi məlumat getmir. Liderlikdəki adlar
   onsuz da nəticə sətirlərindən gəlir (results.withIdentity). */
function publicUsers(raw, email) {
  const all = parse(raw, []);
  if (!Array.isArray(all)) return raw;
  const me = low(email);
  return JSON.stringify(all.map((u) => {
    if (!u) return u;
    if (low(u.email) === me) return u;            /* özünü tam görür */
    return { role: u.role || 'student' };         /* yalnız say üçün */
  }));
}

/* Başqa tələbənin nəticəsindən paneldə HƏQİQƏTƏN işlənən sahələr.
   Əvvəl burada İNKAR siyahısı vardı (yalnız user/sid/qa silinirdi) —
   qalan HƏR ŞEY keçirdi. Ölçüldü: tələbə hər bir başqa tələbənin
   `topicMiss` sahəsini, yəni HANSI MÖVZULARDA SƏHV ETDİYİNİ görürdü
   (132 qeyd), üstəlik `tc` xam sayğaclarını və `clientDim` daxili
   audit nişanını.
   İndi AĞ SİYAHIDIR: yeni sahə əlavə olunanda susmaya görə GİZLİ qalır.

   Saxlanılanlar niyə lazımdır:
     name/dim/dimMax/group/date  → liderlik və qrup reytinqi
     subjects                    → «qrupun bu fəndə orta faizi» müqayisəsi
     total/correct/wrong/answered/secs/stage/pkg/pkgId/role/verified
                                 → ümumi statistika kartları */
/* NAZİKLƏŞDİRİLDİ (18-ci qərar). Yad sətirlərdən panellərin OXUMADIĞI
   sahələr çıxarıldı: `verified` (yalnız serverdə işlənir), `dimMax`,
   `answered`, `secs`, `stage` — hər üç paneldə sıfır istinad.
   Ölçüldü: yad hissə 122.0 KB → 89.6 KB (27%), bütün açar 364 KB → 332 KB.
   Müəllim və admin TƏSİRLƏNMİR: onlar `teacherResults` / tam snapshot ilə
   sətirləri olduğu kimi alır. */
const PEER_FIELDS = [
  'role', 'name', 'dim', 'date', 'group',
  'total', 'correct', 'wrong',
  'pkg', 'pkgId', 'subjects',
  /* `stage`/`dimMax` peer-lərə lazımdır: yekun DİM balı (buraxılış 300 +
     blok 400 = 700) hər tələbə üçün ayrıca hesablanır. Bunlar olmadan
     panel fərqli şkalalı balları qarışıq ortalayırdı (yanlış «orta bal»). */
  'stage', 'dimMax'
];

/* Başqa tələbə üçün SABİT, amma kimliyi açmayan işarə.
   Əvvəl `user` sadəcə SİLİNİRDİ və bu, gizli funksional nasazlıq
   yaradırdı: panel qrup üzrə iştirakçını `new Set(...map(r => r.user))`
   ilə sayır — bütün başqa tələbələr `undefined` olduğuna görə hamısı
   BİR nəfər sayılırdı. İndi e-poçtun hash-i qoyulur: say düzgün işləyir,
   e-poçt isə açılmır. */
function peerTag(user) {
  /* Ekranda da görünə bilər: panel adı olmayan qeyd üçün
     `r.name || r.user` yazır. Ona görə işarə texniki jarqon deyil,
     oxuna bilən etiketdir — sayğac üçün unikal, göz üçün mənalı. */
  const h = crypto.createHash('sha256').update(low(user)).digest('hex').slice(0, 6);
  return 'Tələbə ' + h;
}

function publicResults(raw, email) {
  const all = parse(raw, []);
  if (!Array.isArray(all)) return raw;
  const me = low(email);
  return JSON.stringify(all.map((r) => {
    if (!r) return r;
    if (low(r.user) === me) return r;             /* öz nəticəsi tam */
    const c = {};
    PEER_FIELDS.forEach((k) => { if (r[k] !== undefined) c[k] = r[k]; });
    c.user = peerTag(r.user);
    return c;
  }));
}

function ownJoinReqs(raw, email, role) {
  const all = parse(raw, []);
  if (!Array.isArray(all)) return raw;
  const me = low(email);
  const field = role === 'teacher' ? 'teacher' : 'email';
  return JSON.stringify(all.filter((x) => low(x && x[field]) === me));
}

/* Sual reportları: yalnız özününkü */
function ownReports(raw, email) {
  const all = parse(raw, []);
  if (!Array.isArray(all)) return raw;
  return JSON.stringify(all.filter((r) => low(r && r.by) === low(email)));
}

/* Vahid sınaqlar: tələbə/müəllim YALNIZ yayımlananı görür (qaralama və
   arxiv admin-də qalır). Admin tam siyahını alır (yuxarıdakı admin budağı). */
function publishedVSinaq(raw) {
  const all = parse(raw, []);
  if (!Array.isArray(all)) return raw;
  return JSON.stringify(all.filter((v) => v && v.status === 'published'));
}

/* Dəstək yazışmaları: hər sətir bir istifadəçinin yazışmasıdır
   (id = e-poçt, içində ad, qrup və BÜTÜN mesaj mətni).
   Bu açar üçün dilim YOX İDİ: `default` budağı ilə tam siyahı hamıya
   gedirdi. Canlı ölçüldü — bir tələbə başqa tələbənin dəstək mesajının
   mətnini oxuya bilirdi, müəllim də hamısını görürdü.
   İndi tələbə/müəllim yalnız ÖZ yazışmasını alır; admin hamısını.
   Yazı tərəfi sınmır: mergelist.merge başqasının sətrini serverdəki
   nüsxədən qoruyur, yəni tək sətir alan panel qalanını silmir. */
function ownThreads(raw, email) {
  const all = parse(raw, []);
  if (!Array.isArray(all)) return raw;
  const me = low(email);
  return JSON.stringify(all.filter((t) => {
    if (!t) return false;
    return low(t.id) === me || low(t.email) === me || low(t.user) === me;
  }));
}

/* Müəllimə ÜNVANLANMIŞ sual reportları.
   Tələbə panelində «Müəllimə göndər» basanda ekranda yazılır:
   «Göndərildi ✓ — müəllimin bildirişlər bölməsində görünəcək».
   Server isə yalnız `ownReports` işlədirdi (qeydin SAHİBİNƏ), ona görə
   müəllim öz diliminde həmin qeydi HEÇ VAXT görmürdü — vəd yerinə
   yetmirdi (canlı ölçüldü: müəllim 0, admin 1).
   İndi müəllim öz qeydləri + özünə ünvanlananları alır. Meyar panelin
   öz süzgəci ilə eynidir: target==='teacher' və (kodu uyğun, yaxud
   kodsuzdursa göndərən onun tələbəsidir). */
function teacherReports(raw, email, code, mine) {
  const all = parse(raw, []);
  if (!Array.isArray(all)) return raw;
  const me = low(email);
  const myCode = String(code || '').trim().toUpperCase();
  return JSON.stringify(all.filter((r) => {
    if (!r) return false;
    if (low(r.by) === me) return true;                 /* öz qeydi */
    if (String(r.target || '') !== 'teacher') return false;
    const rc = String(r.tCode || '').trim().toUpperCase();
    if (rc) return !!myCode && rc === myCode;           /* kod göstərilib */
    return !!mine && mine.has(low(r.by));               /* kodsuz: öz tələbəsi */
  }));
}

/* ---------------- müəllim üçün öz tələbələri ---------------- */

/* abtr_stuTeacher: { tələbəEmail: müəllimEmail } */
/* abtr_stuTeacher dəyəri string (tək müəllim) və ya array (fənn-spesifik çoxlu
   müəllim) ola bilər — 6.4. Hər iki forma emal olunur. */
function teachersOfVal(v) {
  if (!v) return [];
  if (Array.isArray(v)) return v.map(low).filter(Boolean);
  return [low(v)];
}
function studentsOf(snapRaw, teacherEmail) {
  const map = parse(snapRaw, {});
  const t = low(teacherEmail);
  const set = new Set();
  if (map && typeof map === 'object') {
    Object.keys(map).forEach((s) => { if (teachersOfVal(map[s]).indexOf(t) >= 0) set.add(low(s)); });
  }
  return set;
}

/* Müəllim yalnız ÖZ tələbələrinin bağlantısını görür — digər müəllimlərin
   bağlantısını (array-dakı başqa e-poçtları) GÖSTƏRMİRİK (məxfilik). */
function ownStuTeacher(raw, teacherEmail) {
  const map = parse(raw, {});
  const t = low(teacherEmail);
  const out = {};
  if (map && typeof map === 'object') {
    Object.keys(map).forEach((s) => { if (teachersOfVal(map[s]).indexOf(t) >= 0) out[s] = t; });
  }
  return JSON.stringify(out);
}

/* Müəllim: özü + öz tələbələri. Başqa müəllim və onun tələbələri görünmür. */
function teacherUsers(raw, teacherEmail, mine) {
  const all = parse(raw, []);
  if (!Array.isArray(all)) return raw;
  const me = low(teacherEmail);
  return JSON.stringify(all.filter((u) => {
    const e = low(u && u.email);
    return e === me || mine.has(e);
  }));
}

/* Müəllim: yalnız öz tələbələrinin (və özünün) nəticələri */
function teacherResults(raw, teacherEmail, mine) {
  const all = parse(raw, []);
  if (!Array.isArray(all)) return raw;
  const me = low(teacherEmail);
  return JSON.stringify(all.filter((r) => {
    const e = low(r && r.user);
    return e === me || mine.has(e);
  }));
}

/* =========================================================================
   Əsas funksiya: snapshot-u istifadəçiyə görə süz
   ========================================================================= */
function scopeSnapshot(snap, user) {
  const role = user ? user.role : null;
  const email = user ? user.email : '';
  const out = {};

  /* Müəllim üçün öz tələbə siyahısı — bir dəfə hesablanır */
  const mine = role === 'teacher' ? studentsOf(snap.abtr_stuTeacher, email) : null;

  for (const key of Object.keys(snap)) {
    /* qonaq: yalnız ictimai açarlar */
    if (!user) {
      if (GUEST_KEYS.has(key)) out[key] = snap[key];
      continue;
    }

    if (role === 'admin') {
      /* Admin də öz xanasını görür: onun qbList/hwList-i müəllimlərinkindən
         ayrıdır və panel düz forma gözləyir. */
      if (key === 'abtr_teacher') {
        out[key] = teacherSlice(snap[key], role, email, snap.abtr_stuTeacher);
        /* Admin «Müəllim sual bankı»: müəllimlərin yüklədiyi SUALLARI (tQBank)
           fənn üzrə görüb silə/köçürə bilsin. Yalnız sual bankını veririk —
           paketlər/ödənişlər/ev tapşırıqları DAŞINMIR (server yükü azalır). */
        out['abtr_teacherAll'] = (() => {
          const slim = {};
          try {
            const raw = snap[key];
            const full = (typeof raw === 'string') ? JSON.parse(raw || '{}') : (raw || {});
            for (const em of Object.keys(full)) {
              const slot = full[em] || {};
              const tQBank = Array.isArray(slot.tQBank) ? slot.tQBank : [];
              const tPkgs = Array.isArray(slot.tPkgs) ? slot.tPkgs : [];
              if (tQBank.length || tPkgs.length) {
                /* İstifadə sayı: hər sual müəllimin neçə paketində (tPkgs.qIds) işlənib.
                   Paketlərin ÖZÜ daşınmır — yalnız sual başına kiçik `uses` ədədi və
                   admin müəllim-infosu üçün paket/sual SAYLARI (kiçik ədədlər). */
                const uses = {};
                tPkgs.forEach((p) => {
                  (Array.isArray(p && p.qIds) ? p.qIds : []).forEach((qid) => { const k = String(qid); uses[k] = (uses[k] || 0) + 1; });
                });
                const qb = tQBank.map((q) => (q && uses[String(q.id)] ? Object.assign({}, q, { _uses: uses[String(q.id)] }) : q));
                slim[em] = { tQBank: qb, qCount: tQBank.length, pkgCount: tPkgs.length };
              }
            }
          } catch (e) {}
          return JSON.stringify(slim);
        })();
      } else if (key === 'abtr_admin') {
        /* adminUsers artıq abtr_admin-də SAXLANMIR — tək mənbə abtr_users.
           Panel siyahını həmişəki yerdən oxuyur, məzmun isə canlıdır. */
        out[key] = withUsers(snap[key], snap.abtr_users);
      } else {
        out[key] = snap[key];
      }
      continue;
    }

    /* Moderasiya admin-onlydur, amma müəllimə ÖZ tələbələrinin blok
       statusunu (scoped) veririk ki, panel düzgün göstərsin və müəllim
       bloku serverdən təsdiqlənə bilsin. Tələbə/qonaq üçün buraxılır. */
    if (key === 'abtr_moderation') {
      if (role === 'teacher') out[key] = teacherModeration(snap[key], mine);
      continue;
    }
    if (ADMIN_ONLY.has(key)) continue;
    if (STAFF_ONLY.has(key) && role !== 'teacher') continue;

    switch (key) {
      case 'abtr_payTx':  out[key] = ownPayments(snap[key], email); break;
      case 'abtr_subs':   out[key] = ownSubs(snap[key], email); break;
      /* AI istifadəsi: hər kəs yalnız öz sayğacını görür (admin hamısını) */
      case 'abtr_aiUsage': out[key] = ownSubs(snap[key], email); break;
      /* Dəstək yazışması yalnız sahibinə (admin istisna — yuxarıdakı
         budaqda tam siyahını alır). */
      case 'abtr_supportThreads': out[key] = ownThreads(snap[key], email); break;
      case 'abtr_qReports':
        out[key] = (role === 'teacher')
          ? teacherReports(snap[key], email, user && user.account && user.account.teacherCode, mine)
          : ownReports(snap[key], email);
        break;
      /* Qoşulma sorğuları: tələbə öz sorğularını, müəllim isə YALNIZ
         özünə ünvanlananları görür. */
      case 'abtr_joinReqs': out[key] = ownJoinReqs(snap[key], email, role); break;

      /* Müəllim yalnız öz tələbələrini görür; tələbə üçün liderlik
         cədvəli lazım olduğuna görə siyahı qalır, şəxsi məlumat silinir. */
      case 'abtr_stuTeacher':
        out[key] = ownStuTeacher(snap[key], email); break;
      case 'abtr_teacher':
        out[key] = teacherSlice(snap[key], role, email, snap.abtr_stuTeacher); break;
      /* abtr_users ARTIQ admindən başqasına göndərilmir: eyni siyahı
         abtr_admin.adminUsers kimi (rola görə daraldılmış) gedir və
         panellər onu oxuyur. Əvvəl hər panel siyahını İKİ dəfə alırdı. */
      case 'abtr_users': break;
      case 'abtr_admin':
        out[key] = adminSlice(snap[key], email, mine, snap.abtr_users); break;

      case 'abtr_results':
        out[key] = mine ? teacherResults(snap[key], email, mine)
                        : publicResults(snap[key], email); break;

      /* Vahid sınaqlar: non-admin yalnız yayımlananı alır */
      case 'abtr_vahidSinaq':
        out[key] = publishedVSinaq(snap[key]); break;

      default: out[key] = snap[key];
    }
  }
  /* `abtr_admin` snapshot-da olmaya bilər (yeni quraşdırma, yaxud admin
     heç nə saxlamayıb). O halda yuxarıdakı case işə düşmür və müəllim
     tələbələrinin adını ala bilmir — sinfi boş görünür. Siyahını yenə də
     veririk, yalnız adminUsers hissəsini. */
  if (out.abtr_admin === undefined && (role === 'teacher' || role === 'admin')
      && snap.abtr_users !== undefined) {
    /* ADMİN üçün siyahı TAM olmalıdır. Əvvəl burada hər iki rol üçün
       adminSlice işlədilirdi, o isə `mine` null olanda publicUsers-ə
       düşüb hər qeydi { role } səviyyəsinə daraldırdı. Nəticədə TƏZƏ
       quraşdırmada (abtr_admin hələ yazılmayıb) adminin «İstifadəçilər»
       ekranı YALNIZ özünü göstərirdi — 2155 hesabdan 1-i. Canlı bazada
       abtr_admin mövcuddur, ona görə orada görünmürdü.
       Müəllim üçün daraltma QALIR: o, yalnız öz tələbələrini görməlidir. */
    out.abtr_admin = role === 'admin'
      ? withUsers('{}', snap.abtr_users)
      : adminSlice('{}', email, mine, snap.abtr_users);
  }
  return out;
}

/* abtr_admin 16 alt-açarlı vahid obyektdir və HƏR panelə gedirdi:
   tələbə şirkətin xərclərini, gəlirlərini, promo kodlarını və bütün
   istifadəçilərin telefon/e-poçtunu alırdı. Panellərin faktiki oxuduğu
   alt-açarlar yoxlanıldı — maliyyə/konfiqurasiya açarları heç birində
   işlənmir, ona görə admindən başqa heç kimə göndərilmir. */
const ADMIN_PRIVATE = [
  'admExpenses',   /* şirkət xərcləri */
  'admIncomes',    /* şirkət gəlirləri */
  'admPromos',     /* promo kodlar */
  'admSet',        /* admin tənzimləmələri (payout həddi və s.) */
  'admExamOff',
  'admFreeCamp',
  'admStuOv', 'admPlanOv', 'admSubOv', 'admAcc', 'admIncCats', 'admCamp'
];

/* abtr_admin obyektinə adminUsers-i abtr_users-dən əlavə edir (admin üçün
   tam, daraldılmadan). */
function withUsers(raw, usersRaw) {
  const o = parse(raw, null);
  if (!o || typeof o !== 'object' || Array.isArray(o)) return raw;
  const u = parse(usersRaw, null);
  const out = Object.assign({}, o);
  out.adminUsers = Array.isArray(u) ? u : (out.adminUsers || []);
  return JSON.stringify(out);
}

function adminSlice(raw, email, mine, usersRaw) {
  const o = parse(raw, null);
  if (!o || typeof o !== 'object' || Array.isArray(o)) return raw;
  const out = Object.assign({}, o);
  ADMIN_PRIVATE.forEach((k) => { delete out[k]; });
  /* adminUsers TƏK mənbədən — abtr_users. Əvvəl eyni siyahı həm burada,
     həm ayrıca açarda gedirdi: 5000 istifadəçidə payload iki dəfə böyük
     olurdu və iki nüsxə bir-birindən fərqlənə bilirdi. */
  const src = usersRaw !== undefined && usersRaw !== null ? usersRaw : JSON.stringify(out.adminUsers || []);
  const scoped = mine ? teacherUsers(src, email, mine) : publicUsers(src, email);
  try { out.adminUsers = JSON.parse(scoped); } catch (e) { out.adminUsers = []; }
  return JSON.stringify(out);
}

/* abtr_teacher artıq müəllim e-poçtu ilə açarlanmış xəritədir.
   Panellər isə DÜZ qeyd gözləyir, ona görə hər oxucuya öz dilimini
   düz formada veririk — client kodu dəyişmir. */
function isTeacherMap(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return false;
  const ks = Object.keys(o);
  if (!ks.length) return true;                 /* boş xəritə */
  return ks.every((k) => k.indexOf('@') > 0);  /* bütün açarlar e-poçtdur */
}

/* Tələbəyə görünən paket süzgəci: published + (assignAll | assignedTo-da onun
   e-poçtu | köhnə təyinatsız yayım). Digər slot sahələri saxlanır. */
function _visSlot(slot, email) {
  if (!slot || !Array.isArray(slot.tPkgs)) return slot;
  const me = low(email);
  /* Modul 10 — ARXİV paket yeni cəhd üçün əlçatan deyil (status/published). */
  const vis = (p) => !!(p && p.published === true && p.status !== 'archived' &&
    (p.assignAll === true || !Array.isArray(p.assignedTo) ||
     p.assignedTo.map((x) => low(x)).indexOf(me) >= 0));
  return Object.assign({}, slot, { tPkgs: slot.tPkgs.filter(vis) });
}

function teacherSlice(raw, role, email, stuTeacherRaw) {
  let map;
  try { map = JSON.parse(raw); } catch (e) { return raw; }
  if (!isTeacherMap(map)) return raw;          /* köhnə düz forma — olduğu kimi */

  /* Müəllim/admin: öz xanası (süzgəcsiz). */
  if (role !== 'student') {
    const want = low(email);
    return JSON.stringify((want && map[want]) ? map[want] : {});
  }

  /* TƏLƏBƏ: fənn-spesifik çoxlu müəllimə bağlı ola bilər (6.4). */
  let st = {};
  try { st = JSON.parse(stuTeacherRaw || '{}') || {}; } catch (e) { st = {}; }
  const teachers = teachersOfVal(st[low(email)]);

  /* Uyğunluq: bağlantı yoxdursa və sistemdə YALNIZ BİR müəllim varsa, onun
     qeydini veririk (tək müəllim dövrünün davranışı). */
  if (!teachers.length) {
    const ks = Object.keys(map);
    if (ks.length === 1) return JSON.stringify(_visSlot(map[ks[0]], email) || {});
    return JSON.stringify({});
  }

  /* Tək müəllim — əvvəlki kimi tam slot (süzülmüş paketlərlə). */
  if (teachers.length === 1) {
    return JSON.stringify(_visSlot(map[teachers[0]] || null, email) || {});
  }

  /* ÇOXLU MÜƏLLİM (fənn-spesifik): hər müəllimin paketlərini və ev
     tapşırıqlarını BİRLƏŞDİR (union). Hər slot ayrıca görünürlük süzgəcindən
     keçir. Tələbə bütün müəllimlərinin materialını görür, amma heç bir müəllim
     digərinin datasına yaza/giriş etmir. */
  const pkgs = []; const hw = [];
  teachers.forEach((t) => {
    const s = _visSlot(map[t] || null, email); if (!s) return;
    if (Array.isArray(s.tPkgs)) Array.prototype.push.apply(pkgs, s.tPkgs);
    if (Array.isArray(s.hwList)) Array.prototype.push.apply(hw, s.hwList);
  });
  return JSON.stringify({ tPkgs: pkgs, hwList: hw });
}

/* Müəllim: YALNIZ öz tələbələrinin blok/silmə statusu (meta ilə).
   Digər müəllimlər və onların tələbələri, həmçinin müəllim blokları
   (tchBlocked/tchDeleted) görünmür — panel yalnız `mine` üçün statusOf
   hesablayır. Beləcə abtr_moderation admindən başqasına açılmadan
   müəllim öz tələbəsinin blok halını görə bilir. */
function teacherModeration(raw, mine) {
  const o = parse(raw, {});
  if (!o || typeof o !== 'object') return JSON.stringify({});
  const keep = (arr) => (Array.isArray(arr) ? arr.filter((e) => mine.has(low(e))) : []);
  const out = { stuBlocked: keep(o.stuBlocked), stuDeleted: keep(o.stuDeleted) };
  if (o.meta && typeof o.meta === 'object') {
    const m = {};
    Object.keys(o.meta).forEach((e) => { if (mine.has(low(e))) m[e] = o.meta[e]; });
    out.meta = m;
  }
  return JSON.stringify(out);
}

module.exports = {
  scopeSnapshot, GUEST_KEYS, ADMIN_ONLY, STAFF_ONLY, isTeacherMap, teacherSlice,
  ownPayments, ownSubs, publicUsers, publicResults, ownReports,
  studentsOf, ownStuTeacher, teacherUsers, teacherResults, teacherReports, ownThreads,
  teacherModeration, publishedVSinaq
};
