'use strict';
/* =========================================================================
   abtr_admin.adminUsers — TƏK MƏNBƏ (9-cu qərarın araşdırması)
   -------------------------------------------------------------------------
   Araşdırmanın nəticəsi: admin panelində «İstifadəçilər» cədvəlinin MARKUP-u
   yoxdur. Admin.dc.html həmin ekran üçün məntiq saxlayır (adminUsers state-i,
   axtarış, abunə dialoqu), amma şablonda nə `{{ adminUsers }}`, nə
   `{{ userSearch }}`, nə də `{{ adminStats }}` işlənir. Markup Student və
   Teacher panellərində qalıb, orada isə `isAdmin: scr==='admin'` şərti
   altındadır və həmin panellərdə `screen` heç vaxt 'admin' olmur.
   Görünən idarəetmə «Tələbələr»/«Müəllimlər» tablarındadır: onlar artıq
   abtr_users-dən qurulur (_accounts) və abunə düyməsi /api/admin/set-sub-a
   gedir (_subCtl). Ona görə ekrana yeni məntiq bağlanmadı.

   Bu testin qoruduğu FAKTİKİ düzəliş: siyahı yalnız abtr_users-də saxlanılır.
   Server onu oxunuşda qurur; panel snapshot-ı geri yazanda isə siyahı
   abtr_admin-in içinə düşür və ikinci, köhnələn nüsxə yaranırdı.
   ========================================================================= */

const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nadminUsers — tək mənbə (abtr_users)');
console.log('──────────────────────────────────────────────────');

const root = path.join(__dirname, '..');
const admin = fs.readFileSync(path.join(root, 'Admin.dc.html'), 'utf8');
const srv = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
const scope = fs.readFileSync(path.join(__dirname, 'readscope.js'), 'utf8');

/* ---------- 1. Yazı yolu ---------- */
ok('panel: saveAdmin snapshot-dakı adminUsers-i geri göndərmir',
  /this\.ADMIN_KEYS\.forEach\(k => \{ out\[k\] = s\[k\]; \}\);[\s\S]{0,400}delete out\.adminUsers;/.test(admin));
ok('panel: ADMIN_KEYS-də adminUsers yoxdur',
  /ADMIN_KEYS = \[[^\]]*\]/.exec(admin)[0].indexOf('adminUsers') < 0);
ok('server: abtr_admin yazısından adminUsers kəsilir',
  /k === 'abtr_admin'[\s\S]{0,400}delete o\.adminUsers;/.test(srv));

/* ---------- 2. Oxuma yolu ---------- */
ok('server: admin üçün siyahı abtr_users-dən qurulur',
  scope.indexOf('out.adminUsers = Array.isArray(u) ? u : (out.adminUsers || []);') >= 0);
ok('server: müəllim üçün siyahı daraldılır (adminSlice)',
  /function adminSlice[\s\S]{0,700}teacherUsers\(src, email, mine\) : publicUsers\(src, email\)/.test(scope));

/* ---------- 3. Serverin kəsmə məntiqi — davranış ---------- */
const m = /if \(k === 'abtr_admin' && typeof patch\[k\] === 'string'[\s\S]*?\n      \}/.exec(srv);
ok('server: kəsmə bloku fayldan çıxarıla bilir', !!m);
if (m) {
  const run = new Function('k', 'patch', m[0] + '\n  return patch[k];');
  const withUsers = JSON.stringify({ adminMats: [1], adminUsers: [{ email: 'a@b.c' }, { email: 'd@e.f' }] });
  const out = JSON.parse(run('abtr_admin', { abtr_admin: withUsers }));
  ok('server: adminUsers yazıdan silinir', out.adminUsers === undefined, out);
  ok('server: digər sahələr toxunulmaz qalır', JSON.stringify(out.adminMats) === '[1]', out);
  const other = JSON.stringify({ adminUsers: [1] });
  ok('server: başqa açar toxunulmur', run('abtr_qbank', { abtr_qbank: other }) === other);
  const broken = '{"adminUsers":[';
  ok('server: pozuq JSON olduğu kimi ötürülür (yazı aşağıda rədd olunur)',
    run('abtr_admin', { abtr_admin: broken }) === broken);
  const arr = '[1,2]';
  ok('server: massiv formasında dəyər dəyişdirilmir', run('abtr_admin', { abtr_admin: arr }) === arr);
}

