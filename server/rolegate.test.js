'use strict';
/* =========================================================================
   MÜƏLLİM ROLU — qeydiyyatda VERİLMİR (10-cu qərar)
   -------------------------------------------------------------------------
   Ölçülmüşdü: müəllim hesabı /api/state ilə admin sual bankının 363 sualını
   DÜZGÜN CAVABLARI ilə alır. Qeydiyyat isə özünəxidmət idi — `role:'teacher'`
   göndərmək kifayət edirdi. Giriş e-poçt təsdiqi tələb etdiyinə və məktub
   çatmadığına görə qapı DE-FAKTO admin təsdiqi ilə bağlı idi; domen
   qoşulub məktublar çatan kimi isə öz-özünə açılacaqdı.

   İndi: hesab həmişə tələbə yaranır, müəllim istəyi yalnız qeyd olunur,
   rolu yalnız admin verir (/api/admin/set-role).
   ========================================================================= */

const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nMüəllim rolu — qeydiyyatda verilmir');
console.log('──────────────────────────────────────────────────');

const root = path.join(__dirname, '..');
const auth = fs.readFileSync(path.join(__dirname, 'auth.js'), 'utf8');
const srv = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
const bridge = fs.readFileSync(path.join(root, 'abtr-sync.js'), 'utf8');
const admin = fs.readFileSync(path.join(root, 'Admin.dc.html'), 'utf8');

/* ---------- 1. Qeydiyyat ---------- */
ok('register: rol client-dən GƏLMİR (həmişə tələbə)',
  /const role = 'student';/.test(auth)
  && auth.indexOf("const role = ['student', 'teacher'].includes(asked) ? asked : 'student';") < 0);
ok('register: müəllim istəyi qeyd olunur',
  /const requestedRole = asked === 'teacher' \? 'teacher' : '';/.test(auth)
  && /\n    requestedRole,/.test(auth));
ok('register: hesab hələ də təsdiqsiz yaranır', auth.indexOf('emailVerified: false') >= 0);
ok('createAccount (server daxili) hələ də rol təyin edə bilir — seed sınmasın',
  /function createAccount\(input, role\)[\s\S]{0,400}r\.account\.role = want;/.test(auth));

/* ---------- 2. Rol vermə marşrutu ---------- */
const route = srv.slice(srv.indexOf("if (p === '/api/admin/set-role'"), srv.indexOf("/* Admin: təsdiqlənməmiş hesabların siyahısı */"));
ok('set-role marşrutu var', route.length > 200, route.length);
ok('set-role: yalnız admin', /!me \|\| me\.role !== 'admin'[\s\S]{0,80}forbidden/.test(route));
ok('set-role: yalnız student/teacher qəbul edir (admin verilə bilmir)',
  /want !== 'teacher' && want !== 'student'[\s\S]{0,120}bad_role/.test(route));
ok('set-role: admin hesabının rolu dəyişdirilmir',
  /acc\.role === 'admin'[\s\S]{0,80}admin_account/.test(route));
ok('set-role: müəllim kodu rol veriləndə yaranır',
  /want === 'teacher' && !acc\.teacherCode[\s\S]{0,60}makeTeacherCode/.test(route));
ok('set-role: istəyi təmizləyir', /acc\.requestedRole = '';/.test(route));
ok('set-role: rol dəyişəndə AÇIQ sessiyalar bağlanır (remote-da uid üzrə)',
  /store\.dropSessionsByUid\(acc\.id\)/.test(route));
