/* QA izlərini SİLMƏDƏN sayır — nəyin təsirlənəcəyini əvvəlcədən göstərir. */
const sb = require('../server/db-supabase.js');
const K = process.env.SUPABASE_SERVICE_ROLE_KEY;
const H = { apikey: K, Authorization: 'Bearer ' + K, 'Accept-Profile': 'abtr' };
const isQA = (v) => /qa\.|\[QA\]|abituriyent\.test/i.test(String(v == null ? '' : v));

(async () => {
  /* 1. hesablar */
  const accs = await sb.loadAccounts();
  const list = Array.isArray(accs) ? accs : Object.values(accs || {});
  const qaAcc = list.filter((a) => isQA(a.email) || isQA(a.name));
  console.log('QA hesabları: ' + qaAcc.length);
  qaAcc.forEach((a) => console.log('  ' + (a.role || '?').padEnd(8) + a.email + '  id=' + a.id));
  const qaEmails = new Set(qaAcc.map((a) => String(a.email || '').toLowerCase()));
  const qaIds = new Set(qaAcc.map((a) => a.id));

  /* 2. nəticələr */
  const res = await sb._rest('/abtr_results?select=id,user_email&limit=2000', { headers: H });
  const qaRes = (res || []).filter((r) => qaEmails.has(String(r.user_email || '').toLowerCase()));
  console.log('QA nəticələri: ' + qaRes.length + ' / ' + (res || []).length);

  /* 3. sessiyalar */
  const ses = await sb._rest('/abtr_sessions?select=token,uid&limit=2000', { headers: H });
  const qaSes = (ses || []).filter((s) => qaIds.has(s.uid));
  console.log('QA sessiyaları: ' + qaSes.length + ' / ' + (ses || []).length);

  /* 4. abunəliklər */
  const subs = await sb._rest('/abtr_subs?select=email&limit=2000', { headers: H });
  const qaSubs = (subs || []).filter((s) => qaEmails.has(String(s.email || '').toLowerCase()));
  console.log('QA abunəlikləri: ' + qaSubs.length + ' / ' + (subs || []).length);

  /* 5. maliyyə jurnalı */
  const led = await sb._rest('/abtr_ledger?select=id,kind,user_email&limit=3000', { headers: H });
  const qaLed = (led || []).filter((l) => qaEmails.has(String(l.user_email || '').toLowerCase()));
  console.log('QA maliyyə yazıları: ' + qaLed.length + ' / ' + (led || []).length);
  const byKind = {};
  qaLed.forEach((l) => { byKind[l.kind] = (byKind[l.kind] || 0) + 1; });
  Object.keys(byKind).forEach((k) => console.log('    ' + k + ': ' + byKind[k]));

  /* 6. per-user state sətirləri */
  const st = await sb._rest('/abtr_state?select=scope,key&limit=2000', { headers: H });
  const qaSt = (st || []).filter((r) => qaIds.has(String(r.scope || '').replace(/^u_/, 'u_')) ||
    Array.from(qaIds).some((id) => String(r.scope) === id));
  console.log('QA state sətirləri: ' + qaSt.length + ' / ' + (st || []).length);
  qaSt.forEach((r) => console.log('    ' + r.scope + ' | ' + r.key));

  /* 7. qlobal açarlarda QA izi */
  const globals = (st || []).filter((r) => r.scope === 'global').map((r) => r.key);
  const hits = [];
  for (const k of globals) {
    const rows = await sb._rest('/abtr_state?select=value&scope=eq.global&key=eq.' + encodeURIComponent(k), { headers: H });
    const v = rows && rows[0] ? String(rows[0].value == null ? '' : rows[0].value) : '';
    if (isQA(v)) hits.push(k);
  }
  console.log('QA izi olan QLOBAL açarlar: ' + (hits.length ? hits.join(', ') : 'yoxdur'));
})().catch((e) => { console.error('XƏTA:', e.message); process.exit(1); });
