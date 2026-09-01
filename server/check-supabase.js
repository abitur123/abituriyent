'use strict';
/* =========================================================================
   Supabase bağlantısını yoxla:  npm run check
   Deploy-dan ƏVVƏL işlədin — açarlar və sxem düzgündürsə hamısı ✓ olmalıdır.
   ========================================================================= */

const sb = require('./db-supabase');

const URL = process.env.SUPABASE_URL || '';
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

let fail = 0;
const ok = (name, cond, extra) => {
  if (cond) console.log('  ✓ ' + name);
  else { fail++; console.log('  ✗ ' + name + (extra ? '  → ' + extra : '')); }
};

async function main() {
  console.log('\n  SUPABASE YOXLAMASI\n  ' + '─'.repeat(50));

  ok('SUPABASE_URL verilib', !!URL, 'env-də SUPABASE_URL yoxdur');
  ok('SUPABASE_SERVICE_ROLE_KEY verilib', !!KEY, 'env-də açar yoxdur');
  if (!URL || !KEY) {
    console.log('\n  Açarlar: Supabase → Settings → API');
    console.log('    Project URL        → SUPABASE_URL');
    console.log('    service_role secret → SUPABASE_SERVICE_ROLE_KEY');
    console.log('  ⚠ anon açarı DEYİL — service_role lazımdır.\n');
    process.exit(1);
  }

  ok('URL formatı düzgündür', /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(URL.replace(/\/$/, '')), URL);
  /* service_role açarında rol adı olur */
  let role = '';
  try {
    const payload = JSON.parse(Buffer.from(KEY.split('.')[1], 'base64').toString('utf8'));
    role = payload.role || '';
  } catch (e) {}
  ok('açar service_role-dur (anon deyil)', role === 'service_role',
    role ? ('tapıldı: ' + role + ' — RLS səbəbindən işləməyəcək') : 'açar oxunmadı');

  /* cədvəllər */
  try {
    await sb.loadState(null);
    ok('abtr_state cədvəli əlçatandır', true);
  } catch (e) {
    ok('abtr_state cədvəli əlçatandır', false, e.message.slice(0, 120));
  }

  try {
    await sb.loadAccounts();
    ok('abtr_accounts cədvəli əlçatandır', true);
  } catch (e) {
    ok('abtr_accounts cədvəli əlçatandır', false, e.message.slice(0, 120));
  }

  try {
    const t = 'healthcheck_' + Date.now();
    await sb.putSession(t, 'check', Date.now() + 60000);
    const got = await sb.getSession(t);
    await sb.dropSession(t);
    ok('abtr_sessions yazı/oxu işləyir', !!got && got.uid === 'check');
  } catch (e) {
    ok('abtr_sessions yazı/oxu işləyir', false, e.message.slice(0, 120));
  }

  /* state yazı/oxu dövrü */
  try {
    const key = '__healthcheck';
    await sb.saveState([{ scope: 'global', key, value: 'ok-' + Date.now() }]);
    const st = await sb.loadState(null);
    const found = !!st.global[key];
    await sb.saveState([{ scope: 'global', key, value: null }]);
    ok('state yazı/oxu/silmə işləyir', found);
  } catch (e) {
    ok('state yazı/oxu/silmə işləyir', false, e.message.slice(0, 120));
  }

  /* storage bucket */
  try {
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6360000002000100', 'hex');
    const name = 'healthcheck.png';
    await sb.uploadFile(name, png, 'image/png');
    const r = await fetch(sb.publicUrl(name));
    ok('storage bucket işləyir və publicdir', r.ok, 'HTTP ' + r.status + ' — bucket public olmalıdır');
  } catch (e) {
    ok('storage bucket işləyir və publicdir', false, e.message.slice(0, 120));
  }

  console.log('  ' + '─'.repeat(50));
  if (fail) {
    console.log('  ' + fail + ' problem var. supabase/schema.sql işə salınıbmı?\n');
    process.exit(1);
  }
  console.log('  Hər şey qaydasındadır — deploy edə bilərsiniz.\n');
}

main().catch((e) => { console.error('\n  XƏTA:', e.message, '\n'); process.exit(1); });
