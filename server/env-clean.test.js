'use strict';
/* =========================================================================
   env-clean üçün qoruyucu testlər:  node server/env-clean.test.js
   -------------------------------------------------------------------------
   Bu fayl bir dəfə baş vermiş real nasazlığa qarşı yazılıb:
   simvol sinifində \s (boşluq) əvəzinə s (hərf) yazılmışdı və Supabase
   açarının baştakı "s" silinirdi → canlı baza bağlantısı qırıldı.
   ========================================================================= */

const { cleanEnv, cleanEmailEnv } = require('./env-clean');

let fail = 0;
function eq(name, got, want) {
  if (got === want) { console.log('  ✓ ' + name); return; }
  fail++;
  console.log('  ✗ ' + name + '\n      alındı:  ' + JSON.stringify(got) +
                              '\n      olmalı:  ' + JSON.stringify(want));
}

console.log('\n  ENV-CLEAN TESTLƏRİ\n  ' + '─'.repeat(50));

/* --- ƏSAS QORUYUCU: hərflər silinməməlidir --- */
eq('sb_secret_ açarı toxunulmaz qalır',
  cleanEnv('sb_secret_6oKRGabcdef123456789012345678901'),
  'sb_secret_6oKRGabcdef123456789012345678901');
eq('baştakı s hərfi silinmir', cleanEnv('secret'), 'secret');
eq('sondakı s hərfi silinmir', cleanEnv('keys'), 'keys');
eq('yalnız s hərflərindən ibarət dəyər', cleanEnv('sss'), 'sss');
eq('JWT açarı toxunulmaz', cleanEnv('eyJhbGciOiJIUzI1NiJ9.abc.def'), 'eyJhbGciOiJIUzI1NiJ9.abc.def');

/* --- kənar boşluq və dırnaqlar --- */
eq('baş/son boşluq silinir', cleanEnv('  abc  '), 'abc');
eq('cüt dırnaq silinir', cleanEnv('"abc"'), 'abc');
eq('tək dırnaq silinir', cleanEnv("'abc'"), 'abc');
eq('sətir sonu silinir', cleanEnv('abc\r\n'), 'abc');
eq('ortadakı boşluq qalır', cleanEnv('Ad Soyad'), 'Ad Soyad');
eq('boş dəyər', cleanEnv(''), '');
eq('null dəyər', cleanEnv(null), '');

/* --- MAIL_FROM kimi dəyərlərdə <...> qorunmalıdır --- */
eq('MAIL_FROM formatı pozulmur',
  cleanEnv('Abituriyent <onboarding@resend.dev>'),
  'Abituriyent <onboarding@resend.dev>');

/* --- email üçün ayrıca təmizləmə --- */
eq('email mötərizədən təmizlənir', cleanEmailEnv('<Ad@Domen.AZ>'), 'ad@domen.az');
eq('email boşluqdan təmizlənir', cleanEmailEnv('  A@B.az '), 'a@b.az');
eq('normal email dəyişmir', cleanEmailEnv('a@b.az'), 'a@b.az');

/* --- parol: içindəki < > toxunulmamalıdır --- */
eq('parol içindəki mötərizələr qalır', cleanEnv('My<Pass>word123'), 'My<Pass>word123');

console.log('  ' + '─'.repeat(50));
console.log('  ' + (fail ? fail + ' UĞURSUZ' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
