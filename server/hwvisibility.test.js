'use strict';
/* =========================================================================
   Ev tapşırığı GÖRÜNÜRLÜYÜ — tələbə KONKRET təyin olunan HW-ni görməlidir.
   Bug: tələbə kimliyi ad üzrə tapılırdı; uyğunsuzluqda saxta `s6`-ya düşüb
   müəllimin studentId='s'+email HW-si görünmürdü. Fix: unikal e-poçt ID.
   _hwApplies məntiqinin DƏQİQ replikası + mənbə təsbiti (REAL icra).
   ========================================================================= */
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
console.log('\n  Ev tapşırığı görünürlüyü (tələbə)\n  ' + '─'.repeat(52));

/* Düzəlişdən sonrakı _hwApplies replikası */
function hwApplies(h, me, roster) {
  const myEm = String(me.email || '').toLowerCase();
  const myName = me.first + ' ' + me.last;
  const mySt = roster.find(s => String(s.email || '').toLowerCase() === myEm)
    || roster.find(s => (s.first + ' ' + s.last) === myName)
    || { id: 's6', group: 'I' };
  if (h.targetType === 'student') {
    if (h.studentEmail) return String(h.studentEmail).toLowerCase() === myEm;
    if (mySt.id && h.studentId === mySt.id) return true;
    return !!myEm && String(h.studentId || '').toLowerCase().indexOf(myEm) >= 0;
  }
  const gids = h.groupIds || (h.groupId ? [h.groupId] : null);
  if (gids) return gids.includes('all') || gids.includes(mySt.group);
  return true;
}

const me = { email: 'abituriyent@abituriyent.az', first: 'Xəzər', last: 'Bağırlı', group: 'I' };

/* === 1) Tələbə panelində roster BOŞ (tipik hal) — e-poçtlu HW görünür === */
{
  const emptyRoster = [];
  const hwNew = { targetType: 'student', studentId: 'sabituriyent@abituriyent.az', studentEmail: 'abituriyent@abituriyent.az', title: 'Yeni HW' };
  ok('roster boş olsa belə studentEmail ilə HW görünür', hwApplies(hwNew, me, emptyRoster) === true);
}

/* === 2) KÖHNƏ HW (studentEmail yox) — studentId e-poçtu ehtiva edir === */
{
  const hwOld = { targetType: 'student', studentId: 'sabituriyent@abituriyent.az', title: 'Köhnə HW' };
  ok('köhnə HW (studentId e-poçt daşıyır) görünür', hwApplies(hwOld, me, []) === true);
}

/* === 3) BAŞQA tələbəyə təyin olunan HW GÖRÜNMÜR === */
{
  const hwOther = { targetType: 'student', studentEmail: 'other@abituriyent.az', title: 'Başqa' };
  ok('başqasının HW-si GÖRÜNMÜR', hwApplies(hwOther, me, []) === false);
}

/* === 4) Qrup/all HW həmişə görünür === */
{
  ok('qrup=all HW görünür', hwApplies({ targetType: 'group', groupId: 'all' }, me, []) === true);
  ok('qrup=I HW (tələbə I) görünür', hwApplies({ targetType: 'group', groupId: 'I' }, me, []) === true);
  ok('qrup=II HW (tələbə I) GÖRÜNMÜR', hwApplies({ targetType: 'group', groupId: 'II' }, me, []) === false);
}

/* === 5) ƏVVƏLKİ (sınıq) məntiq bu halı itirirdi — reqressiya sübutu === */
{
  function hwAppliesOld(h, me, roster) {
    const myName = me.first + ' ' + me.last;
    const mySt = roster.find(s => (s.first + ' ' + s.last) === myName) || { id: 's6', group: 'I' };
    if (h.targetType === 'student') return h.studentId === mySt.id;
    const gids = h.groupIds || (h.groupId ? [h.groupId] : null);
    if (gids) return gids.includes('all') || gids.includes(mySt.group);
    return true;
  }
  const hw = { targetType: 'student', studentId: 'sabituriyent@abituriyent.az', studentEmail: 'abituriyent@abituriyent.az' };
  ok('ƏVVƏL: boş roster-də studentId HW itirdi (s6 uyğunsuz)', hwAppliesOld(hw, me, []) === false);
  ok('İNDİ: eyni HW görünür (fix təsdiqi)', hwApplies(hw, me, []) === true);
}

