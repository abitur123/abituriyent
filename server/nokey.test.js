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

/* ---------- tələbəyə gedən bankda açar metadata-sı yoxdur ----------
   keyNote rəsmi açar düzəlişinin səbəbini yazır və düzgün cavabı açıq
   deyirdi — tələbə state-ində qalırdı (ölçüldü). */
{
  const st = { abtr_qbank: JSON.stringify([{ id: 'Q', qAz: 'x', correct: 2, ans: 'a', explain: 'e',
    keySource: 'fixed-official', keyNote: 'Düzgün: C — etanol, HF.', noKey: false }]) };
  const out = JSON.parse(examkey.sanitizeStateForStudent(st).abtr_qbank)[0];
  ['correct', 'ans', 'explain', 'keyNote', 'keySource', 'noKey'].forEach((k) => {
    ok('tələbə nüsxəsində «' + k + '» yoxdur', out[k] === undefined, out[k]);
  });
  ok('sualın özü qalır', out.id === 'Q' && out.qAz === 'x');
}
ok('modul yüklənir', typeof examkey.releaseKey === 'function');

/* ---------- serverin qiymətləndirməsi: açarsız sual NƏ DÜZ, NƏ SƏHV ----------
   Əvvəl açarsız suala verilən cavab SƏHV sayılırdı (wrong + qapalıda y):
   tələbə açarı olmayan suala görə bal itirirdi. */
{
  const qs = [
    { subj: 'chem', type: 'closed', qAz: 'T-açarlı-qapalı', opts: ['a', 'b', 'c'], correct: 2 },
    { subj: 'chem', type: 'closed', qAz: 'T-açarsız-qapalı', opts: ['a', 'b', 'c'] },
    { subj: 'chem', type: 'written', qAz: 'T-açarlı-açıq', ans: 'Bakı' },
    { subj: 'chem', type: 'written', qAz: 'T-açarsız-açıq', ans: '' }
  ];
  const ids = qs.map(examkey.identity);
  const idx = {}; qs.forEach((q) => { idx[examkey.fingerprint(q)] = q; });
  const allowed = new Set(ids.map((x) => examkey.fingerprint(x)));

  const g = examkey.gradeAnswers(ids, [2, 0, 'bakı', 'nəsə'], allowed, idx);
  ok('açarsız suallara verilən cavab SƏHV sayılmır', g && g.wrong === 0, g);
  ok('açarlı suallar normal sayılır (2 düz)', g && g.correct === 2, g);
  ok('açarsız sual «cavablanmış» sayılmır', g && g.answered === 2, g);
  ok('açarsız sual sayı ayrıca qaytarılır', g && g.noKey === 2, g);
  ok('açarsız qapalı sual blok cəriməsinə (y) düşmür', g && g.tc.chem.y === 0, g && g.tc);
  ok('fənn üzrə ümumi sual sayı yenə 4-dür (boş kimi görünür)', g && g.subjects.chem.t === 4, g && g.subjects);

  const g2 = examkey.gradeAnswers(ids, [1, 0, 'Gəncə', 'x'], allowed, idx);
  ok('açarlı suala səhv cavab HƏLƏ DƏ səhvdir (regresiya yoxdur)',
    g2 && g2.correct === 0 && g2.wrong === 2 && g2.tc.chem.y === 1, g2);
}
ok('açar sorğusunda açarsızlıq sualın tipinə görə təyin olunur',
  /const kt = String\(id\)\.split\('\|'\)\[1\]/.test(ek) && /isKeyless\(q, kt\)/.test(ek));

/* təkrar id ilə bal şişirtmə bağlıdır */
{
  const q = { subj: 'chem', type: 'closed', qAz: 'təkrar', opts: ['a', 'b'], correct: 1 };
  const id = examkey.identity(q);
  const idx = {}; idx[examkey.fingerprint(q)] = q;
  const allowed = new Set([examkey.fingerprint(id)]);
  /* eyni sualı 5 dəfə düz cavabla göndər — yalnız 1 düz sayılmalıdır */
  const g = examkey.gradeAnswers([id, id, id, id, id], [1, 1, 1, 1, 1], allowed, idx);
  ok('təkrar id yalnız bir dəfə sayılır (bal şişirtmə bağlı)',
    g && g.total === 1 && g.correct === 1, g);
  ok('gradeAnswers-da təkrar qorunması var (Set)', /const seen = new Set\(\);/.test(ek) && /if \(seen\.has\(fp\)\) return;/.test(ek));
}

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
/* Açıq sualda `correct` onsuz da null-dur — ona görə panel YALNIZ noKey-ə
   baxmalıdır, yoxsa açarı olan açıq sual da «açarsız» sayılır. */
ok('panel yalnız server noKey bildirişinə baxır', /if \(k\.noKey\) \{ q\.noKey = true;/.test(st)
  && !/k\.noKey \|\| k\.correct === null/.test(st));
ok('açar gələndə `correct` yenə təyin olunur', /q\.noKey = false; if \(k\.correct !== null && k\.correct !== undefined\) q\.correct = k\.correct;/.test(st));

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
