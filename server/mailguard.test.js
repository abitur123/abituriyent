'use strict';
/* =========================================================================
   E-poçt göndəricisinin istehsalat yoxlaması
   -------------------------------------------------------------------------
   Canlı saytda MAIL_FROM Resend-in PAYLAŞILAN sınaq ünvanı idi
   (onboarding@resend.dev). Belə açar YALNIZ hesab sahibinin öz e-poçtuna
   məktub göndərə bilir, ona görə qeydiyyatdan keçən hər yeni istifadəçi
   təsdiq məktubunu ala bilmirdi və girişdə `email_not_verified` alıb
   HƏMİŞƏLİK bloklanırdı — yəni platforma yeni istifadəçi qəbul edə bilmirdi.

   Boot yoxlaması bunu istehsalatda dayandırmalıdır.
   ========================================================================= */

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

const VARS = ['NODE_ENV', 'ABTR_ADMIN_PASSWORD', 'SEED_DEMO', 'HTTPS',
  'RESEND_API_KEY', 'MAIL_FROM', 'MAIL_PROVIDER', 'PAYMENT_PROVIDER'];

function run(env) {
  const keep = {};
  VARS.forEach((k) => { keep[k] = process.env[k]; delete process.env[k]; });
  Object.keys(env).forEach((k) => { process.env[k] = env[k]; });
  delete require.cache[require.resolve('./config.js')];
  /* E-poçt problemi FATAL deyil — xəbərdarlıqdır: platforma işləməyə
     davam edir, yalnız yeni qeydiyyatlar təsirlənir. (Əvvəlcə səhvən
     fatal siyahıya salmışdım və canlı sayt tamamilə dayandı.) */
  const cfg = require('./config.js');
  const errs = cfg.assertProductionSafe().concat(cfg.productionWarnings());
  VARS.forEach((k) => {
    if (keep[k] === undefined) delete process.env[k]; else process.env[k] = keep[k];
  });
  delete require.cache[require.resolve('./config.js')];
  return errs;
}

const base = { NODE_ENV: 'production', ABTR_ADMIN_PASSWORD: 'x'.repeat(16),
  SEED_DEMO: '0', HTTPS: '1', PAYMENT_PROVIDER: 'none' };

console.log('\n  E-poçt göndəricisi — istehsalat yoxlaması\n  ' + '─'.repeat(52));

{
  const a = run(Object.assign({}, base, { RESEND_API_KEY: 're_x' }));
  ok('resend.dev sınaq göndəricisi istehsalatda dayandırılır',
    a.some((e) => e.indexOf('resend.dev') >= 0), a);

  const b = run(Object.assign({}, base, { RESEND_API_KEY: 're_x',
    MAIL_FROM: 'Abituriyent <info@abituriyent.az>' }));
  ok('təsdiqlənmiş domendən göndərmə qəbul olunur',
    !b.some((e) => e.indexOf('resend.dev') >= 0), b);

  const c = run(base);
  ok('e-poçt ümumiyyətlə söndürülübsə xəbərdarlıq verilir',
    c.some((e) => e.indexOf('MAIL_PROVIDER=none') >= 0), c);

  const d = run(Object.assign({}, base, { NODE_ENV: 'development', RESEND_API_KEY: 're_x' }));
  ok('inkişaf rejimində yoxlama işə düşmür', d.length === 0, d);
}

/* ƏN VACİBİ: e-poçt problemi trafiki KƏSMƏMƏLİDİR. Bunu fatal siyahıya
   salmaq canlı saytı tamamilə dayandırdı — bir daha olmasın. */
{
  const only = (env) => {
    const keep = {};
    VARS.forEach((k) => { keep[k] = process.env[k]; delete process.env[k]; });
    Object.keys(env).forEach((k) => { process.env[k] = env[k]; });
    delete require.cache[require.resolve('./config.js')];
    const fatal = require('./config.js').assertProductionSafe();
    VARS.forEach((k) => {
      if (keep[k] === undefined) delete process.env[k]; else process.env[k] = keep[k]; });
    delete require.cache[require.resolve('./config.js')];
    return fatal;
  };
  const f = only(Object.assign({}, base, { RESEND_API_KEY: 're_x' }));
  ok('e-poçt səhvi FATAL deyil — sayt işləməyə davam edir', f.length === 0, f);

  const srv = require("fs").readFileSync(require("path").join(__dirname, "server.js"), "utf8");
  ok('server xəbərdarlıqları ayrıca oxuyur',
    srv.indexOf('productionWarnings()') >= 0);
  ok('xəbərdarlıqlar 503 config_error doğurmur',
    srv.indexOf('CONFIG_ERRORS.concat(CONFIG_WARNINGS)') < 0);
}
console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