/* === FƏNN İZOLYASİYASI: Tədris intellekti yalnız müəllimin fənnini göstərir === */
function knowledgeMap(qaRows, mySubj) {
  const T = {};
  qaRows.forEach(q => { if (!q) return; const sj = q.subj || 'other';
    if (mySubj && sj !== mySubj) return;                 /* yalnız müəllimin fənni */
    const tp = (q.topic || '').trim() || '(mövzusuz)';
    if (!T[tp]) T[tp] = { topic: tp, subj: sj, n: 0 }; T[tp].n++;
  });
  return Object.values(T);
}
{
  const qa = [
    { subj: 'chem', topic: 'Turşular' }, { subj: 'chem', topic: 'Oksidlər' },
    { subj: 'math', topic: 'Həndəsə' }, { subj: 'phys', topic: 'Mexanika' }
  ];
  const km = knowledgeMap(qa, 'chem');
  ok('yalnız müəllim fənninin (chem) mövzuları qalır', km.length === 2 && km.every(t => t.subj === 'chem'));
  ok('başqa fənn mövzuları (math/phys) QARIŞMIR', !km.some(t => t.subj === 'math' || t.subj === 'phys'));
  const kmAll = knowledgeMap(qa, '');
  ok('fənn verilməzsə hamısı (reqressiya: filtr yalnız fənn olanda)', kmAll.length === 4);
}

/* === Mənbə yoxlamaları === */
{
  const stu = read('Student.dc.html');
  ok('FIX: _hwApplies e-poçt ID ilə (studentEmail/_hwMyEm)', /if \(h\.studentEmail\) return String\(h\.studentEmail\)\.toLowerCase\(\)===_hwMyEm/.test(stu) && /indexOf\(_hwMyEm\)>=0/.test(stu));
  const tch = read('Teacher.dc.html');
  ok('FIX: createHomework studentEmail ştamplayır', /studentEmail:String\(st\.email\|\|''\)\.toLowerCase\(\)/.test(tch));
  ok('FIX: createWeakTopicHw (Tədris intellekti) studentEmail ştamplayır', /studentId:stu\.id, studentEmail:String\(stu\.email\|\|''\)\.toLowerCase\(\)/.test(tch));
  ok('FIX: admin HW yaradılması da studentEmail ştamplayır', /studentEmail:String\(st\.email\|\|''\)\.toLowerCase\(\)/.test(read('Admin.dc.html')));
  ok('müəllim HW _saveTeacher ilə abtr_teacher-ə yazılır', /hwList:\[item, \.\.\.s\.hwList\]/.test(tch) && /\}\), this\._saveTeacher\);\s*\n\s*\};/.test(tch) && /createHomework = \(\)/.test(tch));
  ok('tələbə _hydrateTeacher hwList-i çəkir (readscope slot)', /if\(Array\.isArray\(t\.hwList\)\) p\.hwList=t\.hwList/.test(read('Student.dc.html')));
  ok('FİX: _knowledgeMap müəllimin fənninə süzülür (mySubj)', /const mySubj = this\.TSUBJ_ID\(\);/.test(tch) && /if\(mySubj && sj!==mySubj\) return;/.test(tch));
  ok('FİX: createWeakTopicHw müəllimin fənn adını daşıyır', /subj:\(this\.TSUBJ_NAME\(\)\|\|stu\.subject\|\|''\)/.test(tch));
}

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
