'use strict';
/* =========================================================================
   MÜƏLLİM PANELİ — AVTO-PAKET SUAL MÖVCUDLUĞU VALİDASİYASI (tip + mövzu).
   Spec: generasiyadan ƏVVƏL hər sual tipi (qapalı/kod/yazılı) VƏ hər seçilmiş
   mövzu üzrə bankda kifayət qədər sual olub-olmadığını yoxla; çatışmazlıqda
   aydın təsdiq popup-u göstər; paket yarananda tələb ödənməyibsə kartın yuxarı
   hissəsində hover-tooltip-li «əskik» indikatoru göstər (suallar əl ilə/AI ilə
   əlavə olunduqca avtomatik yenilənsin/yoxa çıxsın).
   Scope: YALNIZ Müəllim paneli. Admin DƏYİŞMİR. Student toxunulmur. Statik yoxlama.
   ========================================================================= */
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
console.log('\n  Müəllim — avto-paket sual mövcudluğu validasiyası\n  ' + '─'.repeat(52));

const T = read('Teacher.dc.html');
const A = read('Admin.dc.html');
const S = read('Student.dc.html');

/* 1 — Tip adı xəritəsi (qapalı/kod/yazılı). */
ok('1: _pkgTypeName (closed/coded/written)',
  /_pkgTypeName = \(k\) => \(\{ closed:'Qapalı', coded:'Kodlaşdırma', written:'Açıq \(yazılı\)' \}/.test(T));

/* 2 — Ön-yoxlama detalı: tip üzrə ayrıca + mövzu sətirləri (yalnız oxuma). */
ok('2: _pkgAvailDetail mövcuddur', /_pkgAvailDetail = \(sid, topics, d\) =>/.test(T));
ok('2: byType — hər tip üzrə mövcudluq', /\[\['closed',_tC\],\['coded',_tK\],\['written',_tW\]\]\.forEach\(\(\[k,need\]\)/.test(T));
ok('2: tip çatışmazlığı miss:Math.max(0,need-have)', /push\(\{ key:k, label:this\._pkgTypeName\(k\), need, have:hv, miss:Math\.max\(0,need-hv\) \}\)/.test(T));
ok('2: seçilmiş mövzu üzrə mövcudluq (topicsRows)', /const topicsRows = sel\.map\(low => \(\{ name:/.test(T));
ok('2: short = tip VƏ ya cəmi çatışmazlıq', /const short = byType \? \(typeMiss>0 \|\| availTotal<total\) : \(availTotal<total\)/.test(T));

/* 3 — Canlı kart çatışmazlığı: paketin tələbi vs paketdə olan suallar. */
ok('3: _pkgShortage mövcuddur', /_pkgShortage = \(p\) =>/.test(T));
ok('3: tip üzrə mövcud sayı qIds→bank tipindən', /rowsQ\.forEach\(q => \{ const t=\(q\.type\|\|'closed'\); presByType\[t\]/.test(T));
ok('3: typeTargets üzrə əskik hesablanır', /\[\['closed',tt\.closed\],\['coded',tt\.coded\],\['written',tt\.written\]\]/.test(T));
ok('3: mövzu üzrə paketdə olan sayı', /topicRows = reqTopics\.map\(nm =>/.test(T));
ok('3: short = targetTotal>0 && \(cəmi əskik \|\| tip əskik\)', /const short = req>0 && \(missTotal>0 \|\| typeMiss>0\)/.test(T));
ok('3: tooltip çox-sətirli (tip + mövzu + yol göstəriş)', /lines\.push\('Suallar əl ilə və ya AI ilə əlavə oluna bilər\.'\)/.test(T));

/* 4 — genAdmPkg ön-yoxlaması per-tip popup ilə. */
ok('4: genAdmPkg _pkgAvailDetail çağırır', /const det = this\._pkgAvailDetail\(sid, sel, d\)/.test(T));
ok('4: popup tip üzrə bölgü (det.types)', /det\.types\.forEach\(t => \{ parts\.push\(t\.label\+': tələb '/.test(T));
ok('4: popup «Yenə də yarat» → _doGenAdmPkg', /okLabel:'Yenə də yarat', onOk:\(\)=>this\._doGenAdmPkg\(\)/.test(T));

/* 5 — Yaradılan paketdə typeTargets saxlanır (byType olduqda). */
ok('5: pkg.typeTargets saxlanır', /typeTargets: byType \? \{ closed:_tC, coded:_tK, written:_tW \} : null/.test(T));

/* 6 — Kart VM çatışmazlıq propları (arxiv istisna). */
ok('6: VM shortOn/shortBadge/shortTip', /shortOn: _sh\.short && p\.status!=='archived', shortBadge: _sh\.missShown\+' sual əskik', shortTip: _sh\.tooltip/.test(T));

/* 7 — Kart şablonunda indikator + hover tooltip (title) + i-alert. */
ok('7: indikator sc-if p.shortOn', /<sc-if value="\{\{ p\.shortOn \}\}"[\s\S]{0,260}title="\{\{ p\.shortTip \}\}"/.test(T));
ok('7: indikator badge mətni p.shortBadge', /cursor:help;">[\s\S]{0,200}\{\{ p\.shortBadge \}\}/.test(T));
ok('7: indikator i-alert ikonu', /<sc-if value="\{\{ p\.shortOn \}\}"[\s\S]{0,600}href="#i-alert"/.test(T));

/* 8 — ADMİN DƏYİŞMƏYİB: validasiya/indikator yalnız Müəllimdədir. */
ok('8: Admin _pkgShortage DAŞIMIR', !/_pkgShortage/.test(A));
ok('8: Admin _pkgAvailDetail DAŞIMIR', !/_pkgAvailDetail/.test(A));
ok('8: Admin shortOn/shortTip DAŞIMIR', !/shortOn|shortTip/.test(A));

/* 9 — STUDENT toxunulmayıb. */
ok('9: Student validasiya kodu daşımır', !/_pkgShortage|_pkgAvailDetail|shortOn/.test(S));

/* 10 — DC balansı qorunur (hər iki panel). */
const c = (X, re) => ((X.match(re)||[]).length);
ok('10: Teacher sc-if/for balanslı', c(T,/<sc-if\b/g)===c(T,/<\/sc-if>/g) && c(T,/<sc-for\b/g)===c(T,/<\/sc-for>/g),
  [c(T,/<sc-if\b/g),c(T,/<\/sc-if>/g),c(T,/<sc-for\b/g),c(T,/<\/sc-for>/g)]);
ok('10: Admin sc-if/for balanslı', c(A,/<sc-if\b/g)===c(A,/<\/sc-if>/g) && c(A,/<sc-for\b/g)===c(A,/<\/sc-for>/g));

console.log('  ' + '─'.repeat(50));
console.log('  ' + (fail === 0 ? 'hamısı keçdi' : (pass + ' keçdi, ' + fail + ' uğursuz')));
if (fail) process.exit(1);
