'use strict';
/* =========================================================================
   Vahid sınaqlar — yayım/oxuma icazələri və Admin wiring: node server/vsinaq.test.js
   -------------------------------------------------------------------------
   Vahid sınaq = Buraxılış(300)+Blok(400) birləşmiş 700 ballıq sınaq.
   Admin yaradır (abtr_vahidSinaq açarı), tələbə/müəllim YALNIZ yayımlananı
   görməlidir (qaralama və arxiv admin-də qalır).
   ========================================================================= */
const rs = require('./readscope');
const keys = require('./keys');
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); return; }
  fail++; console.log('  ✗ ' + name + (extra !== undefined ? '\n      → ' + JSON.stringify(extra) : ''));
}

console.log('\nVahid sınaqlar — yayım/oxuma icazələri və Admin wiring');
console.log('──────────────────────────────────────────────────');

const SNAP = {
  abtr_subPlans: JSON.stringify([{ code: 'x' }]),
  abtr_vahidSinaq: JSON.stringify([
    { id: 'v1', name: 'Yayımda sınaq', status: 'published' },
    { id: 'v2', name: 'Qaralama', status: 'draft' },
    { id: 'v3', name: 'Arxiv', status: 'archived' }
  ])
};
const ids = (raw) => { try { return JSON.parse(raw || '[]').map((x) => x.id); } catch (e) { return []; } };

/* ---------- read-scope ---------- */
const stu = rs.scopeSnapshot(SNAP, { role: 'student', email: 's@x.az', account: {} });
ok('tələbə yalnız yayımlanan vahid sınağı görür', JSON.stringify(ids(stu.abtr_vahidSinaq)) === '["v1"]', ids(stu.abtr_vahidSinaq));

const tch = rs.scopeSnapshot(SNAP, { role: 'teacher', email: 't@x.az', account: {} });
ok('müəllim də yalnız yayımlananı görür', JSON.stringify(ids(tch.abtr_vahidSinaq)) === '["v1"]', ids(tch.abtr_vahidSinaq));

const adm = rs.scopeSnapshot(SNAP, { role: 'admin', email: 'a@x.az', account: {} });
ok('admin hamısını görür (qaralama+arxiv daxil)', ids(adm.abtr_vahidSinaq).length === 3, ids(adm.abtr_vahidSinaq));

const guest = rs.scopeSnapshot(SNAP, null);
ok('qonaq vahid sınaqları ümumiyyətlə görmür', guest.abtr_vahidSinaq === undefined);

ok('publishedVSinaq köməkçisi yalnız published saxlayır', ids(rs.publishedVSinaq(SNAP.abtr_vahidSinaq)).join(',') === 'v1');

/* ---------- yazı icazəsi ---------- */
ok('abtr_vahidSinaq tanınan açardır', keys.isKnown('abtr_vahidSinaq'));
ok('abtr_vahidSinaq-ı yalnız admin yaza bilər',
  keys.canWrite('abtr_vahidSinaq', 'admin') === true &&
  keys.canWrite('abtr_vahidSinaq', 'student') === false &&
  keys.canWrite('abtr_vahidSinaq', 'teacher') === false);

/* ---------- Admin.dc.html mənbə zəmanətləri ---------- */
const src = fs.readFileSync(path.join(__dirname, '..', 'Admin.dc.html'), 'utf8');
ok('Admin: «Vahid sınaqlar» nav bölməsi var', /\{id:'vsinaq', label:'Vahid sınaqlar'/.test(src));
ok('Admin: showAdmVSinaq flaqı var', /showAdmVSinaq: at==='vsinaq'/.test(src));
ok('Admin: saveVSinaq və togglePublishVS handlerləri var', /saveVSinaq = \(publish\)/.test(src) && /togglePublishVS = \(id\)/.test(src));
ok('Admin: yayım hər iki paket seçiləndə mümkündür', /if \(publish && \(!d\.buraxilisPkgId \|\| !d\.blokPkgId\)\)/.test(src));
ok('Admin: vahid sınaq ayrıca abtr_vahidSinaq açarına yazılır', /setItem\('abtr_vahidSinaq'/.test(src));
ok('Admin: paket kartından «Platformaya yerləşdir» silinib (p.publish yoxdur)', src.indexOf('{{ p.publish }}') < 0);
ok('Admin: qrup siyahısı EXAM_GROUPS-dan törəyir (hardcoded deyil)', /GALL = this\.EXAM_GROUPS\.map/.test(src));

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
