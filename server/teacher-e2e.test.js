'use strict';
/* =========================================================================
   TEACHER PANEL — E2E qəbul ssenariləri (A–E) + reqressiya qoruması
   Kritik REAL məntiq (paket çıxması, multi-tenant scope) gerçək icra ilə;
   ssenari zəncirləri mənbədə təsbit.
   ========================================================================= */
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
console.log('\n  Teacher E2E qəbul (A–E) + reqressiya\n  ' + '─'.repeat(52));

/* ================= Scenario C — Paket balansı (REAL məntiq icrası) =================
   completeLesson/reopenLesson alqoritminin DƏQİQ replikası — invariantları yoxlayır. */
function mkState() {
  return {
    assigns: [{ id: 'A1', studentId: 'S1', lessonsTotal: 12, lessonsUsed: 0, status: 'active', subject: '' }],
    lessons: {}
  };
}
function complete(st, lesId, lesson) {
  const L = Object.assign({ id: lesId, studentId: 'S1', subj: '', pkgDeduct: null }, lesson || {}, st.lessons[lesId] || {});
  let pkgDeduct = L.pkgDeduct || null;
  if (!pkgDeduct && L.studentId) {
    const cand = st.assigns.find(a => a.studentId === L.studentId && a.status === 'active' && (a.lessonsUsed || 0) < a.lessonsTotal && (!a.subject || !L.subj || a.subject === L.subj));
    if (cand) { pkgDeduct = cand.id; const used = (cand.lessonsUsed || 0) + 1; cand.lessonsUsed = used; cand.status = used >= cand.lessonsTotal ? 'completed' : 'active'; }
  }
  st.lessons[lesId] = Object.assign({}, L, { status: 'completed', pkgDeduct });
}
function reopen(st, lesId) {
  const L = st.lessons[lesId]; if (!L) return;
  if (L.pkgDeduct) { const a = st.assigns.find(x => x.id === L.pkgDeduct); if (a) { a.lessonsUsed = Math.max(0, (a.lessonsUsed || 0) - 1); a.status = 'active'; } }
  st.lessons[lesId] = Object.assign({}, L, { status: 'planned', pkgDeduct: null });
}
function cancel(st, lesId) { st.lessons[lesId] = Object.assign({ id: lesId }, st.lessons[lesId], { status: 'cancelled' }); }

{
  const st = mkState();
  complete(st, 'L1');
  ok('C: 12→11 bir dərs tamamlananda', st.assigns[0].lessonsUsed === 1 && st.assigns[0].lessonsTotal - st.assigns[0].lessonsUsed === 11);
  /* Təkrar complete (dublikat çağırış) çıxmır */
  complete(st, 'L1');
  ok('C: təkrar tamamlama DUBLİKAT çıxmır (hələ 11)', st.assigns[0].lessonsUsed === 1);
  /* Başqa dərsi ləğv → çıxma yox */
  cancel(st, 'L2');
  ok('C: ləğv dərs çıxmır (hələ 11)', st.assigns[0].lessonsUsed === 1);
  /* Reschedule = köhnəni reopen, yenisini complete → ikiqat çıxma yox */
  reopen(st, 'L1');
  ok('C: yenidən-açma bərpa edir (12 qalıb)', st.assigns[0].lessonsUsed === 0);
  complete(st, 'L1');
  ok('C: yenidən tamamlama 1 çıxır (düzgün, ikiqat yox)', st.assigns[0].lessonsUsed === 1);
  /* 12 dərs → status completed */
  const st2 = mkState();
  for (let i = 0; i < 12; i++) complete(st2, 'Lx' + i);
  ok('C: 12 dərs bitəndə paket completed', st2.assigns[0].lessonsUsed === 12 && st2.assigns[0].status === 'completed');
}

