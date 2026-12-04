'use strict';
/* =========================================================================
   İMTAHAN PAKETİ — AKTİV SİYAHI FİLTR/AXTARIŞ/SIRALAMA (Müəllim + Admin).
   Mövcud arxiv filtrləri (pkgArchSearch/Subj/Grp/Sort) TOXUNULMAYIB — ayrıca.
   Aktiv siyahıya: axtarış + status(Aktiv/Arxiv/Hamısı) + nəşr statusu + sıralama
   (+ Admin-də kateqoriya). Filtr aktiv olanda mövcud kart şablonu sintetik
   «Nəticələr» qrupu ilə təkrar istifadə olunur (grid gizlənir). Statik yoxlama.
   ========================================================================= */
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

function common(label, T, isAdmin) {
  console.log('\n  ' + label + '\n  ' + '─'.repeat(50));
  /* State */
  ok(label+' state pkgFlt* init', /pkgFltQuery:'', pkgFltStatus:'active', pkgFltSort:'new', pkgFltPub:'all'/.test(T));
  /* fltOn + scope */
  ok(label+' fltOn: axtarış/status/nəşr'+(isAdmin?'/kateqoriya':''),
    new RegExp("const fltOn = \\(fltQ!=='' \\|\\| fltStatus!=='active' \\|\\| fltPub!=='all'"+(isAdmin?" \\|\\| fltGrp!=='all'":"")+"\\)").test(T));
  ok(label+' scopeArr status üzrə (arch/all/aktiv)',
    new RegExp("const scopeArr = fltStatus==='arch' \\? arch : \\(fltStatus==='all' \\? pkgs : "+(isAdmin?'activeP':'active')+"\\)").test(T));
  ok(label+' pubOf (archived/draft/published/unpublished)',
    /pubOf = \(p\) => p\.status==='archived'[\s\S]{0,140}p\.status==='draft'[\s\S]{0,120}p\.published===true \? 'published' : 'unpublished'/.test(T));
  /* Search */
  ok(label+' axtarış ad+ID+... üzrə',
    /const hay = \(\(p\.name\|\|''\)\+' '\+String\(p\.id\|\|''\)/.test(T));
  /* Sort cases */
  ok(label+' sıralama: new/old/az/za/updated/qmore/qless',
    /case 'old': return _dt\(a\)[\s\S]{0,80}case 'az':[\s\S]{0,120}case 'za':[\s\S]{0,160}case 'updated':[\s\S]{0,220}case 'qmore': return _qn\(b\)-_qn\(a\)[\s\S]{0,80}case 'qless': return _qn\(a\)-_qn\(b\)/.test(T));
  ok(label+' sıralama dövrü (7 variant)', /order=\['new','old','az','za','updated','qmore','qless'\]/.test(T));
  /* Synthetic group reuses card markup */
  ok(label+' sintetik «Nəticələr» qrupu (kart şablonu təkrar yox)',
    /const fltGroup = \{ id:'__flt', name:'Nəticələr'/.test(T));
  ok(label+' admPkgGroups filtr aktiv olanda sintetik qrup',
    /admPkgGroups: archiveOpen \? \[\] : \(fltOn \? \[fltGroup\] : \(\(sel\) \? \[sel\] : \[\]\)\)/.test(T));
  /* Grid hidden when filtering */
  ok(label+' grid filtr aktiv olanda gizlənir',
    new RegExp((isAdmin?'pkgGrpGridOpen':'pkgSubjGridOpen')+": !sel && !archiveOpen && !fltOn").test(T));
  /* Toolbar template */
  ok(label+' alət paneli axtarış inputu', /value="\{\{ pkgFltQuery \}\}" onInput="\{\{ setPkgFltQuery \}\}"/.test(T));
  ok(label+' status chipləri sc-for', /<sc-for list="\{\{ pkgFltStatusChips \}\}" as="c"/.test(T));
  ok(label+' nəşr statusu chipləri sc-for', /<sc-for list="\{\{ pkgFltPubChips \}\}" as="c"/.test(T));
  ok(label+' sıralama düyməsi (cycle)', /onClick="\{\{ cyclePkgFltSort \}\}"[\s\S]{0,700}\{\{ pkgFltSortLabel \}\}/.test(T));
  ok(label+' sıfırla düyməsi (filtr aktiv olanda)', /<sc-if value="\{\{ pkgFltResetShow \}\}"[\s\S]{0,200}onClick="\{\{ resetPkgFlt \}\}"/.test(T));
  /* Archive filters preserved (not touched) */
  ok(label+' mövcud arxiv axtarışı qorunub (pkgArchSearch)', /pkgArchSearch: this\.state\.pkgArchSearch\|\|''/.test(T));
  /* DC balance */
  const c = (re) => ((T.match(re)||[]).length);
  ok(label+' sc-if balanslı', c(/<sc-if\b/g) === c(/<\/sc-if>/g), [c(/<sc-if\b/g),c(/<\/sc-if>/g)]);
  ok(label+' sc-for balanslı', c(/<sc-for\b/g) === c(/<\/sc-for>/g), [c(/<sc-for\b/g),c(/<\/sc-for>/g)]);
}

common('Müəllim paneli', read('Teacher.dc.html'), false);
common('Admin paneli', read('Admin.dc.html'), true);

/* Admin-ə xas: kateqoriya (Blok/Buraxılış/Vahid) filtri. */
const A = read('Admin.dc.html');
console.log('\n  Admin — kateqoriya filtri\n  ' + '─'.repeat(50));
ok('Admin pkgFltGrp state', /pkgFltGrp:'all'/.test(A));
ok('Admin kateqoriya süzgəci (groupId)', /if \(fltGrp!=='all' && p\.groupId!==fltGrp\) return false/.test(A));
ok('Admin pkgFltGrpChips (EXAM_GROUPS)', /pkgFltGrpChips: \[\{id:'all',name:'Bütün kateqoriyalar'\}\]\.concat\(this\.EXAM_GROUPS/.test(A));
ok('Admin kateqoriya chipləri şablonda sc-for', /<sc-for list="\{\{ pkgFltGrpChips \}\}" as="c"/.test(A));

/* Student paneli toxunulmayıb. */
console.log('\n  İzolyasiya\n  ' + '─'.repeat(50));
ok('Student.dc.html pkgFlt* daşımır', !/pkgFltQuery|pkgFltStatusChips/.test(read('Student.dc.html')));

console.log('\n  ' + '─'.repeat(50));
console.log('  ' + (fail === 0 ? 'hamısı keçdi' : (pass + ' keçdi, ' + fail + ' uğursuz')));
if (fail) process.exit(1);
