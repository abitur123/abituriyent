'use strict';
/* =========================================================================
   Müəllim panelində ev tapşırığı kartlarına «Redaktə et» və «Sil» düymələri.
   Sil → təsdiqlə + hwList-dən çıxar + _saveTeacher (paylaşılan abtr_teacher).
   Redaktə → mövcud dəyərləri formaya yüklə, hwEditId, createHomework yeniləyir.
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
console.log('\n  Ev tapşırığı — redaktə & sil düymələri\n  ' + '─'.repeat(52));

const T = read('Teacher.dc.html');

/* 1 — delHw: təsdiq + silmə + persist. */
ok('1: delHw askConfirm ilə təsdiq alır', /delHw\s*=[\s\S]{0,260}askConfirm\(\{/.test(T));
ok('1: delHw hwList-dən çıxarır + _saveTeacher', /delHw\s*=[\s\S]{0,520}hwList:\(s\.hwList\|\|\[\]\)\.filter\(x=>x\.id!==id\)[\s\S]{0,200}this\._saveTeacher/.test(T));

/* 2 — editHw: formaya yüklə + hwEditId + yuxarı sürüş. */
ok('2: editHw hwEditId təyin edir', /editHw\s*=[\s\S]{0,200}hwEditId:id/.test(T));
ok('2: editHw forma sahələrini doldurur (title/type/desc)', /editHw\s*=[\s\S]{0,260}hwTitle:\(h\.title\|\|''\)[\s\S]{0,120}hwType:\(h\.typeKey/.test(T));
ok('2: editHw hədəf (student/group) bərpa edir', /editHw\s*=[\s\S]{0,760}h\.targetType==='student'[\s\S]{0,160}hwStudentId=\(h\.studentId/.test(T));

/* 3 — createHomework redaktə rejimində YENİLƏYİR (prepend yox). */
ok('3: createHomework hwEditId yoxlayır', /const editId = this\.state\.hwEditId;/.test(T));
ok('3: edit rejimində mövcud elementi map ilə yeniləyir',
  /if \(editId\)[\s\S]{0,360}hwList:\(s\.hwList\|\|\[\]\)\.map\(x => x\.id!==editId \? x :/.test(T));
ok('3: tarix seçilməyibsə köhnə due saxlanır', /due:\(this\.state\.hwDue \? dueStr : \(x\.due/.test(T));
ok('3: yeni tapşırıq hələ də prepend olunur', /const item = \{ \.\.\.base, \.\.\.tgt \};[\s\S]{0,120}hwList:\[item, \.\.\.s\.hwList\]/.test(T));

/* 4 — Kart sətirləri edit/del handler-i daşıyır (stopPropagation ilə — kart açılmasın). */
ok('4: _hwRows edit handler + stopPropagation', /edit:\(e\)=>\{[\s\S]{0,80}stopPropagation[\s\S]{0,40}this\.editHw\(h\.id\)/.test(T));
ok('4: _hwRows del handler + stopPropagation', /del:\(e\)=>\{[\s\S]{0,80}stopPropagation[\s\S]{0,40}this\.delHw\(h\.id\)/.test(T));

/* 5 — Şablon: kartda «Redaktə et» və «Sil» düymələri. */
ok('5: kartda Redaktə et düyməsi (h.edit)', /onClick="\{\{ h\.edit \}\}"[\s\S]{0,500}Redaktə et<\/button>/.test(T));
ok('5: kartda Sil düyməsi (h.del)', /onClick="\{\{ h\.del \}\}"[\s\S]{0,500}Sil<\/button>/.test(T));
ok('5: submit düyməsi redaktədə başlığı dəyişir',
  /hwSubmitLabel:\(this\.state\.hwEditId \? 'Dəyişikliyi yadda saxla' : 'Tapşırığı yarat'\)/.test(T) && /\{\{ hwSubmitLabel \}\}/.test(T));
ok('5: resetHwForm hwEditId-i təmizləyir', /resetHwForm\s*=[\s\S]{0,160}hwEditId:null/.test(T));

/* 6 — DC balansı qorunur. */
const c = (re) => ((T.match(re)||[]).length);
ok('6: Teacher.dc.html sc-if balanslı', c(/<sc-if\b/g) === c(/<\/sc-if>/g), [c(/<sc-if\b/g),c(/<\/sc-if>/g)]);
ok('6: Teacher.dc.html sc-for balanslı', c(/<sc-for\b/g) === c(/<\/sc-for>/g), [c(/<sc-for\b/g),c(/<\/sc-for>/g)]);

console.log('  ' + '─'.repeat(50));
console.log('  ' + (fail === 0 ? 'hamısı keçdi' : (pass + ' keçdi, ' + fail + ' uğursuz')));
if (fail) process.exit(1);
