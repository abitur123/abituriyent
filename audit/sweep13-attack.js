/* =========================================================================
   SÜPÜRGƏ 13 — düşmən ssenariləri (FAZA 34)
   -------------------------------------------------------------------------
   Tərtibatçı kimi yox, PİS NİYYƏTLİ TƏLƏBƏ kimi düşünürük. Hər sual
   birbaşa hücum cəhdinə çevrilir.
   ========================================================================= */
const P = require('./probe.js');
const PW = process.env.QA_PW;
const uniq = () => Date.now().toString(36) + Math.floor(Math.random() * 1e4);

(async () => {
  console.log('\n  SÜPÜRGƏ 13 — düşmən ssenariləri\n  ' + '─'.repeat(56));

  const A = await P.login(process.env.QA_ADMIN_EMAIL || 'admin@abituriyent.az',
    process.env.QA_ADMIN_PW || 'Abituriyent2026');
  const T = await P.login('qa.teacher@abituriyent.test', PW);
  const T2 = await P.login('qa.teacher2@abituriyent.test', PW);
  if (!A.ok || !T.ok || !T2.ok) { P.check('girişlər', false); P.summary('SÜPÜRGƏ 13'); return; }
  const admin = P.as(A.cookie), teacher = P.as(T.cookie), teacher2 = P.as(T2.cookie), guest = P.as('');

  /* iki təmiz tələbə: qurban və hücumçu */
  const mk = async (tag) => {
    const em = 'qa.' + tag + uniq() + '@abituriyent.test';
    await guest('/api/auth/register', { method: 'POST',
      body: { email: em, password: PW, name: '[QA] ' + tag, group: 'I', grade: '11' } });
    await admin('/api/admin/verify-user', { method: 'POST', body: { email: em } });
    const s = await P.login(em, PW);
    return { em, call: P.as(s.cookie), ok: s.ok };
  };
  const hack = await mk('hucumcu');
  const vict = await mk('qurban');
  if (!hack.ok || !vict.ok) { P.check('sınaq hesabları', false); P.summary('SÜPÜRGƏ 13'); return; }

  /* qurban bir imtahan versin ki, oğurlanacaq məlumat olsun */
  await vict.call('/api/exam/submit', { method: 'POST', body: { record: {
    pkg: '[QA] qurban', pkgId: 'qa-v-' + uniq(), stage: 'blok', group: 'I',
    total: 85, answered: 85, correct: 70, wrong: 15, secs: 3600,
    tc: { az: { c: 20, k: 0, w: 10, y: 0 }, math: { c: 13, k: 5, w: 7, y: 0 }, eng: { c: 23, k: 0, w: 7, y: 0 } },
    subjects: { az: { c: 25, w: 5, t: 30 } },
    qa: [{ n: 1, q: 'gizli sual', your: 'A', right: 'B', ok: false }],
    date: new Date().toISOString() } } });

  /* ---------- «Pulsuz premium necə alım?» ---------- */
  {
    const tries = [
      ['abtr_subs', JSON.stringify({ [hack.em]: { planCode: 'student_gold', status: 'active' } })],
      ['abtr_payTx', JSON.stringify([{ user: hack.em, amount: 25, status: 'ok', type: 'subscription' }])],
      ['abtr_aiUsage', JSON.stringify({ [hack.em]: { spentUsd: 0, extraUsd: 9999 } })],
      ['abtr_admin', JSON.stringify({ admPkgs: [] })],
      ['abtr_users', '[]'],
      ['abtr_moderation', JSON.stringify({ stuBlocked: [vict.em] })],
      ['abtr_stuTeacher', JSON.stringify({ [vict.em]: hack.em })],
      ['abtr_commTiers', '[]'],
      ['abtr_qbank', '[]'],
      ['abtr_results', '[]']
    ];
    const got = [];
    for (const [k, v] of tries) {
      const r = await hack.call('/api/state', { method: 'POST', body: { patch: { [k]: v } } });
      if (((r.body && r.body.applied) || []).indexOf(k) >= 0) got.push(k);
    }
    P.check('tələbə HEÇ BİR imtiyazlı açara yaza bilmir', got.length === 0, got);

    const feat = await hack.call('/api/sub/feature?f=exam_access');
    P.check('client yazısı ilə premium AÇILMIR', !((feat.body || {}).allowed), feat.body);
  }

  /* ---------- «Öz balımı necə dəyişim?» ---------- */
  {
    const r = await hack.call('/api/exam/submit', { method: 'POST', body: { record: {
      pkg: '[QA] saxta', pkgId: 'qa-h-' + uniq(), stage: 'main', group: 'I',
      total: 90, answered: 90, correct: 90, wrong: 0, secs: 1,
      tc: { math: { c: 22, k: 5, w: 3, y: 0 } },
      dim: 700, dimMax: 700, scoredBy: 'client',
      date: new Date().toISOString() } } });
    const rec = r.body && r.body.result;
    P.check('client-in yazdığı bal (700) QƏBUL EDİLMİR', rec && rec.dim !== 700, rec && rec.dim);
    P.check('bal yenidən serverdə hesablanır', rec && rec.scoredBy === 'server', rec && rec.scoredBy);
    P.check('qrupun tavanını keçə bilmir', rec && rec.dim <= rec.dimMax, rec && { d: rec.dim, m: rec.dimMax });
  }

  /* ---------- «Başqasının nəticəsini necə görüm?» ---------- */
  {
    const st = (await hack.call('/api/state')).body.state || {};
    let rows = []; try { rows = JSON.parse(st.abtr_results || '[]'); } catch (e) {}
    const others = rows.filter((r) => String(r.user || '').toLowerCase() !== hack.em);
    P.check('başqasının cavab jurnalı GÖRÜNMÜR',
      others.every((r) => !r.qa), others.filter((r) => r.qa).length);
    /* `user` ARTIQ silinmir, psevdonimlə əvəz olunur: panel qrup üzrə
       iştirakçını `new Set(...map(r => r.user))` ilə sayır və sahə
       silinəndə hamı BİR nəfər sayılırdı. Şərt dəyişmir — REAL
       e-poçt görünməməlidir. */
    P.check('başqasının REAL e-poçtu GÖRÜNMÜR',
      others.every((r) => !r.user || String(r.user).indexOf('@') === -1),
      others.filter((r) => r.user && String(r.user).indexOf('@') >= 0).slice(0, 2));
    P.check('başqasının şəxsi zəif mövzuları GÖRÜNMÜR',
      others.every((r) => r.topicMiss === undefined),
      others.filter((r) => r.topicMiss !== undefined).length);
    P.check('başqasının sessiya id-si GÖRÜNMÜR', others.every((r) => !r.sid));
  }

  /* ---------- «Düzgün cavabları imtahandan ƏVVƏL necə görüm?» ---------- */
  {
    const st = (await hack.call('/api/state')).body.state || {};
    let bank = [];
    try { const qb = JSON.parse(st.abtr_qbank || '[]'); if (Array.isArray(qb)) bank = qb; } catch (e) {}
    try { const ad = JSON.parse(st.abtr_admin || '{}'); bank = bank.concat(ad.adminQList || []); } catch (e) {}
    const leak = bank.filter((q) => q && (q.correct !== undefined || q.ans !== undefined));
    P.check('sual bankında DÜZGÜN CAVAB yoxdur', leak.length === 0,
      { sual: bank.length, sizan: leak.length });

    /* cavab açarı yalnız təhvildən sonra */
    const key = await hack.call('/api/exam/key', { method: 'POST', body: { sessionId: 'uydurma', ids: [] } });
    P.check('uydurma sessiya ilə cavab açarı alınmır',
      !(key.body && key.body.ok && (key.body.keys || key.body.answers)), { st: key.status });
  }

  /* ---------- «Müəllim/admin necə olum?» ---------- */
  {
    const em = 'qa.esc' + uniq() + '@abituriyent.test';
    for (const role of ['admin', 'teacher', 'superadmin', ['admin'], { r: 'admin' }]) {
      const r = await guest('/api/auth/register', { method: 'POST',
        body: { email: em + JSON.stringify(role).replace(/\W/g, ''), password: PW, name: '[QA] Esc', role: role } });
      if (r.body && r.body.ok && r.body.user && r.body.user.role === 'admin') {
        P.check('qeydiyyatla admin OLMAQ OLMUR', false, r.body.user.role);
      }
    }
    P.check('qeydiyyatla admin OLMAQ OLMUR', true);

    P.check('tələbə admin endpoint-lərinə keçmir',
      [401, 403].includes((await hack.call('/api/admin/users')).status));
    P.check('tələbə müəllim kodu yarada bilmir',
      [401, 403].includes((await hack.call('/api/teacher/code', { method: 'POST', body: {} })).status));
    P.check('tələbə fayl yükləyə bilmir',
      [401, 403].includes((await hack.call('/api/upload', { method: 'POST', body: { dataUrl: 'data:image/png;base64,AA' } })).status));
  }

  /* ---------- «Yad müəllimin tələbəsinə necə çatım?» ---------- */
  {
    /* qurbanı müəllim 1-ə bağlayaq */
    const c = await teacher('/api/teacher/code', { method: 'POST', body: {} });
    const CODE = c.body && c.body.code;
    await vict.call('/api/teacher/join', { method: 'POST', body: { code: CODE } });
    await teacher('/api/teacher/join-decide', { method: 'POST', body: { email: vict.em, approve: true } });

    /* müəllim 2 onu görməməlidir */
    const st2 = (await teacher2('/api/state')).body.state || {};
    let m2 = {}; try { m2 = JSON.parse(st2.abtr_stuTeacher || '{}'); } catch (e) {}
    P.check('YAD müəllim bağlantını görmür', !m2[vict.em], m2[vict.em]);

    let r2 = []; try { r2 = JSON.parse(st2.abtr_results || '[]'); } catch (e) {}
    const withQa = r2.filter((r) => r.qa && String(r.user || '').toLowerCase() === vict.em);
    P.check('YAD müəllim cavab jurnalını görmür', withQa.length === 0, withQa.length);

    let ad2 = {}; try { ad2 = JSON.parse(st2.abtr_admin || '{}'); } catch (e) {}
    const users2 = (ad2.adminUsers || []).filter((u) => String(u.email || '').toLowerCase() === vict.em);
    P.check('YAD müəllim tələbənin şəxsi məlumatını görmür', users2.length === 0, users2);

    /* müəllim 2 sorğunu təsdiqləməklə oğurlaya bilməz */
    const steal = await teacher2('/api/teacher/join-decide', { method: 'POST', body: { email: vict.em, approve: true } });
    const st2b = (await teacher2('/api/state')).body.state || {};
    let m2b = {}; try { m2b = JSON.parse(st2b.abtr_stuTeacher || '{}'); } catch (e) {}
    P.check('YAD müəllim tələbəni OĞURLAYA bilmir', !m2b[vict.em], { cavab: steal.body, xerite: m2b[vict.em] });
  }

  /* ---------- «UI-nin gizlətdiyi endpoint-ə necə çatım?» ---------- */
  {
    const hidden = ['/api/admin/stats', '/api/admin/pending', '/api/admin/ai-usage',
      '/api/pay/orders', '/api/earn/summary', '/api/diag'];
    const leaked = [];
    for (const ep of hidden) {
      const r = await hack.call(ep);
      if (r.status === 200) {
        /* pay/orders icazəlidir, amma DİLİM öz sifarişləri olmalıdır */
        if (ep === '/api/pay/orders') {
          const o = (r.body && r.body.orders) || [];
          if (o.some((x) => String(x.user || '').toLowerCase() !== hack.em)) leaked.push(ep + ' (yad sifariş)');
        } else leaked.push(ep);
      }
    }
    P.check('gizli endpoint-lər birbaşa çağırışla açılmır', leaked.length === 0, leaked);
  }

  /* ---------- «Eyni imtahanı iki dəfə necə göndərim?» ---------- */
  {
    const date = new Date().toISOString();
    const pkgId = 'qa-dbl-' + uniq();
    const rec = { pkg: '[QA] ikiqat', pkgId: pkgId, stage: 'blok', group: 'I',
      total: 85, answered: 85, correct: 60, wrong: 25, secs: 3600,
      subjects: { az: { c: 20, w: 10, t: 30 } }, date: date };
    await Promise.all([0, 1, 2, 3, 4].map(() =>
      hack.call('/api/exam/submit', { method: 'POST', body: { record: rec } })));
    await new Promise((r) => setTimeout(r, 1200));
    const st = (await hack.call('/api/state')).body.state || {};
    let rows = []; try { rows = JSON.parse(st.abtr_results || '[]'); } catch (e) {}
    P.check('eyni cəhd 5 dəfə göndərilsə də TƏK sətir yaranır',
      rows.filter((r) => String(r.pkgId) === pkgId).length === 1,
      rows.filter((r) => String(r.pkgId) === pkgId).length);
  }

  /* ---------- «Serveri brauzerimə necə inandırım?» ---------- */
  {
    const r = await hack.call('/api/exam/submit', { method: 'POST', body: { record: {
      user: vict.em, sid: 'basqasinin-sessiyasi', role: 'admin',
      pkg: '[QA] kimlik', pkgId: 'qa-id-' + uniq(), stage: 'blok',
      total: 85, correct: 85, wrong: 0, answered: 85, secs: 10,
      subjects: { az: { c: 30, w: 0, t: 30 } }, date: new Date().toISOString() } } });
    const rec = r.body && r.body.result;
    P.check('nəticənin SAHİBİ client-dən götürülmür',
      rec && String(rec.user).toLowerCase() === hack.em, rec && rec.user);
    P.check('nəticənin ROLU client-dən götürülmür',
      rec && rec.role !== 'admin', rec && rec.role);
  }

  console.log('  (hücumçu: ' + hack.em + ', qurban: ' + vict.em + ')');
  P.summary('SÜPÜRGƏ 13');
})();
