'use strict';
/* Həftəlik strayk: `abtr_visits_<e-poçt>` per-user açar kimi tanınmalıdır
   (əvvəl KNOWN deyildi → server rejimində rədd, strayk yeniləmədən sonra
   itirdi). */
{
  const k = require('./keys.js');
  const key = 'abtr_visits_qa.student@abituriyent.test';
  let p = 0, f = 0;
  const chk = (n, c) => { if (c) p++; else { f++; console.log('  ✗ ' + n); } };
  chk('abtr_visits tanınır (isKnown)', k.isKnown(key));
  chk('abtr_visits per-user açardır', k.isPerUser(key));
  chk('sahibi yaza bilər (student)', k.canWrite(key, 'student'));
  console.log('  visits açarı: ' + p + ' keçdi, ' + f + ' uğursuz');
  if (f) process.exit(1);
}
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

/* Modul 4 — xüsusi (DİM-dənkənar) fənlər: admin yaza bilsin, başqa rollar yox.
   Qeyd edilməsə client yazısı səssizcə rədd olunar (abtr_topics-də olduğu kimi). */
ok('abtr_subjects tanınır (isKnown)', keys.isKnown('abtr_subjects'));
ok('abtr_subjects-i admin yaza bilir', keys.canWrite('abtr_subjects', 'admin'));
ok('abtr_subjects-i tələbə YAZA BİLMİR', !keys.canWrite('abtr_subjects', 'student'));
ok('abtr_subjects-i müəllim YAZA BİLMİR', !keys.canWrite('abtr_subjects', 'teacher'));

/* Modul 4 — rəsmi fənn mövzuları (abtr_topics): yalnız admin idarə edir.
   Müəllim öz mövzularını abtr_teacher-də saxlayır, rəsmi struktura toxunmur. */
ok('abtr_topics tanınır (isKnown)', keys.isKnown('abtr_topics'));
ok('abtr_topics-i admin yaza bilir', keys.canWrite('abtr_topics', 'admin'));
ok('abtr_topics-i tələbə YAZA BİLMİR', !keys.canWrite('abtr_topics', 'student'));
ok('abtr_topics-i müəllim YAZA BİLMİR (rəsmi struktur qorunur)', !keys.canWrite('abtr_topics', 'teacher'));

/* Modul 5 — mərkəzi sual bankı: abtr_qbank yalnız admin; abtr_qversions
   (versiya tarixçəsi) SERVER_ONLY — heç bir rol birbaşa yaza bilməz. */
ok('abtr_qbank-ı admin yaza bilir', keys.canWrite('abtr_qbank', 'admin'));
ok('abtr_qbank-ı müəllim YAZA BİLMİR', !keys.canWrite('abtr_qbank', 'teacher'));
ok('abtr_qbank-ı tələbə YAZA BİLMİR', !keys.canWrite('abtr_qbank', 'student'));
ok('abtr_qversions SERVER_ONLY — admin də client-dən yaza bilmir', !keys.canWrite('abtr_qversions', 'admin'));
ok('abtr_qversions tanınır (server state-write hook yazır)', keys.isKnown('abtr_qversions'));

/* PART 6 — dublikat aşkarlama qərarları: yalnız admin yaza bilər (audit). */
ok('abtr_dupDecisions tanınır', keys.isKnown('abtr_dupDecisions'));
ok('abtr_dupDecisions-i admin yaza bilir', keys.canWrite('abtr_dupDecisions', 'admin'));
ok('abtr_dupDecisions-i müəllim YAZA BİLMİR', !keys.canWrite('abtr_dupDecisions', 'teacher'));
ok('abtr_dupDecisions-i tələbə YAZA BİLMİR', !keys.canWrite('abtr_dupDecisions', 'student'));

/* PART 8 — DİM qrup idarəetmə üst-qatı (sıra/görünmə/etiket): yalnız admin.
   Qeyd edilməsə client yazısı səssizcə rədd olunar; çəki/fənn/id dəyişmir. */
ok('abtr_dimGroupCfg tanınır (isKnown)', keys.isKnown('abtr_dimGroupCfg'));
ok('abtr_dimGroupCfg-i admin yaza bilir', keys.canWrite('abtr_dimGroupCfg', 'admin'));
ok('abtr_dimGroupCfg-i tələbə YAZA BİLMİR', !keys.canWrite('abtr_dimGroupCfg', 'student'));
ok('abtr_dimGroupCfg-i müəllim YAZA BİLMİR', !keys.canWrite('abtr_dimGroupCfg', 'teacher'));

/* PART 13 — ödəniş sifarişləri: SERVER_ONLY. Heç bir rol (admin daxil) client-dən
   yaza bilməz; admin yalnız OXUYUR (snapshot). Provayder referansları qorunur. */
ok('abtr_payOrders tanınır (isKnown)', keys.isKnown('abtr_payOrders'));
ok('abtr_payOrders SERVER_ONLY — admin də client-dən yaza bilmir', !keys.canWrite('abtr_payOrders', 'admin'));
ok('abtr_payOrders-i tələbə YAZA BİLMİR', !keys.canWrite('abtr_payOrders', 'student'));
ok('abtr_payOrders-i müəllim YAZA BİLMİR', !keys.canWrite('abtr_payOrders', 'teacher'));

/* Modul 2 — admin istifadəçi üst-qatı (suspend/ad override): yalnız admin. */
ok('abtr_userOv tanınır (isKnown)', keys.isKnown('abtr_userOv'));
ok('abtr_userOv-u admin yaza bilir', keys.canWrite('abtr_userOv', 'admin'));
ok('abtr_userOv-u tələbə YAZA BİLMİR', !keys.canWrite('abtr_userOv', 'student'));
ok('abtr_userOv-u müəllim YAZA BİLMİR', !keys.canWrite('abtr_userOv', 'teacher'));

const srv = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
ok('server bir sorğudakı açar sayını yoxlayır', /MAX_KEYS_PER_WRITE/.test(srv) && /too_many_keys/.test(srv));
ok('server prefiksli açarların sayını yoxlayır', /isPerUserPrefix\(k\) && me/.test(srv));
ok('istifadəçinin ÖZ kanonik açarı kvotadan azaddır', /isOwnKey/.test(srv));

/* ---------------------------------------------------------------
   İMTAHAN TƏHVİLİNƏ AYRICA HƏDD
   Ümumi API həddi dəqiqədə 600 sorğudur — təhvil üçün çox genişdir.
   Hər təhvil abtr_results-da AYRICA SƏTİRDİR və içində 300-ə qədər
   cavab qeydi ola bilər (~200 KB). Yəni bir tələbə hesabı gündə
   yüz minlərlə sətir və yüz meqabaytlarla məlumat yarada bilirdi.
   Ölçüldü (canlı davranış): 25 ardıcıl təhvil → 10 qəbul, 15 × 429. */
const { config } = require('./config');
const rl = require('./ratelimit');

ok('rl.submit mövcuddur', typeof rl.submit === 'function');
ok('təhvil həddi qanuni axından geniş, amma məhduddur',
  config.RL_SUBMIT_MAX >= 5 && config.RL_SUBMIT_MAX <= 60, config.RL_SUBMIT_MAX);
ok('təhvil həddi ümumi API həddindən SƏRTDİR',
  config.RL_SUBMIT_MAX < config.RL_API_MAX,
  { submit: config.RL_SUBMIT_MAX, api: config.RL_API_MAX });
ok('server təhvildə rl.submit çağırır', srv.indexOf('rl.submit(req, me.id)') !== -1);

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
