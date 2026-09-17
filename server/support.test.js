'use strict';
/* =========================================================================
   DƏSTƏK YAZIŞMALARI — məxfilik (17-ci tapıntı)
   -------------------------------------------------------------------------
   `abtr_supportThreads` ortaq siyahıdır: hər sətir bir istifadəçinin
   yazışmasıdır (id = e-poçt; içində ad, qrup və BÜTÜN mesaj mətni).

   readscope.js-də bu açar üçün `case` YOX İDİ — `default` budağı ilə tam
   siyahı hər kəsə gedirdi.

   CANLI ÖLÇÜLDÜ (audit serveri, QA hesabları):
     tələbə A yazışma yaratdı → tələbə B mesajın MƏTNİNİ oxudu (true),
     müəllim də gördü; hər üç dilimdə eyni 49 sətir.

   İndi: tələbə/müəllim yalnız öz yazışmasını alır, admin hamısını.
   ========================================================================= */

const fs = require('fs');
const path = require('path');
const scope = require('./readscope');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nDəstək yazışmaları — yalnız sahibinə');
console.log('──────────────────────────────────────────────────');

const S1 = 'telebe1@abituriyent.test';
const S2 = 'telebe2@abituriyent.test';
const T = 'muellim@abituriyent.test';

const THREADS = [
  { id: S1, email: S1, name: 'Tələbə Bir', msgs: [{ text: 'MƏXFİ: birinci tələbənin dərdi' }] },
  { id: S2, email: S2, name: 'Tələbə İki', msgs: [{ text: 'MƏXFİ: ikinci tələbənin dərdi' }] },
  { id: T, email: T, name: 'Müəllim', msgs: [{ text: 'MƏXFİ: müəllimin sualı' }] }
];
const snap = { abtr_supportThreads: JSON.stringify(THREADS) };

const ids = (raw) => { try { return JSON.parse(raw || '[]').map((t) => t.id).sort(); } catch (e) { return ['PARSE']; } };
const text = (raw) => String(raw || '');

/* ---------- tələbə ---------- */
const s1 = scope.scopeSnapshot(snap, { role: 'student', email: S1, account: {} });
ok('tələbə YALNIZ öz yazışmasını alır', JSON.stringify(ids(s1.abtr_supportThreads)) === JSON.stringify([S1]),
  ids(s1.abtr_supportThreads));
ok('başqa tələbənin MESAJ MƏTNİ sızmır',
  text(s1.abtr_supportThreads).indexOf('ikinci tələbənin dərdi') < 0);
ok('müəllimin yazışması tələbəyə sızmır',
  text(s1.abtr_supportThreads).indexOf('müəllimin sualı') < 0);

/* ---------- müəllim ---------- */
const t1 = scope.scopeSnapshot(snap, { role: 'teacher', email: T, account: {} });
ok('müəllim də yalnız öz yazışmasını alır', JSON.stringify(ids(t1.abtr_supportThreads)) === JSON.stringify([T]),
  ids(t1.abtr_supportThreads));
ok('müəllimə tələbələrin dəstək mesajları sızmır',
  text(t1.abtr_supportThreads).indexOf('tələbənin dərdi') < 0);

/* ---------- admin ---------- */
const adm = scope.scopeSnapshot(snap, { role: 'admin', email: 'admin@x.az', account: {} });
ok('admin BÜTÜN yazışmaları görür (dəstək növbəsi işləsin)',
  ids(adm.abtr_supportThreads).length === 3, ids(adm.abtr_supportThreads));

/* ---------- qonaq ---------- */
const guest = scope.scopeSnapshot(snap, null);
ok('qonaq heç nə görmür', guest.abtr_supportThreads === undefined);

/* ---------- forma dözümlülüyü ---------- */
/* Pozuq dəyərdə `parse()` ehtiyat dəyərə düşür, ona görə nəticə BOŞ
   siyahıdır — `ownReports` və `teacherResults` ilə eyni davranış. Panel
   pozuq mətn yox, boş massiv alır: çökmə olmur və məxfilik pozulmur. */
const odd = scope.scopeSnapshot({ abtr_supportThreads: 'pozuq-json' }, { role: 'student', email: S1, account: {} });
const oddReports = scope.scopeSnapshot({ abtr_qReports: 'pozuq-json' }, { role: 'student', email: S1, account: {} });
ok('pozuq dəyər boş siyahıya çevrilir (çökmə yoxdur)',
  odd.abtr_supportThreads === '[]', odd.abtr_supportThreads);
ok('davranış digər dilim köməkçiləri ilə eynidir',
  odd.abtr_supportThreads === oddReports.abtr_qReports);

/* ---------- yazı tərəfi sınmır ---------- */
const mergelist = require('./mergelist');
const kept = mergelist.merge(THREADS, [{ id: S1, email: S1, name: 'Tələbə Bir', msgs: [{ text: 'yeni mesaj' }] }],
  { email: S1, role: 'student' });
ok('tələbə öz sətrini yeniləyəndə BAŞQALARININ sətri qalır',
  kept.length === 3 && kept.some((t) => t.id === S2) && kept.some((t) => t.id === T), kept.map((t) => t.id));
ok('tələbənin öz sətri yenilənir',
  (kept.find((t) => t.id === S1) || {}).msgs[0].text === 'yeni mesaj');

/* ---------- mənbə qeydləri ---------- */
const src = fs.readFileSync(path.join(__dirname, 'readscope.js'), 'utf8');
ok('ownThreads ixrac olunur', /ownThreads/.test(src.slice(src.indexOf('module.exports'))));
ok('switch-də abtr_supportThreads halı var',
  /case 'abtr_supportThreads': out\[key\] = ownThreads\(/.test(src));

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
