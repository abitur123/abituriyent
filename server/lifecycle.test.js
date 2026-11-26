'use strict';
/* =========================================================================
   PART 27 — Data lifecycle (nüvə testi)
   Arxiv/bərpa (soft), status, asılılıq, MALİYYƏ+İMTAHAN qorunması.
   ========================================================================= */
const L = require('./lifecycle');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\n  Data lifecycle (PART 27)\n  ' + '─'.repeat(52));

/* === 1) Status === */
{
  ok('boş ov → active', L.statusOf({}, 'a@x.az').state === 'active');
  ok('suspended → suspended', L.statusOf({ 'u:a@x.az': { suspended: true } }, 'a@x.az').state === 'suspended');
  ok('archived → archived (suspend-dən üstün)', L.statusOf({ 'u:a@x.az': { suspended: true, archived: true } }, 'a@x.az').state === 'archived');
}

/* === 2) Arxiv (soft) — metadata, qeyd silinmir === */
{
  const ov0 = { 'u:a@x.az': { suspended: true } };
  const ov1 = L.archive(ov0, 'a@x.az', 'boss@x.az', 'məzun oldu', '2026-02-01T10:00:00Z');
  const st = L.statusOf(ov1, 'a@x.az');
  ok('arxiv işarələnir + metadata', st.archived === true && st.archivedBy === 'boss@x.az' && st.reason === 'məzun oldu' && st.archivedAt === '2026-02-01T10:00:00Z');
  ok('arxiv əvvəlki sahələri (suspend) itirmir', ov1['u:a@x.az'].suspended === true);
  ok('arxiv ORİJİNAL ov-u dəyişmir (immutabl)', ov0['u:a@x.az'].archived === undefined);
}

/* === 3) Bərpa === */
{
  const ov1 = L.archive({}, 'b@x.az', 'boss', 'test');
  const ov2 = L.restore(ov1, 'b@x.az');
  ok('bərpa arxiv işarəsini götürür', L.statusOf(ov2, 'b@x.az').archived === false);
}

/* === 4) Asılılıq — maliyyə + imtahan QORUNUR === */
{
  const data = {
    results: [{ user: 'a@x.az' }, { user: 'a@x.az' }, { user: 'b@x.az' }],
    payments: [{ user: 'a@x.az', amount: 20, status: 'ok' }, { user: 'a@x.az', amount: -5, status: 'refunded' }],
    commissions: [{ teacher: 'a@x.az', amount: 3 }],
    subs: { 'a@x.az': { status: 'active' } },
    stuTeacher: { 'c@x.az': 'a@x.az' } /* a müəllimdir */
  };
  const d = L.dependencies('a@x.az', data);
  ok('imtahan nəticələri sayılır (2)', d.results === 2);
  ok('ödəniş + refund sayılır', d.payments === 2 && d.refunds === 1 && d.paid === 1);
  ok('komissiya sayılır', d.commissions === 1);
  ok('abunə sayılır', d.subscriptions === 1);
  ok('müəllim-tələbə əlaqəsi sayılır', d.teacherLinks === 1);
  ok('preserved: maliyyə + imtahan ayrıca göstərilir', d.preserved.financial === 3 && d.preserved.examHistory === 2);
  ok('qeyd: silinmədiyi açıq deyilir', /SİLİNMİR/.test(d.note));
}

/* === 5) İxtiyari retention YOXDUR — sadəcə metadata === */
{
  const ov = L.archive({}, 'x@x.az', 'boss', '');
  ok('arxivdə yalnız archivedAt var (auto-purge/retention müddəti yox)',
    ov['u:x@x.az'].archivedAt && ov['u:x@x.az'].purgeAt === undefined && ov['u:x@x.az'].expiresAt === undefined);
}

/* === 6) İnteqrasiya: endpointlər, təsdiq, qoruma, panel === */
{
  const fs = require('fs'); const path = require('path');
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const srv = read('server/server.js');
  ok('server: lifecycle endpointləri users.manage ilə', /lifecycle\/status[\s\S]{0,400}hasPerm\(me, 'users\.manage'\)/.test(srv));
  ok('server: tam silmə AÇIQ TƏSDİQ (SİL) tələb edir', /confirmPhrase[\s\S]{0,90}'SİL'/.test(srv) && /confirm_required/.test(srv));
  ok('server: silmə maliyyə/imtahan qeydini TOXUNMUR (yalnız account)', /MALİYYƏ və İMTAHAN qeydləri[\s\S]{0,80}TOXUNULMUR/.test(srv) && /removeAccount\(email\)/.test(srv));
  ok('server: admin hesabı silinə/arxivlənə bilməz', /admin_account/.test(srv));
  ok('server: arxiv açıq sessiyanı bağlayır', /dropSessionsByUid/.test(srv));
  const keys = require('./keys'); const rs = require('./readscope');
  ok('keys: abtr_lifecycleLog SERVER_ONLY + KNOWN', keys.isServerOnly('abtr_lifecycleLog') && keys.isKnown('abtr_lifecycleLog'));
  ok('readscope: lifecycleLog yalnız admin', rs.scopeSnapshot({ abtr_lifecycleLog: '[]' }, { role: 'student', email: 's@x.az' }).abtr_lifecycleLog === undefined);
  const adm = read('Admin.dc.html');
  ok('panel: lifecycle tabı (arxiv/bərpa/silmə)', /showAdminLifecycle/.test(adm) && /_lcArchive/.test(adm) && /_lcRestore/.test(adm) && /_lcDelete/.test(adm));
  ok('panel: bağlı qeydlər silinmir deyilir + qoruma', /silinmir/.test(adm) && /maliyyə və imtahan tarixçəsi qorunur/.test(adm));
}

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
