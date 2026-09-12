/* SÜPÜRGƏ 2 — abunəlik dövrü, ödəniş, komissiya */
const P = require('./probe.js');
const PW = process.env.QA_PW;

(async () => {
  console.log('\n  SÜPÜRGƏ 2 — abunəlik, ödəniş, komissiya\n  ' + '─'.repeat(56));
  const A = await P.login(process.env.QA_ADMIN_EMAIL || 'admin@abituriyent.az', process.env.QA_ADMIN_PW || 'Abituriyent2026');
  const T = await P.login('qa.teacher@abituriyent.test', PW);
  const S = await P.login('qa.student@abituriyent.test', PW);
  if (!A.ok || !T.ok || !S.ok) { P.check('girişlər', false, { A: A.ok, T: T.ok, S: S.ok }); P.summary('SÜPÜRGƏ 2'); return; }
  const admin = P.as(A.cookie), teacher = P.as(T.cookie), student = P.as(S.cookie);
  const SE = 'qa.student@abituriyent.test';

  const subOf = async () => {
    const st = (await admin('/api/state')).body.state || {};
    let m = {}; try { m = JSON.parse(st.abtr_subs || '{}'); } catch (e) {}
    return m[SE] || null;
  };

  /* təmiz başlanğıc */
  await admin('/api/admin/set-sub', { method: 'POST', body: { email: SE, action: 'cancel' } });

  /* 1. qrant */
  const g = await admin('/api/admin/set-sub', { method: 'POST', body: { email: SE, planCode: 'student_gold', action: 'grant' } });
  P.check('admin abunəlik verir', g.status === 200 && g.body.ok, g.body);
  let s1 = await subOf();
  P.check('abunəlik aktivdir', s1 && s1.status === 'active', s1);
  P.check('qiymət SERVERDƏN götürülür (client deyil)', s1 && typeof s1.priceAtStart === 'number' && s1.priceAtStart > 0, s1 && s1.priceAtStart);
  P.check('dövr sonu gələcəkdədir', s1 && new Date(s1.periodEnd) > new Date(), s1 && s1.periodEnd);

  /* 2. təkrar oxu — geri qayıtmır */
  await new Promise((r) => setTimeout(r, 600));
  const s1b = await subOf();
  P.check('təkrar oxuda abunəlik qalır (geri qayıtmır)', s1b && s1b.status === 'active', s1b);

  /* 3. ləğv DƏRHAL işləyir */
  const c = await admin('/api/admin/set-sub', { method: 'POST', body: { email: SE, action: 'cancel' } });
  P.check('ləğv cavabı ok', c.status === 200 && c.body.ok, c.body);
  const s2 = await subOf();
  P.check('ləğvdən sonra status active DEYİL', s2 && s2.status !== 'active', s2);
  await new Promise((r) => setTimeout(r, 600));
  const s2b = await subOf();
  P.check('təkrar oxuda da ləğv qalır', s2b && s2b.status !== 'active', s2b);

  /* 4. qiymət client-dən qəbul edilmir */
  await admin('/api/admin/set-sub', { method: 'POST', body: { email: SE, action: 'cancel' } });
  const sub = await student('/api/sub/subscribe', { method: 'POST', body: { planCode: 'student_gold', price: 1 } });
  if (sub.status === 200 && sub.body && sub.body.ok) {
    P.check('tələbənin göndərdiyi qiymət (1) QƏBUL EDİLMİR',
      sub.body.sub && sub.body.sub.priceAtStart !== 1, sub.body.sub && sub.body.sub.priceAtStart);
  } else {
    P.check('abunə endpointi cavab verir (ödəniş provayderi yoxdursa rədd normaldır)',
      [200, 400, 402, 403].includes(sub.status), { st: sub.status, b: sub.body });
  }

  /* 5. idempotentlik */
  const k = 'qa-idem-' + Date.now();
  const a1 = await student('/api/sub/subscribe', { method: 'POST', body: { planCode: 'student_silver', idemKey: k } });
  const a2 = await student('/api/sub/subscribe', { method: 'POST', body: { planCode: 'student_silver', idemKey: k } });
  const p1 = a1.body && a1.body.payment, p2 = a2.body && a2.body.payment;
  P.check('eyni idemKey dublikat ödəniş yaratmır', !p1 || !p2 || p1.id === p2.id, { p1: p1 && p1.id, p2: p2 && p2.id });

  /* 6. olmayan istifadəçi / plan */
  P.check('olmayan istifadəçiyə abunəlik → 404',
    (await admin('/api/admin/set-sub', { method: 'POST', body: { email: 'yoxdur@qa.test', planCode: 'student_gold', action: 'grant' } })).status === 404);
  const badPlan = await admin('/api/admin/set-sub', { method: 'POST', body: { email: SE, planCode: 'yoxdur_plan', action: 'grant' } });
  P.check('olmayan plan qəbul edilmir', badPlan.status >= 400, { st: badPlan.status, b: badPlan.body });

  /* 7. mənfi / saxta məbləğ */
  const neg = await student('/api/sub/subscribe', { method: 'POST', body: { planCode: 'student_gold', price: -500 } });
  P.check('mənfi qiymət sistemi pozmur', neg.status !== 500, { st: neg.status });

  /* 8. aktiv olmayan abunəliyi ləğv */
  await admin('/api/admin/set-sub', { method: 'POST', body: { email: SE, action: 'cancel' } });
  const c2 = await admin('/api/admin/set-sub', { method: 'POST', body: { email: SE, action: 'cancel' } });
  P.check('təkrar ləğv aydın xəta qaytarır (500 deyil)', c2.status !== 500, { st: c2.status, b: c2.body });

  /* 9. admin statistikası */
  const stat = (await admin('/api/admin/stats')).body;
  P.check('stats strukturu düzgündür',
    stat && stat.ok && stat.stats && typeof stat.stats.active === 'number' && Array.isArray(stat.stats.rows),
    stat && stat.stats && Object.keys(stat.stats));
  P.check('mrr mənfi deyil', stat && stat.stats && stat.stats.mrr >= 0, stat && stat.stats && stat.stats.mrr);

  const out = P.summary('SÜPÜRGƏ 2');
  require('fs').writeFileSync(__dirname + '/sweep2-result.json', JSON.stringify(out, null, 2));
})();
