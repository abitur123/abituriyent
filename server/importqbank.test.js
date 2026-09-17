'use strict';
/* =========================================================================
   SUAL BANKI İMPORTU — server/import-qbank.js
   -------------------------------------------------------------------------
   Əsas səbəb: ilk qaçışda unikallıq açarı «paket + fənn + nömrə» idi.
   Test kitabçasında (tests forması) hər 5 testin nömrələri 1–20 olduğu üçün
   4 testin sualları «təkrar» sayılıb SƏSSİZCƏ ATILDI — 550 sualdan yalnız
   470-i idxal olundu. Xəta dry-run ölçüsündə tutuldu; bu test onu kilidləyir.
   ========================================================================= */

const imp = require('./import-qbank');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nSual bankı importu');
console.log('──────────────────────────────────────────────────');

/* ---------- unikallıq: test başlığı açarın hissəsidir ---------- */
ok('eyni nömrə FƏRQLİ testlərdə fərqli sualdır',
  imp.uniqKey('P', 'chem', 'Test 1', 7) !== imp.uniqKey('P', 'chem', 'Test 2', 7));
ok('eyni nömrə eyni testdə TƏKRARDIR',
  imp.uniqKey('P', 'chem', 'Test 1', 7) === imp.uniqKey('P', 'chem', 'Test 1', 7));
ok('eyni nömrə fərqli FƏNNDƏ fərqli sualdır',
  imp.uniqKey('P', 'chem', '', 7) !== imp.uniqKey('P', 'math', '', 7));
ok('eyni nömrə fərqli PAKETDƏ fərqli sualdır',
  imp.uniqKey('P1', 'chem', '', 7) !== imp.uniqKey('P2', 'chem', '', 7));
ok('test başlığı yoxdursa açar yenə qurulur',
  imp.uniqKey('P', 'chem', undefined, 7) === imp.uniqKey('P', 'chem', '', 7));

/* ---------- fənn kodları ---------- */
[['Kimya', 'chem'], ['Riyaziyyat', 'math'], ['Fizika', 'phys'],
 ['Biologiya', 'bio'], ['İnformatika', 'inf'], ['Coğrafiya', 'geo']].forEach(([ad, kod]) => {
  ok('«' + ad + '» → ' + kod, imp.subjCode(ad) === kod, imp.subjCode(ad));
});
ok('tanınmayan fənn null qaytarır (sual sükutla ATILMIR, xəta verilir)',
  imp.subjCode('Astronomiya') === null);
ok('böyük/kiçik hərf və boşluq fərq etmir', imp.subjCode('  KİMYA ') === 'chem');

/* ---------- cavab açarı ---------- */
const OPTS = ['a', 'b', 'c', 'd', 'e'];
ok('«A» → indeks 0', imp.answerOf('A', OPTS).correct === 0);
ok('«E» → indeks 4', imp.answerOf('E', OPTS).correct === 4);
ok('null açar → hasKey false (sual YENƏ idxal olunur, işarələnir)',
  imp.answerOf(null, OPTS).hasKey === false && imp.answerOf(null, OPTS).correct === null);
ok('boş sətir də açarsız sayılır', imp.answerOf('   ', OPTS).hasKey === false);
ok('açıq sualın mətn cavabı ans sahəsinə düşür',
  imp.answerOf('12,5', []).ans === '12,5' && imp.answerOf('12,5', []).correct === null);
ok('variantda olmayan hərf indeks kimi qəbul edilmir',
  imp.answerOf('E', ['a', 'b']).correct === null);

/* ---------- JSON-un üç forması ---------- */
const qs = (n) => Array.from({ length: n }, (_, i) => ({ number: i + 1 }));
ok('questions forması', imp.groupsOf({ exam: { subject: 'Kimya' }, questions: qs(3) })
  .reduce((s, g) => s + g.questions.length, 0) === 3);
ok('sections forması — hər bölmə öz fənni ilə', (() => {
  const g = imp.groupsOf({ sections: [{ subject: 'Riyaziyyat', questions: qs(2) }, { subject: 'Kimya', questions: qs(4) }] });
  return g.length === 2 && g[0].subject === 'Riyaziyyat' && g[1].questions.length === 4;
})());
ok('tests forması — test başlığı saxlanılır', (() => {
  const g = imp.groupsOf({ exam: { subject: 'Kimya' }, tests: [{ test_title: 'Test 1', questions: qs(20) }, { test_title: 'Test 2', questions: qs(20) }] });
  return g.length === 2 && g[0].test === 'Test 1' && g[1].test === 'Test 2';
})());
ok('tests formasında 5×20 sual 100 verir (80-i atılmır)', (() => {
  const tests = [1, 2, 3, 4, 5].map((n) => ({ test_title: 'Test ' + n, questions: qs(20) }));
  const groups = imp.groupsOf({ exam: { subject: 'Kimya' }, tests: tests });
  const seen = new Set();
  for (const g of groups) for (const q of g.questions) seen.add(imp.uniqKey('P', 'chem', g.test, q.number));
  return seen.size === 100;
})(), 'unikal açar sayı');

/* ---------- qrup təyini ---------- */
ok('group 1 → I', imp.groupOf(1, ['chem']) === 'I');
ok('group 4 → IV', imp.groupOf(4, ['bio']) === 'IV');
ok('İnformatika varsa qrup I-Ri olur', imp.groupOf(1, ['math', 'inf', 'phys']) === 'I-Ri');
ok('qrup yoxdursa bio→IV ehtimalı', imp.groupOf(undefined, ['bio']) === 'IV');

/* ---------- mənbə qeydləri ---------- */
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, 'import-qbank.js'), 'utf8');
ok('note AYRICA sahədir, sual mətninə qoşulmur',
  /item\.note = /.test(src) && !/qAz[^\n]*\+[^\n]*note/.test(src));
ok('açarsız sual noKey ilə saxlanılır', /item\.noKey = true/.test(src));
ok('istifadəçi/hesab açarlarına toxunulmur',
  !/abtr_accounts|abtr_sessions|abtr_results|abtr_subs|abtr_ledger/.test(src));
ok('yalnız abtr_qbank və abtr_admin yazılır',
  (src.match(/key: 'abtr_[a-z]+'/g) || []).every((k) => /abtr_qbank|abtr_admin/.test(k)));
ok('şəkil keşi məzmun hash-i ilə qurulur (ad/ölçü ilə deyil)',
  /createHash\('sha256'\)\.update\(buf\)/.test(src));
ok('xəta olanda yazma aparılmır', /errs\.length[\s\S]{0,80}heç nə yazılmadı/.test(src));
ok('--dry-run və --no-wipe bayraqları var',
  /'--dry-run'/.test(src) && /'--no-wipe'/.test(src));

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
