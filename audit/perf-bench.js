/* =========================================================================
   Performans ölçməsi — yerli, təhlükəsiz, təkrarlanan
   -------------------------------------------------------------------------
   Yük testi DEYİL. Məqsəd: hesab və nəticə sayı artdıqca sorğunun nə qədər
   bahalaşdığını görmək və optimallaşdırmanın təsirini ölçmək.

   İstifadə:  AUDIT_PORT=5310 QA_PW=... node audit/perf-bench.js [hesabSayı]
   ========================================================================= */
const P = require('./probe.js');
const PW = process.env.QA_PW;
const N = Number(process.argv[2] || 120);
const uniq = () => Date.now().toString(36) + Math.floor(Math.random() * 1e5);

const ms = (t) => (Date.now() - t);
const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

(async () => {
  console.log('\n  PERFORMANS ÖLÇMƏSİ (' + N + ' hesab)\n  ' + '─'.repeat(56));

  const A = await P.login(process.env.QA_ADMIN_EMAIL || 'admin@abituriyent.az',
    process.env.QA_ADMIN_PW || 'Abituriyent2026');
  if (!A.ok) { console.log('  admin girişi alınmadı'); process.exit(1); }
  const admin = P.as(A.cookie), guest = P.as('');

  /* --- ilkin vəziyyət --- */
  const base = {};
  for (const [ad, c] of [['admin', admin], ['qonaq', guest]]) {
    const t = Date.now(); await c('/api/state'); base[ad] = ms(t);
  }

  /* --- yük yarat --- */
  const T = await P.login('qa.teacher@abituriyent.test', PW);
  const teacher = P.as(T.cookie);
  const code = ((await teacher('/api/teacher/code', { method: 'POST', body: {} })).body || {}).code;

  const made = [];
  const t0 = Date.now();
  for (let i = 0; i < N; i++) {
    const em = 'qa.perf' + uniq() + i + '@abituriyent.test';
    await guest('/api/auth/register', { method: 'POST',
      body: { email: em, password: PW, name: '[QA] Perf ' + i, group: 'I', grade: '11' } });
    await admin('/api/admin/verify-user', { method: 'POST', body: { email: em } });
    made.push(em);
  }
  console.log('  ' + N + ' hesab yaradıldı: ' + ms(t0) + ' ms (' + Math.round(ms(t0) / N) + ' ms/hesab)');

  /* bir neçəsi müəllimə bağlansın və imtahan versin */
  const t1 = Date.now();
  const sample = made.slice(0, Math.min(30, made.length));
  for (const em of sample) {
    const s = await P.login(em, PW);
    if (!s.ok) continue;
    const c = P.as(s.cookie);
    if (code) {
      await c('/api/teacher/join', { method: 'POST', body: { code } });
      await teacher('/api/teacher/join-decide', { method: 'POST', body: { email: em, approve: true } });
    }
    await c('/api/exam/submit', { method: 'POST', body: { record: {
      pkg: '[QA] perf', pkgId: 'qa-perf-' + uniq(), stage: 'blok', group: 'I',
      total: 85, answered: 85, correct: 60, wrong: 25, secs: 3600,
      subjects: { az: { c: 20, w: 10, t: 30 } }, date: new Date().toISOString() } } });
  }
  console.log('  ' + sample.length + ' bağlantı + imtahan: ' + ms(t1) + ' ms');

  /* --- ölçmə --- */
  console.log('');
  const rows = [];
  for (const [ad, em, pw] of [
    ['qonaq', null, null],
    ['tələbə', made[0], PW],
    ['müəllim', 'qa.teacher@abituriyent.test', PW],
    ['admin', process.env.QA_ADMIN_EMAIL || 'admin@abituriyent.az', process.env.QA_ADMIN_PW || 'Abituriyent2026']
  ]) {
    let c = guest;
    if (em) { const s = await P.login(em, pw); if (!s.ok) continue; c = P.as(s.cookie); }
    const times = [];
    let bytes = 0, keys = 0;
    for (let i = 0; i < 7; i++) {
      const t = Date.now();
      const r = await c('/api/state');
      times.push(ms(t));
      if (i === 0) {
        const st = (r.body && r.body.state) || {};
        keys = Object.keys(st).length;
        bytes = Object.keys(st).reduce((a, k) => a + String(st[k] || '').length, 0);
      }
    }
    rows.push({ ad, med: med(times), min: Math.min.apply(null, times), kb: (bytes / 1024).toFixed(1), keys });
  }
  console.log('  GET /api/state (7 ölçmənin medianı)');
  rows.forEach((r) => console.log('    ' + r.ad.padEnd(9)
    + String(r.med).padStart(4) + ' ms   (min ' + String(r.min).padStart(3) + ')   '
    + String(r.kb).padStart(8) + ' KB   açar: ' + r.keys));

  /* --- komissiya hesablaması (O(n²) namizədi) --- */
  {
    const times = [];
    for (let i = 0; i < 5; i++) {
      const t = Date.now();
      await teacher('/api/earn/summary?teacher=qa.teacher@abituriyent.test');
      times.push(ms(t));
    }
    console.log('  GET /api/earn/summary      ' + String(med(times)).padStart(4) + ' ms  (müəllimin bütün tələbələri üzrə)');
  }

  /* --- giriş (scrypt) --- */
  {
    const times = [];
    for (let i = 0; i < 5; i++) {
      const t = Date.now();
      await P.login(made[0], PW);
      times.push(ms(t));
    }
    console.log('  POST /api/auth/login       ' + String(med(times)).padStart(4) + ' ms  (scrypt + sessiya)');
  }

  console.log('  ' + '─'.repeat(56));
  console.log('  ilkin (yüksüz): admin ' + base.admin + ' ms, qonaq ' + base.qonaq + ' ms\n');
})();
