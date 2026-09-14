'use strict';
/* =========================================================================
   AÇAR SAYINA HƏDD
   -------------------------------------------------------------------------
   `abtr_dashW_*` və `abtr_tdashW_*` PREFİKSLİ açarlardır: `isKnown` onların
   hər variantını tanıyır, yəni ad sərbəstdir.

   Ölçüldü: giriş etmiş bir tələbə BİR sorğuda 300 uydurma açar yaratdı və
   hamısı yazıldı. Hər açar 256 KB-a qədər ola bilir və Supabase-də ayrıca
   sətirdir — yəni bir hesab limitsiz sətir və yer tuta bilirdi.

   Qanuni istifadə hər prefiks üçün CƏMİ BİR açardır:
     abtr_dashW_<öz e-poçtu>   /   abtr_tdashW_<öz e-poçtu>

   İki hədd qoyuldu:
     · bir sorğuda ən çox MAX_KEYS_PER_WRITE açar (80)
     · istifadəçi başına ən çox MAX_PREFIX_KEYS prefiksli açar (10)
   İstifadəçinin ÖZ kanonik açarı kvotadan ASILI DEYİL — əks halda kvota
   dolanda dashboard tənzimləməsi yazıla bilməzdi.
   ========================================================================= */

const fs = require('fs');
const path = require('path');
const keys = require('./keys');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nAçar sayına hədd');
console.log('──────────────────────────────────────────────────');

ok('MAX_KEYS_PER_WRITE təyin olunub', keys.MAX_KEYS_PER_WRITE > 0 && keys.MAX_KEYS_PER_WRITE <= 200,
  keys.MAX_KEYS_PER_WRITE);
ok('MAX_PREFIX_KEYS təyin olunub', keys.MAX_PREFIX_KEYS > 0 && keys.MAX_PREFIX_KEYS <= 50,
  keys.MAX_PREFIX_KEYS);

ok('prefiksli açar tanınır', keys.isPerUserPrefix('abtr_dashW_a@b.az')
  && keys.isPerUserPrefix('abtr_tdashW_x'));
ok('adi açar prefiksli sayılmır', !keys.isPerUserPrefix('abtr_results')
  && !keys.isPerUserPrefix('abtr_admin'));

/* Tanınan açarların sayı hədddən az olmalıdır — yoxsa oflayn növbə
   boşalanda qanuni yazı rədd olunar. */
const known = keys.isKnown;
let knownCount = 0;
['abtr_admin', 'abtr_teacher', 'abtr_results', 'abtr_users', 'abtr_regs'].forEach((k) => { if (known(k)) knownCount++; });
ok('tanınan açar nümunələri hələ tanınır', knownCount === 5);

const srv = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
ok('server bir sorğudakı açar sayını yoxlayır', /MAX_KEYS_PER_WRITE/.test(srv) && /too_many_keys/.test(srv));
ok('server prefiksli açarların sayını yoxlayır', /isPerUserPrefix\(k\) && me/.test(srv));
ok('istifadəçinin ÖZ kanonik açarı kvotadan azaddır', /isOwnKey/.test(srv));

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
