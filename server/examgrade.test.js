'use strict';
/* =========================================================================
   İMTAHANIN SERVER TƏRƏFİNDƏ QİYMƏTLƏNDİRİLMƏSİ — vahid testlər
   -------------------------------------------------------------------------
   Canlıda tapılan səhv (16.09.2026): paket imtahanlarında sessiya açılmırdı,
   cavab açarı gəlmirdi və cavabsız bankda hər qapalı sualın düzgün cavabı
   0 (A) sayılırdı. Canlı 28 nəticədəki 492 qapalı sualın hamısı belə idi.
   Açar gəlsə belə panel `if (q.correct === undefined)` şərti ilə onu
   tətbiq etmirdi, çünki paket yolu correct-i əvvəlcədən 0 qoyurdu.

   Bu test:
     · correctOf — rəqəm və opts[].correct bayrağı (A-ya düşmür)
     · gradeAnswers — qapalı/kod/yazılı, boş cavab, bankda olmayan sual
     · panelin _gradeText-i serverin gradeOne-u ilə EYNİ nəticəni verir
       (yoxsa ekrandakı bal ilə saxlanan bal fərqlənər)
     · panel: üç imtahan yolunda sessiya açılır, açar mütləq tətbiq olunur,
       cavablar açarla birlikdə göndərilir
   ========================================================================= */

const fs = require('fs');
const path = require('path');
const examkey = require('./examkey');
const scoring = require('./scoring');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nİmtahanın server tərəfində qiymətləndirilməsi');
console.log('──────────────────────────────────────────────────');

/* ---------- correctOf ---------- */
ok('correctOf: rəqəm', examkey.correctOf({ correct: 3 }) === 3);
ok('correctOf: rəqəm mətn kimi', examkey.correctOf({ correct: '2' }) === 2);
ok('correctOf: opts[].correct bayrağı (müəllim bankı)', examkey.correctOf({ opts: [{}, {}, { correct: true }] }) === 2);
ok('correctOf: heç biri yoxdursa null (0 = A DEYİL)', examkey.correctOf({ opts: [{}, {}] }) === null);

/* ---------- gradeAnswers ---------- */
const Q = [
  { subj: 'az', type: 'closed', qAz: 'Sual 1', correct: 2, opts: [{}, {}, {}, {}] },
  { subj: 'az', type: 'closed', qAz: 'Sual 2', opts: [{}, { correct: true }, {}] },
  { subj: 'math', type: 'coded', qAz: 'Sual 3', ans: '2,5' },
  { subj: 'math', type: 'written', qAz: 'Sual 4', ans: 'Bakı şəhəri' },
  { subj: 'az', type: 'closed', qAz: 'Sual 5', correct: 1, opts: [{}, {}, {}] }
];
const ids = Q.map((q) => [q.subj, q.type, q.qAz].join('|'));
const idx = {}; Q.forEach((q, i) => { idx[examkey.fingerprint(ids[i])] = q; });
const allowed = new Set(ids.map((id) => examkey.fingerprint(id)));

const g = examkey.gradeAnswers(ids, [2, 1, '2.50', '  bakı   ŞƏHƏRİ ', null], allowed, idx);
ok('qiymətləndirmə nəticəsi var', !!g, g);
if (g) {
  ok('qapalı: düzgün cavab A olmayan sualda düz sayılır', g.tc.az.c === 2, g.tc.az);
  ok('qapalı: boş cavab səhv sayılmır', g.tc.az.y === 0, g.tc.az);
  ok('kod: ədəd kimi — "2.50" = "2,5"', g.tc.math.k === 1, g.tc.math);
  ok('yazılı: böyük/kiçik hərf və artıq boşluq nəzərə alınmır', g.tc.math.w === 1, g.tc.math);
  ok('say: 5 sual, 4 cavab, 4 düz', g.total === 5 && g.answered === 4 && g.correct === 4 && g.wrong === 0, g);
}
const gA = examkey.gradeAnswers(ids, [0, 0, '3', 'x', 0], allowed, idx);
ok('hamısına A seçmək tam bal VERMİR', !!gA && gA.correct === 0 && gA.tc.az.y === 3, gA);

const missIds = ids.concat(['az|closed|Bankda yoxdur']);
const missAllowed = new Set(missIds.map((id) => examkey.fingerprint(id)));
ok('bankda olmayan sual varsa nəticə null (yarımçıq açarla bal yazılmır)',
  examkey.gradeAnswers(missIds, [2, 1, '2.5', 'Bakı şəhəri', 1, 0], missAllowed, idx) === null);
ok('sessiyada olmayan sual sayılmır', (() => {
  const r = examkey.gradeAnswers(ids.concat(['az|closed|Kənar']), [2, 1, '2.5', 'Bakı şəhəri', 1, 0], allowed, idx);
  return !!r && r.total === 5;
})());

