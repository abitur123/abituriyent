'use strict';
/* =========================================================================
   MÖVZU İDARƏETMƏSİ (Teacher Panel) — qlobal + şəxsi mövzular, məcburi
   mövzu seçimi sual yaradılışında.
   - QLOBAL: abtr_topics (admin sahibidir, müəllim üçün YALNIZ-OXUMA).
   - ŞƏXSİ: abtr_teacher.tTopics = { [subjId]:[{id,name,active,order,owner}] }
     — owner-ştamplı, təcrid olunmuş, teacher öz store-unda saxlayır.
   - Mənbə dəyəri açıq: source 'global' | 'private'.
   Statik yoxlama (bu repo DC-ni belə test edir).
   ========================================================================= */
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
console.log('\n  Mövzu idarəetməsi — qlobal + şəxsi\n  ' + '─'.repeat(52));

const T = read('Teacher.dc.html');

/* 1 — State: şəxsi mövzu xəritəsi + inline-yaratma sahəsi. */
ok('1: tTopics state init (xəritə)', /tTopics:\s*\{\}/.test(T));
ok('1: qTopicNew state init', /qTopicNew:\s*''/.test(T));

/* 2 — Davamlılıq: _saveTeacher yazır, hidrasiya oxuyur (abtr_teacher). */
ok('2: _saveTeacher tTopics-i yazır', /tTopics:this\.state\.tTopics\|\|\{\}/.test(T));
ok('2: hidrasiya tTopics-i oxuyur (obyekt, massiv deyil)',
  /t\.tTopics && typeof t\.tTopics==='object' && !Array\.isArray\(t\.tTopics\)\) p\.tTopics=t\.tTopics/.test(T));

/* 3 — Mənbələr: qlobal yalnız-oxuma, şəxsi təcrid, birləşmə dedupe. */
ok('3: _globalTopics abtr_topics-dən oxuyur (yalnız-oxuma)',
  /_globalTopics = \(sid\) =>[\s\S]{0,200}getItem\('abtr_topics'\)/.test(T));
ok('3: qlobal yalnız aktiv mövzular', /_globalTopics[\s\S]{0,320}t\.active!==false/.test(T));
ok('3: _privateTopics tTopics xəritəsindən (owner daşıyır)',
  /_privateTopics = \(sid\) =>[\s\S]{0,260}source:'private', owner:/.test(T));
ok('3: _topicsForSubject qlobal+şəxsi birləşir, ad üzrə dedupe',
  /_topicsForSubject = \(sid\) =>[\s\S]{0,200}_globalTopics\(sid\)\.concat\(this\._privateTopics\(sid\)\)[\s\S]{0,160}seen\[k\]/.test(T));
ok('3: mənbə dəyəri açıq (global/private)', /source:'global'/.test(T) && /source:'private'/.test(T));

