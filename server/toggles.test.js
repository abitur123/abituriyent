'use strict';
/* =========================================================================
   PLATFORMA AÇARLARI — «yalan danışan» admin düymələri
   -------------------------------------------------------------------------
   Admin panelində dörd açar var:
     «Qeydiyyat açıq», «Texniki fasilə rejimi»,
     «Müəllim təsdiqi tələb olunur», «E-poçt bildirişləri»

   HEÇ BİRİ server tərəfindən oxunmurdu (yoxlandı: server qovluğunda bu
   adlar ümumiyyətlə yox idi). Yəni admin qeydiyyatı bağladığını sanır,
   halbuki yeni hesablar açılmağa davam edir; «texniki fasilə»ni yandırır,
   platforma isə normal işləyir. Bu, idarəetmə panelinin YANLIŞ məlumat
   verməsidir.

   İkisi real edildi — mənası birmənalı olan və adminin geri qaytara
   biləcəyi ikisi: `regOpen` və `maintenance`.
   `tApprove` həmişə qüvvədədir, `notifEmail` isə notifyAllowed() ilə oxunur (bax
   audit/QERAR-LAZIMDIR.md).

   GİZLİ TƏLƏ: platforma açarları `abtr_admin.admSet`-dədir, `abtr_admin`
   isə AĞIR açardır və `/api/auth/` yolunda yüklənmirdi. Yəni `regOpen`
   məhz qeydiyyat endpointində oxunmazdı — və bu, YALNIZ istehsalatda
   (Supabase rejimində) baş verərdi, yerli fayl rejimində hər şey
   yükləndiyi üçün görünməzdi. `abtr_admin` indi həmişə yüklənir;
   `abtr_qbank` (133 KB) və `abtr_teacher` isə yenə atılır.
   ========================================================================= */

const fs = require('fs');
const path = require('path');
const sb = require('./db-supabase');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nPlatforma açarları');
console.log('──────────────────────────────────────────────────');

const srv = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');

ok('server platforma açarlarını oxuyur', /function platformSet\(\)/.test(srv));
ok('«Qeydiyyat açıq» tətbiq olunur', /registration_closed/.test(srv));
ok('«Texniki fasilə» tətbiq olunur', /err: 'maintenance'/.test(srv));

/* Yalnız AÇIQ-AŞKAR false/true nəyisə dəyişməlidir — dəyər yoxdursa
   davranış əvvəlki kimi qalır. */
ok('qeydiyyat yalnız açıq-aşkar `false` ilə bağlanır',
  /platformSet\(\)\.regOpen === false/.test(srv));
ok('fasilə yalnız açıq-aşkar `true` ilə açılır',
  /platformSet\(\)\.maintenance === true/.test(srv));

/* Admin özünü kilidləməməlidir */
ok('fasilə rejimində ADMIN istisnadır', /who\.role !== 'admin'/.test(srv));
ok('fasilə rejimində giriş açıq qalır', /MAINT_OPEN/.test(srv)
  && /'\/api\/auth\/login'/.test(srv));

/* Gizli tələ: ağır açar süzgəci */
ok('abtr_admin yüngül rejimdə də yüklənir',
  Array.isArray(sb.ALWAYS_KEYS) && sb.ALWAYS_KEYS.indexOf('abtr_admin') !== -1,
  sb.ALWAYS_KEYS);
ok('sual bankı yüngül rejimdə HƏLƏ atılır',
  sb.ALWAYS_KEYS.indexOf('abtr_qbank') === -1
  && sb.HEAVY_KEYS.indexOf('abtr_qbank') !== -1);
ok('müəllim bankı yüngül rejimdə HƏLƏ atılır',
  sb.ALWAYS_KEYS.indexOf('abtr_teacher') === -1
  && sb.HEAVY_KEYS.indexOf('abtr_teacher') !== -1);

const dbs = fs.readFileSync(path.join(__dirname, 'db-supabase.js'), 'utf8');
ok('süzgəc ALWAYS_KEYS-i nəzərə alır',
  /HEAVY_KEYS\.filter\(\(k\) => ALWAYS_KEYS\.indexOf\(k\) === -1\)/.test(dbs));

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
