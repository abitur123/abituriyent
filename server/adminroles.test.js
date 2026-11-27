'use strict';
/* =========================================================================
   PART 22 — Admin istifadəçiləri & rol idarəetməsi
   -------------------------------------------------------------------------
   Ən kritik: (1) privilege escalation — naməlum/silinmiş rol TAM icazə
   vermir; (2) xüsusi rol icazələri resolver; (3) fərdi override; (4) son
   super admin qoruması; (5) abtr_admins/abtr_adminRoles yazısı yalnız
   admins.manage ilə.
   ========================================================================= */
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

console.log('\n  Admin rolları & icazələr (PART 22)\n  ' + '─'.repeat(52));

/* === adminperms: məntiq (store-u saxtalaşdıraraq) === */
{
  const store = require('./store');
  const ap = require('./adminperms');
  const origReadJSON = store.readJSON;
  function withStore(map, fn) {
    store.readJSON = (k, def) => (k in map ? map[k] : def);
    try { return fn(); } finally { store.readJSON = origReadJSON; }
  }
  const SUPER = { role:'admin', email:'boss@x.az' };
  const SUP2 = { role:'admin', email:'boss2@x.az' };
  const SUPP = { role:'admin', email:'help@x.az' };
  const CUST = { role:'admin', email:'mkt@x.az' };

  /* Siyahıda yoxdursa → super (geri-uyumluluq) */
  withStore({ abtr_admins: [] }, () => {
    ok('overlay-də olmayan admin → tam icazə (geri-uyumluluq)', ap.adminPerms(SUPER) === '*');
  });

  const overlay = [
    { email:'boss@x.az', role:'super', active:true },
    { email:'boss2@x.az', role:'super', active:true },
    { email:'help@x.az', role:'support', active:true },
    { email:'mkt@x.az', role:'cr_1', active:true },
    { email:'ghost@x.az', role:'cr_DELETED', active:true } /* silinmiş rola bağlı */
  ];
  const roles = [{ id:'cr_1', name:'Marketinq', perms:['users.read','reports.export'] }];

  withStore({ abtr_admins: overlay, abtr_adminRoles: roles }, () => {
    ok('super → tam', ap.adminPerms(SUPER) === '*');
    ok('support → yalnız öz icazələri (exams.manage YOX)',
      ap.hasPerm(SUPP, 'users.read') && !ap.hasPerm(SUPP, 'exams.manage'));
    ok('xüsusi rol (cr_1) → seçilmiş icazələr',
      ap.hasPerm(CUST, 'users.read') && ap.hasPerm(CUST, 'reports.export') && !ap.hasPerm(CUST, 'payments.refund'));
    /* ESKALASIYA DÜZƏLİŞİ: naməlum/silinmiş rol id → BOŞ, '*' DEYİL */
    const ghost = { role:'admin', email:'ghost@x.az' };
    ok('silinmiş/naməlum rola bağlı admin → TAM icazə YOX (escalation fix)', ap.adminPerms(ghost) !== '*');
    ok('silinmiş rola bağlı admin → heç bir icazə', !ap.hasPerm(ghost, 'users.read') && !ap.hasPerm(ghost, 'admins.manage'));
    ok('admin/rol idarəetməsi YALNIZ super (grant oluna bilməz)', ap.canManageAdmins(SUPER) && !ap.canManageAdmins(SUPP) && !ap.canManageAdmins(CUST));
  });
  /* admins.manage artıq GRANT OLUNAN icazə DEYİL: kataloqda yoxdur, və
     override ilə verilsə belə idarəetmə açmır (yalnız super). */
  ok('PERM_CATALOG admins.manage-i TƏKLİF ETMİR', ap.PERM_CATALOG.indexOf('admins.manage') < 0);
  withStore({ abtr_admins: [{ email:'boss@x.az', role:'super', active:true }, { email:'help@x.az', role:'support', active:true, permsAdd:['admins.manage'] }] }, () => {
    ok('override ilə admins.manage verilsə belə idarəetmə AÇILMIR', !ap.canManageAdmins(SUPP));
  });

  /* ANTI-LOCKOUT: overlay-də HEÇ BİR aktiv super yoxdursa (owner özünü aşağı
     salıb), cari admin super sayılır — permanent self-lockout qarşısı. */
  withStore({ abtr_admins: [{ email:'help@x.az', role:'support', active:true }] }, () => {
    ok('başqa aktiv super YOXDURSA → cari admin super (anti-lockout)', ap.adminPerms(SUPP) === '*' && ap.canManageAdmins(SUPP));
  });
  withStore({ abtr_admins: [{ email:'boss@x.az', role:'super', active:true }, { email:'help@x.az', role:'support', active:true }] }, () => {
    ok('başqa aktiv super VARSA → alt-admin super DEYİL (anti-lockout tətbiq olunmur)', ap.adminPerms(SUPP) !== '*' && !ap.canManageAdmins(SUPP));
  });
  withStore({ abtr_admins: [{ email:'boss@x.az', role:'super', active:false }, { email:'help@x.az', role:'support', active:true }] }, () => {
    ok('yalnız DEAKTİV super varsa → cari admin super (anti-lockout)', ap.adminPerms(SUPP) === '*');
  });

  /* Fərdi override: permsAdd / permsRemove */
  withStore({ abtr_admins: [{ email:'boss@x.az', role:'super', active:true }, { email:'help@x.az', role:'support', active:true, permsAdd:['reports.export'], permsRemove:['payments.read'] }] }, () => {
    ok('override permsAdd işləyir', ap.hasPerm(SUPP, 'reports.export'));
    ok('override permsRemove işləyir', !ap.hasPerm(SUPP, 'payments.read') && ap.hasPerm(SUPP, 'users.read'));
  });

  /* active:false (super olmayan) → icazəsiz */
  withStore({ abtr_admins: [{ email:'help@x.az', role:'support', active:false }] }, () => {
    ok('deaktiv alt-admin → icazə yoxdur', ap.adminPerms(SUPP).size === 0 && ap.adminPerms(SUPP) !== '*');
  });

  /* Son super qoruması */
  ok('activeSuperCount 2 super sayır', ap.activeSuperCount(overlay) === 2);
  ok('activeSuperCount deaktiv superu saymır', ap.activeSuperCount([{ role:'super', active:false }]) === 0);
  ok('PERM_CATALOG genişləndirilib (≥26 icazə)', ap.PERM_CATALOG.length >= 26);
  ok('yeni icazələr kataloqda var', ['subscriptions.manage','commissions.manage','expenses.manage','finance.read','questions.create','regrade.approve','topics.manage','teachers.manage','notifications.send','platform.flags','audit.view','backup.manage','imports.run','ai.configure','users.suspend','users.verify'].every(p=>ap.PERM_CATALOG.indexOf(p)>=0));
  ok('admins.manage HƏLƏ də kataloqda YOX (super-only qorunur)', ap.PERM_CATALOG.indexOf('admins.manage') < 0);
  withStore({ abtr_admins: [{ email:'boss@x.az', role:'super', active:true }, { email:'fin@x.az', role:'finance', active:true }] }, () => {
    const FIN = { role:'admin', email:'fin@x.az' };
    ok('finance rolu yeni icazələri alır (subscriptions/commissions/finance.read)',
      ap.hasPerm(FIN,'subscriptions.manage') && ap.hasPerm(FIN,'commissions.manage') && ap.hasPerm(FIN,'finance.read') && !ap.hasPerm(FIN,'exams.manage'));
  });
  withStore({ abtr_admins: [{ email:'boss@x.az', role:'super', active:true }, { email:'ex@x.az', role:'exam', active:true }] }, () => {
    const EX = { role:'admin', email:'ex@x.az' };
    ok('exam rolu yeni icazələri alır (regrade/topics/questions.create)',
      ap.hasPerm(EX,'regrade.approve') && ap.hasPerm(EX,'topics.manage') && ap.hasPerm(EX,'questions.create') && !ap.hasPerm(EX,'payments.refund'));
  });

  /* Round-trip: yeni admin əlavə formasının seçimi (diff) → server effektiv icazə */
  const SEL = new Set(['users.read', 'reports.export']); /* super adminin əl ilə seçdiyi icazələr */
  const _b = new Set(ap.ROLE_PERMS.support);             /* əlavə formasının şablon bazası */
  const entry = { email:'yeni@x.az', role:'support', active:true,
    permsAdd:[...SEL].filter(p=>!_b.has(p)), permsRemove:[..._b].filter(p=>!SEL.has(p)) };
  const ME = { role:'admin', email:'yeni@x.az' };
  withStore({ abtr_admins: [{ email:'boss@x.az', role:'super', active:true }, entry] }, () => {
    ok('round-trip: seçilən icazələr serverdə TAM verilir', ap.hasPerm(ME,'users.read') && ap.hasPerm(ME,'reports.export'));
    ok('round-trip: seçilməyən icazələr serverdə verilmir',
      !ap.hasPerm(ME,'support.reply') && !ap.hasPerm(ME,'payments.read') && !ap.hasPerm(ME,'exams.manage'));
    ok('round-trip: yeni admin idarəetmə aça bilmir', !ap.canManageAdmins(ME));
  });
}

