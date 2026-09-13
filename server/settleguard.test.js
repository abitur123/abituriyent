'use strict';
/* =========================================================================
   PUL ƏMƏLİYYATLARINDA «UĞUR» YALANI
   -------------------------------------------------------------------------
   settle() yazını Supabase-ə çatdırır və alınmasa `false` qaytarır.
   Problem: `false`-u HEÇ BİR çağıran yoxlamırdı — endpoint-lər sadəcə
   `await settle();` yazıb sonra `ok: true` qaytarırdı.

   Nəticə istifadəçi tərəfində: «abunəlik ləğv olundu» yazısını görürsən,
   2 saniyə sonra növbəti snapshot köhnə vəziyyəti geri gətirir. Ödəniş
   tələbində (`/api/earn/payout`) isə settle() ÜMUMİYYƏTLƏ çağırılmırdı —
   yazı yalnız sorğunun sonundakı done() ilə gedirdi, o isə xətanı udur.

   Bu test hər pul/abunəlik endpoint-inin settle() NƏTİCƏSİNİ yoxladığını
   təsdiqləyir. Struktur testidir: gələcək redaktə səssizcə geri qaytarsa
   dərhal görünəcək.
   ========================================================================= */

const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nPul əməliyyatlarında yazı nəticəsi');
console.log('──────────────────────────────────────────────────');

const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
const lines = src.split(/\r?\n/);

/* Pul/abunəlik çağırışları: hər birindən sonrakı 6 sətirdə settle()
   nəticəsi yoxlanmalı və uğursuzluqda db_write_failed qayıtmalıdır. */
const MONEY = [
  'billing.subscribe(',
  'billing.buyPackage(',
  'billing.cancel(',
  'billing.resume(',
  'billing.scheduleDowngrade(',
  'billing.refund(',
  'billing.requestPayout(',
  'billing.setPayout(',
  'payments.confirmPayment('
];

MONEY.forEach((call) => {
  const i = lines.findIndex((l) => l.indexOf(call) !== -1);
  if (i < 0) { ok(call + ' tapıldı', false); return; }
  const win = lines.slice(i, i + 7).join('\n');
  ok(call + ' yazı nəticəsini yoxlayır',
    /!\(await settle\(\)\)/.test(win) && /db_write_failed/.test(win),
    win.replace(/\s+/g, ' ').slice(0, 150));
});

/* Heç bir pul endpoint-ində «yoxlanmayan» settle qalmasın */
const bare = [];
lines.forEach((l, i) => {
  if (!/^\s*await settle\(\);\s*$/.test(l)) return;
  const before = lines.slice(Math.max(0, i - 8), i).join('\n');
  if (/billing\.(subscribe|buyPackage|cancel|resume|scheduleDowngrade|refund|requestPayout|setPayout)\(/.test(before)
      || /payments\.confirmPayment\(/.test(before)) {
    bare.push(i + 1);
  }
});
ok('pul çağırışından sonra yoxlanmamış settle qalmayıb', bare.length === 0, { setirler: bare });

/* settle() hələ də false qaytarmalıdır (xətanı udub true deməsin) */
ok('settle() uğursuzluqda false qaytarır',
  /catch \(e\) \{[\s\S]{0,120}return false;/.test(src));

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
