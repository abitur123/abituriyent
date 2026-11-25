'use strict';
/* =========================================================================
   AI büdcə uçotu — rezerv mexanizmi
   -------------------------------------------------------------------------
   Köhnə axın: check() → provayder çağırışı (90 saniyəyə qədər) → add().
   Limit yoxlaması ilə xərcin yazılması arasında bütöv sorğu müddəti qədər
   pəncərə vardı: paralel sorğular eyni köhnə `spent` dəyərini oxuyub
   HAMISI keçirdi — 1 kreditlə N uğurlu əməliyyat, N sekmə = N×xərc.
   Üstəlik uğursuz/timeout olan sorğu heç nə yazmırdı, halbuki provayder
   tokenləri artıq yaradıb fakturaya yazmışdı.

   Yeni axın: reserve() → çağırış → settle().
   ========================================================================= */

process.env.ABTR_AI_MONTHLY_USD = process.env.ABTR_AI_MONTHLY_USD || '0.004';

const store = require('./store');
const mem = {};
store.readJSON = (k, fb) => (mem[k] === undefined ? fb : mem[k]);
store.writeJSON = (k, v) => { mem[k] = v; };
store.isRemote = () => false;

const u = require('./aiusage.js');
const { config } = require('./config');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\n  AI büdcə uçotu — rezerv\n  ' + '─'.repeat(52));

const EM = 'rezerv@x.az';

ok('aylıq limit konfiqurasiyadan gəlir', u.check(EM).limitUsd === config.AI_MONTHLY_USD,
  { alinan: u.check(EM).limitUsd, gozlenilen: config.AI_MONTHLY_USD });

/* --- 1. paralel sorğular: YALNIZ biri keçməlidir --- */
{
  const a = u.reserve(EM, 8000);
  const b = u.reserve(EM, 8000);
  const c = u.reserve(EM, 8000);
  ok('birinci sorğu icazə alır', a.ok === true, a);
  ok('PARALEL ikinci sorğu bloklanır (1 kreditlə 2 əməliyyat yoxdur)', b.ok === false, b);
  ok('üçüncü də bloklanır', c.ok === false, c);
  ok('rezerv məbləği müsbətdir', a.estUsd > 0, a.estUsd);

  /* --- 2. real xərc rezervi əvəz edir --- */
  const spentBefore = u.check(EM).spentUsd;
  u.settle(EM, 'chat', { input_tokens: 50, output_tokens: 60 }, a.estUsd, false);
  const after = u.check(EM);
  ok('settle rezervi real xərclə əvəz edir (xərc AZALIR)',
    after.spentUsd < spentBefore, { evvel: spentBefore, sonra: after.spentUsd });
  ok('real xərc sıfır deyil', after.spentUsd > 0, after.spentUsd);
  ok('settle-dən sonra yeni sorğuya icazə var', u.reserve(EM, 8000).ok === true);
}

/* Növbəti ssenarilər üçün büdcə bərpa olunur (admin krediti ilə) */
u.grant(EM, 0.02);   /* kiçik kredit: 5-ci blok limiti tükədə bilsin */

/* --- 3. uğursuz sorğuda rezerv GERİ QAYTARILIR --- */
{
  const before = u.check(EM).spentUsd;
  const r = u.reserve(EM, 8000);
  if (r.ok) {
    const held = u.check(EM).spentUsd;
    ok('rezerv tutularkən xərc artır', held > before, { before, held });
    u.settle(EM, 'chat', null, r.estUsd, true);   /* refundAll */
    ok('provayderə çatmayan xətada rezerv tam geri qayıdır',
      Math.abs(u.check(EM).spentUsd - before) < 1e-9, { before, sonra: u.check(EM).spentUsd });
  } else { ok('rezerv üçün yer var', false, r); }
}

/* --- 4. usage gəlmirsə (timeout) rezerv SAXLANILIR --- */
{
  const before = u.check(EM).spentUsd;
  const r = u.reserve(EM, 8000);
  if (r.ok) {
    u.settle(EM, 'chat', null, r.estUsd, false);  /* refundAll YOX */
    const after = u.check(EM).spentUsd;
    ok('timeout-da rezerv saxlanılır (provayder onsuz da faktura yazıb)',
      after > before, { before, after });
  } else { ok('timeout ssenarisi üçün yer var', false, r); }
}

