'use strict';
/* =========================================================================
   Simvol klaviaturası — Mərhələ A: data modulu + coded normalizasiya + wiring
   node server/symkb.test.js
   ========================================================================= */
const fs = require('fs');
const path = require('path');
const sc = require('./scoring');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); return; }
  fail++; console.log('  ✗ ' + name + (extra !== undefined ? '\n      → ' + JSON.stringify(extra) : ''));
}

console.log('\nSimvol klaviaturası — Mərhələ A (data + coded + wiring)');
console.log('──────────────────────────────────────────────────');

/* ---------- data modulu (window.AbtrSymbols) ---------- */
const g = {};
(function(){ const window = g; eval(fs.readFileSync(path.join(__dirname, '..', 'symbol-keyboard.js'), 'utf8')); })();
const S = g.AbtrSymbols;
ok('AbtrSymbols qlobalı qurulur', !!S && Array.isArray(S.subjects));
const ids = (S.subjects||[]).map(s=>s.id);
['math','phys','chem','bio','geo','inf','az','lit','eng','rus','hist','general'].forEach(id =>
  ok('fənn mövcuddur: '+id, ids.indexOf(id) >= 0));
ok('byId xəritəsi var', !!S.byId && !!S.byId.math && S.byId.math.id==='math');
ok('sup (üst indeks) xəritəsi: 0-9 + n', S.sup['2']==='²' && S.sup['n']==='ⁿ' && S.sup['-']==='⁻');
ok('sub (alt indeks) xəritəsi: 0-9', S.sub['2']==='₂' && S.sub['4']==='₄');

/* ---------- search: AZ folding + ingilis alias ---------- */
const sfind = (q, subj) => (S.search(q, subj)||[]).map(x=>x.s);
ok('search «kok» → kök tapır (ə/ö folding)', sfind('kok','math').indexOf('√□') >= 0);
ok('search «sqrt» → kök (alias)', sfind('sqrt','math').indexOf('√□') >= 0);
ok('search «omega» → ω/Ω', sfind('omega','math').join(' ').indexOf('ω') >= 0);
ok('search «vektor» nəticə verir', sfind('vektor','math').length > 0);
ok('search «sulfat» nəticə verir (kimya)', (S.search('sulfat','chem')||[]).length > 0);
ok('search ən çox 60 nəticə', (S.search('a','math')||[]).length <= 60);

/* ---------- kateqoriyada təkrar yoxdur (ins üzrə) ---------- */
let dupFound = false;
(S.subjects||[]).forEach(su => (su.cats||[]).forEach(c => { const seen={}; (c.items||[]).forEach(it=>{ if(seen[it.ins]) dupFound=true; seen[it.ins]=1; }); }));
ok('kateqoriya daxilində ins üzrə təkrar yoxdur', !dupFound);

/* ---------- coded qiymətləndirmə normalizasiyası (server) ---------- */
ok('coded: «−2,5» (U+2212) == «-2,5»', sc.gradeOne({type:'coded', ans:'-2,5'}, '−2,5') === true);
ok('coded: «–2,5» (U+2013) == «-2.5»', sc.gradeOne({type:'coded', ans:'-2.5'}, '–2,5') === true);
ok('coded: adi «3/4» mətni fərqli saxlanır (düsturla deyil)', sc.gradeOne({type:'coded', ans:'0,75'}, '3/4') === false);
ok('coded: düzgün ədəd tam uyğun', sc.gradeOne({type:'coded', ans:'42'}, '42') === true);
ok('coded: yanlış ədəd rədd', sc.gradeOne({type:'coded', ans:'42'}, '43') === false);

