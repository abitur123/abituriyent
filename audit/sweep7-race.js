/* =========================================================================
   SÜPÜRGƏ 7 — paralellik və yarış şəraiti
   -------------------------------------------------------------------------
   Bu platformada əvvəllər məhz burada baq olub: «oxu → dəyiş → bütövlükdə
   geri yaz» naxışı eyni anda iki dəyişikliyi bir-birinin üzərinə yazırdı
   (premium abunəliyin geri dönməsi ailəsi). Ona görə paralel yazılar,
   dublikatlar və ortaq siyahılar ayrıca yoxlanılır.
   ========================================================================= */
const P = require('./probe.js');
const PW = process.env.QA_PW;

const uniq = () => Date.now().toString(36) + Math.floor(Math.random() * 1e5);

(async () => {
  console.log('\n  SÜPÜRGƏ 7 — paralellik və yarış şəraiti\n  ' + '─'.repeat(56));
  const A = await P.login(process.env.QA_ADMIN_EMAIL || 'admin@abituriyent.az',
    process.env.QA_ADMIN_PW || 'Abituriyent2026');
  const admin = P.as(A.cookie);
  const guest = P.as('');

  /* təmiz tələbə — əvvəlki qaçışlardan asılı olmasın */
  const EM = 'qa.r' + uniq() + '@abituriyent.test';
  await guest('/api/auth/register', { method: 'POST',
    body: { email: EM, password: PW, name: '[QA] Race', group: 'I', grade: '11' } });
  await admin('/api/admin/verify-user', { method: 'POST', body: { email: EM } });
  const S = await P.login(EM, PW);
  if (!S.ok) { P.check('yarış tələbəsi girişi', false, S.res && S.res.body); P.summary('SÜPÜRGƏ 7'); return; }
  const student = P.as(S.cookie);

  /* --- 1. eyni açara 20 paralel yazı: sonuncu qalmalı, çökmə olmamalı --- */
  {
    const N = 20;
    const rs = await Promise.all(Array.from({ length: N }, (_, i) =>
      student('/api/state', { method: 'POST', body: { patch: { abtr_examDone: JSON.stringify({ n: i }) } } })));
    P.check('20 paralel yazının hamısı cavab alır',
      rs.every((r) => r.status === 200), rs.map((r) => r.status).filter((x) => x !== 200).slice(0, 5));
    await new Promise((r) => setTimeout(r, 800));
    const st = (await student('/api/state')).body.state || {};
    let v = null; try { v = JSON.parse(st.abtr_examDone || 'null'); } catch (e) {}
    P.check('paralel yazıdan sonra açar POZULMUR (etibarlı JSON)',
      v && typeof v === 'object' && typeof v.n === 'number', v);
  }

  /* --- 2. eyni nəticə 10 dəfə paralel: DUBLİKAT yaranmamalı --- */
  {
    const date = new Date().toISOString();
    const rec = { pkg: '[QA] race', pkgId: 'qa-race-' + uniq(), stage: 'blok', total: 85, answered: 85,
      correct: 60, wrong: 25, secs: 3600,
      subjects: { az: { c: 20, w: 10, t: 30 }, math: { c: 20, w: 5, t: 25 }, eng: { c: 20, w: 10, t: 30 } },
      topicMiss: [], date: date };
    const rs = await Promise.all(Array.from({ length: 10 }, () =>
      student('/api/exam/submit', { method: 'POST', body: { record: rec } })));
    P.check('eyni nəticənin 10 paralel göndərişi qəbul olunur',
      rs.every((r) => r.status === 200 && r.body && r.body.ok), rs.map((r) => r.status));
    await new Promise((r) => setTimeout(r, 1200));
    const st = (await student('/api/state')).body.state || {};
    let rows = []; try { rows = JSON.parse(st.abtr_results || '[]'); } catch (e) {}
    const same = rows.filter((r) => String(r.pkgId) === rec.pkgId);
    P.check('eyni cəhd DUBLİKAT yaratmır (10 göndəriş → 1 sətir)',
      same.length === 1, { tapilan: same.length });
  }

  /* --- 3. FƏRQLİ nəticələr paralel: heç biri İTMİR --- */
  {
    const TAG = 'qa-lost-' + uniq();
    const base = Date.now();
    const rs = await Promise.all(Array.from({ length: 8 }, (_, i) =>
      student('/api/exam/submit', { method: 'POST', body: { record: {
        pkg: '[QA] lost', pkgId: TAG + '-' + i, stage: 'blok', total: 85, answered: 85,
        correct: 50 + i, wrong: 35 - i, secs: 600,
        subjects: { az: { c: 20, w: 10, t: 30 } }, topicMiss: [],
        date: new Date(base + i * 1000).toISOString() } } })));
    P.check('8 fərqli nəticənin hamısı qəbul olunur', rs.every((r) => r.status === 200));
    await new Promise((r) => setTimeout(r, 1500));
    const st = (await student('/api/state')).body.state || {};
    let rows = []; try { rows = JSON.parse(st.abtr_results || '[]'); } catch (e) {}
    const mine = rows.filter((r) => String(r.pkgId || '').indexOf(TAG) === 0);
    P.check('paralel göndərilən 8 nəticənin heç biri İTMİR',
      mine.length === 8, { tapilan: mine.length });
  }

  /* --- 4. ortaq siyahıya paralel yazı: başqasının yazısı silinməməli --- */
  {
    const EM2 = 'qa.r' + uniq() + '@abituriyent.test';
    await guest('/api/auth/register', { method: 'POST',
      body: { email: EM2, password: PW, name: '[QA] Race2', group: 'I', grade: '11' } });
    await admin('/api/admin/verify-user', { method: 'POST', body: { email: EM2 } });
    const S2 = await P.login(EM2, PW);
    const student2 = P.as(S2.cookie);
    await Promise.all([
      student('/api/state', { method: 'POST', body: { patch: { abtr_supportThreads:
        JSON.stringify([{ id: EM, msgs: [{ text: 'birinci' }] }]) } } }),
      student2('/api/state', { method: 'POST', body: { patch: { abtr_supportThreads:
        JSON.stringify([{ id: EM2, msgs: [{ text: 'ikinci' }] }]) } } })
    ]);
    await new Promise((r) => setTimeout(r, 900));
    const st = (await admin('/api/state')).body.state || {};
    let th = []; try { th = JSON.parse(st.abtr_supportThreads || '[]'); } catch (e) {}
    const has1 = th.some((x) => String(x && x.id).toLowerCase() === EM);
    const has2 = th.some((x) => String(x && x.id).toLowerCase() === EM2);
    P.check('paralel yazıda hər iki istifadəçinin yazışması qalır',
      has1 && has2, { birinci: has1, ikinci: has2, cem: th.length });
  }

  /* --- 5. eyni anda giriş + çıxış: sessiya pozulmur --- */
  {
    const L = await P.login(EM, PW);
    const c = P.as(L.cookie);
    const rs = await Promise.all([
      c('/api/auth/me'), c('/api/auth/me'),
      c('/api/auth/logout', { method: 'POST', body: {} }),
      c('/api/auth/me'), c('/api/auth/me')
    ]);
    P.check('paralel giriş/çıxış 500 vermir', rs.every((r) => r.status < 500), rs.map((r) => r.status));
    const after = await c('/api/auth/me');
    P.check('çıxışdan sonra sessiya ETİBARSIZDIR (yarışdan sonra da)',
      !(after.body && after.body.user), after.body);
  }

  /* --- 6. abunəlik: paralel ləğv + bərpa --- */
  {
    const L = await P.login(EM, PW);
    const c = P.as(L.cookie);
    const rs = await Promise.all([
      c('/api/sub/cancel', { method: 'POST', body: {} }),
      c('/api/sub/resume', { method: 'POST', body: {} }),
      c('/api/sub/cancel', { method: 'POST', body: {} })
    ]);
    P.check('paralel abunəlik əməliyyatları çökmür', rs.every((r) => r.status < 500), rs.map((r) => r.status));
    const st = (await c('/api/state')).body.state || {};
    let subs = {}; try { subs = JSON.parse(st.abtr_subs || '{}'); } catch (e) {}
    P.check('abunəlik xəritəsi pozulmur', subs && typeof subs === 'object' && !Array.isArray(subs), subs);
  }

  /* --- 7. 60 paralel oxu: server düşmür --- */
  {
    const rs = await Promise.all(Array.from({ length: 60 }, () => student('/api/state')));
    const bad = rs.filter((r) => r.status !== 200);
    P.check('60 paralel oxunun hamısı 200 alır', bad.length === 0, bad.map((r) => r.status).slice(0, 5));
    const h = await guest('/api/health');
    P.check('yükdən sonra server sağdır', h.status === 200 && h.body && h.body.ok, h.status);
  }

  /* İMTAHAN SESSİYALARI (AUDIT): bütün tələbələrin sessiyaları TƏK qlobal
     sətirdə idi və «oxu → dəyiş → geri yaz» naxışı ilə saxlanılırdı. İki
     tələbə eyni anda başlayanda birinin sessiyası itirdi, təhvildə cavab
     açarı verilmirdi və BAL HESABLANMIRDI. İndi per-user saxlanılır. */
  {
    const N = 6;
    const kids = [];
    for (let i = 0; i < N; i++) {
      const em = 'qa.es' + uniq() + i + '@abituriyent.test';
      await guest('/api/auth/register', { method: 'POST',
        body: { email: em, password: PW, name: '[QA] Sess', group: 'I', grade: '11' } });
      await admin('/api/admin/verify-user', { method: 'POST', body: { email: em } });
      const s2 = await P.login(em, PW);
      kids.push(P.as(s2.cookie));
    }
    const ids = Array.from({ length: 20 }, (_, i) => 'math|closed|sual ' + i);
    const begins = await Promise.all(kids.map((c) => c('/api/exam/begin', { method: 'POST', body: { ids } })));
    P.check(N + ' tələbə EYNİ ANDA imtahana başlaya bilir',
      begins.every((r) => r.body && r.body.ok), begins.map((r) => r.status));
    const keys = await Promise.all(kids.map((c, i) =>
      c('/api/exam/key', { method: 'POST', body: { sessionId: begins[i].body.sessionId, ids } })));
    P.check('paralel başlayanların HAMISI cavab açarı alır (sessiya itmir)',
      keys.every((r) => r.body && r.body.ok),
      keys.map((r, i) => (r.body && r.body.ok) ? null : { i: i, err: r.body && r.body.err }).filter(Boolean));
    const steal = await kids[0]('/api/exam/key', { method: 'POST',
      body: { sessionId: begins[1].body.sessionId, ids } });
    P.check('başqasının sessiyası ilə cavab açarı alınmır',
      !(steal.body && steal.body.ok), steal.body);
  }

  P.summary('SÜPÜRGƏ 7');
})();
