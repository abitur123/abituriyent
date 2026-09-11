const P = require('./probe.js');
const PW = process.env.QA_PW;
const SE = 'qa.student@abituriyent.test';

(async () => {
  console.log('\n  KRİTİK İDDİALARIN TƏSDİQİ\n  ' + '─'.repeat(56));
  const S = await P.login(SE, PW);
  const student = P.as(S.cookie);

  /* A) qonaq /api/auth/me nə qaytarır */
  const g = await P.raw('/api/auth/me');
  console.log('  A) qonaq /api/auth/me →', g.status, JSON.stringify(g.body).slice(0, 120));
  const f = await P.raw('/api/auth/me', { cookie: 'abtr_sid=uydurma-token-12345' });
  console.log('  A) saxta cookie   →', f.status, JSON.stringify(f.body).slice(0, 120));

  /* B) çıxışdan sonra sessiya */
  const before = await student('/api/auth/me');
  const lo = await student('/api/auth/logout', { method: 'POST', body: {} });
  const after = await student('/api/auth/me');
  console.log('  B) çıxışdan əvvəl ok=' + (before.body && before.body.ok) +
    ' | çıxış ' + lo.status + ' | sonra ok=' + (after.body && after.body.ok) +
    ' user=' + JSON.stringify(after.body && after.body.user).slice(0, 60));

  /* yenidən gir */
  const S2 = await P.login(SE, PW);
  const stu = P.as(S2.cookie);

  /* C) tc ilə bal şişirtmə */
  const tcRec = { pkg: '[QA] tc-test', pkgId: 'qa-tc-1', stage: 'main', group: 'I',
    total: 20, answered: 20, correct: 20, wrong: 0, secs: 600,
    subjects: { math: { c: 20, w: 0, t: 20 } },
    tc: { math: { c: 9999, k: 9999, w: 9999, y: 0 }, phys: { c: 9999, k: 0, w: 0, y: 0 }, chem: { c: 9999, k: 0, w: 0, y: 0 } },
    dim: 400, dimMax: 400, date: new Date().toISOString() };
  const r = await stu('/api/exam/submit', { method: 'POST', body: { record: tcRec } });
  const got = r.body && r.body.result;
  console.log('  C) tc şişirtmə → dim=' + (got && got.dim) + '  dimMax=' + (got && got.dimMax) +
    '  (hədd aşılıbmı: ' + (got && got.dim > got.dimMax ? 'BƏLİ — SƏHV' : 'xeyr') + ')');

  /* D) tələbəyə gedən suallarda düz cavab varmı */
  const st = (await stu('/api/state')).body.state || {};
  const scan = (arr, yer) => {
    let leak = 0, sample = null;
    (arr || []).forEach((q) => {
      if (!q) return;
      const bad = q.correct !== undefined || q.ans !== undefined || q.correctLetter !== undefined ||
        (Array.isArray(q.opts) && q.opts.some((o) => o && typeof o === 'object' && (o.correct !== undefined)));
      if (bad) { leak++; if (!sample) sample = JSON.stringify(q).slice(0, 200); }
    });
    if ((arr || []).length) console.log('  D) ' + yer + ': ' + (arr || []).length + ' sual, sızan ' + leak + (sample ? '  nümunə: ' + sample : ''));
  };
  let qb = []; try { qb = JSON.parse(st.abtr_qbank || '[]'); } catch (e) {}
  scan(qb, 'abtr_qbank');
  let adm = {}; try { adm = JSON.parse(st.abtr_admin || '{}'); } catch (e) {}
  scan(adm.adminQList, 'abtr_admin.adminQList');
  let tch = {}; try { tch = JSON.parse(st.abtr_teacher || '{}'); } catch (e) {}
  scan(tch.tQBank, 'abtr_teacher.tQBank'); scan(tch.qbList, 'abtr_teacher.qbList');
  Object.keys(tch).forEach((k) => { const v = tch[k]; if (v && typeof v === 'object') { scan(v.tQBank, 'teacher[' + k + '].tQBank'); scan(v.qbList, 'teacher[' + k + '].qbList'); } });

  /* E) /api/exam/key şərtsiz açar verirmi */
  const beg = await stu('/api/exam/begin', { method: 'POST', body: { ids: ['x'] } });
  console.log('  E) /api/exam/begin →', beg.status, JSON.stringify(beg.body).slice(0, 120));
  if (beg.body && beg.body.sid) {
    const key = await stu('/api/exam/key', { method: 'POST', body: { sid: beg.body.sid } });
    console.log('  E) /api/exam/key   →', key.status, JSON.stringify(key.body).slice(0, 160));
  }
})();
