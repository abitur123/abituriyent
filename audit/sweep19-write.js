'use strict';
/* =========================================================================
   SÜPÜRGƏ 19 — YAZI tərəfi: kim nəyi dəyişə bilər
   -------------------------------------------------------------------------
   İndiyə qədərki tapıntıların (16, 17, 18) hamısı OXU dilimində idi.
   Yazı tərəfi üç qatla qorunur:

     1. `keys.canWrite(key, role)` — açar/rol ağ siyahısı;
     2. `perUser && !me` → `auth_required` — sessiyasız yazı bağlıdır;
     3. `mergelist.merge` — ortaq siyahılarda BAŞQASININ sətri qorunur
        (yalnız admin tam əvəz edə bilir).

   Bu süpürgə həmin üç qatı canlı serverdə yoxlayır. Qayda gələcəkdə
   zəifləsə (məsələn `canWrite`-a yeni açar əlavə olunsa), burada görünür.

   Sınaq datası `qa_w19_` prefiksi ilə yaranır və sonda ADMIN ilə
   təmizlənir (ortaq siyahıdan sətri yalnız admin tam silə bilir).
   ========================================================================= */
const P = require('./probe.js');

const PW = process.env.QA_PW;
if (!PW) { console.error('QA_PW verilməyib'); process.exit(1); }

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
const readKey = async (cookie, key) => {
  const r = await P.raw('/api/state', { cookie });
  try { return JSON.parse(((r.body && r.body.state) || {})[key] || '[]'); }
  catch (e) { return []; }
};

(async () => {
  console.log('\n  SÜPÜRGƏ 19 — yazı icazələri və ortaq siyahı qoruması');
  console.log('  ────────────────────────────────────────────');

  /* ---- 1. QONAQ: sessiyasız yazı ---- */
  const guest = P.as('');
  const gw = await guest('/api/state', { method: 'POST', body: { patch: {
    abtr_theme: 'dark', abtr_user_student: JSON.stringify({ x: 1 }) } } });
  const gApplied = (gw.body && gw.body.applied) || [];
  const gWhy = ((gw.body && gw.body.rejected) || []).map((x) => x.why);
  ok('qonaq istifadəçi açarlarına YAZA BİLMİR', gApplied.length === 0, gApplied);
  ok('rədd səbəbi auth_required-dir', gWhy.every((w) => w === 'auth_required'), gWhy);

  /* ---- 2. TƏLƏBƏ: admin açarlarına yazı ---- */
  const S = await P.login('qa.student@abituriyent.test', PW);
  const A = await P.login(process.env.QA_ADMIN_EMAIL || 'admin@abituriyent.az',
    process.env.QA_ADMIN_PW || 'Abituriyent2026');
  ok('girişlər', S.ok && A.ok, { S: S.ok, A: A.ok });
  if (!(S.ok && A.ok)) {
    console.log('  SÜPÜRGƏ 19: ' + pass + ' keçdi, ' + fail + ' uğursuz');
    process.exit(1);
  }

  const sw = await P.raw('/api/state', { method: 'POST', cookie: S.cookie, body: { patch: {
    abtr_qbank: JSON.stringify([{ q: 'saxta' }]),
    abtr_users: JSON.stringify([{ email: 'saxta@x.az', role: 'admin' }]),
    abtr_moderation: JSON.stringify({ stuBlocked: ['admin@abituriyent.az'] }) } } });
  const sApplied = (sw.body && sw.body.applied) || [];
  ok('tələbə admin açarlarına yaza bilmir (bank, istifadəçilər, moderasiya)',
    sApplied.length === 0, sApplied);

  /* ---- 3. ORTAQ SİYAHILAR: başqasının sətri qorunur ---- */
  for (const key of ['abtr_qReports', 'abtr_regs', 'abtr_supportThreads']) {
    const before = await readKey(A.cookie, key);
    const id = 'qa_w19_' + Date.now() + '_' + key.slice(5);
    await P.raw('/api/state', { method: 'POST', cookie: A.cookie, body: { patch: {
      [key]: JSON.stringify([{ id, by: 'admin@abituriyent.az', email: 'admin@abituriyent.az',
        note: '[QA] qorunmali' }].concat(before)) } } });

    /* tələbə BOŞ massiv göndərib hamını silməyə cəhd edir */
    await P.raw('/api/state', { method: 'POST', cookie: S.cookie,
      body: { patch: { [key]: JSON.stringify([]) } } });

    const after = await readKey(A.cookie, key);
    ok(key + ': tələbə BAŞQASININ sətrini silə bilmir',
      after.some((x) => x && x.id === id), { qalan: after.length });

    /* təmizlik — yalnız admin tam əvəz edə bilir */
    const clean = after.filter((x) => !/^qa_w19_/.test(String((x && x.id) || '')));
    await P.raw('/api/state', { method: 'POST', cookie: A.cookie,
      body: { patch: { [key]: JSON.stringify(clean) } } });
    const fin = await readKey(A.cookie, key);
    ok(key + ': QA sınaq datası təmizləndi',
      !fin.some((x) => /^qa_w19_/.test(String((x && x.id) || ''))), { qalan: fin.length });
  }

  console.log('  ────────────────────────────────────────────');
  console.log('  SÜPÜRGƏ 19: ' + pass + ' keçdi, ' + fail + ' uğursuz');
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
