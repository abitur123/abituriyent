'use strict';
/* Modul 10 — paket silmə / arxiv / tarixi qoruma qərar məntiqi */
const pl = require('./pkglife');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
console.log('\nModul 10 — paket silmə / arxiv / tarixi qoruma');
console.log('──────────────────────────────────────────────────');

/* === decide: boş + tarixçəsiz → silmək olar === */
ok('boş paket (qIds yox) + tarixçə yox → DELETE',
  pl.decide({ id: 'P1', qIds: [] }, false).action === 'delete');
ok('count=0 + tarixçə yox → DELETE',
  pl.decide({ id: 'P1', count: 0 }, false).action === 'delete');

/* === sualı olan → arxiv === */
let d = pl.decide({ id: 'P2', qIds: ['q1', 'q2'] }, false);
ok('sualı olan paket → ARCHIVE', d.action === 'archive' && d.reason === 'has_questions', d);

/* === tarixçəsi olan (boş olsa belə) → arxiv, SİLİNMİR === */
d = pl.decide({ id: 'P3', qIds: [] }, true);
ok('imtahan tarixçəsi olan boş paket → ARCHIVE (silinmir)', d.action === 'archive' && d.reason === 'has_exam_history', d);

/* === həm sual, həm tarixçə → arxiv, səbəb tarixçə üstünlük === */
d = pl.decide({ id: 'P4', qIds: ['q1'] }, true);
ok('sual + tarixçə → ARCHIVE (tarixçə üstün səbəb)', d.action === 'archive' && d.reason === 'has_exam_history', d);

/* === hasHistory: nəticə pkgId İLƏ bağlı === */
const results = [
  { role: 'student', user: 'a@x.az', pkgId: 'PX', pkg: 'Kimya sınaq' },
  { role: 'student', user: 'b@x.az', pkgId: null, pkg: 'Riyaziyyat sınaq' }
];
ok('hasHistory: pkgId uyğunluğu tapılır', pl.hasHistory({ id: 'PX' }, results) === true);
ok('hasHistory: köhnə qeyd — ad (pkg) uyğunluğu tapılır', pl.hasHistory({ id: 'PZ', name: 'Riyaziyyat sınaq' }, results) === true);
ok('hasHistory: uyğun olmayan paket → false', pl.hasHistory({ id: 'NONE', name: 'Yoxdur' }, results) === false);
ok('hasHistory: boş nəticə massivi → false', pl.hasHistory({ id: 'PX' }, []) === false);

/* === archived: qeyd SİLİNMİR, yalnız işarələnir; published=false === */
const arch = pl.archived({ id: 'P5', name: 'Fizika', qIds: ['q1'], published: true, active: true }, 'u:admin@x.az');
ok('archived: status=archived', arch.status === 'archived');
ok('archived: published=false (yeni cəhd bağlı)', arch.published === false && arch.active === false);
ok('archived: suallar/ad QALIR (qeyd silinmir)', arch.id === 'P5' && arch.name === 'Fizika' && arch.qIds.length === 1);
ok('archived: archivedBy + archivedAt yazılır', arch.archivedBy === 'u:admin@x.az' && !!arch.archivedAt);

/* === bütöv ssenari: sil düyməsi tarixçəni dağıtmır === */
const pkg = { id: 'PX', name: 'Kimya sınaq', qIds: ['q1', 'q2'] };
const decision = pl.decide(pkg, pl.hasHistory(pkg, results));
ok('tarixçəsi olan paketdə SİL → əslində ARCHIVE', decision.action === 'archive', decision);

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
