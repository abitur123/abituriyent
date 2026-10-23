'use strict';
/* =========================================================================
   Google rol təyini — davranış testləri (loginGoogle + onboardRole)
   node server/onboarding.test.js  (müstəqil, müvəqqəti ABTR_DATA_DIR ilə)
   -------------------------------------------------------------------------
   Qeydiyyat forması rolu ötürür; Daxil ol forması rolu ötürmür → onboarding.
   Təhlükəsizlik: saxta rol AKTIV müəllim yarada bilmir; mövcud hesabın rolu
   girişdə dəyişmir; onbToken bir dəfəlikdir.
   ========================================================================= */
const os = require('os');
const path = require('path');
const fs = require('fs');

/* İzolyasiya: hər işləmədə təmiz müvəqqəti baza */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'abtr-onb-'));
process.env.ABTR_DATA_DIR = dir;

const auth = require('./auth');

let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('  ✓ ' + name); return; }
  fail++; console.log('  ✗ ' + name);
}

console.log('\nGoogle rol təyini — onboarding davranışı');
console.log('──────────────────────────────────────────────────');

/* 1) Qeydiyyat forması, müəllim → pending, sessiya yox, rol student qalır */
let r = auth.loginGoogle('t1@x.az', 'T One', { roleChoice: 'teacher', subject: 'Fizika' });
ok('müəllim (qeydiyyat) → pending, sessiya yox, role=student',
  r.ok && r.pendingTeacher === true && !r.token && r.account.role === 'student' && r.account.requestedRole === 'teacher');

/* 2) Qeydiyyat forması, tələbə → aktiv tələbə + sessiya */
r = auth.loginGoogle('s1@x.az', 'S One', { roleChoice: 'student' });
ok('tələbə (qeydiyyat) → aktiv tələbə, sessiya var',
  r.ok && !r.pendingTeacher && !!r.token && r.account.role === 'student' && r.account.status === 'active');

/* 3) Daxil ol forması (rol yox), yeni hesab → onboarding, needRole, sessiya yox */
r = auth.loginGoogle('n1@x.az', 'N One', { roleChoice: '' });
ok('rolsuz (daxil ol) → onboarding, needRole, sessiya yox',
  r.ok && r.needRole === true && !!r.onbToken && !r.token && r.account.role === 'onboarding' && r.account.status === 'onboarding');
const tok = r.onbToken;

/* 4) Onboarding seçimi: müəllim → pending (sessiya yox) */
let o = auth.onboardRole(tok, 'teacher');
ok('onboarding → müəllim: pending, sessiya yox',
  o.ok && o.pendingTeacher === true && !o.token && o.account.requestedRole === 'teacher' && o.account.role === 'student');

/* 5) onbToken bir dəfəlik — təkrar istifadə rədd */
ok('onbToken bir dəfəlik (təkrar rədd)', auth.onboardRole(tok, 'student').ok === false);

/* 6) Onboarding seçimi: tələbə → aktiv + sessiya */
let r2 = auth.loginGoogle('n2@x.az', 'N Two', { roleChoice: '' });
let o2 = auth.onboardRole(r2.onbToken, 'student');
ok('onboarding → tələbə: aktiv, sessiya var',
  o2.ok && !o2.pendingTeacher && !!o2.token && o2.account.role === 'student' && o2.account.status === 'active');

/* 7) Mövcud hesabın rolu girişdə dəyişmir (müəllim müəllim qalır) */
auth.createAccount({ email: 'tch@x.az', password: 'secret123', name: 'Teacher Real' }, 'teacher');
let e = auth.loginGoogle('tch@x.az', 'Teacher Real', { roleChoice: 'student' });   /* saxta student */
ok('mövcud müəllim Google ilə → rol dəyişmir (teacher qalır)',
  e.ok && e.account.role === 'teacher' && !!e.token);

/* 8) Saxta rol AKTIV müəllim yarada bilmir — yalnız requestedRole, heç vaxt role=teacher */
let f = auth.loginGoogle('forge@x.az', 'F', { roleChoice: 'teacher' });
ok('saxta müəllim istəyi AKTIV müəllim yaratmır (role=student, pending)',
  f.ok && f.account.role !== 'teacher' && f.pendingTeacher === true && !f.token);

/* 9) Rolu hələ seçilməmiş onboarding hesabı yenidən Google ilə gələndə yenə
      rol seçiminə düşür (sessiya verilmir) */
auth.loginGoogle('n3@x.az', 'N Three', { roleChoice: '' });   /* onboarding yaradır, seçim edilmir */
let again = auth.loginGoogle('n3@x.az', 'N Three', { roleChoice: '' });
ok('mövcud onboarding hesabı yenə needRole qaytarır (sessiya yox)',
  again.ok && again.needRole === true && !again.token && !again.account.token);

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
/* Müvəqqəti baza OS temp-dədir; store-un asinxron flush-ı ilə yarışmamaq üçün
   burada silmirik (əməliyyat sistemi təmizləyir). */
if (fail) process.exit(1);
