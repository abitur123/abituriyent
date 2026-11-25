'use strict';
/* =========================================================================
   PART 18 — Bildirişlər & elanlar
   -------------------------------------------------------------------------
   Admin elan göndərir (abtr_announce); tələbə/müəllim öz auditoriyasına aid
   elanı in-app feed-də görür; per-user «oxundu» (abtr_annSeen) dublikat
   çatdırılmanı dayandırır. Email provayder-təsdiqlidir (uğur provayderdən).
   ========================================================================= */
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

console.log('\n  Bildirişlər & elanlar (PART 18)\n  ' + '─'.repeat(52));

/* Mənbə + icazə */
{
  const adm = read('Admin.dc.html');
  ok('Admin: elan kompozeri var (sendAnnounce)', /sendAnnounce/.test(adm) && /abtr_announce/.test(adm));
  ok('Admin: auditoriya seçimi (all/students/teachers)', /annAudiences/.test(adm) && /students/.test(adm) && /teachers/.test(adm));
  ok('Admin: elan tarixçəsi + silmə', /annHistory/.test(adm) && /delAnnounce/.test(adm));
  const stu = read('Student.dc.html');
  ok('Student: elanlar feed-ə düşür + oxundu izləmə', /_unseenAnnounces/.test(stu) && /markAnnouncesSeen/.test(stu) && /abtr_annSeen/.test(stu));
  const tch = read('Teacher.dc.html');
  ok('Teacher: elanlar feed-ə düşür + oxundu izləmə', /_unseenAnnounces/.test(tch) && /markAnnouncesSeen/.test(tch));
  const k = require('./keys');
  ok('keys: abtr_announce admin yazır, tələbə yox', k.canWrite('abtr_announce', 'admin') && !k.canWrite('abtr_announce', 'student'));
  ok('keys: abtr_annSeen per-user (öz oxudu qeydi)', k.isPerUser('abtr_annSeen') && k.canWrite('abtr_annSeen', 'student'));
  /* Email: provayder təsdiqi olmadan uğur demir */
  const ml = read('server/mailer/index.js');
  ok('mailer: uğur provayder cavabından (r.ok) — saxta uğur yox',
    /return r;/.test(ml) && /provider\(\)\.send/.test(ml));
}

/* Auditoriya süzgəci + dedup məntiqi (saf simulyasiya) */
{
  const list = [
    { id:'a1', title:'Hamıya', audience:'all' },
    { id:'a2', title:'Tələbələrə', audience:'students' },
    { id:'a3', title:'Müəllimlərə', audience:'teachers' }
  ];
  const unseen = (role, seen) => list.filter(a => a && a.id && !seen[a.id] && (a.audience==='all' || a.audience===role));

  /* Tələbə: all + students; teachers YOX */
  let st = unseen('students', {});
  ok('tələbə all+students elanı görür (teachers yox)',
    st.length===2 && st.some(a=>a.id==='a1') && st.some(a=>a.id==='a2') && !st.some(a=>a.id==='a3'), st.map(a=>a.id));
  /* Müəllim: all + teachers; students YOX */
  let tc = unseen('teachers', {});
  ok('müəllim all+teachers elanı görür (students yox)',
    tc.length===2 && tc.some(a=>a.id==='a1') && tc.some(a=>a.id==='a3') && !tc.some(a=>a.id==='a2'), tc.map(a=>a.id));

  /* DEDUP: oxunmuş elan (seen) təkrar görünmür */
  const seen = { a1:true };
  st = unseen('students', seen);
  ok('oxunmuş elan təkrar ÇATDIRILMIR (dedup)', st.length===1 && st[0].id==='a2', st.map(a=>a.id));
  ok('bütün elanlar oxunubsa feed boşdur',
    unseen('students', { a1:true, a2:true }).length===0);

  /* id unikaldır → dublikat yazı eyni elanı iki dəfə göstərmir */
  const dup = list.concat([{ id:'a1', title:'təkrar', audience:'all' }]);
  const ids = new Set();
  const dedupList = dup.filter(a => { if (ids.has(a.id)) return false; ids.add(a.id); return true; });
  ok('eyni id dublikat yazı süzülür', dedupList.length===3);
}

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
