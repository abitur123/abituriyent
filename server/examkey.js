'use strict';
/* =========================================================================
   İmtahan cavab açarı (9-cu bənd)
   -------------------------------------------------------------------------
   Problem: sual bankı `abtr_admin.adminQList` içində `correct`/`ans` ilə
   birlikdə brauzerə gedirdi → tələbə imtahan zamanı DevTools-dan
   düzgün cavabları oxuya bilərdi.

   Həll:
     • /api/state tələbəyə bankı CAVABSIZ göndərir
     • imtahan başlayanda sessiya açılır (/api/exam/begin)
     • cavab açarı YALNIZ təhvildən sonra verilir (/api/exam/key)
       — açar veriləndə sessiya "submitted" işarələnir, geri qayıtmaq yoxdur

   Sual eyniləşdirməsi: məzmun barmaq izi (subj|type|qAz) — sxem dəyişmir.
   ========================================================================= */

const crypto = require('crypto');
const store = require('./store');

const SESS_KEY = 'exam_sessions';
const MAX_AGE_MS = 12 * 60 * 60 * 1000;   /* 12 saat sonra sessiya ölür */

/* İstifadəçi başına saxlanılan sessiya sayı.
   Bu açar `/api/state` ilə yazılmır — daxili yoldan gedir, yəni oradakı
   256 KB-lıq açar həddi ONA AİD DEYİL. Ölçüldü: bir tələbə 61 sessiya
   açıb öz `exam_sessions` açarını 681 KB-a çatdırdı və artmağa davam
   edirdi (hər sessiya 500 sual barmaq izi saxlaya bilir).
   Sessiya onsuz da 12 saatdan sonra ölür; eyni anda 20 açıq imtahan isə
   real ssenari deyil. Hədd aşılanda ƏN KÖHNƏLƏRİ atılır. */
const MAX_SESSIONS = 12;

/* Sualın kimlik sətri — client eyni qaydada qurur (hash lazım deyil) */
function identity(q) {
  return [q.subj || '', q.type || 'closed', String(q.qAz || q.q || '').trim()].join('|');
}
/* Saxlama üçün qısa hash (sessiyada tam mətn saxlamamaq üçün) */
function fingerprint(qOrId) {
  const s = typeof qOrId === 'string' ? qOrId : identity(qOrId);
  return crypto.createHash('sha256').update(s).digest('hex').slice(0, 20);
}

/* abtr_teacher: xəritədirsə xanaları, düz formadırsa özünü qaytarır */
function teacherSlots(o) {
  if (!o || typeof o !== 'object') return [];
  const ks = Object.keys(o);
  if (ks.length && ks.every((k) => k.indexOf('@') > 0)) {
    return ks.map((k) => o[k]).filter((v) => v && typeof v === 'object');
  }
  return [o];
}

/* Bankdakı bütün sualları barmaq izinə görə indeksləşdir */
function bankIndex() {
  const admin = store.readJSON('abtr_admin', {}, null, false) || {};
  const teacher = store.readJSON('abtr_teacher', {}, null, false) || {};
  /* Bank artıq ayrıca açardadır; köhnə yazılar üçün abtr_admin da oxunur. */
  const qbank = store.readJSON('abtr_qbank', [], null, false);
  /* abtr_teacher müəllim başına xəritədir — bütün xanaları gəzirik
     (köhnə düz forma da dəstəklənir). */
  const tSlots = teacherSlots(teacher);
  let all = [].concat(Array.isArray(qbank) ? qbank : []).concat(admin.adminQList || []);
  tSlots.forEach((t) => { all = all.concat(t.tQBank || []).concat(t.qbList || []); });
  const idx = {};
  all.forEach((q) => { if (q) idx[fingerprint(q)] = q; });
  return idx;
}

/* Sualdan cavabları çıxar (tələbəyə gedən variant) */
function stripQuestion(q) {
  if (!q || typeof q !== 'object') return q;
  const c = Object.assign({}, q);
  delete c.correct;
  delete c.ans;
  delete c.explain;
  delete c.explanation;
  /* Açar haqqında metadata da getməməlidir: keyNote rəsmi açar düzəlişinin
     səbəbini yazır və DÜZGÜN CAVABI açıq deyir («Düzgün: C — etanol, HF»).
     keySource/noKey tələbəyə lazım deyil — açarsızlıq təhvildə açarla gəlir. */
  delete c.keyNote;
  delete c.keySource;
  delete c.noKey;
  return c;
}