/* 4 — Şəxsi mövzu yaratma: owner-ştamp + qlobal/şəxsi dedupe + seçilir. */
ok('4: addQTopicInline metodu var', /addQTopicInline = \(\) => this\.setState\(/.test(T));
ok('4: cari fənnə bağlanır (qDraft.subj / TSUBJ_ID)',
  /addQTopicInline[\s\S]{0,220}\(s\.qDraft\|\|\{\}\)\.subj \|\| this\.TSUBJ_ID\(\)/.test(T));
ok('4: qlobalda varsa təkrar yaradılmır', /addQTopicInline[\s\S]{0,420}existsGlobal = this\._globalTopics\(sid\)\.some/.test(T));
ok('4: şəxsidə varsa təkrar yaradılmır', /addQTopicInline[\s\S]{0,620}existsPriv = arr\.some/.test(T));
ok('4: yeni şəxsi mövzu owner e-poçtu ilə ştamplanır',
  /addQTopicInline[\s\S]{0,1400}owner:em, createdAt:/.test(T));
ok('4: yaradılan mövzu dərhal qaralamaya seçilir',
  /addQTopicInline[\s\S]{0,1700}qDraft:\{\.\.\.s\.qDraft, topic:nm\}/.test(T));
ok('4: dəyişiklik _saveTeacher ilə saxlanır', /addQTopicInline[\s\S]{0,1800}\}, this\._saveTeacher\)/.test(T));
ok('4: pickQTopic qaralamaya mövzu təyin edir', /pickQTopic = \(name\) => this\.setQDraft\(\{ topic:String\(name\|\|''\)/.test(T));

/* 5 — Mövzu MƏCBURİDİR: boşdursa saveQ dayanır. */
ok('5: saveQ-də məcburi mövzu yoxlaması',
  /saveQ = \(\) => \{[\s\S]{0,260}const _topChk = String\(\(\(this\.state\.qDraft\|\|\{\}\)\.topic\)\|\|''\)\.trim\(\);/.test(T));
ok('5: boş mövzu saxlamanı dayandırır (return)',
  /if \(!_topChk\) \{[\s\S]{0,180}return; \}/.test(T));

/* 6 — VM: çiplər (qlobal+şəxsi, mənbə fərqi), boş-vəziyyət, inline sahə. */
ok('6: qdTopicChips VM _topicsForSubject-dən qurulur', /qdTopicChips: \(\(\) => \{[\s\S]{0,260}this\._topicsForSubject\(sid\)\.map/.test(T));
ok('6: seçilmiş çip cari mövzu ilə uyğunlaşır', /qdTopicChips[\s\S]{0,360}on = String\(t\.name\|\|''\)\.trim\(\)\.toLowerCase\(\)===cur/.test(T));
ok('6: şəxsi çip vizual fərqlənir (·şəxsi + bənövşəyi)',
  /qdTopicChips[\s\S]{0,520}' ·şəxsi'[\s\S]{0,600}139,92,246/.test(T));
ok('6: qdTopicsEmpty boş-vəziyyət bayrağı', /qdTopicsEmpty: \(\(\) => \{[\s\S]{0,180}_topicsForSubject\(sid\)\.length===0/.test(T));
ok('6: setQTopicNew / addQTopicInline VM-ə ixrac olunur',
  /setQTopicNew: this\.setQTopicNew, addQTopicInline: this\.addQTopicInline/.test(T));

/* 7 — Şablon: çip sc-for + inline input + düymə; köhnə sərbəst-mətn getdi. */
ok('7: mövzu çipləri sc-for ilə render olunur', /<sc-for list="\{\{ qdTopicChips \}\}" as="t"[\s\S]{0,140}\{\{ t\.pick \}\}[\s\S]{0,80}\{\{ t\.label \}\}/.test(T));
ok('7: məcburi işarəsi (*) göstərilir', /Mövzu <span style="color:#e11d48;">\*<\/span>/.test(T));
ok('7: inline şəxsi-mövzu input + «Əlavə et» düyməsi',
  /value="\{\{ qTopicNew \}\}" onInput="\{\{ setQTopicNew \}\}"[\s\S]{0,420}onClick="\{\{ addQTopicInline \}\}"/.test(T));
ok('7: köhnə sərbəst-mətn mövzu inputu (qdTopic/setQTopic birbaşa) silindi',
  !/value="\{\{ qdTopic \}\}" onInput="\{\{ setQTopic \}\}"/.test(T));

/* 8 — Student Panel-ə TOXUNULMAYIB (mövzu dəyişikliyi yalnız müəllim). */
ok('8: Student.dc.html şəxsi-mövzu məntiqi daşımır (yalnız müəllim)',
  !/tTopics:\s*\{|qdTopicChips|addQTopicInline|_privateTopics/.test(read('Student.dc.html')));

/* 9 — DC balansı qorunur. */
const c = (re) => ((T.match(re)||[]).length);
ok('9: Teacher.dc.html sc-if balanslı', c(/<sc-if\b/g) === c(/<\/sc-if>/g), [c(/<sc-if\b/g),c(/<\/sc-if>/g)]);
ok('9: Teacher.dc.html sc-for balanslı', c(/<sc-for\b/g) === c(/<\/sc-for>/g), [c(/<sc-for\b/g),c(/<\/sc-for>/g)]);

console.log('  ' + '─'.repeat(50));
console.log('  ' + (fail === 0 ? 'hamısı keçdi' : (pass + ' keçdi, ' + fail + ' uğursuz')));
if (fail) process.exit(1);
