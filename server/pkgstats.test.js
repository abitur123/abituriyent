'use strict';
/* =========================================================================
   Müəllim imtahan paketi — İŞTİRAK STATİSTİKASI (tələbə səviyyəsində).
   Mənbə: REAL paylaşılan data — paketin təyinatı (assignAll/assignedTo) +
   abtr_results (təhvil verilmiş cəhdlər). Tələbə sayılır, cəhd yox.
   Düsturlar spec-ə uyğun. Statik yoxlama (bu repo DC-ni belə test edir).
   ========================================================================= */
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
console.log('\n  İmtahan paketi — iştirak statistikası\n  ' + '─'.repeat(52));

const T = read('Teacher.dc.html');

/* 1 — Mənbə: təyinat (assignAll/assignedTo) + abtr_results. */
ok('1: _pkgParticipation metodu var', /_pkgParticipation\s*=\s*\(p\)\s*=>\s*\{/.test(T));
ok('1: təyinat assignAll + assignedTo ilə həll olunur',
  /_pkgParticipation[\s\S]{0,700}p\.assignAll===true[\s\S]{0,260}p\.assignedTo/.test(T));
ok('1: abtr_results (təhvil verilmiş cəhdlər) oxunur',
  /_pkgParticipation[\s\S]{0,1200}getItem\('abtr_results'\)/.test(T));
ok('1: paket pkgId VƏ YA ad ilə uyğunlaşır',
  /matchesPkg[\s\S]{0,160}String\(r\.pkgId\)===pid[\s\S]{0,120}String\(r\.pkg\|\|''\)\.trim\(\)\.toLowerCase\(\)===nm/.test(T));

/* 2 — Tələbə sayılır (cəhd yox): silinmiş tələbə xaric, unikal e-poçt. */
ok('2: silinmiş tələbələr xaric (tRemoved)', /_pkgParticipation[\s\S]{0,340}tRemoved\|\|\[\]\)\.includes\(s\.id\)/.test(T));
ok('2: təyin olunmuş tələbələr unikal (Set)', /const want = new Set\(/.test(T));
ok('2: hər tələbənin öz cəhdləri sayılır (per-student)',
  /assignedStudents\.map\(s =>[\s\S]{0,200}results\.filter\(r => matchesPkg\(r\) && String\(r\.user/.test(T));

/* 3 — Düsturlar (spec). */
ok('3: started = ən azı bir təhvil verilmiş cəhd', /const started = mine\.length>0/.test(T));
ok('3: completed = təhvil verilmiş cəhd (submitted=completed)', /const completed = started;/.test(T));
ok('3: NotStarted = Assigned − Started', /const notStarted = Math\.max\(0, assigned - started\)/.test(T));
ok('3: Incomplete = Started − Completed', /const incomplete = Math\.max\(0, started - completed\)/.test(T));
ok('3: Rate = Completed/Assigned×100, təyin yoxdursa 0%',
  /const rate = assigned>0 \? Math\.round\(completed\/assigned\*100\) : 0/.test(T));

/* 4 — Kartda xülasə zolağı (klikləklə detal açılır). */
ok('4: kart partAssigned/partCompleted/partNotStarted/partRate daşıyır',
  /partAssigned: String\(_part\.assigned\)/.test(T) && /partRate: _part\.rate\+'%'/.test(T));
ok('4: kart statistika zolağı openStat ilə klikləklidir', /openStat: \(\) => this\.openPkgStat\(p\.id\)/.test(T) && /onClick="\{\{ p\.openStat \}\}"/.test(T));
ok('4: zolaqda 4 göstərici (Təyin/Tamamlayıb/Başlamayıb/Tamamlanma)',
  /\{\{ p\.partAssigned \}\}/.test(T) && /\{\{ p\.partCompleted \}\}/.test(T) && /\{\{ p\.partNotStarted \}\}/.test(T) && /\{\{ p\.partRate \}\}/.test(T));

/* 5 — Detal popup: 6 göstərici + tələbə-səviyyə siyahısı + status. */
ok('5: pkgStatOpen popup bloku var', /<sc-if value="\{\{ pkgStatOpen \}\}"/.test(T));
ok('5: 6 xülasə göstəricisi (assigned/started/completed/notStarted/incomplete/rate)',
  /pkgStatSummary = \[[\s\S]{0,200}Təyin edilib[\s\S]{0,600}Tamamlanma/.test(T));
ok('5: tələbə sətirləri status etiketi ilə (Tamamlayıb/Başlayıb/Başlamayıb)',
  /statusLabel:\(st\.completed \? 'Tamamlayıb' : \(st\.started \? 'Başlayıb' : 'Başlamayıb'\)\)/.test(T));
ok('5: popup tələbə siyahısını render edir', /list="\{\{ pkgStatRows \}\}"/.test(T));
ok('5: davam edən sessiya qeydi (şəffaflıq)', /Davam edən \(hələ təhvil verilməmiş\) sessiyalar/.test(T));
ok('5: yalnız-oxuma — statistika abtr_results-a YAZMIR',
  !/_pkgParticipation[\s\S]{0,1400}setItem\('abtr_results'/.test(T));

/* 6 — DC balansı qorunur. */
const c = (re) => ((T.match(re)||[]).length);
ok('6: Teacher.dc.html sc-if balanslı', c(/<sc-if\b/g) === c(/<\/sc-if>/g), [c(/<sc-if\b/g),c(/<\/sc-if>/g)]);
ok('6: Teacher.dc.html sc-for balanslı', c(/<sc-for\b/g) === c(/<\/sc-for>/g), [c(/<sc-for\b/g),c(/<\/sc-for>/g)]);

console.log('  ' + '─'.repeat(50));
console.log('  ' + (fail === 0 ? 'hamısı keçdi' : (pass + ' keçdi, ' + fail + ' uğursuz')));
if (fail) process.exit(1);