/* === keys/readscope: açar qeydiyyatı + gizlilik === */
{
  const keys = require('./keys');
  const rs = require('./readscope');
  ok('abtr_adminRoles tanınır + yalnız admin yazır',
    keys.isKnown('abtr_adminRoles') && keys.canWrite('abtr_adminRoles','admin') && !keys.canWrite('abtr_adminRoles','teacher'));
  const SNAP = { abtr_adminRoles: JSON.stringify([{ id:'cr_1', name:'Marketinq', perms:['users.read'] }]) };
  ok('tələbə xüsusi rolları GÖRMÜR', rs.scopeSnapshot(SNAP, { role:'student', email:'s@x.az' }).abtr_adminRoles === undefined);
  ok('admin xüsusi rolları görür', rs.scopeSnapshot(SNAP, { role:'admin', email:'a@x.az' }).abtr_adminRoles !== undefined);
}

/* === server guard mənbəsi (statik) === */
{
  const srv = read('server/server.js');
  ok('server: abtr_admins/abtr_adminRoles guard-ı var', /k === 'abtr_admins' \|\| k === 'abtr_adminRoles'/.test(srv));
  ok('server: admins.manage tələb olunur', /canManageAdmins\(me\)/.test(srv) && /forbidden_perm/.test(srv));
  ok('server: son super qoruması (last_super)', /activeSuperCount\(inc\) < 1/.test(srv) && /last_super/.test(srv));
  /* Yeni icazələrin REAL enforcement-i */
  ok('server: set-sub → subscriptions.manage', /subscriptions\.manage/.test(srv));
  ok('server: verify-user → users.verify', /hasPerm\(me, 'users\.verify'\)/.test(srv));
}