/* /api/state üçün: tələbəyə gedən state-dən cavabları təmizlə */
function sanitizeStateForStudent(state) {
  const out = Object.assign({}, state);

  /* abtr_qbank massivdir (obyekt deyil) — ayrıca təmizlənir. */
  if (out.abtr_qbank) {
    try {
      const arr = JSON.parse(out.abtr_qbank);
      if (Array.isArray(arr)) out.abtr_qbank = JSON.stringify(arr.map(stripQuestion));
    } catch (e) {}
  }
  ['abtr_admin', 'abtr_teacher'].forEach((k) => {
    if (!out[k]) return;
    let o;
    try { o = JSON.parse(out[k]); } catch (e) { return; }
    if (!o || typeof o !== 'object') return;
    let touched = false;
    const strip1 = (rec) => {
      if (!rec || typeof rec !== 'object') return false;
      let t = false;
      if (Array.isArray(rec.adminQList)) { rec.adminQList = rec.adminQList.map(stripQuestion); t = true; }
      if (Array.isArray(rec.tQBank)) { rec.tQBank = rec.tQBank.map(stripQuestion); t = true; }
      if (Array.isArray(rec.qbList)) { rec.qbList = rec.qbList.map(stripQuestion); t = true; }
      return t;
    };
    if (strip1(o)) touched = true;
    teacherSlots(o).forEach((rec) => { if (rec !== o && strip1(rec)) touched = true; });
    if (touched) out[k] = JSON.stringify(o);
  });
  return out;
}

/* ---------------- sessiyalar ---------------- */
/* PER-USER saxlama. Əvvəl bütün tələbələrin sessiyaları TƏK qlobal
   sətirdə idi və «oxu → dəyiş → geri yaz» naxışı səbəbindən eyni anda
   imtahana başlayan iki tələbədən birinin sessiyası itirdi — təhvildə
   cavab açarı verilmirdi və BAL HESABLANMIRDI. İndi hər tələbənin öz
   sətri var; paralel başlanğıclar bir-birinə toxunmur. */
function ownSessions(uid) {
  return store.readJSON(SESS_KEY, {}, uid, true) || {};
}
function saveOwn(uid, s) { store.writeJSON(SESS_KEY, s, uid, true); }

/* Köhnə QLOBAL açar — yalnız OXUNUR (keçid dövründə davam edən
   imtahanlar itməsin). Yeni yazı ora getmir. */
function legacySessions() { return store.readJSON(SESS_KEY, {}, null, false) || {}; }

/* Sessiyanı tap: əvvəl öz sətrində, tapılmasa köhnə qlobalda. */
function findSession(uid, id) {
  const own = ownSessions(uid);
  if (own[id]) return { rec: own[id], where: own, own: true };
  const old = legacySessions();
  if (old[id]) return { rec: old[id], where: old, own: false };
  return null;
}

/* Köhnə imza saxlanılır — server.js snapshot təmizləməsində işlədir */
function sessions() { return legacySessions(); }

function prune(all) {
  const now = Date.now();
  let ch = false;
  Object.keys(all).forEach((id) => {
    if (now - (all[id].startedAt || 0) > MAX_AGE_MS) { delete all[id]; ch = true; }
  });
  return ch;
}

/* İmtahan başlayır — client sualların KİMLİK SƏTİRLƏRİNİ göndərir.
   Sessiyada yalnız hash saxlanılır (yer qənaəti + gizlilik). */
/* Hədd aşılıbsa ən köhnə sessiyaları atır. */
function capSessions(all) {
  const ids = Object.keys(all);
  if (ids.length < MAX_SESSIONS) return;
  ids.sort((a, b) => (all[a].startedAt || 0) - (all[b].startedAt || 0));
  /* yeni sessiya üçün yer açırıq: MAX_SESSIONS - 1 ədəd qalsın */
  const drop = ids.length - (MAX_SESSIONS - 1);
  for (let i = 0; i < drop; i++) delete all[ids[i]];
}

