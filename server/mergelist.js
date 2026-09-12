'use strict';
/* =========================================================================
   Ortaq siyahıların təhlükəsiz yazısı
   -------------------------------------------------------------------------
   abtr_regs, abtr_joinReqs, abtr_qReports, abtr_supportThreads — hamısı
   QLOBAL massivdir və hər rol onlara yaza bilir. Əvvəl yazı açarı BÜTÖVLÜKDƏ
   əvəz edirdi: bir müəllim (və ya tələbə) boş massiv göndərib hamının
   dəstək yazışmalarını, şikayətlərini və qeydiyyat siyahısını silə bilirdi.

   Buradakı qayda:
     • yeni yazı əlavə etmək — sərbəst (qeydiyyat qonaq ikən baş verir),
     • BAŞQASININ yazısını dəyişmək / silmək — olmaz,
     • öz yazısını dəyişmək və silmək — olar,
     • admin — tam səlahiyyət (moderasiya, həll etmə, təmizləmə).
   ========================================================================= */

const MAX_ITEMS = 500;

const low = (v) => String(v == null ? '' : v).trim().toLowerCase();

/* Yazının sahibi: e-poçt daşıyan ilk sahə. `id` yalnız e-poçtdursa sayılır
   (dəstək yazışmalarında id = istifadəçinin e-poçtudur). */
function ownerOf(item) {
  if (!item || typeof item !== 'object') return '';
  const fields = ['user', 'email', 'by', 'owner', 'from', 'student'];
  for (const f of fields) {
    const v = low(item[f]);
    if (v) return v;
  }
  const id = low(item.id);
  return id.indexOf('@') > 0 ? id : '';
}

/* Eyniləşdirmə açarı: id, yoxdursa sahibin e-poçtu, o da yoxdursa məzmun. */
function idOf(item) {
  if (!item || typeof item !== 'object') return JSON.stringify(item);
  if (item.id != null && String(item.id) !== '') return 'i:' + String(item.id);
  const o = ownerOf(item);
  if (o) return 'e:' + o;
  try { return 'j:' + JSON.stringify(item); } catch (e) { return 'j:?'; }
}

/* cur/inc: massiv. me: { email, role } və ya null (qonaq).
   Qaytarır: birləşdirilmiş massiv. */
function merge(cur, inc, me) {
  const curArr = Array.isArray(cur) ? cur : [];
  const incArr = Array.isArray(inc) ? inc : [];
  if (me && me.role === 'admin') return incArr.slice(0, MAX_ITEMS);

  const meEmail = me ? low(me.email) : '';
  const mine = (x) => !!meEmail && ownerOf(x) === meEmail;

  const incById = new Map();
  incArr.forEach((x) => { if (!incById.has(idOf(x))) incById.set(idOf(x), x); });

  const out = [];
  const seen = new Set();
  curArr.forEach((x) => {
    const k = idOf(x);
    seen.add(k);
    const nv = incById.get(k);
    if (nv === undefined) {
      /* göndərişdə yoxdur = silinmək istənir — yalnız öz yazısı silinə bilər */
      if (!mine(x)) out.push(x);
      return;
    }
    /* dəyişiklik yalnız öz yazısına */
    out.push(mine(x) ? nv : x);
  });

  /* yeni yazılar: sərbəst (qeydiyyat qonaq ikən gedir) */
  incArr.forEach((x) => { const k = idOf(x); if (!seen.has(k)) { seen.add(k); out.push(x); } });

  /* HƏDD: yeni yazılar SONA əlavə olunur, ona görə  məhz
     YENİLƏRİ kəsirdi. Siyahı 500-ə çatandan sonra hər yeni qeydiyyat,
     şikayət və dəstək müraciəti { ok: true } cavabı ilə SƏSSİZCƏ itirdi —
     landing-dən gələn müraciətlər heç yerdə görünmürdü. İndi ən KÖHNƏ
     yazılar kəsilir (server.js-dəki unshift+slice naxışı ilə eyni). */
  return out.slice(-MAX_ITEMS);
}

module.exports = { merge, ownerOf, idOf, MAX_ITEMS };