/* --- 5. limit aşılanda rezerv verilmir --- */
{
  let guard = 0;
  while (u.reserve(EM, 8000).ok && guard < 200) guard++;
  ok('limit dolanda yeni rezerv verilmir', u.reserve(EM, 8000).ok === false);
  const q = u.reserve(EM, 8000);
  ok('imtina cavabında limit və xərc göstərilir',
    typeof q.limitUsd === 'number' && typeof q.spentUsd === 'number', q);
}

/* --- 6. server axını rezervdən istifadə edir --- */
{
  const fs = require('fs');
  const path = require('path');
  const srv = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  ok('server aiusage.reserve çağırır', srv.indexOf('aiusage.reserve(') >= 0);
  ok('server aiusage.settle çağırır', srv.indexOf('aiusage.settle(') >= 0);
  ok('köhnə aiusage.add çağırışı qalmayıb', srv.indexOf('aiusage.add(') < 0);

  const aijs = fs.readFileSync(path.join(__dirname, 'ai.js'), 'utf8');
  /* Şərhdə ad çəkilə bilər — yalnız KOD sətirləri yoxlanılır */
  const codeLines = aijs.split(String.fromCharCode(10))
    .filter((l) => l.trim().indexOf('*') !== 0 && l.trim().indexOf('//') !== 0).join(String.fromCharCode(10));
  ok('MODEL client-dən qəbul edilmir', codeLines.indexOf('o.model') < 0, 'o.model hələ var');
  ok('SYSTEM prompt client-dən qəbul edilmir', codeLines.indexOf('o.system') < 0, 'o.system hələ var');

  /* --- PART 17: xəta monitorinqi + açar təhlükəsizliyi --- */
  ok('server AI xətalarını qeyd edir (addError)', srv.indexOf('aiusage.addError(') >= 0);
  ok('status provayder/model verir, AÇAR VERMİR',
    /out\.provider = ai\.provider/.test(srv) && /out\.model = config\.AI_MODEL/.test(srv)
    && srv.indexOf('out.apiKey') < 0 && srv.indexOf('out.key') < 0);
  ok('status rate limit siyasətini verir (açar deyil)', /out\.rateLimit = \{ max: config\.RL_AI_MAX/.test(srv));
  /* ai.js açarı yalnız serverdə (config/env) saxlanılır və ixrac olunmur */
  ok('ai.js açarı server config-dən götürür', aijs.indexOf('config.ANTHROPIC_API_KEY') >= 0 && aijs.indexOf('config.AI_API_KEY') >= 0);
  ok('apiKey() daxilidir — module.exports-da yoxdur', /module\.exports = \{[^}]*\}/.test(aijs) && aijs.slice(aijs.indexOf('module.exports')).indexOf('apiKey') < 0);
}

/* --- PART 17: xəta hesabatı (real, aqreqat) --- */
{
  const store = require('./store');
  const u = require('./aiusage');
  store.runInContext(() => {
    store.writeJSON(u.KEY, {}, null, false);
    const s0 = u.summary();
    ok('başlanğıcda xəta sayı 0', s0.errorsTotal === 0 && s0.errorsThisPeriod === 0, s0.errorsTotal);
    u.addError('ai_complete', 'rate_limited');
    u.addError('ai_analysis', 'quota_exceeded');
    const s1 = u.summary();
    ok('addError ümumi xəta sayını artırır', s1.errorsTotal === 2, s1.errorsTotal);
    ok('bu dövr xətası sayılır', s1.errorsThisPeriod === 2, s1.errorsThisPeriod);
    ok('son xətalar jurnalı saxlanılır (code+feature)',
      Array.isArray(s1.recentErrors) && s1.recentErrors.length === 2 && s1.recentErrors[0].code === 'quota_exceeded', s1.recentErrors);
    /* __meta xidməti açarı istifadəçi sətirlərinə QARIŞMIR */
    ok('xəta meta açarı istifadəçi siyahısına düşmür', (s1.users || []).every(r => String(r.email).indexOf('__') !== 0));
  });
}

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
