/* SÜPÜRGƏ 1 — rol sərhədləri, icazələr, məlumat sızması */
const P = require('./probe.js');
const PW = process.env.QA_PW;

(async () => {
  console.log('\n  SÜPÜRGƏ 1 — rol sərhədləri və məlumat sızması\n  ' + '─'.repeat(56));

  const A = await P.login(process.env.QA_ADMIN_EMAIL || 'admin@abituriyent.az', process.env.QA_ADMIN_PW || 'Abituriyent2026');
  const T = await P.login('qa.teacher@abituriyent.test', PW);
  const S = await P.login('qa.student@abituriyent.test', PW);
  const S2 = await P.login('qa.student2@abituriyent.test', PW);
  const G = { cookie: '' };
  P.check('QA admin girişi', A.ok, A.res.body);
  P.check('QA müəllim girişi', T.ok, T.res.body);
  P.check('QA tələbə girişi', S.ok, S.res.body);
  if (!A.ok || !T.ok || !S.ok) { P.summary('SÜPÜRGƏ 1'); return; }

  const admin = P.as(A.cookie), teacher = P.as(T.cookie), student = P.as(S.cookie), guest = P.as('');

  /* --- admin endpointləri --- */
  const ADMIN_EPS = ['/api/admin/users', '/api/admin/stats', '/api/admin/pending', '/api/admin/ai-usage'];
  for (const ep of ADMIN_EPS) {
    P.check('admin ' + ep + ' → 200', (await admin(ep)).status === 200);
    P.check('müəllim ' + ep + ' → 403', (await teacher(ep)).status === 403);
    P.check('tələbə ' + ep + ' → 403', (await student(ep)).status === 403);
    P.check('qonaq ' + ep + ' → 401/403', [401, 403].includes((await guest(ep)).status));
  }

  /* --- yazı icazələri --- */
  const WRITE = {
    abtr_admin: '{"x":1}', abtr_users: '[]', abtr_subPlans: '[]', abtr_qbank: '[]',
    abtr_commTiers: '[]', abtr_commSettings: '{}', abtr_moderation: '{}',
    abtr_seed_v: '99', abtr_qbList: '[]', abtr_hwList: '[]', abtr_notifs: '[]',
    abtr_teacherStudents: '[]', abtr_admins: '[]', abtr_tpls: '{}',
    abtr_stuTeacher: '{"qa.student@abituriyent.test":"qa.teacher@abituriyent.test"}',
    abtr_joinReqs: '[]', abtr_results: '[]', abtr_subs: '{}', abtr_payTx: '[]',
    abtr_commTx: '[]', abtr_payouts: '[]', abtr_subAudit: '[]', abtr_aiUsage: '{}',
    abtr_myTeacher: '{"code":"X"}'
  };
  for (const [who, call] of [['tələbə', student], ['müəllim', teacher]]) {
    const r = await call('/api/state', { method: 'POST', body: { patch: WRITE } });
    const applied = (r.body && r.body.applied) || [];
    P.check(who + ' qadağan açarların HEÇ BİRİNİ yaza bilmir', applied.length === 0, { applied });
  }

  /* --- oxu sızması --- */
  const sSnap = (await student('/api/state')).body || {};
  const sState = sSnap.state || {};
  const LEAK = ['abtr_commTx', 'abtr_payouts', 'abtr_subAudit', 'abtr_regs', 'abtr_moderation',
    'abtr_commTiers', 'abtr_commSettings', 'abtr_users', 'abtr_admins', 'abtr_tpls'];
  LEAK.forEach((k) => P.check('tələbə ' + k + ' GÖRMÜR', sState[k] === undefined, { deyer: String(sState[k]).slice(0, 60) }));

  /* aiUsage gəlir, amma YALNIZ öz sayğacı ilə (ownSubs dilimi) */
  { let au={}; try{ au=JSON.parse(sState.abtr_aiUsage||'{}'); }catch(e){}
    const keys=Object.keys(au).filter(k=>k!=='qa.student@abituriyent.test');
    P.check('aiUsage-da BAŞQASININ sayğacı yoxdur', keys.length===0, keys.slice(0,3)); }

  /* admin bloku tələbəyə açılmamalıdır */
  let adm = {}; try { adm = JSON.parse(sState.abtr_admin || '{}'); } catch (e) {}
  ['admExpenses', 'admIncomes', 'admPromos', 'admSet'].forEach((k) =>
    P.check('tələbəyə abtr_admin.' + k + ' getmir', adm[k] === undefined, { var: !!adm[k] }));

  /* başqa tələbənin şəxsi məlumatı */
  const users = adm.adminUsers || [];
  const others = users.filter((u) => String(u.email || '').toLowerCase() !== 'qa.student@abituriyent.test');
  P.check('başqasının telefonu görünmür', others.every((u) => !u.phone), others.slice(0, 2));
  P.check('başqasının e-poçtu görünmür', others.every((u) => !u.email), others.slice(0, 2));

  /* müəllim başqa müəllimin sinfini görməməlidir */
  const tSnap = (await teacher('/api/state')).body || {};
  let stuMap = {}; try { stuMap = JSON.parse((tSnap.state || {}).abtr_stuTeacher || '{}'); } catch (e) {}
  P.check('müəllim yalnız ÖZ bağlantılarını görür',
    Object.values(stuMap).every((v) => String(v).toLowerCase() === 'qa.teacher@abituriyent.test'), stuMap);

  /* --- kimlik saxtakarlığı: başqasının adından əməliyyat --- */
  const fake = await student('/api/teacher/join-decide', { method: 'POST', body: { email: 'qa.student2@abituriyent.test', approve: true } });
  P.check('tələbə təsdiq endpointini işlədə bilmir', fake.status === 403, fake.body);

  const fakeSub = await teacher('/api/admin/set-sub', { method: 'POST', body: { email: 'qa.student@abituriyent.test', planCode: 'student_gold', action: 'grant' } });
  P.check('müəllim abunəlik verə bilmir', fakeSub.status === 403, fakeSub.body);

  /* QONAQ ortaq siyahılara yaza bilirdi (AUDIT): dəstək yazışması və sual
     şikayəti giriş olmadan əlavə edilirdi — anonim məzmun admin/müəllim
     panelində görünürdü, üstəlik 500-lük hədd doldurulub qanuni qeydlər
     sıxışdırıla bilirdi. */
  {
    const bad = [];
    for (const k of ['abtr_qReports', 'abtr_supportThreads']) {
      const r = await guest('/api/state', { method: 'POST',
        body: { patch: { [k]: JSON.stringify([{ id: 'qonaq', msgs: [{ text: 'x' }] }]) } } });
      if (((r.body && r.body.applied) || []).indexOf(k) >= 0) bad.push(k);
    }
    P.check('qonaq ortaq siyahılara YAZA BİLMİR', bad.length === 0, bad);
    const reg = await guest('/api/state', { method: 'POST',
      body: { patch: { abtr_regs: JSON.stringify([{ id: 'qeydiyyat-sorgusu' }]) } } });
    P.check('landing qeydiyyat sorğusu qonaqdan qəbul olunur',
      reg.status === 200 || reg.status === 429, { st: reg.status });
  }

  const out = P.summary('SÜPÜRGƏ 1');
  require('fs').writeFileSync(__dirname + '/sweep1-result.json', JSON.stringify(out, null, 2));
})();
