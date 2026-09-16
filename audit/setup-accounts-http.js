/* =========================================================================
   QA hesablarını İŞLƏYƏN serverə HTTP ilə yaradır.
   -------------------------------------------------------------------------
   Fayl rejimində baza kilidlidir (eyni anda bir proses), ona görə birbaşa
   store ilə yazmaq olmur. Bu yol həm də real qeydiyyat axınını işlədir.

   İstifadə:  AUDIT_PORT=5310 QA_PW=... node audit/setup-accounts-http.js
   ========================================================================= */
const P = require('./probe.js');

const PW = process.env.QA_PW;
if (!PW) { console.error('QA_PW verilməyib'); process.exit(1); }
const ADMIN = process.env.QA_ADMIN_EMAIL || 'admin@abituriyent.az';
const ADMIN_PW = process.env.QA_ADMIN_PW || 'Abituriyent2026';

const WANT = [
  { email: 'qa.teacher@abituriyent.test',  role: 'teacher', name: '[QA] Muellim', subject: 'Riyaziyyat', school: 'QA' },
  { email: 'qa.teacher2@abituriyent.test', role: 'teacher', name: '[QA] Muellim2', subject: 'Fizika', school: 'QA' },
  { email: 'qa.student@abituriyent.test',  role: 'student', name: '[QA] Telebe', group: 'I', grade: '11' },
  { email: 'qa.student2@abituriyent.test', role: 'student', name: '[QA] Telebe2', group: 'I', grade: '11' }
];

(async () => {
  /* admin sessiyası — təsdiq və rol təyini üçün */
  const a = await P.login(ADMIN, ADMIN_PW);
  if (!a || !a.cookie) { console.error('admin girişi alınmadı'); process.exit(1); }
  const adm = P.as(a.cookie);

  for (const w of WANT) {
    const g = P.as('');
    const r = await g('/api/auth/register', { method: 'POST', body: {
      email: w.email, password: PW, name: w.name,
      /* Müəllim rolu qeydiyyatda verilə bilər; ADMIN verilə BİLMƏZ
         (rol yüksəlişi bağlanıb) — QA admini üçün seed admini işlədilir. */
      role: (w.role === 'teacher' ? 'teacher' : 'student'),
      group: w.group || '', grade: w.grade || '', subject: w.subject || '', school: w.school || ''
    } });
    const already = r.body && r.body.err === 'email_taken';
    if (!r.body || (!r.body.ok && !already)) {
      console.log('  XƏTA ' + w.email + ': ' + JSON.stringify(r.body));
      continue;
    }
    /* e-poçt təsdiqi — QA üçün admin edir */
    await adm('/api/admin/verify-user', { method: 'POST', body: { email: w.email } });
    /* rol: qeydiyyat HƏMİŞƏ student verir (10-cu qərar) — müəllim rolunu
       yalnız admin verir: /api/admin/set-role */
    if (w.role === 'teacher') {
      const rr = await adm('/api/admin/set-role', { method: 'POST', body: { email: w.email, role: 'teacher' } });
      if (!(rr.body && rr.body.ok)) {
        console.log('  ROL XƏTASI ' + w.email + ': ' + JSON.stringify(rr.body));
      }
    }

    console.log('  ' + (already ? 'mövcud' : 'yeni   ') + '  ' + w.role.padEnd(8) + w.email);
  }

  /* nəticə */
  const chk = await adm('/api/admin/users');
  const list = (chk.body && chk.body.users) || [];
  const qa = list.filter((u) => /^qa\./.test(String(u.email || '')));
  console.log('\n  QA hesabları: ' + qa.length + '/' + WANT.length);
  qa.forEach((u) => console.log('    ' + String(u.role).padEnd(8) + u.email
    + (u.emailVerified ? '  təsdiqli' : '  TƏSDİQSİZ')));
})();
