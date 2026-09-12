/* =========================================================================
   SÜPÜRGƏ 10 — abunəliyin ömür dövrü
   -------------------------------------------------------------------------
   Abunəlik bu platformada ən çox baq çıxan sahə olub (premium geri qayıdır,
   ləğv işləmir). Burada bütün keçidlər ardıcıl yoxlanılır:
     yoxdur → abunə → ləğv (dövr sonuna) → bərpa → dərhal ləğv →
     yenidən abunə → endirmə → vaxtın bitməsi
   ========================================================================= */
const P = require('./probe.js');
const PW = process.env.QA_PW;
const uniq = () => Date.now().toString(36) + Math.floor(Math.random() * 1e4);

(async () => {
  console.log('\n  SÜPÜRGƏ 10 — abunəlik ömür dövrü\n  ' + '─'.repeat(56));

  const A = await P.login(process.env.QA_ADMIN_EMAIL || 'admin@abituriyent.az',
    process.env.QA_ADMIN_PW || 'Abituriyent2026');
  if (!A.ok) { P.check('admin girişi', false); P.summary('SÜPÜRGƏ 10'); return; }
  const admin = P.as(A.cookie), guest = P.as('');

  const EM = 'qa.sub' + uniq() + '@abituriyent.test';
  await guest('/api/auth/register', { method: 'POST',
    body: { email: EM, password: PW, name: '[QA] Sub', group: 'I', grade: '11' } });
  await admin('/api/admin/verify-user', { method: 'POST', body: { email: EM } });
  const S = await P.login(EM, PW);
  if (!S.ok) { P.check('tələbə girişi', false, S.res && S.res.body); P.summary('SÜPÜRGƏ 10'); return; }
  const stu = P.as(S.cookie);

  const subOf = async () => {
    const st = (await stu('/api/state')).body.state || {};
    let m = {}; try { m = JSON.parse(st.abtr_subs || '{}'); } catch (e) {}
    return m[EM] || null;
  };
  const feature = async () =>
    ((await stu('/api/sub/feature?f=exam_access')).body || {}).allowed === true;

  /* --- 1. başlanğıc: abunəlik yoxdur --- */
  P.check('başlanğıcda abunəlik yoxdur', (await subOf()) === null);
  P.check('başlanğıcda premium xüsusiyyəti bağlıdır', (await feature()) === false);

  /* --- 2. abunə ol --- */
  {
    const r = await stu('/api/sub/subscribe', { method: 'POST', body: { planCode: 'student_gold', price: 1 } });
    P.check('abunəlik yaranır', r.status === 200 && r.body && r.body.ok, r.body);
    P.check('qiymət CLIENT-dən götürülmür (25)', r.body && r.body.sub && r.body.sub.priceAtStart === 25,
      r.body && r.body.sub && r.body.sub.priceAtStart);
    const s = await subOf();
    P.check('status active-dir', s && s.status === 'active', s && s.status);
    P.check('dövr sonu gələcəkdədir', s && new Date(s.periodEnd) > new Date(), s && s.periodEnd);
    P.check('premium xüsusiyyəti açıldı', (await feature()) === true);
  }

  /* --- 3. dövr sonuna ləğv: premium DƏRHAL getməməlidir --- */
  {
    const r = await stu('/api/sub/cancel', { method: 'POST', body: {} });
    P.check('ləğv qəbul olunur', r.status === 200 && r.body && r.body.ok, r.body);
    const s = await subOf();
    P.check('cancelAtPeriodEnd qoyulur', s && s.cancelAtPeriodEnd === true, s && s.cancelAtPeriodEnd);
    P.check('status hələ active-dir (ödənilmiş dövr bitməyib)', s && s.status === 'active', s && s.status);
    P.check('premium dövr sonuna qədər İŞLƏYİR', (await feature()) === true);
  }

  /* --- 4. bərpa --- */
  {
    const r = await stu('/api/sub/resume', { method: 'POST', body: {} });
    P.check('bərpa qəbul olunur', r.status === 200 && r.body && r.body.ok, r.body);
    const s = await subOf();
    P.check('cancelAtPeriodEnd götürülür', s && !s.cancelAtPeriodEnd, s && s.cancelAtPeriodEnd);
    P.check('bərpadan sonra premium işləyir', (await feature()) === true);
  }

  /* --- 5. endirmə planlaşdırılır (dərhal tətbiq olunmur) --- */
  {
    const r = await stu('/api/sub/downgrade', { method: 'POST', body: { planCode: 'student_silver' } });
    P.check('endirmə qəbul olunur', r.status === 200 && r.body && r.body.ok, r.body);
    const s = await subOf();
    P.check('nextPlan qeyd olunur', s && s.nextPlan === 'student_silver', s && s.nextPlan);
    P.check('cari plan DƏRHAL dəyişmir', s && s.planCode === 'student_gold', s && s.planCode);
  }

  /* --- 6. admin DƏRHAL ləğv edir --- */
  {
    const r = await admin('/api/admin/set-sub', { method: 'POST', body: { email: EM, action: 'cancel' } });
    P.check('admin ləğv əmri qəbul olunur', r.status === 200, { st: r.status, b: r.body });
    const s = await subOf();
    P.check('admin ləğvindən sonra status active DEYİL',
      !s || s.status !== 'active', s && s.status);
    P.check('admin ləğvindən sonra premium BAĞLANIR', (await feature()) === false);
  }

  /* --- 7. ləğvdən sonra «bərpa» nə edir --- */
  {
    const before = await subOf();
    const r = await stu('/api/sub/resume', { method: 'POST', body: {} });
    const after = await subOf();
    const feat = await feature();
    /* Ya bərpa HƏQİQƏTƏN işləməlidir, ya da açıq şəkildə imtina etməlidir.
       «ok:true» deyib heç nə etməmək istifadəçini aldadır. */
    const honest = (r.body && r.body.ok && feat) || (r.body && !r.body.ok);
    P.check('ləğv olunmuş abunəlikdə «bərpa» YALAN uğur qaytarmır',
      honest, { cavab: r.body, statusEvvel: before && before.status,
        statusSonra: after && after.status, premium: feat });
  }

  /* --- 8. yenidən abunə olmaq mümkündür --- */
  {
    const r = await stu('/api/sub/subscribe', { method: 'POST', body: { planCode: 'student_silver' } });
    P.check('ləğvdən sonra yenidən abunə olmaq olur', r.status === 200 && r.body && r.body.ok, r.body);
    const s = await subOf();
    P.check('yeni abunəlik active-dir', s && s.status === 'active', s && s.status);
    P.check('yeni planın qiyməti düzgündür (12)', r.body && r.body.sub && r.body.sub.priceAtStart === 12,
      r.body && r.body.sub && r.body.sub.priceAtStart);
    P.check('yenidən abunədən sonra premium açıqdır', (await feature()) === true);
  }

  /* --- 9. başqasının abunəliyinə toxunmaq olmur --- */
  {
    const st = (await stu('/api/state')).body.state || {};
    let m = {}; try { m = JSON.parse(st.abtr_subs || '{}'); } catch (e) {}
    const yad = Object.keys(m).filter((k) => k !== EM);
    P.check('tələbə YALNIZ öz abunəliyini görür', yad.length === 0, yad.slice(0, 4));

    const w = await stu('/api/state', { method: 'POST',
      body: { patch: { abtr_subs: JSON.stringify({ [EM]: { planCode: 'student_gold', status: 'active' } }) } } });
    P.check('client abunəlik cədvəlinə YAZA BİLMİR',
      ((w.body && w.body.applied) || []).indexOf('abtr_subs') < 0, w.body);
  }

  /* --- 10. ödəniş tarixçəsi öz sahibinə aiddir --- */
  {
    const st = (await stu('/api/state')).body.state || {};
    let tx = []; try { tx = JSON.parse(st.abtr_payTx || '[]'); } catch (e) {}
    const yad = tx.filter((t) => String(t.user || '').toLowerCase() !== EM);
    P.check('tələbə YALNIZ öz ödənişlərini görür', yad.length === 0, yad.slice(0, 3));
    P.check('ödəniş tarixçəsində bu tələbənin yazıları var', tx.length >= 2, tx.length);
  }

  console.log('  (abunəlik tələbəsi: ' + EM + ')');
  P.summary('SÜPÜRGƏ 10');
})();