function begin(uid, ids, meta) {
  const all = ownSessions(uid);          /* YALNIZ bu tələbənin sessiyaları */
  prune(all);
  capSessions(all);
  const list = Array.isArray(ids) ? ids.slice(0, 500).map(String) : [];
  const id = 'es_' + crypto.randomBytes(12).toString('hex');
  const fps = list.map((x) => fingerprint(x));
  /* AKTİV-İMTAHAN QORUMASI (Stage 4b): açarları imtahan BAŞLAYANDA dondururuq.
     Admin/müəllim imtahan gedərkən sualın açarını dəyişsə belə, bu tələbənin
     balı snapshot-dakı açarla hesablanır — qiymət imtahan ortasında dəyişmir.
     Köhnə sessiyalarda snap olmur → releaseKey canlı banka düşür (geri-uyumlu). */
  const snapIdx = bankIndex();
  const snap = {};
  fps.forEach((fp) => { const q = snapIdx[fp];
    if (q) snap[fp] = { id: (q.id != null ? q.id : null), correct: correctOf(q), ans: (q.ans || ''), ver: (q.ver || 1) }; });
  all[id] = {
    uid,
    fps: fps,
    snap: snap,
    startedAt: Date.now(),
    status: 'open',
    meta: meta || null
  };
  saveOwn(uid, all);
  return { ok: true, sessionId: id, count: list.length };
}

/* Cavab açarını ver — YALNIZ təhvil anında, sessiya sahibinə.
   Cavab client-in göndərdiyi KİMLİK SƏTİRLƏRİ ilə indekslənir ki,
   brauzerdə hash hesablamağa ehtiyac qalmasın. */
/* Sualın DÜZGÜN variant indeksi.
   Bank iki formada saxlayır: `correct: <rəqəm>` (admin bankı) və ya
   `opts[i].correct: true` (müəllim bankı, qbList). Əvvəl açar yalnız
   `correct`-ə baxırdı və yoxdursa 0 qaytarırdı — yəni ikinci formada
   düzgün cavab həmişə A sayılırdı. */
function correctOf(q) {
  if (!q) return null;
  if (q.correct !== undefined && q.correct !== null && q.correct !== '' && !isNaN(Number(q.correct))) {
    return Number(q.correct);
  }
  const i = Array.isArray(q.opts) ? q.opts.findIndex((o) => o && o.correct) : -1;
  return i >= 0 ? i : null;
}

/* =========================================================================
   SERVER TƏRƏFİNDƏ QİYMƏTLƏNDİRMƏ
   -------------------------------------------------------------------------
   Əvvəl bal client-in saydığı sayğaclardan hesablanırdı və düzgün cavab
   açarı client-ə TƏHVİLDƏN ƏVVƏL verilirdi. İndi cavablar açar sorğusu
   ilə birlikdə gəlir, server onları ÖZ bankı ilə yoxlayır, nəticəni
   sessiyada saxlayır və YALNIZ BUNDAN SONRA açarı verir.

   Qiymətləndirmə YALNIZ İLK açar sorğusunda qəbul olunur: açar bir dəfə
   verildikdən sonra (status 'submitted') gələn cavablar nəzərə alınmır —
   yoxsa client əvvəl açarı cavabsız alıb, sonra mükəmməl cavablarla
   təkrar sorğu göndərə bilərdi.

   Sualların hər biri bankda tapılmalıdır; biri belə tapılmazsa nəticə
   qiymətləndirilmiş sayılmır — yarımçıq açarla yanlış bal yazmaqdansa
   təhvil verified:false qalır.
   ========================================================================= */
/* Qiymətləndirilə bilməyən sual: qapalıda hərf açarı, açıq/kodluda `ans` yoxdur. */
function isKeyless(q, type) {
  if ((type || 'closed') === 'closed') return correctOf(q) === null;
  return q.ans === undefined || q.ans === null || String(q.ans).trim() === '';
}

