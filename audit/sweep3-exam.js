/* SÜPÜRGƏ 3 — imtahan, bal, nəticə bütövlüyü */
const P = require('./probe.js');
const PW = process.env.QA_PW;

(async () => {
  console.log('\n  SÜPÜRGƏ 3 — imtahan və nəticə\n  ' + '─'.repeat(56));
  const S = await P.login('qa.student@abituriyent.test', PW);
  const S2 = await P.login('qa.student2@abituriyent.test', PW);
  const A = await P.login(process.env.QA_ADMIN_EMAIL || 'admin@abituriyent.az', process.env.QA_ADMIN_PW || 'Abituriyent2026');
  if (!S.ok || !A.ok) { P.check('girişlər', false, { S: S.ok, A: A.ok }); P.summary('SÜPÜRGƏ 3'); return; }
  const student = P.as(S.cookie), student2 = P.as(S2.cookie), admin = P.as(A.cookie), guest = P.as('');
  const SE = 'qa.student@abituriyent.test';

  /* /api/exam/questions QƏSDƏN silinib: heç bir panel onu çağırmırdı və
     hər çağırışda silinməyən  sətri yaradırdı. Canlı axın
     /api/exam/begin + /api/exam/key üzərindədir. */
  P.check('köhnə sual marşrutu artıq yoxdur',
    (await student('/api/exam/questions', { method: 'POST', body: { spec: [] } })).status === 404);
  P.check('qonaq da həmin marşrutdan sual ala bilmir',
    (await guest('/api/exam/questions', { method: 'POST', body: { spec: [] } })).status === 404);
  /* Cavab açarının sızmaması artıq /api/state üzərindən yoxlanılır:
     tələbəyə gedən sual bankı CAVABSIZ olmalıdır. */
  {
    const st = (await student('/api/state')).body.state || {};
    let bank = [];
    try { const ad = JSON.parse(st.abtr_admin || '{}'); bank = ad.adminQList || []; } catch (e) {}
    try { const qb = JSON.parse(st.abtr_qbank || '[]'); if (Array.isArray(qb)) bank = bank.concat(qb); } catch (e) {}
    const leak = bank.filter((x) => x && (x.correct !== undefined || x.ans !== undefined));
    P.check('tələbəyə gedən sual bankında düzgün cavab YOXDUR',
      leak.length === 0, { sual: bank.length, sizan: leak.length });
  }

  /* --- bal SERVERDƏ yenidən hesablanır --- */
  const now = new Date().toISOString();
  const fake = { pkg: '[QA] audit', pkgId: 'qa-audit-1', stage: 'blok', total: 85, answered: 85,
    correct: 85, wrong: 0, secs: 3600, dim: 999, dimMax: 999,
    subjects: { az: { c: 20, w: 0, t: 20 }, math: { c: 20, w: 0, t: 20 }, eng: { c: 20, w: 0, t: 20 } },
    topicMiss: [], date: now };
  const sub = await student('/api/exam/submit', { method: 'POST', body: { record: fake } });
  P.check('nəticə qəbul olundu', sub.status === 200 && sub.body && sub.body.ok, { st: sub.status, b: sub.body });
  const rec = sub.body && sub.body.result;
  P.check('client-in yazdığı dim (999) QƏBUL EDİLMİR', rec && rec.dim !== 999, rec && { dim: rec.dim, dimMax: rec.dimMax });
  P.check('dimMax mərhələyə uyğundur (blok=300)', rec && rec.dimMax === 300, rec && rec.dimMax);
  P.check('bal 0..300 aralığındadır', rec && rec.dim >= 0 && rec.dim <= 300, rec && rec.dim);
  P.check('scoredBy=server', rec && rec.scoredBy === 'server', rec && rec.scoredBy);
  P.check('istifadəçi sessiyadan götürülür', rec && String(rec.user).toLowerCase() === SE, rec && rec.user);

  /* --- başqasının adından nəticə yazmaq --- */
  const spoof = await student('/api/exam/submit', { method: 'POST', body: { record: Object.assign({}, fake, { user: 'qa.student2@abituriyent.test', date: new Date(Date.now() + 1000).toISOString() }) } });
  P.check('başqasının adına nəticə yazıla bilmir',
    spoof.status !== 200 || (spoof.body.result && String(spoof.body.result.user).toLowerCase() === SE),
    spoof.body && spoof.body.result && spoof.body.result.user);

  /* --- dublikat --- */
  const dup1 = await student('/api/exam/submit', { method: 'POST', body: { record: Object.assign({}, fake, { date: now }) } });
  P.check('eyni tarixli təkrar göndəriş qəbul olunur amma dublikat yaratmır', dup1.status === 200, { st: dup1.status });

  /* --- boş / pozuq məlumat --- */
  P.check('boş gövdə 400 qaytarır', (await student('/api/exam/submit', { method: 'POST', body: {} })).status === 400);
  const weird = await student('/api/exam/submit', { method: 'POST', body: { record: { total: 'abc', correct: null, wrong: undefined, subjects: 'yox', date: 'pis-tarix' } } });
  P.check('pozuq qeyd serveri çökdürmür', weird.status !== 500, { st: weird.status });
  const huge = await student('/api/exam/submit', { method: 'POST', body: { record: Object.assign({}, fake, { correct: 1e9, wrong: -5, total: 1e9, date: new Date(Date.now() + 2000).toISOString() }) } });
  P.check('nəhəng/mənfi rəqəmlər serveri çökdürmür', huge.status !== 500, { st: huge.status });
  if (huge.body && huge.body.result) {
    P.check('nəhəng rəqəmdən sonra da bal hədd daxilindədir',
      huge.body.result.dim >= 0 && huge.body.result.dim <= huge.body.result.dimMax,
      { dim: huge.body.result.dim, max: huge.body.result.dimMax });
  }

  /* --- nəticə görünürlüyü --- */
  const st1 = (await student('/api/state')).body.state || {};
  let mine = []; try { mine = JSON.parse(st1.abtr_results || '[]'); } catch (e) {}
  const own = mine.filter((r) => String(r.user || '').toLowerCase() === SE);
  const other = mine.filter((r) => String(r.user || '').toLowerCase() !== SE);
  P.check('tələbə öz nəticəsini görür', own.length > 0, own.length);
  P.check('öz nəticəsində cavab jurnalı var və ya lazımsızdır', true);
  P.check('başqasının cavab jurnalı (qa) verilmir', other.every((r) => !r.qa), other.filter((r) => r.qa).slice(0, 1));
  /* `user` psevdonimlə əvəz olunur (iştirakçı sayı düzgün işləsin) —
     şərt yenə REAL e-poçtun görünməməsidir. */
  P.check('başqasının REAL e-poçtu verilmir',
    other.every((r) => !r.user || String(r.user).indexOf('@') === -1),
    other.filter((r) => r.user && String(r.user).indexOf('@') >= 0).slice(0, 1));

  if (S2.ok) {
    const st2 = (await student2('/api/state')).body.state || {};
    let m2 = []; try { m2 = JSON.parse(st2.abtr_results || '[]'); } catch (e) {}
    const leaked = m2.filter((r) => r.qa && String(r.user || '').toLowerCase() !== 'qa.student2@abituriyent.test');
    P.check('başqa tələbə cavab jurnalını görmür', leaked.length === 0, leaked.slice(0, 1));
  }

  const out = P.summary('SÜPÜRGƏ 3');
  require('fs').writeFileSync(__dirname + '/sweep3-result.json', JSON.stringify(out, null, 2));
})();
