'use strict';
/* =========================================================================
   CAVAB AÇARI OLMAYAN SUAL — server açarı + panel davranışı
   -------------------------------------------------------------------------
   İdxal olunan bankda 450 sual açarsız gəldi. `releaseKey` açar yoxdursa
   `correct: 0` göndərirdi: server A variantını «düzgün cavab» elan edirdi.
   Panel tərəfdə isə `_recordResult` `(q.correct||0)` ilə müqayisə edirdi —
   yəni A seçən tələbə DÜZGÜN sayılırdı və cavab jurnalında A yaşıl nişan
   alırdı. Bu, görünüş deyil, BAL problemi idi.
   ========================================================================= */

const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nAçarsız sual — açar və qiymətləndirmə');
console.log('──────────────────────────────────────────────────');

/* ---------- server: açar 0 göndərmir ---------- */
const ek = fs.readFileSync(path.join(__dirname, 'examkey.js'), 'utf8');
ok('releaseKey açarsız sualda artıq `0` göndərmir',
  !/correct:\s*cr === null \? 0 : cr/.test(ek));
ok('açarsızlıq `noKey` ilə bildirilir', /noKey:\s*true/.test(ek));
ok('açarsız sualın açarı null-dur', /correct:\s*null/.test(ek));
ok('açarlı sual dəyişmədən gedir', /\{ correct: cr, ans: q\.ans \|\| '' \}/.test(ek));

/* correctOf davranışı pozulmayıb */
const examkey = require('./examkey');
ok('modul yüklənir', typeof examkey.releaseKey === 'function');

/* ---------- qiymətləndirmənin ÖZÜ (canlı süpürgə bu qatı tutdu) ----------
   `Number(null) === 0` olduğuna görə açarsız qapalı sualda A (0) cavabı
   DÜZGÜN sayılırdı. Mənbə yoxlamaları bunu tuta bilmirdi — məntiq lazımdır. */
const scoring = require('./scoring');
ok('açarsız qapalı sualda A (0) cavabı DÜZGÜN sayılmır',
  scoring.gradeOne({ type: 'closed', correct: null }, 0) === false);
ok('açar undefined olanda da A düzgün sayılmır',
  scoring.gradeOne({ type: 'closed' }, 0) === false);
ok('açar boş sətir olanda da düzgün sayılmır',
  scoring.gradeOne({ type: 'closed', correct: '' }, 0) === false);
ok('açarsız sualda BAŞQA variant da düzgün sayılmır',
  scoring.gradeOne({ type: 'closed', correct: null }, 3) === false);
ok('AÇARLI qapalı sual normal qiymətləndirilir',
  scoring.gradeOne({ type: 'closed', correct: 2 }, 2) === true
  && scoring.gradeOne({ type: 'closed', correct: 2 }, 1) === false);
ok('açarı 0 (A) OLAN sual düzgün işləyir (regresiya olmasın)',
  scoring.gradeOne({ type: 'closed', correct: 0 }, 0) === true
  && scoring.gradeOne({ type: 'closed', correct: 0 }, 1) === false);
ok('cavabı olmayan açıq sual qiymətləndirilmir',
  scoring.gradeOne({ type: 'written', ans: '' }, 'nəsə') === false
  && scoring.gradeOne({ type: 'coded', ans: '' }, '5') === false);
ok('AÇARLI açıq sual normal qiymətləndirilir',
  scoring.gradeOne({ type: 'written', ans: 'Bakı' }, 'bakı') === true
  && scoring.gradeOne({ type: 'coded', ans: '12,5' }, '12.5') === true);

/* ---------- panel: A tələsi bağlanıb ---------- */
const st = fs.readFileSync(path.join(__dirname, '..', 'Student.dc.html'), 'utf8');
ok('_recordResult artıq `(q.correct||0)` ilə müqayisə etmir',
  !/a === \(q\.correct\|\|0\)/.test(st));