/* ---------- 4. Görünən ekranlar onsuz da canlıdır ---------- */
ok('panel: «Tələbələr» siyahısı abtr_users-dən qurulur',
  /get TEACHER_STUDENTS\(\) \{[\s\S]{0,200}this\._accounts\(\)/.test(admin));
ok('panel: «Müəllimlər» siyahısı abtr_users-dən qurulur',
  /get ADM_TEACHERS_DEF\(\) \{[\s\S]{0,200}this\._accounts\(\)/.test(admin));
ok('panel: _accounts abtr_users açarını oxuyur',
  /_accounts\(\) \{[\s\S]{0,300}getItem\('abtr_users'\)/.test(admin));
ok('panel: görünən abunə düyməsi serverə gedir (_subCtl → AbtrAdmin.setSub)',
  /const _subCtl[\s\S]{0,1400}A\.setSub\(em,/.test(admin));
ok('panel: silinmiş müəllim siyahıdan çıxır (AbtrMod.deletedTeachers)',
  admin.indexOf('window.AbtrMod.deletedTeachers()') >= 0);

/* ---------- 5. Ekranın olmaması qeydə alınır (gələcək dəyişiklik bunu görsün) ---------- */
ok('panel: «İstifadəçilər» cədvəlinin markup-u Admin panelində YOXDUR',
  admin.indexOf('{{ adminUsers }}') < 0 && admin.indexOf('{{ userSearch }}') < 0);
/* DÜZƏLİŞ: əvvəl burada «markup əlçatan deyil» yazmışdım və az qala onu
   silirdim. Səhv idi — `screen:'admin'` hərfi təyinatı yoxdur, çünki
   naviqasiya `go(n.id)` ilə gedir: yan menyudakı `id:'admin'` bəndi
   `adminOnly:true`-dur və ADMİN rolu ilə girəndə görünür, klik isə
   screen-i 'admin' edir. Yəni tələbə/müəllim panelindəki admin bölməsi
   admin üçün İŞLƏYƏN ekrandır (canlıda yoxlanıldı: silindikdə müəllim
   panelinin admin bölməsi boş qaldı). Bu yoxlama onu qoruyur. */
for (const f of ['Student.dc.html', 'Teacher.dc.html']) {
  const p = fs.readFileSync(path.join(root, f), 'utf8');
  ok(f + ': admin bölməsi SİLİNMƏMƏLİDİR — admin rolu ilə əlçatandır',
    p.indexOf('{{ adminUsers }}') >= 0
    && /id:'admin'[^\n]*adminOnly:true/.test(p)
    /* klik formaları fərqlidir: tələbədə `go:() => this.go(n.id)`,
       müəllimdə `go:() => { ... else this.go(n.id); }` */
    && p.indexOf('this.go(n.id)') >= 0
    && /isAdmin: scr==='admin'/.test(p));
}

/* ---------- 6. Həmin ekranın düymələri serverə gedir ---------- */
/* Ekran admin üçün işləyir, düymələri isə YALNIZ state-i dəyişirdi:
   «Blokla» basılan adam normal giriş edirdi, abunə/kredit növbəti
   yenilənmədə köhnə dəyərə qayıdırdı, «Sil» isə sətri gizlədirdi. */
for (const f of ['Student.dc.html', 'Teacher.dc.html']) {
  const p = fs.readFileSync(path.join(root, f), 'utf8');
  const su = p.slice(p.indexOf('  setUserStatus = '), p.indexOf('  openSub = '));
  ok(f + ': blok/aktiv abtr_moderation-a yazılır',
    su.indexOf('M.blockTeacher(') >= 0 && su.indexOf('M.blockStudent(') >= 0
    && su.indexOf('M.unblockStudent(') >= 0 && su.indexOf('M.restoreStudent(') >= 0);
  const ss = p.slice(p.indexOf('  saveSub = '), p.indexOf('  deleteUser = '));
  ok(f + ': abunə /api/admin/set-sub-a gedir',
    ss.indexOf('A.setSub(u.email, plan, act)') >= 0
    && /act = d\.sub === 'active' \? 'grant'/.test(ss));
  ok(f + ': kredit yalnız dəyişəndə /api/admin/ai-credit-ə gedir',
    ss.indexOf('A.aiCredit(u.email, cr)') >= 0 && ss.indexOf('cr !== (u.credits || 0)') >= 0);
  const du = p.slice(p.indexOf('  deleteUser = '), p.indexOf('  approveQ = '));
  ok(f + ': silmə sətri gizlətmir, moderasiya siyahısına yazır',
    du.indexOf('s.adminUsers.filter(u => u.id!==id)') < 0
    && du.indexOf("'tchDeleted' : 'stuDeleted'") >= 0);
  ok(f + ': silmə DATA MƏHV ETMİR (deleteStudent/wipeStudentData çağırılmır)',
    du.indexOf('deleteStudent(') < 0 && du.indexOf('wipeStudentData') < 0);
}

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
