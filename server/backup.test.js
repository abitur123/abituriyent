'use strict';
/* =========================================================================
   PART 26 — Ehtiyat nüsxə & bərpa (nüvə testi)
   Snapshot dəqiqliyi, verify, bərpa planı, DÜRÜST provayder info, qarışıqlıq.
   ========================================================================= */
const B = require('./backup');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\n  Ehtiyat nüsxə & bərpa (PART 26)\n  ' + '─'.repeat(52));

/* === 1) build: yalnız abtr_* açarlar, metadata dəqiq === */
{
  const g = { abtr_qbank: '[1,2]', abtr_results: '[]', other_key: 'x', sessions: 'y' };
  const snap = B.build(g, 'file');
  ok('yalnız abtr_* açarlar daxil edilir', snap.keyCount === 2 && ('abtr_qbank' in snap.keys) && !('other_key' in snap.keys));
  ok('tip və versiya təyin olunur', snap.type === 'abtr-kv-snapshot' && snap.v === 1);
  ok('bytes hesablanır', snap.bytes > 0);
  ok('tarix (at) ISO', /^\d{4}-\d{2}-\d{2}T/.test(snap.at));
}

/* === 2) verify: etibarlı snapshot keçir === */
{
  const snap = B.build({ abtr_qbank: '[]' }, 'file');
  const v = B.verify(snap);
  ok('etibarlı snapshot → valid', v.valid === true && v.keyCount === 1 && v.errors.length === 0);
}

/* === 3) verify: pozuq snapshot rədd === */
{
  ok('yanlış tip → invalid', B.verify({ type: 'nope', v: 1, keys: { abtr_x: 'a' } }).valid === false);
  ok('string olmayan dəyər → invalid', B.verify({ type: B.SNAP_TYPE, v: 1, keys: { abtr_x: 123 } }).valid === false);
  ok('abtr_* olmayan açar → invalid', B.verify({ type: B.SNAP_TYPE, v: 1, keys: { evil: 'a' } }).valid === false);
  ok('boş snapshot → invalid', B.verify({ type: B.SNAP_TYPE, v: 1, keys: {} }).valid === false);
  ok('obyekt deyil → invalid', B.verify(null).valid === false);
}

/* === 4) restorePlan: yeni vs üzərinə-yazılan (şəffaf, səssiz deyil) === */
{
  const current = { abtr_a: '1', abtr_b: '2', abtr_c: '3' };
  const snap = B.build({ abtr_b: '2', abtr_c: 'DƏYİŞİK', abtr_d: 'yeni' }, 'file');
  const plan = B.restorePlan(current, snap);
  ok('yeni açar (abtr_d) → add', plan.add.indexOf('abtr_d') >= 0 && plan.addCount === 1);
  ok('dəyişən açar (abtr_c) → replace (üzərinə yazılacaq)', plan.replace.indexOf('abtr_c') >= 0 && plan.replaceCount === 1);
  ok('eyni açar (abtr_b) → unchanged', plan.unchanged.indexOf('abtr_b') >= 0);
  ok('plan cəmi düz', plan.total === 3);
}

/* === 5) providerInfo DÜRÜST — Supabase panel backup YARATMIR === */
{
  const sup = B.providerInfo(true);
  ok('supabase: panel TAM db backup yarada bilmir', sup.panelCanBackupDb === false && sup.mode === 'supabase');
  ok('supabase: avtomatik backup plandan asılı (uydurma yox)', sup.autoBackup === 'provider-plan-dependent' && sup.pitr === 'provider-plan-dependent');
  ok('supabase: izah dashboard-a yönləndirir', /dashboard/i.test(sup.note) && /plan/i.test(sup.note));
  const file = B.providerInfo(false);
  ok('fayl: avtomatik backup YOXDUR (dürüst)', file.autoBackup === 'none' && file.panelCanBackupDb === true);
}

/* === 6) round-trip === */
{
  const snap = B.build({ abtr_qbank: '[{"a":1}]', abtr_subs: '{}' }, 'supabase');
  const back = JSON.parse(JSON.stringify(snap)); /* fayl kimi serializasiya */
  ok('endirilmiş snapshot yenidən yoxlanılır', B.verify(back).valid === true && B.restorePlan({}, back).addCount === 2);
}

/* === 7) İnteqrasiya: endpointlər, təsdiq, açar, panel === */
{
  const fs = require('fs'); const path = require('path');
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const srv = read('server/server.js');
  ok('server: backup endpointləri backup.manage ilə', /backup\/status'[\s\S]{0,160}hasPerm\(me, 'backup\.manage'\)/.test(srv) && /backup\/restore'[\s\S]{0,180}hasPerm\(me, 'backup\.manage'\)/.test(srv));
  ok('server: restore AÇIQ TƏSDİQ tələb edir (confirm + ifadə)', /confirm !== true/.test(srv) && /confirmPhrase/.test(srv) && /confirm_required/.test(srv));
  ok('server: status REAL log oxuyur (saxta qeyd yox — yoxdursa null)', /lastBackup: lastBackup \?/.test(srv) && /kind === 'backup'/.test(srv));
  ok('server: restore abtr_backupLog-a REAL hadisə yazır', /kind: 'restore'/.test(srv) && /abtr_backupLog/.test(srv));
  const keys = require('./keys'); const rs = require('./readscope');
  ok('keys: abtr_backupLog SERVER_ONLY + KNOWN', keys.isServerOnly('abtr_backupLog') && keys.isKnown('abtr_backupLog'));
  ok('readscope: backupLog yalnız admin', rs.scopeSnapshot({ abtr_backupLog: '[]' }, { role: 'teacher', email: 't@x.az' }).abtr_backupLog === undefined);
  const adm = read('Admin.dc.html');
  ok('panel: ehtiyat nüsxə tabı + endirmə/bərpa', /showAdminBackup/.test(adm) && /_backupDownload/.test(adm) && /_backupRestore/.test(adm));
  ok('panel: bərpa təsdiq ifadəsi (BƏRPA ET) + dağıdıcı xəbərdarlıq', /BƏRPA ET/.test(adm) && /dağıdıcı/.test(adm));
  ok('panel: provayder statusu dürüst göstərilir (bkNote)', /bkNote/.test(adm) && /parol hash-ları daxil deyil/.test(adm));
}

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