/* ---------- panelin _gradeText-i = serverin gradeOne-u ---------- */
const src = fs.readFileSync(path.join(__dirname, '..', 'Student.dc.html'), 'utf8');
const a0 = src.indexOf('  _gradeText = (q, a) => {');
let gradeText = null;
if (a0 >= 0) {
  const b0 = src.indexOf('\n  };', a0);
  const body = src.slice(a0, b0 + 5).replace('  _gradeText = ', 'return ');
  try { gradeText = new Function(body)(); } catch (e) { gradeText = null; }
}
ok('panel: _gradeText çıxarıla bilir', typeof gradeText === 'function');
if (gradeText) {
  const CASES = [
    [{ type: 'coded', ans: '2,5' }, '2.5'], [{ type: 'coded', ans: '2,5' }, '2.50'], [{ type: 'coded', ans: '12' }, '13'],
    [{ type: 'coded', ans: 'x+1' }, 'X+1'], [{ type: 'coded', ans: '7' }, ''],
    [{ type: 'written', ans: 'Bakı şəhəri' }, '  bakı   şəhəri '], [{ type: 'written', ans: 'Bakı' }, 'Gəncə'],
    /* Azərbaycan «İ»: toLowerCase() onu «i̇» (U+0307) edirdi */
    [{ type: 'written', ans: 'İnsan' }, 'insan'], [{ type: 'written', ans: 'bakı şəhəri' }, 'BAKI ŞƏHƏRİ'],
    [{ type: 'written', ans: '' }, 'nə isə']
  ];
  const diff = CASES.filter(([q, a]) => {
    const srv = !(a === '' || a === null || a === undefined) && scoring.gradeOne(q, a);
    return !!gradeText(q, a) !== !!srv;
  });
  ok('panel və server ' + CASES.length + ' halın hamısında EYNİ qərar verir', diff.length === 0, diff);
}

/* ---------- panel: sessiya, açar, cavablar ---------- */
const beginCalls = (src.match(/this\._examBegin\(/g) || []).length;
ok('panel: _examBegin 5 yerdə çağırılır (2 generasiya + admin paketi + müəllim paketi + bərpa)', beginCalls >= 5, beginCalls);
const admStart = src.slice(src.indexOf('  startAdmPkgExam = '), src.indexOf('  startExamPart = '));
ok('panel: admin paketi imtahanı sessiya açır', admStart.indexOf('this._examBegin(liveQ)') >= 0);
const pkgStart = src.slice(src.indexOf('  startPkgExam = '), src.indexOf('  toggleSubject = '));
ok('panel: müəllim paketi imtahanı sessiya açır', pkgStart.indexOf('this._examBegin(liveQ)') >= 0);
ok('panel: bərpa olunan imtahan sessiyanı yenidən açır', src.indexOf('this._examBegin(this.state.liveQ)') >= 0);
ok('panel: server açarı MÜTLƏQ tətbiq olunur (correct əvvəlcədən 0 olsa da)',
  src.indexOf('q.correct = k.correct;') >= 0 && src.indexOf('if (q.correct === undefined) q.correct = k.correct;') < 0);
ok('panel: cavablar açar sorğusu ilə göndərilir', src.indexOf('keySync(this._examSid, qs0, this.state.answers') >= 0);

const bridge = fs.readFileSync(path.join(__dirname, '..', 'abtr-sync.js'), 'utf8');
ok('körpü: keySync cavabları serverə ötürür', /keySync: function \(sessionId, liveQ, answers\)/.test(bridge) && bridge.indexOf('answers: ansArr') >= 0);

const srvSrc = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
ok('server: açar marşrutu cavabları qəbul edir', srvSrc.indexOf('examkey.releaseKey(me.id, b.sessionId, b.ids, b.answers)') >= 0);
ok('server: qiymətləndirilmiş sessiyada client sayğacları atılır', /if \(vs\.graded\) \{[\s\S]{0,220}src\.tc = vs\.graded\.tc/.test(srvSrc));
ok('server: verified yalnız server qiymətləndirməsi olanda true', srvSrc.indexOf('sessOk = !!vs.graded;') >= 0);

const ek = fs.readFileSync(path.join(__dirname, 'examkey.js'), 'utf8');
ok('examkey: qiymətləndirmə yalnız İLK açar sorğusunda', /const firstRelease = s\.status !== 'submitted';/.test(ek)
  && /if \(firstRelease && Array\.isArray\(answers\)\)/.test(ek));
ok('examkey: açarda 0 (A) ehtiyatı correctOf ilə əvəz olunub', ek.indexOf('q.correct !== undefined ? q.correct : 0') < 0);

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
