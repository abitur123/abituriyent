'use strict';
/* =========================================================================
   SUAL REPORTLARI — müəllim özünə göndərilən reportu görmürdü (16-cı tapıntı)
   -------------------------------------------------------------------------
   Tələbə panelində «Müəllimə göndər» basanda ekranda yazılır:
   «Göndərildi ✓ — müəllimin bildirişlər bölməsində görünəcək».

   CANLI ÖLÇÜLDÜ (audit serveri, QA hesabları):
     tələbə yazdı → applied:["abtr_qReports"]
     MÜƏLLİM dilimi → 0 qeyd (görünmürdü)
     ADMIN dilimi  → 1 qeyd (görünürdü)

   Səbəb: `abtr_qReports` üçün yalnız `ownReports` vardı — o, qeydi
   SAHİBİNƏ (`r.by === email`) qaytarır. Müəllim isə sahib deyil, ÜNVANDIR.

   Düzəliş: `teacherReports` — müəllim öz qeydləri + özünə ünvanlanmış
   qeydləri alır. Meyar panelin öz süzgəci ilə eynidir:
   `target==='teacher' && (!tCode || tCode===myCode)`; kodsuz qeyd yalnız
   ÖZ tələbəsindən gəlirsə verilir (yad tələbənin kodsuz qeydi sızmasın).
   ========================================================================= */

const fs = require('fs');
const path = require('path');
const scope = require('./readscope');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nSual reportları — müəllimə çatırmı');
console.log('──────────────────────────────────────────────────');

const T = 'muellim@abituriyent.test';
const T2 = 'yad@abituriyent.test';
const S1 = 'oz.telebe@abituriyent.test';      /* T-nin tələbəsi */
const S2 = 'yad.telebe@abituriyent.test';     /* heç kimin tələbəsi deyil */

const REPORTS = [
  { id: 'r1', by: S1, target: 'teacher', tCode: 'MCB-2481', qText: 'kodla, öz müəlliminə' },
  { id: 'r2', by: S1, target: 'teacher', tCode: '', qText: 'kodsuz, öz tələbəsindən' },
  { id: 'r3', by: S2, target: 'teacher', tCode: '', qText: 'kodsuz, YAD tələbədən' },
  { id: 'r4', by: S2, target: 'teacher', tCode: 'XXX-9999', qText: 'YAD müəllimin kodu' },
  { id: 'r5', by: S1, target: 'admin', tCode: '', qText: 'adminə ünvanlanıb' },
  { id: 'r6', by: T, target: 'admin', tCode: '', qText: 'müəllimin ÖZ qeydi' }
];

const snap = {
  abtr_qReports: JSON.stringify(REPORTS),
  abtr_stuTeacher: JSON.stringify({ [S1]: T })
};

const idsOf = (raw) => { try { return JSON.parse(raw || '[]').map((r) => r.id).sort(); } catch (e) { return ['PARSE_XETASI']; } };

/* ---------- müəllim ---------- */
const teacher = scope.scopeSnapshot(snap, {
  role: 'teacher', email: T, account: { teacherCode: 'MCB-2481' }
});
const tIds = idsOf(teacher.abtr_qReports);
ok('müəllim öz kodu ilə ünvanlanmış reportu GÖRÜR', tIds.indexOf('r1') >= 0, tIds);
ok('müəllim öz tələbəsinin kodsuz reportunu GÖRÜR', tIds.indexOf('r2') >= 0, tIds);
ok('müəllim öz qeydini GÖRÜR', tIds.indexOf('r6') >= 0, tIds);
ok('YAD tələbənin kodsuz reportu müəllimə SIZMIR', tIds.indexOf('r3') < 0, tIds);
ok('YAD müəllimin kodu ilə report SIZMIR', tIds.indexOf('r4') < 0, tIds);
ok('adminə ünvanlanmış report müəllimə getmir', tIds.indexOf('r5') < 0, tIds);

/* ---------- yad müəllim ---------- */
const other = scope.scopeSnapshot(snap, {
  role: 'teacher', email: T2, account: { teacherCode: 'YAD-0001' }
});
const oIds = idsOf(other.abtr_qReports);
ok('yad müəllim heç bir özgə reportu görmür', oIds.length === 0, oIds);

/* ---------- kodsuz müəllim ---------- */
const noCode = scope.scopeSnapshot(snap, { role: 'teacher', email: T2, account: {} });
ok('kodu olmayan müəllim kodlu reportları görmür',
  idsOf(noCode.abtr_qReports).indexOf('r1') < 0);

/* ---------- tələbə (məxfilik) ---------- */
const stu = scope.scopeSnapshot(snap, { role: 'student', email: S1, account: {} });
const sIds = idsOf(stu.abtr_qReports);
ok('tələbə YALNIZ öz qeydlərini görür',
  sIds.length === 3 && sIds.indexOf('r3') < 0 && sIds.indexOf('r6') < 0, sIds);

/* ---------- admin dəyişməyib ---------- */
const adm = scope.scopeSnapshot(snap, { role: 'admin', email: 'admin@x.az', account: {} });
ok('admin hamısını görür (davranış dəyişməyib)', idsOf(adm.abtr_qReports).length === REPORTS.length,
  idsOf(adm.abtr_qReports));

/* ---------- qonaq ---------- */
const guest = scope.scopeSnapshot(snap, null);
ok('qonaq reportları ümumiyyətlə görmür', guest.abtr_qReports === undefined);

/* ---------- mənbə qeydləri ---------- */
const src = fs.readFileSync(path.join(__dirname, 'readscope.js'), 'utf8');
ok('teacherReports ixrac olunur', /teacherReports/.test(src.slice(src.indexOf('module.exports'))));
ok('müəllim halı switch-də bağlanıb',
  /case 'abtr_qReports':[\s\S]{0,220}role === 'teacher'[\s\S]{0,160}teacherReports\(/.test(src));
ok('panelin süzgəci ilə eyni meyar (target===teacher)',
  /teacherReports[\s\S]{0,700}String\(r\.target \|\| ''\) !== 'teacher'/.test(src));

/* ---------- imtahan içi «Səhv bildir» (runner, web+mobil) ---------- */
{
  const stu = fs.readFileSync(path.join(__dirname, '..', 'Student.dc.html'), 'utf8');
  ok('runner-də «Səhv bildir» düyməsi var (markup)', /\{\{ exRepToggle \}\}/.test(stu) && /\{\{ exRepLabel \}\}/.test(stu));
  ok('runner report AbtrQReport.add çağırır', /exRepSend:[\s\S]{0,200}window\.AbtrQReport\.add\(/.test(stu));
  ok('runner etiketi «Səhv bildir»-dir', /exRepLabel: lang==='az'\?'Səhv bildir'/.test(stu));
  ok('tək fənn → müəllim, ümumi → admin marşrutu',
    /const _toT=\(this\.state\.examStage==='single'\|\|!this\.state\.examStage\)/.test(stu) &&
    /target:\(_toT\?'teacher':'admin'\)/.test(stu));
  ok('runner report sual mətni və fənni cari sualdan (cur) götürür',
    /exRepSend:[\s\S]{0,320}qText:\(lang==='az'\?cur\.qAz:cur\.qRu\)[\s\S]{0,80}subj:\(cur\.subj/.test(stu));
  ok('markup tək paylaşılan sual kartındadır (web+mobil) — data-desk/data-mob ilə qapanmayıb',
    stu.indexOf('{{ exRepToggle }}') < stu.indexOf('data-desk="" style="display:flex; align-items:center; justify-content:space-between'));
}

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