ok('açarsız sual üçün ayrıca yoxlama var (_noKeyQ)', /_noKeyQ = \(q\)/.test(st));
ok('qiymətləndirmə açarsız sualı düzgün saymır', /if \(this\._noKeyQ\(q\)\) return false;/.test(st));
ok('server `noKey` bildirişi panelə tətbiq olunur', /k\.noKey \|\| k\.correct === null/.test(st));
ok('açar gələndə `correct` yenə təyin olunur', /q\.noKey = false; q\.correct = k\.correct;/.test(st));

/* ---------- yoxlanılmamış nəticə görünür ---------- */
ok('nəticə sətri `verified` bayrağını daşıyır', /notVerified:\(r\.verified === false\)/.test(st));
/* Bağlama ZƏNCİRİ: _ehLive sətri → examHistory map-ı → markup.
   examHistory YENİ obyekt qurur; ortadakı halqa ötürülməsə nişan heç vaxt
   görünmür, mənbə yoxlaması isə yenə «keçdi» deyir (rpSentText dərsi). */
ok('bayraq examHistory map-ında da ötürülür (ölü bağlama deyil)',
  /notVerified:e\.notVerified/.test(st));
ok('zəncirin hər üç halqası yerindədir',
  /notVerified:\(r\.verified === false\)/.test(st)
  && /notVerified:e\.notVerified/.test(st)
  && /\{\{ e\.notVerified \}\}/.test(st));
ok('yoxlanılmamış nəticə üçün nişan var',
  /\{\{ e\.notVerified \}\}[\s\S]{0,400}\{\{ e\.notVerifiedLabel \}\}/.test(st));
/* Brauzerdə görüldü: sabit azərbaycanca mətn rus interfeysində qonşu
   etiketlərin arasında yad dildə qalırdı. */
ok('nişan mətni dilə uyğunlaşır (sabit mətn deyil)',
  /notVerifiedLabel: \(lang==='az'\?'Yoxlanılmayıb':'Не проверено'\)/.test(st));

/* ---------- dizayn donmuş qalır ---------- */
ok('nişan mövcud pill üslubu ilə eynidir (yeni element/ekran yoxdur)',
  /\{\{ e\.notVerifiedLabel \}\}<\/span><\/sc-if>/.test(st) && /border-radius:9999px/.test(st));

/* ---------- redaktə tələsi ----------
   Açarsız sual redaktəyə açılanda `correct: q.correct||0` ucbatından A
   seçilmiş görünürdü; admin açıb saxlasa sual səssizcə «A» açarı alırdı. */
['Admin.dc.html', 'Student.dc.html', 'Teacher.dc.html'].forEach((f) => {
  const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  ok(f + ': redaktə açarsız sualda A seçmir', !/correct:q\.correct\|\|0,/.test(src)
    && /correct:\(\(q\.correct===0\|\|q\.correct\)\?q\.correct:null\)/.test(src));
  ok(f + ': önizləmə açarsız sualda A-nı yaşıl göstərmir', !/i===\(pv\.correct\|\|0\)/.test(src));
  ok(f + ': saxlama noKey bayrağını açarla uyğunlaşdırır',
    /noKey:\(d\.correct===null\|\|d\.correct===undefined\)/.test(src));
});
/* açarı 0 (A) OLAN sual redaktədə yenə A göstərməlidir (regresiya olmasın) */
{
  const pick = (c) => ((c === 0 || c) ? c : null);
  ok('redaktə ifadəsi: açar 0 → 0, 2 → 2, yoxdur → null',
    pick(0) === 0 && pick(2) === 2 && pick(undefined) === null && pick(null) === null && pick('') === null);
}

/* ---------- digər panellərdə uydurma «düzgün cavab» yaranmır ---------- */
['Teacher.dc.html', 'Admin.dc.html'].forEach((f) => {
  const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  ok(f + ': qiymətləndirmədə `(q.correct||0)` tələsi yoxdur', !/a === \(q\.correct\|\|0\)/.test(src));
});

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
