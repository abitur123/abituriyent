/* QA hesablarını YARADIR (canlı bazada). Hamısı «qa.» prefiksi ilə,
   auditin sonunda silinir. İstifadəçinin öz hesablarına TOXUNMUR. */
const store = require('../server/store');
const auth = require('../server/auth');

const PW = process.env.QA_PW;
if (!PW) { console.error('QA_PW verilməyib'); process.exit(1); }

const WANT = [
  { email: 'qa.admin@abituriyent.test',   role: 'admin',   name: '[QA] Admin' },
  { email: 'qa.teacher@abituriyent.test', role: 'teacher', name: '[QA] Muellim', subject: 'Riyaziyyat', school: 'QA' },
  { email: 'qa.student@abituriyent.test', role: 'student', name: '[QA] Telebe', group: 'I', grade: '11' },
  { email: 'qa.student2@abituriyent.test',role: 'student', name: '[QA] Telebe2', group: 'I', grade: '11' },
  { email: 'qa.teacher2@abituriyent.test',role: 'teacher', name: '[QA] Muellim2', subject: 'Fizika', school: 'QA' }
];

(async () => {
  await store.hydrate(null);
  const made = [];
  for (const w of WANT) {
    const have = store.accountByEmail(w.email);
    if (have) { made.push(w.email + ' (mövcud)'); continue; }
    const r = auth.register(Object.assign({ password: PW }, w));
    if (!r.ok) { console.error('XƏTA ' + w.email + ': ' + r.err); continue; }
    r.account.emailVerified = true;          /* QA: e-poçt təsdiqi atlanır */
    r.account.verifiedAt = new Date().toISOString();
    store.putAccount(r.account);
    made.push(w.email + ' (yeni, ' + w.role + (r.account.teacherCode ? ', kod ' + r.account.teacherCode : '') + ')');
  }
  await store.flushWrites();
  await store.pushChanges();
  console.log(made.join('\n'));
  const all = Object.values(store.accounts());
  console.log('\ncəmi hesab: ' + all.length + ' | QA: ' + all.filter(a => /^qa\./.test(a.email)).length);
})();