ok('set-role: uğursuz baza yazısında OK demir',
  /if \(!\(await settle\(\)\)\) return json\(res, 503/.test(route));
ok('set-role: audit jurnalına yazılır', /billing\.audit\([\s\S]{0,80}'admin_set_role'/.test(route));

/* ---------- 3. Təsdiq siyahısı ---------- */
const pend = srv.slice(srv.indexOf("if (p === '/api/admin/pending')"), srv.indexOf("if (p === '/api/admin/stats')"));
ok('pending: müəllimlik istəyən hesab e-poçtu təsdiqlənsə də siyahıda qalır',
  /requestedRole === 'teacher' && a\.role !== 'teacher'/.test(pend));
ok('pending: cavabda emailVerified və requestedRole gedir',
  /emailVerified: a\.emailVerified === true/.test(pend) && /requestedRole: a\.requestedRole/.test(pend));

/* ---------- 4. Körpü və panel ---------- */
ok('körpü: AbtrAdmin.setRole var',
  /setRole: function \(email, role\)[\s\S]{0,160}'\/admin\/set-role'/.test(bridge));
ok('panel: _admRoleDo serverə gedir və təsdiq soruşur',
  /_admRoleDo\(email, role\)[\s\S]{0,700}A\.setRole\(email, role\)/.test(admin)
  && /_admRoleDo\(email, role\)[\s\S]{0,400}window\.confirm\(/.test(admin));
ok('panel: «Müəllim et» düyməsi yalnız istək olan sətirdə görünür',
  admin.indexOf('{{ u.isTeacherReq }}') >= 0 && admin.indexOf('{{ u.makeTeacher }}') >= 0
  && /isTeacherReq: u\.requestedRole === 'teacher' && u\.role !== 'teacher'/.test(admin));
ok('panel: «Təsdiqlə» yalnız e-poçtu təsdiqlənməmişdə görünür',
  admin.indexOf('{{ u.needsVerify }}') >= 0 && /needsVerify: u\.emailVerified !== true/.test(admin));
ok('panel: müəllim istəyi siyahıda ayrıca etiketlə görünür',
  admin.indexOf("'Müəllim istəyi'") >= 0);
ok('panel: YENİ EKRAN yaradılmayıb — düymələr mövcud «E-poçt təsdiqi» ekranındadır',
  (admin.match(/showAdmVerify/g) || []).length >= 2
  && admin.indexOf('{{ admVerRows }}') >= 0);

/* ---------- 5. E-poçt təsdiqi MÜƏLLİM TƏLƏBİNİ müəllim edir ----------
   Əvvəl verify-user yalnız e-poçtu təsdiqləyirdi, rol student qalırdı —
   müəllim qeydiyyatı təsdiqlənəndən sonra da tələbə paneli açılırdı. */
const ver = srv.slice(srv.indexOf("if (p === '/api/admin/verify-user'"), srv.indexOf("if (p === '/api/admin/set-role'"));
ok('verify-user: e-poçtu təsdiqləyir', ver.indexOf('acc.emailVerified = true') >= 0);
ok('verify-user: müəllim tələbini (requestedRole) müəllim edir',
  /acc\.requestedRole === 'teacher' && acc\.role !== 'teacher'/.test(ver) && /acc\.role = 'teacher'/.test(ver));
ok('verify-user: yalnız müəllim TƏLƏBİ olanları dəyişir (tələbə student qalır)',
  ver.indexOf("acc.requestedRole === 'teacher'") >= 0);
ok('verify-user: rol dəyişəndə sessiyalar bağlanır',
  /becameTeacher[\s\S]{0,60}dropSessionsByUid/.test(ver));
/* set-role müəllim edəndə e-poçt da təsdiqlənir (login mümkün olsun) */
const sr = srv.slice(srv.indexOf("if (p === '/api/admin/set-role'"), srv.indexOf("if (p === '/api/admin/set-role'") + 1400);
ok('set-role: müəllim edəndə e-poçt da təsdiqlənir',
  /if \(!acc\.emailVerified\) \{ acc\.emailVerified = true/.test(sr));
/* Admin UI: müəllim tələbi olan hesabda təsdiq düyməsi bunu deyir */
{
  const adm = fs.readFileSync(path.join(__dirname, '..', 'Admin.dc.html'), 'utf8');
  ok('admin: müəllim tələbi üçün düymə «Müəllim kimi təsdiqlə»',
    /verifyLabel: \(u\.requestedRole === 'teacher' && u\.role !== 'teacher'\) \? 'Müəllim kimi təsdiqlə'/.test(adm)
    && /\{\{ u\.verifyLabel \}\}<\/button>/.test(adm));
}

/* ---------- Google Sign-In də eyni qapıya tabedir ---------- */
const lg = auth.slice(auth.indexOf('function loginGoogle'), auth.indexOf('function setPassword'));
ok('loginGoogle: müəllim seçimi yalnız İSTƏK (rol həmişə student)',
  /role: 'student'/.test(lg) && lg.indexOf("role: 'teacher'") < 0);
ok('loginGoogle: yeni müəllim istəyi requestedRole=teacher qeyd edir',
  /wantTeacher[\s\S]{0,160}requestedRole: 'teacher'/.test(lg));
ok('loginGoogle: müəllim istəyi gözləmədə — sessiya açılmır',
  /if \(wantTeacher\) \{[\s\S]{0,220}return \{ ok: true, pendingTeacher: true/.test(lg));
ok('loginGoogle: gözləmədə olan müəllim tələbə panelinə buraxılmır',
  /acc\.role !== 'teacher' && String\(acc\.requestedRole \|\| ''\) === 'teacher'/.test(lg));
/* ---------- Onboarding: rolsuz Google hesabı — VƏZİYYƏTSİZ imzalı token ---- */
ok('loginGoogle: rol seçilməyib → HESAB YARADILMIR, needRole + imzalı token',
  /return \{ ok: true, needRole: true, onbToken: issueOnbToken\(em, name\), isNew: true \}/.test(lg)
  && lg.indexOf("status: 'onboarding'") < 0);
ok('loginGoogle: köhnə onboarding hesabı yenə rol seçiminə yönəlir',
  /acc\.role === 'onboarding' \|\| acc\.status === 'onboarding'/.test(lg));
/* İmzalı token helperləri: HMAC + müddət yoxlaması */
const tokhelp = auth.slice(auth.indexOf('function issueOnbToken'), auth.indexOf('function loginGoogle'));
ok('onbToken HMAC ilə imzalanır, müddət tokenin içindədir',
  /createHmac\('sha256', onbSecret\(\)\)/.test(tokhelp) && /Date\.now\(\) \+ ONB_TTL_MS/.test(tokhelp));
ok('verifyOnbToken: imza timingSafeEqual + müddət yoxlanılır',
  /crypto\.timingSafeEqual/.test(auth) && /Number\(obj\.x\) < Date\.now\(\)/.test(auth));
const onb = auth.slice(auth.indexOf('function onboardRole'), auth.indexOf('function setPassword'));
ok('onboardRole: kimlik imzalı token-dən (forged rol/e-poçt yox)',
  /verifyOnbToken\(onbToken\)/.test(onb) && onb.indexOf('roleChoice.email') < 0);
ok('onboardRole: müəllim → pending, tələbə → aktiv+sessiya',
  /requestedRole = teacher \? 'teacher' : ''/.test(onb)
  && /if \(teacher\) return \{ ok: true, pendingTeacher: true/.test(onb)
  && /putSession/.test(onb));
const ga = srv.slice(srv.indexOf("if (p === '/api/auth/google'"), srv.indexOf("if (p === '/api/auth/verify'"));
ok('/api/auth/google: rol client-dən İSTƏK kimi ötürülür (roleChoice)',
  /roleChoice: \(_rc === 'teacher' \? 'teacher' : \(_rc === 'student' \? 'student' : ''\)\)/.test(ga));
ok('/api/auth/google: «silindi» qeydi təmizlənir, BLOK saxlanılır (silinib düzəlişi)',
  /\['stuDeleted', 'tchDeleted'\]\.forEach/.test(ga) && ga.indexOf('stuBlocked') < 0 && ga.indexOf('tchBlocked') < 0);
ok('/api/auth/google: rolsuz yeni hesab needRole+onbToken qaytarır (sessiya yox)',
  /if \(r\.needRole\) return json\(res, 200, \{ ok: true, needRole: true, onbToken: r\.onbToken \}\);/.test(ga));
ok('/api/auth/google: gözləmədə müəllimə sessiya/cookie verilmir',
  /if \(r\.pendingTeacher\) return json\(res, 200, \{ ok: true, needsVerification: true, pendingTeacher: true \}\);/.test(ga));
const gob = srv.slice(srv.indexOf("if (p === '/api/auth/google/onboard'"), srv.indexOf("if (p === '/api/auth/verify'"));
ok('/api/auth/google/onboard: onboardRole çağırılır, pending-ə sessiya yox',
  /auth\.onboardRole\(String\(b\.onbToken \|\| ''\), String\(b\.role \|\| ''\)\)/.test(gob)
  && /if \(r\.pendingTeacher\) return json\(res, 200, \{ ok: true, needsVerification: true, pendingTeacher: true \}\);/.test(gob));

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