/* ---------- wiring: 3 panel symbol-keyboard.js yükləyir ---------- */
['Student','Teacher','Admin'].forEach(p => {
  const src = fs.readFileSync(path.join(__dirname, '..', p + '.dc.html'), 'utf8');
  ok(p + ': symbol-keyboard.js helmet-də yüklənir', /<script src="\.\/symbol-keyboard\.js">/.test(src));
});
{
  const stu = fs.readFileSync(path.join(__dirname, '..', 'Student.dc.html'), 'utf8');
  ok('Student: coded gradeQ-də minus normalizasiyası (_cn) var', /const _cn=\(x\)=>String\(x\)\.replace\(\/\[−–\]\/g/.test(stu));
}
ok('server/scoring.js: coded minus normalizasiyası var', /_cn = \(x\) => String\(x\)\.replace\(\/\[−–\]\/g/.test(fs.readFileSync(path.join(__dirname,'scoring.js'),'utf8')));

/* ---------- Mərhələ B: Student imtahan klaviaturası ---------- */
{
  const stu = fs.readFileSync(path.join(__dirname, '..', 'Student.dc.html'), 'utf8');
  ok('Student: klaviatura yalnız coded/written-də (skShow)', /const skShow = !!\(_SK && cur && \(isCodedQ \|\| isWrittenQ\)\)/.test(stu));
  ok('Student: data-sk markup bloku var', /data-sk=""/.test(stu) && /Xüsusi simvollar və düstur klaviaturası/.test(stu));
  ok('Student: input/textarea skRef + skKeyDown qoşulub', /ref="\{\{ skRef \}\}" onKeyDown="\{\{ skKeyDown \}\}"/.test(stu));
  ok('Student: insert mühərriki execCommand istifadə edir', /document\.execCommand\('insertText', false, ins\)/.test(stu));
  ok('Student: Tab ilə □ keçid (skKeyDown)', /if \(e\.key === 'Tab' && el\.value\.indexOf\(P\) >= 0\)/.test(stu));
  ok('Student: x₂/x² rejim (skMode sub/sup)', /skSubMode:\(\) => this\.setState/.test(stu) && /skSupMode:\(\) => this\.setState/.test(stu));
  ok('Student: ⁿ√ dərəcə məntiqi (√ qarşısında üst indeks)', /el\.value\.charAt\(el\.selectionEnd\)==='√'/.test(stu));
  ok('Student: son istifadə localStorage abtr_sk_recent', /abtr_sk_recent/.test(stu));
  ok('Student: coded insert-də − → - (touch/engine)', /this\._skCoded.*ins = ins\.replace\(\/−\/g, '-'\)/.test(stu.replace(/\n/g,' ')));
  ok('Student: ..._skVals return-a spread olunur', /\.\.\._skVals, skRef:this\.skRef/.test(stu));
}

/* ---------- Mərhələ C: Teacher + Admin editor klaviaturası ---------- */
['Teacher','Admin'].forEach(p => {
  const src = fs.readFileSync(path.join(__dirname, '..', p + '.dc.html'), 'utf8');
  ok(p + ': editor _qkUI metodu var', /_qkUI\(lang, subj\)/.test(src));
  ok(p + ': qkInsert execCommand istifadə edir', /document\.execCommand\('insertText', false, ins\)/.test(src));
  ok(p + ': data-qk markup bloku (hər iki forma)', (src.split('data-qk-top').length - 1) === 2);
  ok(p + ': sual mətni textarea-sı qkFocus/qkKeyDown ilə', /data-qk-l="Sual mətni"[\s\S]{0,180}onKeyDown="\{\{ qkKeyDown \}\}"/.test(src));
  ok(p + ': option inputları qkFocus ilə', /onChange="\{\{ o\.set \}\}" onFocus="\{\{ qkFocus \}\}"/.test(src));
  ok(p + ': «Simvol bu xanaya əlavə olunur» göstəricisi', /Simvol bu xanaya əlavə olunur/.test(src));
  ok(p + ': _qkUI render-a spread olunur', /\.\.\.this\._qkUI\(lang, qd\.subj\)/.test(src));
  ok(p + ': qkTarget state-i var', /qkOpen: false, qkMode: null/.test(src));
});

/* ---------- Mərhələ D: layout + a11y ---------- */
{
  const stu = fs.readFileSync(path.join(__dirname, '..', 'Student.dc.html'), 'utf8');
  ok('Student: imtahan grid sütunu minmax(0,1fr) (tab sırası səhifəni genişlətmir)', /data-m-exam-grid="" style="display:grid; grid-template-columns:minmax\(0,1fr\) 280px/.test(stu));
  ok('Student: klaviatura panelləri role=tablist/tab a11y', /role="tablist"/.test(stu) && /role="tab" aria-selected/.test(stu));
  ok('Student: açıq/bağlı aria-expanded', /aria-expanded="\{\{ skExp \}\}"/.test(stu));
}

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
