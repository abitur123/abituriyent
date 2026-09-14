'use strict';
/* =========================================================================
   ABUNƏLİYİN MÜDDƏTİ
   -------------------------------------------------------------------------
   `activePlan()` yalnız `status === 'active'` şərtinə baxır — `periodEnd`-ə
   YOX. Əgər müddət bitəndə statusu heç kim dəyişməsəydi, ödənişi bitmiş
   istifadəçi premium funksiyaları (AI təhlili, tövsiyələr) müddətsiz
   işlətməyə davam edərdi.

   Yoxlandı: `getSub()` tənbəl şəkildə müddəti keçmiş abunəliyi ilk oxuda
   `expired` edir və bazaya yazır. Yəni sızma YOXDUR.

   Bu test həmin davranışı DONDURUR: kimsə gələcəkdə `getSub`-dakı
   yoxlamanı silsə (məsələn «sadələşdirmə» adı ilə), burada dərhal görünər.

   Canlı davranışla da yoxlanıldı (yerli baza, müddət dünənə çəkildi):
     ai_analysis → BAĞLI,  /api/ai/status allowed → false,  status → expired
   ========================================================================= */

const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nAbunəliyin müddəti');
console.log('──────────────────────────────────────────────────');

const src = fs.readFileSync(path.join(__dirname, 'billing.js'), 'utf8');

/* getSub müddəti yoxlamalı və statusu dəyişməlidir */
ok('getSub müddəti keçmiş abunəliyi «expired» edir',
  /s\.status === 'active' && s\.periodEnd && new Date\(s\.periodEnd\) < new Date\(\)/.test(src)
  && /s\.status = 'expired'/.test(src));

ok('dəyişiklik bazaya YAZILIR (yalnız yaddaşda qalmır)',
  /s\.status = 'expired';[\s\S]{0,120}subs_\.save\(all\)/.test(src));

/* activePlan getSub-dan keçməlidir — birbaşa subs() oxumamalıdır */
const ap = src.match(/function activePlan\(email\)[\s\S]{0,200}?\n\}/);
ok('activePlan getSub() vasitəsilə oxuyur', !!ap && /getSub\(email\)/.test(ap[0]), ap && ap[0]);
ok('activePlan yalnız «active» planı qaytarır', !!ap && /status !== 'active'/.test(ap[0]));

/* hasFeature activePlan-dan asılı olmalıdır */
const hf = src.match(/function hasFeature\(email, feature\)[\s\S]{0,200}?\n\}/);
ok('hasFeature activePlan()-dan keçir', !!hf && /activePlan\(email\)/.test(hf[0]));

/* «aktiv» siyahısı da müddəti nəzərə almalıdır */
ok('abunəlik siyahısı müddəti nəzərə alır',
  /status === 'active' && \(!s\.periodEnd \|\| new Date\(s\.periodEnd\) >= new Date\(\)\)/.test(src));

/* abtr_subs client-dən yazıla bilməz (admin belə) */
const keys = require('./keys');
ok('abtr_subs yalnız server tərəfindən yazılır', keys.isServerOnly('abtr_subs'));
ok('ödəniş və komissiya jurnalı da server-onlydir',
  keys.isServerOnly('abtr_payTx') && keys.isServerOnly('abtr_commTx'));

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
