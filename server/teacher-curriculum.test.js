'use strict';
/* =========================================================================
   TEACHER PANEL — Phase 1: Kurrikulum & sillabus (mənbə + inteqrasiya testi)
   Real persist (abtr_teacher), CRUD + mövzu + təyinat + tərəqqi; mock yox.
   ========================================================================= */
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\n  Teacher — Kurrikulum (Phase 1)\n  ' + '─'.repeat(52));
const t = read('Teacher.dc.html');

/* Naviqasiya — mövcud menyu strukturu qorunub, yeni tab əlavə */
ok('nav: Kurrikulum tabı TSUB_DEFS-ə əlavə olunub', /id:'curriculum', label:'Kurrikulum'/.test(t));
ok('nav: mövcud tablar (students/homework/qbank) qorunur', /id:'students'/.test(t) && /id:'homework'/.test(t) && /id:'qbank'/.test(t));

/* REAL persist — abtr_teacher (hydration + save), mock yox */
ok('persist: hydration tCurricula oxuyur', /Array\.isArray\(t\.tCurricula\)\) p\.tCurricula/.test(t));
ok('persist: _saveTeacher tCurricula yazır', /tCurricula:this\.state\.tCurricula\|\|\[\]/.test(t));

/* CRUD metodları */
ok('metod: createCurriculum (ad/fənn/istiqamət/status)', /createCurriculum = \(\) =>/.test(t) && /status:'draft', topics:\[\], assignedTo:\[\]/.test(t));
ok('metod: duplicateCurriculum (kopya, təyinat sıfırlanır)', /duplicateCur = /.test(t) && /name:c\.name\+' \(kopya\)'/.test(t));
ok('metod: delCur təsdiqlə (askConfirm)', /delCur = /.test(t) && /askConfirm\(\{ title:'Kurrikulumu silmək'/.test(t));
ok('metod: setCurStatus (draft/active/completed/archived)', /setCurStatus = \(id, st\)/.test(t));

/* Mövzu builder — əlavə/sil/yenidən sırala/status/dərs sayı */
ok('mövzu: addTopic', /addTopic = \(\) =>/.test(t));
ok('mövzu: status dövrü (todo→progress→done→revision)', /cycleTopicStatus/.test(t) && /\['todo','progress','done','revision'\]/.test(t));
ok('mövzu: moveTopic (yenidən sırala)', /moveTopic = \(tid, dir\)/.test(t));
ok('mövzu: dərs sayı (topicLessons +/-)', /topicLessons = \(tid, delta\)/.test(t));
ok('mövzu: delTopic', /delTopic = \(tid\)/.test(t));

/* Təyinat — tələbə(lər)ə, student qeydi dublikat olunmur (id siyahısı) */
ok('təyinat: toggleCurAssign (tələbə id siyahısı)', /toggleCurAssign = \(stuId\)/.test(t) && /assignedTo:\(c\.assignedTo\|\|\[\]\)\.includes\(stuId\)/.test(t));

/* Tərəqqi hesablanması — REAL (mövzu statuslarından, mock deyil) */
ok('tərəqqi: done/total faizi hesablanır', /const prog=\(c\)=>\{/.test(t) && /pct=t\.length\?Math\.round\(done\/t\.length\*100\)/.test(t));

/* Render ekranı + mock-data yoxluğu */
ok('render: tIsCurriculum ekranı var (siyahı + detal)', /value="\{\{ tIsCurriculum \}\}"/.test(t) && /curListShow/.test(t) && /curDetailOpen/.test(t));
ok('render: mövzu/status/təyinat UI bağlıdır (handler-lər)', /onClick="\{\{ addTopic \}\}"/.test(t) && /onClick="\{\{ createCur \}\}"/.test(t));
ok('mock yox: curDetail real state-dən (tCurricula)', /const all=\(this\.state\.tCurricula\|\|\[\]\)/.test(t));

/* Təhlükəsizlik: mövcud biznes məntiqi qorunub (teacher save pattern) */
ok('mövcud qorunur: _saveTeacher pattern (tQBank/tPkgs toxunulmayıb)', /tQBank:this\.state\.adminQList\|\|\[\]/.test(t) && /tPkgs:this\.state\.admPkgs\|\|\[\]/.test(t));

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
