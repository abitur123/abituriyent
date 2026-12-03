'use strict';
/* =========================================================================
   Tədris Mərkəzi — 10 müəllim bölməsinin tək sidebar menyusunda birləşdirilməsi.
   Prinsip: naviqasiya birləşir, bölmələrin DAXİLİ kodu dəyişmir.
   Statik yoxlama (bu repo DC-ni belə test edir — qisolation.test.js kimi).
   ========================================================================= */
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
console.log('\n  Tədris Mərkəzi — naviqasiya birləşməsi\n  ' + '─'.repeat(52));

const t = read('Teacher.dc.html');

const IDS = ['groups','curriculum','lessons','lesspkg','matassign','parents','comms','business','workspace','perf'];

/* 1 — TMERKEZ_IDS dəqiq 10 bölmə, düzgün sıra (= tab sırası). */
const mIds = t.match(/TMERKEZ_IDS\s*=\s*\[([^\]]*)\]/);
ok('1: TMERKEZ_IDS tərif olunub', !!mIds);
if (mIds) {
  const got = (mIds[1].match(/'([^']+)'/g) || []).map(s => s.replace(/'/g, ''));
  ok('1: tam olaraq 10 bölmə, göstərilən sıra', JSON.stringify(got) === JSON.stringify(IDS), got);
}

/* 2 — tsubNavDefs() 10-u tək 'tmerkez' girişi ilə əvəzləyir. */
ok('2: tsubNavDefs() metodu var', /tsubNavDefs\(\)\s*\{/.test(t));
ok('2: tmerkez girişi (Tədris Mərkəzi) yaradılır', /id:'tmerkez',\s*label:'Tədris Mərkəzi'/.test(t));

/* 3 — Sidebar + mobil naviqasiya TSUB_DEFS yox, tsubNavDefs() işlədir. */
ok('3: _teacherSubNav tsubNavDefs() işlədir', /_teacherSubNav\s*=\s*isTeacherUser\s*\?\s*this\.tsubNavDefs\(\)/.test(t));
ok('3: mobil mMenuItems tsubNavDefs() işlədir', /const mMenuItems = this\.tsubNavDefs\(\)\.map/.test(t));
ok('3: mobil _mAll tsubNavDefs() işlədir', /const _mAll = this\.tsubNavDefs\(\)\.map/.test(t));

/* 4 — Sidebar «Tədris Mərkəzi» klik → default tab 'groups'; highlight _inTMerkez ilə. */
ok('4: klik default tab groups açır', /this\.setTSub\(n\.sub==='tmerkez' \? 'groups' : n\.sub\)/.test(t));
ok('4: sidebar highlight _inTMerkez ilə', /n\.sub==='tmerkez' \? _inTMerkez/.test(t) && /_inTMerkez\s*=\s*this\.TMERKEZ_IDS\.indexOf\(_tCurSub\)/.test(t));

/* 5 — Üfüqi tab paneli: scrollable + tmerkezTabs + tIsTMerkez gate. */
ok('5: tIsTMerkez flag (sub ∈ TMERKEZ_IDS)', /const tIsTMerkez = _TMK\.indexOf\(sub\) !== -1/.test(t));
ok('5: tmerkezTabs VM qurulur', /const tmerkezTabs = _TMK\.map/.test(t));
ok('5: şablonda tIsTMerkez tab paneli', /<sc-if value="\{\{ tIsTMerkez \}\}"/.test(t));
ok('5: tab paneli overflow-x:auto (scrollable)', /role="tablist"[^>]*overflow-x:auto/.test(t));
ok('5: tab paneli tmerkezTabs sc-for ilə render', /list="\{\{ tmerkezTabs \}\}"/.test(t));
ok('5: aktiv tab alt-border #a855f7 (bənövşəyi aksent)', /border-bottom:3px solid '\+\(act\?'#a855f7'/.test(t));

/* 6 — Bölmələrin DAXİLİ kodu toxunulmayıb: 10 sc-if gate hələ də var. */
const gates = {
  groups:'tIsGroups', curriculum:'tIsCurriculum', lessons:'tIsLessons', lesspkg:'tIsLessPkg',
  matassign:'tIsMatAssign', parents:'tIsParents', comms:'tIsComms', business:'tIsBusiness',
  workspace:'tIsWorkspace', perf:'tIsPerf'
};
Object.keys(gates).forEach(id => {
  const flag = gates[id];
  ok('6: '+id+' bölməsi (sc-if {{ '+flag+' }}) qorunub',
    new RegExp('<sc-if value="\\{\\{ '+flag+' \\}\\}"').test(t));
});

/* 7 — Bu 10 bölmə hələ də öz sub id-ləri ilə render olunur (setTSub hədəfləri işlək). */
IDS.forEach(id => {
  ok('7: '+id+' sub id hələ təyin olunur (tIs...: sub===)',
    new RegExp("sub==='"+id+"'").test(t));
});

console.log('  ' + '─'.repeat(50));
console.log('  ' + (fail === 0 ? 'hamısı keçdi' : (pass + ' keçdi, ' + fail + ' uğursuz')));
if (fail) process.exit(1);