/* === Client PERMS ↔ server PERM_CATALOG eyniliyi (drift qarşısı) === */
{
  const ap = require('./adminperms');
  const adm = read('Admin.dc.html');
  const block = (adm.match(/const PERMS = \[([\s\S]*?)\];/) || [])[1] || '';
  const clientIds = (block.match(/id:'([^']+)'/g) || []).map(s => s.slice(4, -1));
  const cat = ap.PERM_CATALOG.slice().sort().join(',');
  const cli = clientIds.slice().sort().join(',');
  ok('client PERMS === server PERM_CATALOG (sinxron)', cat === cli, { server:cat, client:cli });
}

/* === panel UI mənbəsi === */
{
  const adm = read('Admin.dc.html');
  ok('panel: xüsusi rol yaratma (createRole + abtr_adminRoles)', /createRole/.test(adm) && /abtr_adminRoles/.test(adm));
  ok('panel: icazə seçimi (admPermOpts) + ad (setRoleName)', /admPermOpts/.test(adm) && /setRoleName/.test(adm));
  ok('panel: xüsusi rollar daxili rollarla birləşir', /_BUILTIN_ROLES/.test(adm) && /_customCards/.test(adm));
  ok('panel: xüsusi rol silinə bilir (delRole)', /delRole/.test(adm));
  ok('panel: fərdi icazə redaktoru (permOpts + togglePermEdit)', /togglePermEdit/.test(adm) && /permOpts/.test(adm) && /_diffFromBase/.test(adm));
  ok('panel: fərdi override minimal diff kimi saxlanılır (permsAdd/permsRemove)', /permsAdd, permsRemove/.test(adm) && /resetPerms/.test(adm));
  ok('panel: köhnə «yalnız interfeys» qeydi yenilənib (serverdə yoxlanılır)', /adminperms\.js/.test(adm) && !/yalnız interfeys səviyyəsindədir/.test(adm));
  ok('panel: idarəetmə yalnız super-ə (admCanManage/_iAmSuper gate)', /admCanManage/.test(adm) && /_iAmSuper/.test(adm));
  ok('panel: qeyri-super üçün bildiriş + save guard', /admNotSuper/.test(adm) && /if \(!_iAmSuper\) return/.test(adm));
  ok('panel: icazə kataloqunda admins.manage TƏKLİF olunmur', adm.indexOf("id:'admins.manage'") < 0);
  /* PART 29 — nav icazə süzgəci + istifadə olunan icazələr kataloqda var (drift yox) */
  ok('panel: nav icazə süzgəci (_myAdminPerms + _navPerm)', /_myAdminPerms/.test(adm) && /_navPerm = \{/.test(adm) && /navDefs\.filter/.test(adm));
  {
    const _ap = require('./adminperms');
    const seg = adm.slice(adm.indexOf('_navPerm = {'), adm.indexOf('_navPerm = {') + 300);
    const used = [...seg.matchAll(/'([a-z]+\.[a-z]+)'/g)].map(m => m[1]);
    const unknown = used.filter(pp => _ap.PERM_CATALOG.indexOf(pp) < 0);
    ok('nav süzgəcdəki icazələr server kataloqunda var (drift yox)', unknown.length === 0, unknown);
  }
  /* Client ROLE_PERMS (nav üçün) server ROLE_PERMS ilə uyğun (finance nümunəsi) */
  ok('client nav finance icazələri server ilə uyğun', /finance:\['payments\.read','payments\.refund','subscriptions\.manage'/.test(adm));
  /* Yeni admin əlavə formasında fərdi icazə seçimi */
  ok('panel: əlavə formasında icazə seçimi (admAddPermOpts)', /admAddPermOpts/.test(adm) && /_basePerms/.test(adm));
  ok('panel: super şablonu = bütün icazələr (admAddIsSuper)', /admAddIsSuper/.test(adm));
  ok('panel: addAdmin seçilmiş icazələri diff kimi saxlayır', /role:baseRole, active:true, permsAdd:diff\.permsAdd, permsRemove:diff\.permsRemove/.test(adm) && /_diffFromBase\(baseRole, new Set\(sel\)\)/.test(adm));
}

/* === Fərdi diff məntiqi (minimal permsAdd/permsRemove) === */
{
  const base = ['users.read', 'support.reply'];
  function diff(effSet) { const b = new Set(base);
    return { permsAdd:[...effSet].filter(p=>!b.has(p)), permsRemove:[...b].filter(p=>!effSet.has(p)) }; }
  const d1 = diff(new Set(['users.read', 'support.reply', 'reports.export']));
  ok('bazaya icazə əlavəsi → permsAdd', d1.permsAdd.length===1 && d1.permsAdd[0]==='reports.export' && d1.permsRemove.length===0);
  const d2 = diff(new Set(['users.read']));
  ok('bazadan icazə çıxma → permsRemove', d2.permsRemove.length===1 && d2.permsRemove[0]==='support.reply' && d2.permsAdd.length===0);
  const d3 = diff(new Set(base));
  ok('baza ilə eyni → boş diff (rola sıfırla)', d3.permsAdd.length===0 && d3.permsRemove.length===0);
}

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