function gradeAnswers(ids, answers, allowed, idx) {
  const scoring = require('./scoring');
  const tc = {}; const subjects = {};
  let total = 0, answered = 0, correct = 0, missing = 0, noKey = 0;
  /* Per-sual detal — regrade üçün ORİJİNAL cavablar davamlı saxlanılır.
     Yalnız ƏLAVƏdir: sayğaclara/qiymətləndirməyə heç bir təsiri yoxdur. */
  const detail = [];
  /* TƏKRAR id qorunması: `ids` client-dən gəlir; eyni sualı 22 dəfə
     göndərib 22 «düz» yığmaq mümkün idi (fp `allowed`-dədir). Hər sual
     BİR dəfə sayılır. */
  const seen = new Set();
  ids.forEach((raw, i) => {
    const id = String(raw);
    const fp = fingerprint(id);
    if (!allowed.has(fp)) return;
    if (seen.has(fp)) return;
    seen.add(fp);
    total++;
    const parts = id.split('|');
    const subj = parts[0] || 'other';
    const type = parts[1] || 'closed';
    const q = idx[fp];
    if (!q) { missing++; return; }
    if (!tc[subj]) tc[subj] = { c: 0, k: 0, w: 0, y: 0 };
    if (!subjects[subj]) subjects[subj] = { c: 0, w: 0, t: 0 };
    subjects[subj].t++;
    /* AÇARSIZ SUAL — nə düz, nə səhv. Əvvəl verilən cavab SƏHV sayılırdı
       (wrong və qapalıda y sayğacı): tələbə açarı olmayan suala görə bal
       itirirdi, blokda hər 4 səhv 1 düzü silir. İndi sual cavablanmış da
       sayılmır; fənn kartında «boş» kimi görünür. */
    const aK = Array.isArray(answers) ? answers[i] : undefined;
    if (isKeyless(q, type)) { noKey++;
      detail.push({ qid: (q && q.id != null ? String(q.id) : id), subj: subj, type: type, a: aK, cor: null, ok: false, keyless: true, ver: (q && q.ver) || 1 });
      return; }
    const a = aK;
    const isAns = !(a === undefined || a === null || a === '');
    const cor = correctOf(q);
    const ok = isAns && scoring.gradeOne({ type: type, correct: cor, ans: q.ans }, a);
    if (isAns) answered++;
    if (ok) {
      correct++; subjects[subj].c++;
      if (type === 'coded') tc[subj].k++; else if (type === 'written') tc[subj].w++; else tc[subj].c++;
    } else if (isAns) {
      subjects[subj].w++;
      if (type === 'closed') tc[subj].y++;
    }
    detail.push({ qid: (q && q.id != null ? String(q.id) : id), subj: subj, type: type, a: a, cor: cor, ans: (q && q.ans) || '', ok: !!ok, ver: (q && q.ver) || 1 });
  });
  if (missing > 0 || total === 0) return null;
  return { tc: tc, subjects: subjects, total: total, answered: answered,
    correct: correct, wrong: answered - correct, noKey: noKey, detail: detail, at: Date.now() };
}

