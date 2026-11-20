'use strict';
/* =========================================================================
   Admin RBAC — server enforcement yoxlaması (Modul 15)
   ========================================================================= */
const store = require('./store');
const perms = require('./adminperms');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nAdmin RBAC — icazə enforcement');
console.log('──────────────────────────────────────────────────');

store.runInContext(() => {
  const A = (email, role, active) => ({ email, role, active: active !== false });
  store.writeJSON('abtr_admins', [
    A('super@x.test', 'super'),
    A('exam@x.test', 'exam'),
    A('support@x.test', 'support'),
    A('off@x.test', 'exam', false)
  ], null, false);

  const me = (email, role) => ({ email, role: role || 'admin' });

  /* non-admin */
  ok('adi istifadəçi → heç nə', perms.hasPerm(me('s@x.test', 'student'), 'questions.approve') === false);

  /* siyahıda YOXDUR → super (geri-uyumlu, mövcud admin pozulmur) */
  ok('siyahıda olmayan admin → tam (questions.approve)', perms.hasPerm(me('new@x.test'), 'questions.approve') === true);
  ok('siyahıda olmayan admin → tam (users.manage)', perms.hasPerm(me('new@x.test'), 'users.manage') === true);

  /* super */
  ok('super → users.manage', perms.hasPerm(me('super@x.test'), 'users.manage') === true);
  ok('super → istənilən', perms.hasPerm(me('super@x.test'), 'anything.x') === true);

  /* exam alt-rolu */
  ok('exam → questions.approve var', perms.hasPerm(me('exam@x.test'), 'questions.approve') === true);
  ok('exam → exams.manage var', perms.hasPerm(me('exam@x.test'), 'exams.manage') === true);
  ok('exam → users.manage YOX', perms.hasPerm(me('exam@x.test'), 'users.manage') === false);

  /* support alt-rolu */
  ok('support → payments.read var', perms.hasPerm(me('support@x.test'), 'payments.read') === true);
  ok('support → questions.approve YOX', perms.hasPerm(me('support@x.test'), 'questions.approve') === false);
  ok('support → exams.manage YOX', perms.hasPerm(me('support@x.test'), 'exams.manage') === false);

  /* deaktiv alt-admin → heç nə */
  ok('deaktiv exam-admin → icazə yox', perms.hasPerm(me('off@x.test'), 'questions.approve') === false);
});

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
