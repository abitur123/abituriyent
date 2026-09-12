/* SÜPÜRGƏ 4 — müəllim kodu, təsdiq axını, sinif görünürlüyü */
const P = require('./probe.js');
const PW = process.env.QA_PW;
/* Hər qaçışa YENİ tələbə: bağlantı bir dəfə qurulandan sonra sabit
   hesabla «təsdiqdən əvvəl müəllimi yoxdur» yoxlaması mənasız olur. */
const RUN = 'qa.j' + Date.now().toString(36) + Math.floor(Math.random() * 1e4);
const SE = RUN + 'a@abituriyent.test', S2E = RUN + 'b@abituriyent.test';
const TE = 'qa.teacher@abituriyent.test', T2E = 'qa.teacher2@abituriyent.test';

(async () => {
  console.log('\n  SÜPÜRGƏ 4 — bağlantı və təsdiq\n  ' + '─'.repeat(56));
  const A = await P.login(process.env.QA_ADMIN_EMAIL || 'admin@abituriyent.az', process.env.QA_ADMIN_PW || 'Abituriyent2026');
  const T = await P.login(TE, PW), T2 = await P.login(T2E, PW);
  /* təmiz tələbələri yaradıb admin ilə təsdiqləyirik */
  {
    const g = P.as('');
    const adm0 = P.as(A.cookie);
    for (const em of [SE, S2E]) {
      await g('/api/auth/register', { method: 'POST', body: {
        email: em, password: PW, name: '[QA] Join', group: 'I', grade: '11' } });
      await adm0('/api/admin/verify-user', { method: 'POST', body: { email: em } });
    }
  }
  const S = await P.login(SE, PW), S2 = await P.login(S2E, PW);
  if (!T.ok || !S.ok || !T2.ok || !S2.ok) { P.check('girişlər', false, { T: T.ok, T2: T2.ok, S: S.ok, S2: S2.ok }); P.summary('SÜPÜRGƏ 4'); return; }
  const teacher = P.as(T.cookie), teacher2 = P.as(T2.cookie), student = P.as(S.cookie), student2 = P.as(S2.cookie), admin = P.as(A.cookie);

  /* --- kod --- */
  const c1 = await teacher('/api/teacher/code', { method: 'POST', body: {} });
  P.check('müəllim yeni kod ala bilir', c1.status === 200 && c1.body.ok, c1.body);
  const CODE = c1.body && c1.body.code;
  P.check('kod formatı düzgündür (3 hərf + 4 rəqəm)', /^[A-Z]{3}-\d{4}$/.test(String(CODE)), CODE);
  const c2 = await teacher2('/api/teacher/code', { method: 'POST', body: {} });
  P.check('iki müəllimin kodu fərqlidir', c2.body && c2.body.code !== CODE, { a: CODE, b: c2.body && c2.body.code });
  P.check('tələbə kod yarada bilmir', (await student('/api/teacher/code', { method: 'POST', body: {} })).status === 403);

  /* --- qoşulma sorğusu --- */
  P.check('boş kod rədd edilir', (await student('/api/teacher/join', { method: 'POST', body: { code: '' } })).status === 400);
  P.check('yanlış kod 404', (await student('/api/teacher/join', { method: 'POST', body: { code: 'ZZZ-0000' } })).status === 404);
  const j = await student('/api/teacher/join', { method: 'POST', body: { code: CODE, subject: 'math' } });
  P.check('düzgün kod sorğu yaradır (pending)', j.status === 200 && j.body.ok && j.body.pending === true, j.body);
  P.check('müəllim kodu kiçik hərflə də işləyir',
    (await student2('/api/teacher/join', { method: 'POST', body: { code: String(CODE).toLowerCase() } })).status === 200);

  /* təsdiqdən əvvəl bağlantı olmamalıdır */
  const before = (await student('/api/state')).body.state || {};
  P.check('təsdiqdən ƏVVƏL myTeacher boşdur', !before.abtr_myTeacher || before.abtr_myTeacher === 'null', before.abtr_myTeacher);

  /* --- yad müəllim təsdiqləyə bilməz --- */
  const wrong = await teacher2('/api/teacher/join-decide', { method: 'POST', body: { email: SE, approve: true } });
  P.check('YAD müəllim başqasının sorğusunu təsdiqləyə bilmir', wrong.status === 404, { st: wrong.status, b: wrong.body });
  P.check('tələbə özünü təsdiqləyə bilmir', (await student('/api/teacher/join-decide', { method: 'POST', body: { email: SE, approve: true } })).status === 403);

  /* --- təsdiq --- */
  const d = await teacher('/api/teacher/join-decide', { method: 'POST', body: { email: SE, approve: true } });
  P.check('öz müəllimi təsdiqləyir', d.status === 200 && d.body.ok && d.body.status === 'accepted', d.body);
  const after = (await student('/api/state')).body.state || {};
  let mt = null; try { mt = JSON.parse(after.abtr_myTeacher || 'null'); } catch (e) {}
  P.check('təsdiqdən SONRA tələbə müəllimini görür', mt && String(mt.code).toUpperCase() === String(CODE).toUpperCase(), mt);

  const tst = (await teacher('/api/state')).body.state || {};
  let map = {}; try { map = JSON.parse(tst.abtr_stuTeacher || '{}'); } catch (e) {}
  P.check('müəllim tələbəni bağlantı xəritəsində görür', String(map[SE] || '').toLowerCase() === TE, map);

  let users = []; try { users = (JSON.parse(tst.abtr_admin || '{}').adminUsers) || []; } catch (e) {}
  P.check('müəllim tələbənin adını/e-poçtunu alır (siyahı qurula bilsin)',
    users.some((u) => String(u.email || '').toLowerCase() === SE), users.map((u) => u.email).slice(0, 5));

  /* --- yad müəllim bu tələbəni görməməlidir --- */
  const t2st = (await teacher2('/api/state')).body.state || {};
  let map2 = {}; try { map2 = JSON.parse(t2st.abtr_stuTeacher || '{}'); } catch (e) {}
  P.check('yad müəllim bu bağlantını görmür', map2[SE] === undefined, map2);

  /* --- rədd --- */
  const rej = await teacher('/api/teacher/join-decide', { method: 'POST', body: { email: S2E, approve: false } });
  P.check('rədd işləyir', rej.status === 200 && rej.body.status === 'rejected', rej.body);
  const t3 = (await teacher('/api/state')).body.state || {};
  let map3 = {}; try { map3 = JSON.parse(t3.abtr_stuTeacher || '{}'); } catch (e) {}
  P.check('rədd edilən tələbə bağlanmır', map3[S2E] === undefined, map3);

  /* --- sorğu görünürlüyü --- */
  const sReq = (await student('/api/state')).body.state || {};
  let sr = []; try { sr = JSON.parse(sReq.abtr_joinReqs || '[]'); } catch (e) {}
  P.check('tələbə YALNIZ öz sorğularını görür', sr.every((x) => String(x.email || '').toLowerCase() === SE), sr.map((x) => x.email).slice(0, 4));
  let tr = []; try { tr = JSON.parse(tst.abtr_joinReqs || '[]'); } catch (e) {}
  P.check('müəllim YALNIZ özünə ünvanlananları görür', tr.every((x) => String(x.teacher || '').toLowerCase() === TE), tr.map((x) => x.teacher).slice(0, 4));

  /* --- client sorğu uydura bilmirmi --- */
  const forge = await student('/api/state', { method: 'POST', body: { patch: { abtr_joinReqs: '[{"email":"qa.student@abituriyent.test","teacher":"qa.teacher2@abituriyent.test","status":"accepted"}]' } } });
  P.check('tələbə qoşulma sorğusunu uydura bilmir', !((forge.body && forge.body.applied) || []).includes('abtr_joinReqs'), forge.body);

  const out = P.summary('SÜPÜRGƏ 4');
  require('fs').writeFileSync(__dirname + '/sweep4-result.json', JSON.stringify(out, null, 2));
})();
