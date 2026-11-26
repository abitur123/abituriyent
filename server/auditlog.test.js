'use strict';
/* =========================================================================
   PART 23 — Audit jurnalının genişləndirilməsi
   -------------------------------------------------------------------------
   Dublikat sistem YOX — mövcud abtr_subAudit + billing.audit genişləndirildi:
   zəngin sahələr (id/actor/module/target/status/before-after/meta), uğursuz
   əməliyyat, tarixçə qorunması (cap 300→10000), append-only (SERVER_ONLY).
   ========================================================================= */
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

console.log('\n  Audit jurnalı (PART 23)\n  ' + '─'.repeat(52));

/* === Event strukturu + append-only (store saxtalaşdırılır) === */
{
  const store = require('./store');
  const ledger = require('./ledger');
  const saved = {};
  const origRead = store.readJSON, origSave = ledger.save;
  store.readJSON = (k, def) => (k in saved ? saved[k] : def);
  ledger.save = (kind, list) => { saved['abtr_subAudit'] = list; };
  delete require.cache[require.resolve('./billing')];
  const billing = require('./billing');

  const r1 = billing.audit('boss@x.az', 'help@x.az', 'admin_set_role', { role:'support' }, { role:'exam' },
    { module:'roles', targetType:'admin', targetId:'u:help@x.az', targetName:'Kömək', meta:{ by:'boss@x.az' } });
  ok('audit zəngin sahələri saxlayır (id/actor/module/target/status)',
    r1.id && r1.actorEmail==='boss@x.az' && r1.module==='roles' && r1.targetId==='u:help@x.az' && r1.status==='success');
  ok('before/after dəyərləri saxlanılır', r1.oldValue && r1.oldValue.role==='support' && r1.newValue.role==='exam');
  ok('meta saxlanılır', r1.meta && r1.meta.by==='boss@x.az');

  const r2 = billing.auditFail('help@x.az', 'abtr_admins', 'admin_manage_denied', 'super admin deyil', { module:'roles' });
  ok('uğursuz əməliyyat status=failed + details', r2.status==='failed' && r2.details==='super admin deyil');

  /* Geri-uyumluluq: köhnə 5-arqumentli çağırış */
  const r3 = billing.audit('system', 'u@x.az', 'password_reset', null, null);
  ok('köhnə çağırış (opts yox) hələ işləyir', r3.status==='success' && r3.action==='password_reset' && r3.id);

  /* Append: ən yeni başda, köhnələr qalır */
  const list = saved['abtr_subAudit'];
  ok('append-only: ən yeni başda, əvvəlkilər qorunur', Array.isArray(list) && list.length>=3 && list[0].action==='password_reset');
  ok('hər yazının unikal id-si var', new Set(list.map(x=>x.id)).size === list.length);

  store.readJSON = origRead; ledger.save = origSave;
  ok('billing.auditFail ixrac olunur', typeof billing.auditFail === 'function');
}

/* === Retention: kiçik «arbitrary» hədd yoxdur === */
{
  const ledger = require('./ledger');
  ok('audit retention 300 deyil (tarixçə qorunur)', ledger.LIMITS.audit >= 5000);
}

/* === Append-only / giriş məhdudiyyəti === */
{
  const keys = require('./keys');
  const rs = require('./readscope');
  ok('abtr_subAudit SERVER_ONLY — admin birbaşa yaza/silə bilməz',
    keys.isServerOnly('abtr_subAudit') && !keys.canWrite('abtr_subAudit','admin'));
  const SNAP = { abtr_subAudit: JSON.stringify([{ id:'a1', admin:'boss@x.az', action:'refund' }]) };
  ok('audit yalnız admin oxuya bilər (tələbə yox)',
    rs.scopeSnapshot(SNAP, {role:'admin',email:'a@x.az'}).abtr_subAudit !== undefined &&
    rs.scopeSnapshot(SNAP, {role:'student',email:'s@x.az'}).abtr_subAudit === undefined);
}

/* === Server: uğursuz admin-idarəetmə cəhdi audit-ə düşür === */
{
  const srv = read('server/server.js');
  ok('server: super olmayan idarəetmə cəhdi auditFail-ə yazılır', /auditFail\([^)]*admin_manage_denied/.test(srv));
  ok('server: son-super rədd audit-ə düşür', /last_super_blocked/.test(srv));
}

/* === Client + UI mənbəsi === */
{
  const dl = read('data-layer.js');
  ok('client AbtrAudit zəngin sahələr + cap 10000', /targetType:o\.targetType/.test(dl) && /slice\(0,10000\)/.test(dl));
  const adm = read('Admin.dc.html');
  ok('UI: filtrlər (axtarış/modul/status/tarix)', /setAudQ/.test(adm) && /audModuleOpts/.test(adm) && /audStatusOpts/.test(adm) && /setAudFrom/.test(adm));
  ok('UI: pagination', /audPageNext/.test(adm) && /audPageLabel/.test(adm));
  ok('UI: detal görünüşü + status badge', /openAudDetail/.test(adm) && /statusLabel/.test(adm));
  ok('UI: insan-oxunaqlı əməl etiketləri (humanAction)', /humanAction/.test(adm));
}

/* === Filtr məntiqi simulyasiyası === */
{
  const rows = [
    { admin:'boss@x.az', action:'refund', module:'billing', status:'success', at:'2026-02-10T10:00:00Z', target:'a@x.az' },
    { admin:'help@x.az', action:'admin_manage_denied', module:'roles', status:'failed', at:'2026-02-15T10:00:00Z', target:'abtr_admins' },
    { admin:'boss@x.az', action:'exam_cancel', module:'exams', status:'success', at:'2026-03-01T10:00:00Z', target:'İmtahan 1' }
  ];
  const dayOf = (iso)=>{const d=new Date(iso);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
  const flt = (q,mod,st,from,to)=>rows.filter(r=>{
    if(mod!=='all'&&r.module!==mod)return false; if(st!=='all'&&r.status!==st)return false;
    if(from||to){const dd=dayOf(r.at);if(from&&dd<from)return false;if(to&&dd>to)return false;}
    if(q){const hay=[r.admin,r.action,r.target].join(' ').toLowerCase();if(hay.indexOf(q)<0)return false;} return true;});
  ok('status filtri (failed) yalnız uğursuzları verir', flt('','all','failed','','').length===1);
  ok('modul filtri (roles) süzür', flt('','roles','all','','').length===1);
  ok('tarix aralığı (fevral) süzür', flt('','all','all','2026-02-01','2026-02-28').length===2);
  ok('axtarış (refund) süzür', flt('refund','all','all','','').length===1);
}

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
