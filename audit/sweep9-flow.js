/* =========================================================================
   SÜPÜRGƏ 9 — uçdan-uca biznes axını
   -------------------------------------------------------------------------
   Ayrı-ayrı endpoint-lər işləsə də, ZƏNCİR qırıla bilər. Burada real
   ssenari baştan-sona keçilir:

     admin sual yaradır → paket qurur → dərc edir
       → tələbə qeydiyyat → təsdiq → giriş
       → paket görünür → imtahan verilir → bal serverdə hesablanır
       → nəticə tələbənin panelində
       → tələbə müəllim koduna qoşulur → müəllim təsdiqləyir
       → müəllim həmin tələbənin nəticəsini görür
       → BAŞQA müəllim görmür
       → admin hamısını görür
   ========================================================================= */
const P = require('./probe.js');
const PW = process.env.QA_PW;
const uniq = () => Date.now().toString(36) + Math.floor(Math.random() * 1e4);

(async () => {
  console.log('\n  SÜPÜRGƏ 9 — uçdan-uca axın\n  ' + '─'.repeat(56));

  const A = await P.login(process.env.QA_ADMIN_EMAIL || 'admin@abituriyent.az',
    process.env.QA_ADMIN_PW || 'Abituriyent2026');
  const T = await P.login('qa.teacher@abituriyent.test', PW);
  const T2 = await P.login('qa.teacher2@abituriyent.test', PW);
  if (!A.ok || !T.ok || !T2.ok) { P.check('girişlər', false, { A: A.ok, T: T.ok, T2: T2.ok }); P.summary('SÜPÜRGƏ 9'); return; }
  const admin = P.as(A.cookie), teacher = P.as(T.cookie), teacher2 = P.as(T2.cookie), guest = P.as('');

  const RUN = uniq();
  const PKG = 'qa-pkg-' + RUN;

  /* ---- 1. admin sual bankına sual əlavə edir ---- */
  {
    const cur = (await admin('/api/state')).body.state || {};
    /* abtr_qbank obyekt də ola bilər (köhnə format) — massiv olduğuna əmin ol */
    let bank = [];
    try { const v = JSON.parse(cur.abtr_qbank || '[]'); if (Array.isArray(v)) bank = v; } catch (e) { bank = []; }
    const add = [];
    ['math', 'phys', 'chem'].forEach((sj) => {
      for (let i = 0; i < 3; i++) {
        add.push({ id: 'q-' + RUN + '-' + sj + '-' + i, subj: sj, type: 'closed',
          qAz: '[QA] ' + sj + ' sual ' + i, opts: ['A', 'B', 'C', 'D', 'E'], correct: i % 5,
          topic: '[QA] mövzu' });
      }
    });
    const w = await admin('/api/state', { method: 'POST',
      body: { patch: { abtr_qbank: JSON.stringify(bank.concat(add)) } } });
    P.check('admin sual bankına yaza bilir',
      ((w.body && w.body.applied) || []).indexOf('abtr_qbank') >= 0, w.body);

    const back = (await admin('/api/state')).body.state || {};
    let bank2 = []; try { bank2 = JSON.parse(back.abtr_qbank || '[]'); } catch (e) {}
    P.check('suallar bankda geri oxunur',
      bank2.filter((q) => String(q.id || '').indexOf('q-' + RUN) === 0).length === 9,
      bank2.filter((q) => String(q.id || '').indexOf('q-' + RUN) === 0).length);
  }

  /* ---- 2. admin paket qurur və dərc edir ---- */
  {
    const cur = (await admin('/api/state')).body.state || {};
    let ad = {}; try { ad = JSON.parse(cur.abtr_admin || '{}'); } catch (e) { ad = {}; }
    ad.admPkgs = (ad.admPkgs || []).concat([{
      id: PKG, title: '[QA] Paket ' + RUN, group: 'I', stage: 'main',
      price: 0, isFree: true, published: true,
      spec: [{ subj: 'math', closed: 3 }, { subj: 'phys', closed: 3 }, { subj: 'chem', closed: 3 }]
    }]);
    const w = await admin('/api/state', { method: 'POST', body: { patch: { abtr_admin: JSON.stringify(ad) } } });
    P.check('admin paket yarada bilir',
      ((w.body && w.body.applied) || []).indexOf('abtr_admin') >= 0, w.body);
  }

  /* ---- 3. yeni tələbə: qeydiyyat → təsdiq → giriş ---- */
  const SE = 'qa.flow' + RUN + '@abituriyent.test';
  {
    const r = await guest('/api/auth/register', { method: 'POST',
      body: { email: SE, password: PW, name: '[QA] Axin Telebe', group: 'I', grade: '11' } });
    P.check('tələbə qeydiyyatdan keçir', r.status === 200 && r.body && r.body.ok, r.body);
    P.check('qeydiyyat rolu tələbədir', r.body && r.body.user && r.body.user.role === 'student',
      r.body && r.body.user && r.body.user.role);
    P.check('e-poçt təsdiqi tələb olunur', r.body && r.body.needsVerification === true);

    const before = await P.login(SE, PW);
    P.check('təsdiqsiz giriş MÜMKÜN DEYİL', !before.ok, before.res && before.res.body);

    await admin('/api/admin/verify-user', { method: 'POST', body: { email: SE } });
    const after = await P.login(SE, PW);
    P.check('təsdiqdən sonra giriş işləyir', after.ok, after.res && after.res.body);
    if (!after.ok) { P.summary('SÜPÜRGƏ 9'); return; }
    var student = P.as(after.cookie);
  }

  /* ---- 4. paket tələbəyə görünür, cavablar GİZLİDİR ---- */
  {
    const st = (await student('/api/state')).body.state || {};
    let ad = {}; try { ad = JSON.parse(st.abtr_admin || '{}'); } catch (e) {}
    const pkgs = ad.admPkgs || [];
    P.check('dərc edilmiş paket tələbəyə görünür',
      pkgs.some((p) => p.id === PKG), pkgs.map((p) => p.id).slice(0, 5));

    let bank = []; try { bank = JSON.parse(st.abtr_qbank || '[]'); } catch (e) {}
    const mine = bank.filter((q) => String(q.id || '').indexOf('q-' + RUN) === 0);
    P.check('suallar tələbəyə çatır', mine.length === 9, mine.length);
    const leak = mine.filter((q) => q.correct !== undefined || q.ans !== undefined);
    P.check('DÜZGÜN CAVAB tələbəyə GETMİR', leak.length === 0, leak.slice(0, 2).map((q) => q.id));
  }

  /* ---- 5. imtahan: bal SERVERDƏ hesablanır ---- */
  {
    const tc = { math: { c: 22, k: 5, w: 3, y: 0 }, phys: { c: 22, k: 5, w: 3, y: 0 }, chem: { c: 22, k: 5, w: 3, y: 0 } };
    const r = await student('/api/exam/submit', { method: 'POST', body: { record: {
      pkg: '[QA] Paket', pkgId: PKG, stage: 'main', group: 'I',
      total: 90, answered: 90, correct: 90, wrong: 0, secs: 3600,
      tc: tc, subjects: { math: { c: 30, w: 0, t: 30 }, phys: { c: 30, w: 0, t: 30 }, chem: { c: 30, w: 0, t: 30 } },
      topicMiss: [], dim: 999999, dimMax: 999999, date: new Date().toISOString() } } });
    P.check('nəticə qəbul olunur', r.status === 200 && r.body && r.body.ok, r.body);
    const rec = r.body && r.body.result;
    P.check('client-in yazdığı bal QƏBUL EDİLMİR', rec && rec.dim !== 999999, rec && rec.dim);
    P.check('I qrupda tam cavab 400 verir', rec && Math.round(rec.dim) === 400, rec && { d: rec.dim, m: rec.dimMax });
    P.check('tavan qrupun çəkilərindən gəlir (400)', rec && Math.round(rec.dimMax) === 400, rec && rec.dimMax);
    P.check('bal serverdə hesablanıb işarələnir', rec && rec.scoredBy === 'server', rec && rec.scoredBy);
  }

  /* ---- 6. nəticə tələbənin panelində ---- */
  await new Promise((r) => setTimeout(r, 900));
  {
    const st = (await student('/api/state')).body.state || {};
    let rows = []; try { rows = JSON.parse(st.abtr_results || '[]'); } catch (e) {}
    const mine = rows.filter((r) => String(r.pkgId) === PKG);
    P.check('nəticə tələbənin panelinə düşür', mine.length === 1, { tapilan: mine.length });
    P.check('nəticədə cavab jurnalı öz sahibinə verilir',
      mine.length === 1 && mine[0].user === SE, mine[0] && mine[0].user);
  }

  /* ---- 7. müəllimə qoşulma: kod → sorğu → təsdiq ---- */
  {
    const c = await teacher('/api/teacher/code', { method: 'POST', body: {} });
    const CODE = c.body && c.body.code;
    P.check('müəllim kodu var', !!CODE, c.body);

    const before = (await teacher('/api/state')).body.state || {};
    let m0 = {}; try { m0 = JSON.parse(before.abtr_stuTeacher || '{}'); } catch (e) {}
    P.check('təsdiqdən ƏVVƏL bağlantı yoxdur', !m0[SE], m0[SE]);

    const j = await student('/api/teacher/join', { method: 'POST', body: { code: CODE } });
    P.check('qoşulma sorğusu yaranır (pending)', j.status === 200 && j.body && j.body.pending === true, j.body);

    /* YAD müəllim bu sorğunu təsdiqləyə bilməməlidir */
    const bad = await teacher2('/api/teacher/join-decide', { method: 'POST', body: { email: SE, approve: true } });
    P.check('YAD müəllim sorğunu təsdiqləyə bilmir',
      !(bad.body && bad.body.ok && bad.body.status === 'accepted'), { st: bad.status, b: bad.body });

    const d = await teacher('/api/teacher/join-decide', { method: 'POST', body: { email: SE, approve: true } });
    P.check('öz müəllimi təsdiqləyir', d.status === 200 && d.body && d.body.ok, d.body);

    const after = (await teacher('/api/state')).body.state || {};
    let m1 = {}; try { m1 = JSON.parse(after.abtr_stuTeacher || '{}'); } catch (e) {}
    P.check('təsdiqdən SONRA bağlantı var',
      String(m1[SE] || '').toLowerCase() === 'qa.teacher@abituriyent.test', m1[SE]);
  }

  /* ---- 8. görünürlük: öz müəllimi görür, yad görmür, admin hamısını ---- */
  {
    const t1 = (await teacher('/api/state')).body.state || {};
    let r1 = []; try { r1 = JSON.parse(t1.abtr_results || '[]'); } catch (e) {}
    P.check('ÖZ müəllimi tələbənin nəticəsini görür',
      r1.some((r) => String(r.pkgId) === PKG), r1.length);

    const t2 = (await teacher2('/api/state')).body.state || {};
    let r2 = []; try { r2 = JSON.parse(t2.abtr_results || '[]'); } catch (e) {}
    const yad = r2.filter((r) => String(r.pkgId) === PKG && r.qa);
    P.check('YAD müəllim cavab jurnalını GÖRMÜR', yad.length === 0, yad.length);

    const a1 = (await admin('/api/state')).body.state || {};
    let ra = []; try { ra = JSON.parse(a1.abtr_results || '[]'); } catch (e) {}
    P.check('admin nəticəni görür', ra.some((r) => String(r.pkgId) === PKG), ra.length);
  }

  /* ---- 9. müəllim tələbənin ADINI ala bilir (siyahı qurula bilsin) ---- */
  {
    const t1 = (await teacher('/api/state')).body.state || {};
    let ad = {}; try { ad = JSON.parse(t1.abtr_admin || '{}'); } catch (e) {}
    const us = ad.adminUsers || [];
    P.check('müəllim öz tələbəsinin adını görür',
      us.some((u) => String(u.email || '').toLowerCase() === SE), us.map((u) => u.email).slice(0, 5));
    /* «Yad» sabit siyahı ilə deyil, REAL bağlantı xəritəsi ilə müəyyən
       olunur: müəllim yalnız özünü və ona bağlı tələbələri görməlidir. */
    let link = {}; try { link = JSON.parse(t1.abtr_stuTeacher || '{}'); } catch (e) {}
    const mineSet = new Set(Object.keys(link)
      .filter((k) => String(link[k]).toLowerCase() === 'qa.teacher@abituriyent.test')
      .map((k) => k.toLowerCase()));
    mineSet.add('qa.teacher@abituriyent.test');
    const kenar = us.filter((u) => !mineSet.has(String(u.email || '').toLowerCase()));
    P.check('müəllim YALNIZ özünü və öz tələbələrini görür',
      kenar.length === 0, { yad: kenar.map((u) => u.email).slice(0, 5), oz: mineSet.size });
  }

  console.log('  (axın tələbəsi: ' + SE + ')');
  P.summary('SÜPÜRGƏ 9');
})();