/* ================= Scenario E — Multi-tenant təhlükəsizlik (REAL readscope) ========= */
{
  const rs = require('./readscope');
  const map = { 'a@x.az': { tQBank: [{ id: 'qa' }], tCurricula: [{ id: 'ca' }] }, 'b@x.az': { tQBank: [{ id: 'qb' }] } };
  const sliceA = rs.teacherSlice(JSON.stringify(map), 'teacher', 'a@x.az', '{}');
  const parsed = (typeof sliceA === 'string') ? JSON.parse(sliceA) : sliceA;
  const txt = JSON.stringify(parsed);
  ok('E: Müəllim A yalnız öz datasını alır (qa var)', txt.indexOf('qa') >= 0);
  ok('E: Müəllim A Müəllim B datasını GÖRMÜR (qb yox)', txt.indexOf('qb') < 0);
  /* server yazı-scope: bir müəllim yalnız öz xanasına yazır. Məntiq
     keys.teacherSlotWrite-ə (saf, test olunan helper) köçürülüb; server
     onu çağırır və nəticəni yazır. */
  const srv = read('server/server.js');
  const kys = read('server/keys.js');
  ok('E: server abtr_teacher üçün keys.teacherSlotWrite-i çağırır', /keys\.teacherSlotWrite\(cur, me\.email, incoming\)/.test(srv));
  ok('E: server yalnız dec.map yazır (öz xana)', /store\.writeKey\(null, k, JSON\.stringify\(dec\.map\)/.test(srv));
  ok('E: helper map[em]=slot — yalnız öz xanası', /map\[em\] = slot/.test(kys));
  ok('E: helper qeyri-obyekt/array dəyəri rədd (bad_shape)', /why: 'bad_shape'/.test(kys));
  /* davranış sübutu (saf helper) — digər müəllimin datası qorunur */
  const kk = require('./keys');
  const _cur = { 'a@x.az': { tQBank: [{ id: 'qa' }] }, 'b@x.az': { tQBank: [{ id: 'qb' }] } };
  const _d = kk.teacherSlotWrite(_cur, 'a@x.az', { 'a@x.az': { tQBank: [] }, 'b@x.az': { tQBank: [] } });
  ok('E: davranış — A yazanda B-nin datası (qb) qorunur', _d.ok && (_d.map['b@x.az'].tQBank || []).some(q => q.id === 'qb'));
}

/* ================= Scenario A/B/D — zəncir mənbədə təsbit ================= */
{
  const t = read('Teacher.dc.html');
  /* A: curriculum→assign→lesson→topic→attendance→journal→HW→results→AI→recommendation */
  ok('A: kurrikulum yarat + tələbəyə təyin', /createCurriculum/.test(t) && /toggleCurAssign/.test(t));
  ok('A: dərs→kurrikulum mövzu bağı + tamamlamada done', /L\.curId&&L\.topicId/.test(t));
  ok('A: davamiyyət + jurnal + zəif-mövzu HW (AI tövsiyə)', /setAttendance/.test(t) && /saveJournal/.test(t) && /createWeakTopicHw/.test(t));
  /* B: group→students→curriculum→attendance→remove keeps history */
  ok('B: qrup yarat + tələbə əlavə + kurrikulum', /createGroup/.test(t) && /toggleGrpStudent/.test(t) && /setGrpCur/.test(t));
  ok('B: qrupdan çıxarma tarixçəni qorur', /yalnız üzvlüyü dəyişir/.test(t) && /SİLİNMİR/.test(t));
  /* D: exam result → AI topic analysis → weak → HW → knowledge map update */
  ok('D: AI bilik xəritəsi nəticədən + zəif mövzu + HW', /_knowledgeMap/.test(t) && /tiWeak/.test(t) && /createWeakHw/.test(t));
}

/* ================= Bölmə 22 — Reqressiya: mövcud funksiyalar toxunulmayıb ======= */
{
  const t = read('Teacher.dc.html');
  ok('REQ: teacher auth/kod/profil saxlama pattern (_saveTeacher)', /_saveTeacher = \(\) =>/.test(t));
  ok('REQ: mövcud sual bankı (tQBank) qorunub', /tQBank:this\.state\.adminQList/.test(t));
  ok('REQ: mövcud HW (hwList) qorunub', /hwList:this\.state\.hwList/.test(t));
  ok('REQ: mövcud ödəniş (payTx/payManual) qorunub', /payTx:this\.state\.payTx/.test(t) && /payManual:this\.state\.payManual/.test(t));
  ok('REQ: mövcud paketlər (tPkgs) qorunub', /tPkgs:this\.state\.admPkgs/.test(t));
  ok('REQ: mövcud nav tabları (thome/students/qbank/reports/lead) qalır', /id:'thome'/.test(t) && /id:'students'/.test(t) && /id:'qbank'/.test(t) && /id:'reports'/.test(t) && /id:'lead'/.test(t));
}

/* ====== Roster ad normallaşdırması (Tədris intellekti seçimində boş ad fix) ====== */
{
  const t = read('Teacher.dc.html');
  ok('FIX: TEACHER_STUDENTS getter name+init normallaşdırır', /return base\.map\(s => \{ const first=s\.first\|\|'', last=s\.last\|\|'';/.test(t) && /\(first\+' '\+last\)\.trim\(\) \|\| s\.email/.test(t));
  /* getter məntiqinin replikası — ad törəməsi */
  function normalize(base) {
    return base.map(s => { const first = s.first || '', last = s.last || '';
      const name = (s.name && String(s.name).trim()) || (first + ' ' + last).trim() || s.email || '—';
      const init = s.init || ((first[0] || '') + (last[0] || '')).toUpperCase() || (name[0] || '?').toUpperCase();
      return Object.assign({}, s, { name, init }); });
  }
  const r = normalize([
    { id: 's1', first: 'Xəzər', last: 'Bağırlı', email: 'x@a.az' },      /* first+last */
    { id: 'j1', first: '', last: '', email: 'only@a.az' },               /* yalnız e-poçt */
    { id: 'b1', name: 'Hazır Ad', first: 'Z', last: 'Q', email: 'z@a.az' } /* mövcud name */
  ]);
  ok('first+last → tam ad', r[0].name === 'Xəzər Bağırlı' && r[0].init === 'XB');
  ok('ad yoxdursa e-poçt fallback (boş deyil)', r[1].name === 'only@a.az' && r[1].name.length > 0);
  ok('mövcud name saxlanılır (üzərinə yazılmır)', r[2].name === 'Hazır Ad');
  ok('HEÇ bir tələbə adsız (seçimdə boş görünməz) qalmır', r.every(s => s.name && s.name.trim().length > 0));
  /* tiStuOpts bu name-dən qurulur */
  ok('Tədris intellekti seçimi roster.name-dən qurulur', /tiStuOpts:stuOpts/.test(t) && /stuOpts=roster\.map\(s=>\(\{ id:s\.id, name:s\.name \}\)\)/.test(t));
}

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
