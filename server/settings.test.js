'use strict';
/* =========================================================================
   PART 24 — Sistem tənzimləmələri & təhlükəsizlik (nüvə testi)
   Validasiya, safe default, secret ifşası YOXDUR, dəyişiklik diff-i.
   ========================================================================= */
const S = require('./settings');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\n  Sistem tənzimləmələri (PART 24)\n  ' + '─'.repeat(52));

/* === 1) Safe default-lar === */
{
  const e = S.effective({});
  ok('default brandName = Abituriyent', e.brandName === 'Abituriyent');
  ok('default regOpen = true (qeydiyyat açıq)', e.regOpen === true);
  ok('default maintenance = false', e.maintenance === false);
  ok('default examDefaultMinutes = 180', e.examDefaultMinutes === 180);
  ok('default aiGrading = false (safe)', e.aiGrading === false);
}

/* === 2) Validasiya: tip === */
{
  const r = S.sanitize({ regOpen: 'bəli', examDefaultMinutes: 'çox' }, {});
  ok('boolean olmayan dəyər → xəta', r.errors.some(x => x.field === 'regOpen'));
  ok('rəqəm olmayan dəyər → xəta', r.errors.some(x => x.field === 'examDefaultMinutes'));
}

/* === 3) Validasiya: aralıq (clamp/rədd) === */
{
  const r1 = S.sanitize({ examDefaultMinutes: 1 }, {});   /* min 5 */
  ok('5-dən kiçik dəqiqə → rədd (aralıq xətası)', r1.errors.some(x => x.field === 'examDefaultMinutes') && r1.clean.examDefaultMinutes === undefined);
  const r2 = S.sanitize({ examDefaultMinutes: 90 }, {});
  ok('etibarlı dəqiqə qəbul olunur', r2.errors.length === 0 && r2.clean.examDefaultMinutes === 90);
  const r3 = S.sanitize({ examMaxAttempts: 999 }, {});
  ok('50-dən böyük cəhd → rədd', r3.errors.some(x => x.field === 'examMaxAttempts'));
}

/* === 4) Validasiya: string + boş brandName === */
{
  const r = S.sanitize({ brandName: '   ' }, {});
  ok('boş brandName → xəta', r.errors.some(x => x.field === 'brandName'));
  const r2 = S.sanitize({ brandName: 'X'.repeat(200) }, {});
  ok('uzun brandName → 60-a kəsilir', r2.clean.brandName.length === 60);
}

/* === 5) Naməlum sahə atılır (frontend ixtiyari açar yaza bilməz) === */
{
  const r = S.sanitize({ regOpen: true, __proto__pollute: 1, adminPassword: 'x', secret: 'y' }, {});
  ok('naməlum sahələr səssizcə atılır', r.clean.regOpen === true && !('secret' in r.clean) && !('adminPassword' in r.clean));
}

/* === 6) Dəyişiklik diff-i (change history üçün) === */
{
  const cur = { regOpen: true, brandName: 'Köhnə' };
  const r = S.sanitize({ regOpen: false, brandName: 'Köhnə' }, cur);
  ok('yalnız dəyişən sahə changed-ə düşür', r.changed.length === 1 && r.changed[0].field === 'regOpen' && r.changed[0].from === true && r.changed[0].to === false);
}

/* === 7) publicView: SECRET DƏYƏRLƏR yoxdur === */
{
  const cfg = { SESSION_TTL_DAYS: 30, RL_LOGIN_MAX: 8, RL_LOGIN_WINDOW_MS: 900000, RL_LOGIN_LOCK_MS: 900000, HTTPS: true, PROD: true, PAYMENT_PROVIDER: 'yigim' };
  const secrets = { aiKey: true, googleId: false, supabase: true, paymentProvider: 'yigim', _rawKey: 'sk-SUPER-SECRET-123' };
  const v = S.publicView({ brandName: 'Test' }, cfg, secrets);
  const json = JSON.stringify(v);
  ok('publicView SECRET dəyər ifşa ETMİR', json.indexOf('sk-SUPER-SECRET-123') < 0 && json.indexOf('SECRET') < 0);
  ok('integrations yalnız boolean/ad verir', v.integrations.aiConfigured === true && v.integrations.googleConfigured === false && v.integrations.paymentProvider === 'yigim');
  ok('security YALNIZ-OXUMA bayrağı', v.security.readOnly === true && v.security.sessionTtlDays === 30);
  ok('security rate-limit env-dən (dəq)', v.security.loginRateLimit.max === 8 && v.security.loginRateLimit.windowMin === 15);
}

/* === 8) effective: saxlanan dəyər default-u üstələyir === */
{
  const e = S.effective({ regOpen: false, brandName: 'Mənim Platformam', examDefaultMinutes: 90 });
  ok('saxlanan regOpen=false tətbiq olunur', e.regOpen === false);
  ok('saxlanan brandName tətbiq olunur', e.brandName === 'Mənim Platformam');
}

/* === 9) İnteqrasiya: endpoint icazə + audit + panel === */
{
  const fs = require('fs'); const path = require('path');
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const srv = read('server/server.js');
  ok('server: GET /api/admin/settings var', /\/api\/admin\/settings'[\s\S]{0,120}method === 'GET'/.test(srv));
  ok('server: POST settings settings.configure ilə qorunur', /settings'[\s\S]{0,320}hasPerm\(me, 'settings\.configure'\)/.test(srv));
  ok('server: dəyişiklik audit-ə yazılır (settings_update, module:settings)', /settings_update/.test(srv) && /module: 'settings'/.test(srv));
  ok('server: validasiya xətası 400 qaytarır', /err: 'validation', errors: errors/.test(srv));
  ok('server: publicView işlədilir (secret görünüşü yox)', /settingsMod\.publicView/.test(srv));
  const adm = read('Admin.dc.html');
  ok('panel: sistem tənzimləmələri tabı + yükləyici/saxlayıcı', /showAdminSysSet/.test(adm) && /_loadSettings/.test(adm) && /_saveSettings/.test(adm));
  ok('panel: təhlükəsizlik yalnız-oxuma + secret göstərilmir', /yalnız-oxuma/.test(adm) && /Secret açarlar heç vaxt göstərilmir/.test(adm));
}

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
