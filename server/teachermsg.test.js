'use strict';
/* =========================================================================
   Müəllim «Mesajlar» → tələbənin bildirişlər zəngi → ortada pop-up.
   Çatdırılma kanalı: paylaşılan abtr_teacher.tMessages (ev tapşırığı ilə eyni).
   Statik yoxlama (bu repo DC-ni belə test edir).
   ========================================================================= */
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
console.log('\n  Müəllim mesajı → tələbə bildirişi (pop-up)\n  ' + '─'.repeat(52));

const S = read('Student.dc.html');
const T = read('Teacher.dc.html');

/* 1 — Çatdırılma kanalı: müəllim tMessages-i paylaşılan abtr_teacher-ə yazır. */
ok('1: müəllim _saveTeacher tMessages-i persist edir',
  /_saveTeacher[\s\S]{0,1200}tMessages:this\.state\.tMessages/.test(T));
ok('1: sendMessage göndərilən mesajı tMessages-ə əlavə edir',
  /sendMessage\s*=[\s\S]{0,900}tMessages:\[m,/.test(T));

/* 2 — Tələbə paylaşılan abtr_teacher.tMessages-i oxuyur. */
ok('2: tələbə _teacherMsgs abtr_teacher-dən tMessages oxuyur',
  /_teacherMsgs\s*=[\s\S]{0,260}getItem\('abtr_teacher'\)[\s\S]{0,120}tMessages/.test(S));

/* 3 — Ünvanlama: hamıya / şəxsən mənə / qrupuma. */
ok('3: _msgForMe «all» hamıya', /_msgForMe\s*=[\s\S]{0,200}to === 'all'\) return true/.test(S));
ok('3: _msgForMe «student» roster id ilə', /to === 'student'\) return !!rid && String\(m\.targetId\) === String\(rid\)/.test(S));
ok('3: _msgForMe «group» üzvlük ilə', /to === 'group'[\s\S]{0,260}studentIds\|\|\[\]\)\.map\(String\)/.test(S));
ok('3: _myRosterId e-poçtu roster-ə uyğunlaşdırır', /_myRosterId\s*=[\s\S]{0,320}TEACHER_STUDENTS\|\|\[\]\)\.find/.test(S));

/* 4 — Oxunmamışlar zəngdə; dublikat yox (abtr_tmsgSeen). */
ok('4: oxunmamış mesajlar seçilir', /_unseenTeacherMsgs\s*=[\s\S]{0,160}filter\(m => !seen\[m\.id\]\)/.test(S));
ok('4: _studentNotifs müəllim mesajlarını əlavə edir', /_unseenTeacherMsgs\(\)\.slice\(0, 8\)\.forEach/.test(S));
ok('4: bildirişə basmaq openTMsg çağırır', /go:\s*\(\)\s*=>\s*this\.openTMsg\(m\)/.test(S));

/* 5 — Basanda ORTADA pop-up açılır; oxundu kimi işarələnir. */
ok('5: openTMsg tMsgPopup qurur', /openTMsg\s*=[\s\S]{0,420}setState\(\{ notifsOpen:false, notifPrefsView:false, tMsgPopup:\{ \.\.\.m, _kind:'teacher' \} \}\)/.test(S));
ok('5: openTMsg abtr_tmsgSeen-ə yazır', /openTMsg\s*=[\s\S]{0,420}setItem\(k,v\)\)\)\('abtr_tmsgSeen'/.test(S));
ok('5: closeTMsg pop-up-ı bağlayır', /closeTMsg\s*=\s*\(\)\s*=>\s*this\.setState\(\{ tMsgPopup:null \}\)/.test(S));

/* 6 — Şablon: mərkəzləşdirilmiş overlay pop-up. */
ok('6: tMsgPopupOpen sc-if bloku var', /<sc-if value="\{\{ tMsgPopupOpen \}\}"/.test(S));
ok('6: overlay fixed + ortada (align+justify center)',
  /tMsgPopupOpen[\s\S]{0,400}position:fixed; inset:0;[\s\S]{0,160}align-items:center; justify-content:center/.test(S));
ok('6: pop-up mesaj mətni və mövzunu göstərir',
  /\{\{ tMsgPopupTitle \}\}/.test(S) && /\{\{ tMsgPopupBody \}\}/.test(S));
ok('6: VM tMsgPopupOpen/başlıq/mətn təqdim edir',
  /tMsgPopupOpen:true, tMsgPopupTitle:/.test(S));

/* 6b — Admin elanı da eyni pop-up-da açılır (xüsusi səhifəsi yoxdur). */
ok('6b: elan bildirişi openAnnounce çağırır', /go:\s*\(\)\s*=>\s*this\.openAnnounce\(a\)/.test(S));
ok('6b: openAnnounce pop-up qurur (_kind:admin)', /openAnnounce\s*=[\s\S]{0,420}tMsgPopup:\{ id:a\.id, subject:\(a\.title/.test(S));
ok('6b: openAnnounce elanı oxundu kimi (abtr_annSeen)', /openAnnounce\s*=[\s\S]{0,320}setItem\(k,v\)\)\)\('abtr_annSeen'/.test(S));
ok('6b: pop-up başlığı _kind ilə dəyişir (teacher/admin)',
  /isAdmin \? 'Admin elanı' : 'Müəllimdən mesaj'/.test(S));
ok('6b: şablon dinamik kicker/ikon işlədir',
  /\{\{ tMsgPopupKicker \}\}/.test(S) && /href="\{\{ tMsgPopupIcon \}\}"/.test(S));

/* 7 — DC balansı qorunur. */
const c = (re, s) => ((s.match(re)||[]).length);
ok('7: Student.dc.html sc-if balanslı', c(/<sc-if\b/g,S) === c(/<\/sc-if>/g,S), [c(/<sc-if\b/g,S),c(/<\/sc-if>/g,S)]);
ok('7: Student.dc.html sc-for balanslı', c(/<sc-for\b/g,S) === c(/<\/sc-for>/g,S), [c(/<sc-for\b/g,S),c(/<\/sc-for>/g,S)]);

console.log('  ' + '─'.repeat(50));
console.log('  ' + (fail === 0 ? 'hamısı keçdi' : (pass + ' keçdi, ' + fail + ' uğursuz')));
if (fail) process.exit(1);