function releaseKey(uid, sessionId, ids, answers) {
  /* Əvvəl QLOBAL xəritədən oxunurdu; indi əvvəl öz sətri, sonra köhnə
     qlobal (keçid dövrü üçün) yoxlanılır. */
  const found = findSession(uid, sessionId);
  if (!found) return { ok: false, err: 'no_session' };
  const s = found.rec;
  if (s.uid !== uid) return { ok: false, err: 'forbidden' };

  /* İlk açar sorğusu? Yalnız onda cavablar qiymətləndirilir (bax yuxarı). */
  const firstRelease = s.status !== 'submitted';
  s.status = 'submitted';
  s.submittedAt = Date.now();
  const allowed = new Set(s.fps);
  /* Dondurulmuş snapshot varsa ONDAN qiymətləndir (aktiv-imtahan qoruması);
     köhnə sessiyada snap yoxdursa canlı banka düş (geri-uyumlu). */
  const idx = (s.snap && typeof s.snap === 'object' && Object.keys(s.snap).length) ? s.snap : bankIndex();
  const idList = Array.isArray(ids) ? ids.slice(0, 500) : [];
  if (firstRelease && Array.isArray(answers)) {
    s.graded = gradeAnswers(idList, answers, allowed, idx);
  } else if (firstRelease) {
    s.graded = null;               /* cavab göndərilmədi — server hesablaya bilmir */
  }
  /* Yazı HƏMİŞƏ per-user açara gedir — köhnə qlobal sətir böyümür. */
  if (found.own) { saveOwn(uid, found.where); }
  else {
    const own = ownSessions(uid);
    own[sessionId] = s;
    saveOwn(uid, own);
  }

  const key = {};
  idList.forEach((raw) => {
    const id = String(raw);
    const fp = fingerprint(id);
    if (!allowed.has(fp)) return;          /* yalnız bu sessiyanın sualları */
    const q = idx[fp];
    if (!q) return;
    const cr = correctOf(q);
    /* AÇARI OLMAYAN SUAL: əvvəl `0` göndərilirdi — yəni server A variantını
       «düzgün cavab» kimi elan edirdi. Nəticə: cavab jurnalında A yaşıl
       nişan alırdı və A seçən tələbə DÜZGÜN sayılırdı. İdxal olunan bankda
       450 sual açarsız olduğuna görə bu, saxta bala çevrilirdi.
       İndi açarsızlıq açıq şəkildə bildirilir; panel onu qiymətləndirmir. */
    /* Açarsızlıq sualın TİPİNƏ görə: açıq sualda `correct` onsuz da yoxdur,
       açarı `ans`-dır. Əvvəl hər açıq sual noKey kimi gedirdi. */
    const kt = String(id).split('|')[1] || 'closed';
    key[id] = isKeyless(q, kt)
      ? { correct: null, noKey: true, ans: q.ans || '' }
      : { correct: cr, ans: q.ans || '' };
  });
  return { ok: true, key, count: Object.keys(key).length, graded: !!s.graded };
}

/* =========================================================================
   TƏHVİLİN SESSİYAYA BAĞLANMASI
   -------------------------------------------------------------------------
   /api/exam/submit nəticəni CLIENT-İN saydığı `tc` sayğaclarından
   hesablayır — real cavablardan yox. Yəni imtahan ÜMUMİYYƏTLƏ
   verilmədən mükəmməl nəticə göndərmək mümkündür (bal tavanla
   məhdudlaşır, amma tavan da kifayət qədər yüksəkdir).

   Tam həll panelin cavabları serverə göndərməsini tələb edir. Bu isə
   dondurulmuş imtahan axınına toxunur. Ona görə aralıq addım:
   təhvil REAL imtahan sessiyasına bağlanır —
     • sessiya bu istifadəçiyə aid olmalıdır,
     • vaxtı keçməmiş olmalıdır,
     • BİR dəfə işlədilə bilər (eyni sessiya ilə çoxlu nəticə yox),
     • sual sayı qeyddəki `total`-dan az ola bilməz.
   ========================================================================= */
function verifySubmission(uid, sessionId, total) {
  if (!uid) return { ok: false, err: 'no_user' };
  const found = findSession(uid, String(sessionId));
  if (!found) return { ok: false, err: 'no_session' };
  const s = found.rec;
  if (s.uid !== uid) return { ok: false, err: 'forbidden' };
  if (Date.now() - (s.startedAt || 0) > MAX_AGE_MS) {
    return { ok: false, err: 'expired' };
  }
  if (s.resultAt) return { ok: false, err: 'already_used' };
  const n = Array.isArray(s.fps) ? s.fps.length : 0;
  if (Number(total) > n) return { ok: false, err: 'too_many_questions', sual: n };

  s.resultAt = Date.now();
  if (found.own) saveOwn(uid, found.where);
  else { const own = ownSessions(uid); own[String(sessionId)] = s; saveOwn(uid, own); }
  return { ok: true, sual: n, startedAt: s.startedAt || 0, graded: s.graded || null };
}

module.exports = {
  fingerprint, identity, bankIndex, stripQuestion, sanitizeStateForStudent,
  begin, releaseKey, verifySubmission, sessions, SESS_KEY, MAX_SESSIONS, correctOf, gradeAnswers
};
