'use strict';
/* =========================================================================
   İMTAHAN SESSİYALARININ LİMİTSİZ ARTIMI
   -------------------------------------------------------------------------
   `exam_sessions` açarı `/api/state` ilə YAZILMIR — server daxilindən
   yazılır, yəni oradakı 256 KB-lıq açar həddi ona AİD DEYİL.

   Ölçüldü: bir tələbə 61 imtahan sessiyası açıb öz `exam_sessions`
   açarını 681 KB-a çatdırdı və artmağa davam edirdi. Hər sessiya 500-ə
   qədər sual barmaq izi saxlaya bilir. Supabase-də bu, bir sətrin
   limitsiz böyüməsi deməkdir; həmin istifadəçinin hər imtahan əməliyyatı
   da getdikcə bahalaşır.

   Sessiya onsuz da 12 saatdan sonra ölür. Eyni anda 12 açıq imtahan real
   ssenari deyil, ona görə hədd aşılanda ƏN KÖHNƏLƏRİ atılır.

   Ölçmə (düzəlişdən sonra): 681 KB / 61 sessiya → 227 KB / 20 sessiya,
   hədd 12-yə endirildikdən sonra ən pis hal ≈ 135 KB.
   ========================================================================= */

const examkey = require('./examkey');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nİmtahan sessiyalarının həddi');
console.log('──────────────────────────────────────────────────');

ok('MAX_SESSIONS təyin olunub', examkey.MAX_SESSIONS > 0 && examkey.MAX_SESSIONS <= 50,
  examkey.MAX_SESSIONS);

/* Ən pis hal açar həddinin altında qalmalıdır.
   Bir barmaq izi 20 hex + JSON dırnaq/vergül ≈ 23 bayt. */
const worstKb = examkey.MAX_SESSIONS * 500 * 23 / 1024;
ok('ən pis hal 256 KB-lıq açar həddindən aşağıdır', worstKb < 256,
  { texminiKb: Math.round(worstKb) });

/* capSessions məntiqi: ən köhnələr atılır, ən yenilər qalır */
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, 'examkey.js'), 'utf8');
ok('begin() sessiya sayını məhdudlaşdırır', /capSessions\(all\);/.test(src));
ok('hədd ƏN KÖHNƏ sessiyaları atır (startedAt üzrə sıralama)',
  /startedAt \|\| 0\) - \(all\[b\]\.startedAt \|\| 0\)/.test(src));
ok('12 saatlıq köhnəlmə qoruması qalıb', /MAX_AGE_MS/.test(src) && /prune\(all\);/.test(src));

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
