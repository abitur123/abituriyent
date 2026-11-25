'use strict';
/* Sual versiyalaşdırma yoxlaması (Stage 4b) */
const store = require('./store');
const qv = require('./qversions');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nSual versiyalaşdırma');
console.log('──────────────────────────────────────────────────');

store.runInContext(() => {
  /* təmiz başlanğıc — lokal fallbackCtx paylaşıldığı üçün əvvəlki qalığı sil */
  store.writeJSON('abtr_qversions', {}, null, false);
  const Q = (correct, text) => ({ id: 'V1Q', subj: 'math', type: 'closed', qAz: text || '2+2=?', correct: correct, opts: ['', ''] });

  /* dəyişiklik yoxdur → versiya yaranmır */
  qv.captureQbank([Q(1)], [Q(1)]);
  ok('dəyişiklik yoxdur → tarixçə boş', qv.history('V1Q').length === 0);

  /* açar 1→2 → V1(köhnə)+V2(yeni) */
  qv.captureQbank([Q(1)], [Q(2)]);
  let h = qv.history('V1Q');
  ok('açar dəyişdi → 2 versiya (V1+V2)', h.length === 2, h.map(x => x.ver + ':' + x.correct));
  ok('V1 köhnə açarı (1) saxlayır', h[0].correct === 1 && h[0].ver === 1);
  ok('V2 yeni açarı (2) saxlayır', h[1].correct === 2 && h[1].ver === 2);

  /* ikinci dəyişiklik 2→0 → V3 */
  qv.captureQbank([Q(2)], [Q(0)]);
  h = qv.history('V1Q');
  ok('ikinci dəyişiklik → V3 əlavə', h.length === 3 && h[2].ver === 3 && h[2].correct === 0, h.map(x => x.ver + ':' + x.correct));

  /* mətn dəyişikliyi də versiyadır */
  qv.captureQbank([Q(0)], [Q(0, '2+2 neçədir?')]);
  ok('mətn dəyişikliyi → V4', qv.history('V1Q').length === 4);

  /* yeni sual (köhnədə yoxdur) → tarixçə yaranmır */
  qv.captureQbank([], [{ id: 'NEWQ', subj: 'math', type: 'closed', qAz: 'yeni', correct: 1 }]);
  ok('tamam yeni sual → tarixçə yoxdur', qv.history('NEWQ').length === 0);

  /* === CANLI versiya nömrəsi bump (PART 11) === */
  store.writeJSON('abtr_qversions', {}, null, false);
  const mk = (correct, ver) => ({ id:'BUMP', subj:'math', type:'closed', qAz:'1+1=?', correct:correct, ver:ver, opts:['',''] });
  /* ilk dəyişiklik → canlı ver 2 (tarixçə V1+V2) */
  let nb = [mk(2)]; qv.captureQbank([mk(1,1)], nb);
  ok('ilk dəyişiklikdə canlı sual ver=2 olur', nb[0].ver === 2, nb[0].ver);
  ok('bump tarixçə nömrəsi ilə üst-üstə düşür', qv.history('BUMP').slice(-1)[0].ver === 2);
  /* ikinci dəyişiklik → canlı ver 3 */
  let nb2 = [mk(0)]; qv.captureQbank([mk(2,2)], nb2);
  ok('ikinci dəyişiklikdə canlı sual ver=3 olur', nb2[0].ver === 3, nb2[0].ver);
  /* dəyişiklik yoxdursa ver TOXUNULMUR (bump yalnız qiymətləndirmə dəyişəndə) */
  let nb3 = [mk(0,3)]; qv.captureQbank([mk(0,3)], nb3);
  ok('dəyişiklik yoxdursa canlı ver dəyişmir', nb3[0].ver === 3, nb3[0].ver);
  /* bump tarixi məzmunu POZMUR — köhnə versiyalar qalır */
  ok('bump köhnə versiyaları silmir (tarixi bütövlük)', qv.history('BUMP').length === 3);

  console.log('──────────────────────────────────────────────────');
  console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
  if (fail) process.exit(1);
});
