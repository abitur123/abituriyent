'use strict';
/* =========================================================================
   PLATFORMA AÇARLARI — 11-ci qərar
   -------------------------------------------------------------------------
   Admin panelindəki dörd açardan heç biri server tərəfindən oxunmurdu.
   `regOpen` və `maintenance` əvvəl real edilmişdi. Qalan ikisi:

     · «Müəllim təsdiqi tələb olunur» — artıq HƏMİŞƏ qüvvədədir, çünki
       qeydiyyat müəllim rolu vermir (10-cu qərar). Açar söndürülə bilməz,
       yoxsa panel yenə yalan danışardı («söndürdüm, amma heç nə dəyişmədi»).
     · «E-poçt bildirişləri» — serverdə OXUNAN bayraqdır (notifyAllowed) və
       /api/health cavabında görünür. Bu gün kəsdiyi məktub yoxdur: mövcud
       iki məktub (hesab təsdiqi, parol bərpası) TRANZAKSİYA məktubudur və
       qəsdən bu açardan asılı deyil.
   ========================================================================= */

const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nPlatforma açarları — tApprove və notifEmail');
console.log('──────────────────────────────────────────────────');

const root = path.join(__dirname, '..');
const srv = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
const admin = fs.readFileSync(path.join(root, 'Admin.dc.html'), 'utf8');

/* ---------- notifEmail: serverdə oxunur ---------- */
ok('notifyAllowed() var və açarı oxuyur',
  /function notifyAllowed\(\) \{ return platformSet\(\)\.notifEmail !== false; \}/.test(srv));
ok('dəyər yoxdursa davranış dəyişmir (yalnız açıq-aşkar false bağlayır)',
  srv.indexOf("platformSet().notifEmail !== false") >= 0
  && srv.indexOf("platformSet().notifEmail === true") < 0);
ok('vəziyyət /api/health (admin) cavabında görünür',
  /platform: \{[\s\S]{0,300}notifEmail: notifyAllowed\(\)/.test(srv));
ok('health-də digər açarların da həqiqi vəziyyəti var',
  /platform: \{[\s\S]{0,200}regOpen: platformSet\(\)\.regOpen !== false/.test(srv)
  && /platform: \{[\s\S]{0,260}maintenance: platformSet\(\)\.maintenance === true/.test(srv));
ok('health-də tApprove «always» kimi göstərilir',
  /tApprove: 'always'/.test(srv));

/* ---------- tranzaksiya məktubları açardan ASILI DEYİL ---------- */
const verify = fs.readFileSync(path.join(__dirname, 'verify.js'), 'utf8');
const pwreset = fs.readFileSync(path.join(__dirname, 'pwreset.js'), 'utf8');
ok('hesab təsdiqi məktubu açardan asılı deyil (qeydiyyat bağlanmasın)',
  verify.indexOf('notifEmail') < 0 && verify.indexOf('notifyAllowed') < 0);
ok('parol bərpası məktubu açardan asılı deyil (giriş bərpası bağlanmasın)',
  pwreset.indexOf('notifEmail') < 0 && pwreset.indexOf('notifyAllowed') < 0);

/* ---------- tApprove: söndürülməz ---------- */
const row = admin.slice(admin.indexOf("const admPlatToggles = ["), admin.indexOf("const _plansArr"));
ok('panel: tApprove sətri kilidlidir', /k:'tApprove'[^\n]*lock:true/.test(row), row.length);
ok('panel: kilidli açar həmişə açıq və basılmaz',
  /x\.lock[\s\S]{0,140}on:true, toggle:\(\) => \{\}/.test(row));
ok('panel: kilidsiz açarlar əvvəlki kimi işləyir (regOpen, maintenance, notifEmail)',
  /: \{ \.\.\.x, \.\.\._admSw\(x\.k, !!_admSet\[x\.k\]\) \}\)\)/.test(row)
  && /k:'regOpen'/.test(row) && /k:'maintenance'/.test(row) && /k:'notifEmail'/.test(row));
ok('panel: izah artıq «admin təsdiqindən keçir» yox, «həmişə qüvvədədir» deyir',
  row.indexOf('Həmişə qüvvədədir — müəllim rolunu yalnız admin verir') >= 0
  && row.indexOf("desc:'Yeni müəllim admin təsdiqindən keçir'") < 0);
ok('panel: yalnız tApprove kilidlidir', (row.match(/lock:true/g) || []).length === 1);

/* ---------- kilidin arxasındakı həqiqət ---------- */
const auth = fs.readFileSync(path.join(__dirname, 'auth.js'), 'utf8');
ok('kilid doğrudur: qeydiyyat müəllim rolu vermir', /const role = 'student';/.test(auth));
ok('kilid doğrudur: rolu yalnız admin marşrutu verir',
  srv.indexOf("if (p === '/api/admin/set-role' && method === 'POST')") >= 0);

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
