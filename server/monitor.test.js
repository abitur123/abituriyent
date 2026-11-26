'use strict';
/* =========================================================================
   PART 28 — Monitorinq & sistem sağlamlığı (nüvə testi)
   Real metrikalar, alert yaranması, DUBLİKAT alert qarşısı, əlçatmaz servis.
   ========================================================================= */
const M = require('./monitor');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\n  Monitorinq & sistem sağlamlığı (PART 28)\n  ' + '─'.repeat(52));

/* === 1) Sorğu metrikaları REAL ölçülür === */
{
  M.reset();
  for (let i = 0; i < 90; i++) M.record({ ms: 100, status: 200, api: true });
  for (let i = 0; i < 10; i++) M.record({ ms: 100, status: 500, api: true });
  const m = M.metrics();
  ok('ümumi 100 sorğu', m.total === 100);
  ok('server xəta 10', m.serverErrors === 10);
  ok('xəta nisbəti 0.1 (REAL)', m.errorRate === 0.1);
  ok('ortalama ms ölçülür', m.avgMs === 100);
  ok('totalEver sayılır', m.totalEver === 100);
}

/* === 2) p95 latency === */
{
  M.reset();
  for (let i = 0; i < 95; i++) M.record({ ms: 100, status: 200 });
  for (let i = 0; i < 5; i++) M.record({ ms: 5000, status: 200 });
  const m = M.metrics();
  ok('p95 yüksək latency-ni tutur', m.p95Ms >= 100 && m.maxMs === 5000);
}

/* === 3) resources REAL (Node prosesi) === */
{
  const r = M.resources();
  ok('yaddaş REAL (rssMB>0)', r.memory && r.memory.rssMB > 0);
  ok('uptime REAL (≥0)', r.uptimeSec >= 0);
}

/* === 4) evaluate: alert yalnız real həddən === */
{
  const warn = M.evaluate({ total: 100, errorRate: 0.08, p95Ms: 200 }, { memory: { rssMB: 100 } }, {});
  ok('yüksək xəta → warning', warn.some(a => a.key === 'error_rate' && a.level === 'warning'));
  const crit = M.evaluate({ total: 100, errorRate: 0.2, p95Ms: 5000 }, { memory: { rssMB: 900 } }, {});
  ok('kritik xəta → critical', crit.some(a => a.key === 'error_rate' && a.level === 'critical'));
  ok('yüksək p95 → latency alert', crit.some(a => a.key === 'latency' && a.level === 'critical'));
  ok('yüksək yaddaş → memory alert', crit.some(a => a.key === 'memory'));
  const none = M.evaluate({ total: 100, errorRate: 0, p95Ms: 100 }, { memory: { rssMB: 100 } }, {});
  ok('sağlam → alert yoxdur', none.length === 0);
}

/* === 5) Az nümunə → latency/error alert verilmir (uydurma yox) === */
{
  const a = M.evaluate({ total: 5, errorRate: 1, p95Ms: 9000 }, {}, {});
  ok('az nümunədə xəta/latency alert QƏTİ verilmir', !a.some(x => x.key === 'error_rate' || x.key === 'latency'));
}

/* === 6) DB xətası → kritik alert === */
{
  const a = M.evaluate({ total: 100 }, {}, { dbError: 'connection refused' });
  ok('db xətası → critical database alert', a.some(x => x.key === 'database' && x.level === 'critical'));
}

/* === 7) DUBLİKAT alert qarşısı === */
{
  const now = Date.now();
  const first = M.dedupeAlerts([], [{ key: 'error_rate', level: 'warning', metric: 'errorRate', value: 0.08, msg: 'x' }], 1800000, now);
  ok('ilk alert əlavə olunur', first.added === 1 && first.list.length === 1);
  const second = M.dedupeAlerts(first.list, [{ key: 'error_rate', level: 'critical', metric: 'errorRate', value: 0.2, msg: 'y' }], 1800000, now + 60000);
  ok('eyni açar pəncərədə DUBLİKAT yaratmır (birləşir)', second.added === 0 && second.list.length === 1 && second.list[0].count === 2);
  ok('birləşmədə severity yüksəlir (warning→critical)', second.list[0].level === 'critical');
  const later = M.dedupeAlerts(second.list, [{ key: 'error_rate', level: 'warning', metric: 'errorRate', value: 0.06, msg: 'z' }], 1800000, now + 3600000);
  ok('pəncərədən sonra YENİ alert yaranır', later.added === 1 && later.list.length === 2);
}

/* === 8) İnteqrasiya: endpoint, recording, açar, panel === */
{
  const fs = require('fs'); const path = require('path');
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const srv = read('server/server.js');
  ok('server: /api/admin/health/metrics endpoint', /\/api\/admin\/health\/metrics/.test(srv));
  ok('server: handler sorğu metrikasını qeyd edir (monitor.record)', /monitor\.record\(/.test(srv) && /res\.on\('finish'/.test(srv));
  ok('server: alertlər dedup olunur (dedupeAlerts)', /monitor\.dedupeAlerts/.test(srv));
  ok('server: AI/storage/db REAL mənbədən', /aiusage\.all/.test(srv) && /store\.get\(\)\.global/.test(srv) && /req\.__dbError/.test(srv));
  const keys = require('./keys'); const rs = require('./readscope');
  ok('keys: abtr_healthAlerts SERVER_ONLY + KNOWN', keys.isServerOnly('abtr_healthAlerts') && keys.isKnown('abtr_healthAlerts'));
  ok('readscope: healthAlerts yalnız admin', rs.scopeSnapshot({ abtr_healthAlerts: '[]' }, { role: 'student', email: 's@x.az' }).abtr_healthAlerts === undefined);
  const adm = read('Admin.dc.html');
  ok('panel: monitorinq tabı', /showAdminMonitoring/.test(adm) && /_loadMonitor/.test(adm));
  ok('panel: real metrika vurğusu + insidentlər', /real ölçülən/.test(adm) && /monIncidents/.test(adm));
}

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
