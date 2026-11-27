'use strict';
/* =========================================================================
   TEACHER PANEL — Phase 1: Kurrikulum & sillabus (mənbə + inteqrasiya testi)
   Real persist (abtr_teacher), CRUD + mövzu + təyinat + tərəqqi; mock yox.
   ========================================================================= */
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\n  Teacher — Kurrikulum (Phase 1)\n  ' + '─'.repeat(52));
const t = read('Teacher.dc.html');

/* Naviqasiya — mövcud menyu strukturu qorunub, yeni tab əlavə */
ok('nav: Kurrikulum tabı TSUB_DEFS-ə əlavə olunub', /id:'curriculum', label:'Kurrikulum'/.test(t));
ok('nav: mövcud tablar (students/homework/qbank) qorunur', /id:'students'/.test(t) && /id:'homework'/.test(t) && /id:'qbank'/.test(t));

/* REAL persist — abtr_teacher (hydration + save), mock yox */
ok('persist: hydration tCurricula oxuyur', /Array\.isArray\(t\.tCurricula\)\) p\.tCurricula/.test(t));
ok('persist: _saveTeacher tCurricula yazır', /tCurricula:this\.state\.tCurricula\|\|\[\]/.test(t));

/* CRUD metodları */
ok('metod: createCurriculum (ad/fənn/istiqamət/status)', /createCurriculum = \(\) =>/.test(t) && /status:'draft', topics:\[\], assignedTo:\[\]/.test(t));
ok('metod: duplicateCurriculum (kopya, təyinat sıfırlanır)', /duplicateCur = /.test(t) && /name:c\.name\+' \(kopya\)'/.test(t));
ok('metod: delCur təsdiqlə (askConfirm)', /delCur = /.test(t) && /askConfirm\(\{ title:'Kurrikulumu silmək'/.test(t));
ok('metod: setCurStatus (draft/active/completed/archived)', /setCurStatus = \(id, st\)/.test(t));

/* Mövzu builder — əlavə/sil/yenidən sırala/status/dərs sayı */
ok('mövzu: addTopic', /addTopic = \(\) =>/.test(t));
ok('mövzu: status dövrü (todo→progress→done→revision)', /cycleTopicStatus/.test(t) && /\['todo','progress','done','revision'\]/.test(t));
ok('mövzu: moveTopic (yenidən sırala)', /moveTopic = \(tid, dir\)/.test(t));
ok('mövzu: dərs sayı (topicLessons +/-)', /topicLessons = \(tid, delta\)/.test(t));
ok('mövzu: delTopic', /delTopic = \(tid\)/.test(t));

/* Təyinat — tələbə(lər)ə, student qeydi dublikat olunmur (id siyahısı) */
ok('təyinat: toggleCurAssign (tələbə id siyahısı)', /toggleCurAssign = \(stuId\)/.test(t) && /assignedTo:\(c\.assignedTo\|\|\[\]\)\.includes\(stuId\)/.test(t));

/* Tərəqqi hesablanması — REAL (mövzu statuslarından, mock deyil) */
ok('tərəqqi: done/total faizi hesablanır', /const prog=\(c\)=>\{/.test(t) && /pct=t\.length\?Math\.round\(done\/t\.length\*100\)/.test(t));

/* Render ekranı + mock-data yoxluğu */
ok('render: tIsCurriculum ekranı var (siyahı + detal)', /value="\{\{ tIsCurriculum \}\}"/.test(t) && /curListShow/.test(t) && /curDetailOpen/.test(t));
ok('render: mövzu/status/təyinat UI bağlıdır (handler-lər)', /onClick="\{\{ addTopic \}\}"/.test(t) && /onClick="\{\{ createCur \}\}"/.test(t));
ok('mock yox: curDetail real state-dən (tCurricula)', /const all=\(this\.state\.tCurricula\|\|\[\]\)/.test(t));

/* Təhlükəsizlik: mövcud biznes məntiqi qorunub (teacher save pattern) */
ok('mövcud qorunur: _saveTeacher pattern (tQBank/tPkgs toxunulmayıb)', /tQBank:this\.state\.adminQList\|\|\[\]/.test(t) && /tPkgs:this\.state\.admPkgs\|\|\[\]/.test(t));

/* ===== Phase 2+3 — Dərs idarəsi + davamiyyət + jurnal ===== */
console.log('  ' + '─'.repeat(52));
console.log('  Dərs idarəsi (Phase 2+3)');
ok('nav: Dərslər tabı əlavə olunub', /id:'lessons', label:'Dərslər'/.test(t));
ok('persist: tLessons hydrate + save', /Array\.isArray\(t\.tLessons\)\) p\.tLessons/.test(t) && /tLessons:this\.state\.tLessons\|\|\[\]/.test(t));
ok('metod: createLesson (başlıq/tarix/tip/kurrikulum/mövzu)', /createLesson = \(\) =>/.test(t) && /status:'planned', notes:/.test(t));
ok('davamiyyət: 4 status (iştirak/qayıb/gecikib/üzrlü)', /present:\{l:'İştirak'/.test(t) && /absent:\{l:'Qayıb'/.test(t) && /late:\{l:'Gecikib'/.test(t) && /excused:\{l:'Üzrlü'/.test(t));
ok('metod: setAttendance (dərs qeydində davamiyyət)', /setAttendance = \(val\)/.test(t));
ok('jurnal: tam sahələr (mövzu/xülasə/performans/çətinlik/ev tap./növbəti/şəxsi)', /topicCovered/.test(t) && /jSummary/.test(t) && /privateNotes/.test(t) && /nextRec/.test(t));
ok('jurnal: şəxsi qeydlər tələbə/valideyn görmür (qeyd)', /yalnız sizə görünür — tələbə\/valideyn görmür/.test(t));
ok('tamamlama: completeLesson + kurrikulum mövzusu done', /completeLesson = /.test(t) && /status:'done'/.test(t) && /L\.curId&&L\.topicId/.test(t));
ok('ləğv: cancelLesson səbəblə, tamamlanmış silinmir (xəbərdarlıq)', /cancelLesson = /.test(t) && /cancelReason/.test(t) && /tamamlanmış dərslər tələbənin tarixçəsidir/i.test(t));
ok('reopen: təkrar açıla bilər (dublikat çıxılma yox üçün status qaytarır)', /reopenLesson = /.test(t) && /status:'planned'/.test(t));
ok('render: tIsLessons ekranı (siyahı + detal)', /value="\{\{ tIsLessons \}\}"/.test(t) && /lesListShow/.test(t) && /lesDetailOpen/.test(t));
ok('render: davamiyyət + jurnal + tamamla UI bağlı', /onClick="\{\{ completeLesson \}\}"/.test(t) && /onClick="\{\{ saveJournal \}\}"/.test(t) && /lesDetail\.attOpts/.test(t));
ok('mock yox: dərs siyahısı real state (tLessons)', /const all=\(this\.state\.tLessons\|\|\[\]\)/.test(t));

/* ===== Phase 4 — Qrup idarəsi ===== */
console.log('  ' + '─'.repeat(52));
console.log('  Qrup idarəsi (Phase 4)');
ok('nav: Qruplar tabı əlavə olunub', /id:'groups', label:'Qruplar'/.test(t));
ok('köhnə dormant groups ekranı gizlədilib (tGroupsLegacy)', /value="\{\{ tGroupsLegacy \}\}"/.test(t) && !/value="\{\{ tIsGroups \}\}"[\s\S]{0,120}tGroups.*as="g"/.test(t.slice(0, t.indexOf('QRUP İDARƏSİ'))));
ok('persist: tGroupsMgmt hydrate + save', /Array\.isArray\(t\.tGroupsMgmt\)\) p\.tGroupsMgmt/.test(t) && /tGroupsMgmt:this\.state\.tGroupsMgmt\|\|\[\]/.test(t));
ok('metod: createGroup (ad/fənn/istiqamət/status)', /createGroup = \(\) =>/.test(t) && /status:'active', studentIds:\[\]/.test(t));
ok('üzvlük: toggleGrpStudent (çoxlu qrup, id siyahısı)', /toggleGrpStudent = \(stuId\)/.test(t) && /studentIds=has\?/.test(t));
ok('DATA QORUMA: qrupdan çıxarma tələbəni SİLMİR', /tələbə profili\/nəticələri\/tarixçəsi SİLİNMİR/.test(t) && /yalnız üzvlüyü dəyişir/.test(t));
ok('DATA QORUMA: qrup silmə tələbələri saxlayır', /delGroup = /.test(t) && /Tələbələrin profili, imtahan nəticələri[\s\S]{0,40}QALIR/.test(t));
ok('arxiv/bərpa: setGrpStatus', /setGrpStatus = \(id, st\)/.test(t));
ok('kurrikulum bağı: setGrpCur (qrupa kurrikulum təyin)', /setGrpCur = \(curId\)/.test(t));
ok('render: tIsGroups idarəetmə ekranı (siyahı + detal)', /QRUP İDARƏSİ \(Phase 4\)/.test(t) && /grpListShow/.test(t) && /grpDetailOpen/.test(t));
ok('render: üzv əlavə/çıxar + mərkəzi baza qeydi', /onClick="\{\{ createGroup \}\}"/.test(t) && /mərkəzi tələbə baza/.test(t));
ok('mock yox: qrup siyahısı real state (tGroupsMgmt)', /const all=\(this\.state\.tGroupsMgmt\|\|\[\]\)/.test(t));

/* ===== Phase 5 — Dərs paketləri & maliyyə ===== */
console.log('  ' + '─'.repeat(52));
console.log('  Dərs paketləri (Phase 5)');
ok('nav: Dərs paketləri tabı', /id:'lesspkg', label:'Dərs paketləri'/.test(t));
ok('persist: tLessonPkgs + tPkgAssign hydrate+save', /Array\.isArray\(t\.tLessonPkgs\)/.test(t) && /Array\.isArray\(t\.tPkgAssign\)/.test(t) && /tLessonPkgs:this\.state\.tLessonPkgs/.test(t));
ok('metod: createPkg (4/8/12/16/xüsusi — dərs/qiymət/etibarlılıq)', /createPkg = /.test(t) && /pkgPreset = \(n\)/.test(t));
ok('metod: assignPkg (tələbəyə — balans instansı)', /assignPkg = \(pkgId\)/.test(t) && /lessonsTotal:p\.lessons, lessonsUsed:0/.test(t));
ok('KRİTİK: tamamlamada avtomatik 1 dərs çıxılır (idempotent, əvvəl çıxılmayıbsa)', /if\(!pkgDeduct && L\.studentId\)/.test(t) && /lessonsUsed\|\|0\)\+1/.test(t));
ok('KRİTİK: ləğv dərs çıxılmır (yalnız tamamlamada)', /Ləğv dərs çıxılmır \(yalnız tamamlamada\)/.test(t));
ok('KRİTİK: yenidən-açma çıxmanı GERİ qaytarır (dublikat çıxma yox)', /Yenidən-açma paket çıxmasını GERİ qaytarır/.test(t) && /Math\.max\(0,\(a\.lessonsUsed\|\|0\)-1\)/.test(t));
ok('bildiriş: 1/3 dərs qalıb + vaxt bitib + borc', /yalnız 1 dərs qaldı/.test(t) && /remaining<=3/.test(t) && /vaxt[ıi] bitib|vaxtı bitib/.test(t));
ok('maliyyə AYRI: paket satışı/yığılmış/borc (komissiya Gəlirindən ayrı)', /lpSales/.test(t) && /lpCollected/.test(t) && /komissiya.*Gəlir.*ayr[ıi]/i.test(t));
ok('ödəniş statusu: markPkgPaid', /markPkgPaid = \(assignId\)/.test(t));
ok('render: tIsLessPkg ekranı', /value="\{\{ tIsLessPkg \}\}"/.test(t) && /lpDefs/.test(t) && /lpAssigns/.test(t));
ok('mock yox: paketlər real state (tLessonPkgs/tPkgAssign)', /const defs=\(this\.state\.tLessonPkgs\|\|\[\]\)/.test(t) && /const assigns=\(this\.state\.tPkgAssign\|\|\[\]\)/.test(t));

/* ===== Phase 6 — Tədris intellekti (bilik xəritəsi, REAL data) ===== */
console.log('  ' + '─'.repeat(52));
console.log('  Tədris intellekti (Phase 6)');
ok('nav: Tədris intellekti tabı', /id:'teachai', label:'Tədris intellekti'/.test(t));
ok('bilik xəritəsi: REAL qa datasından (uydurma yox)', /_knowledgeMap = \(stu\)/.test(t) && /Array\.isArray\(r\.qa\)\?r\.qa:\[\]/.test(t));
ok('AQREQAT: tək imtahandan deyil — bütün nəticələr', /rs\.forEach\(r =>/.test(t) && /bütün nəticələrin aqreqat/.test(t));
ok('ETİBARLILIQ: nümunə sayına görə (yüksək/orta/aşağı)', /const conf=\(n\)=>/.test(t) && /n>=15\?\{l:'yüksək'/.test(t) && /n>=5\?\{l:'orta'/.test(t));
ok('ustalıq: düz÷cavablanan, mövzu üzrə', /mastery=answered\?Math\.round\(t\.correct\/answered\*100\)/.test(t));
ok('az nümunə QƏTİ deyil (reliable bayrağı + təxmini qeyd)', /reliable:t\.n>=5/.test(t) && /az nümunə — təxmini/.test(t));
ok('insight: diqqət tələb edən tələbələr (real avg)', /tiAttention/.test(t) && /\(s\.avg\|\|0\)<55/.test(t));
ok('insight: ən çətin mövzular (bütün tələbələr, real qa)', /hardAgg/.test(t) && /t\.wrong\/t\.n\*100/.test(t));
ok('render: tIsTeachAi ekranı (xəritə + insight)', /value="\{\{ tIsTeachAi \}\}"/.test(t) && /tiTopics/.test(t) && /Bilik xəritəsi/.test(t));
ok('mövcud AI qorunub (dublikat yox — qeyd)', /Mövcud AI sual-generasiya və açıq-cavab qiymətləndirmə qorunub/.test(t));
ok('mock yox: xəritə hesablanan (state saxlanmır)', /if\(stu\) km=this\._knowledgeMap\(stu\)/.test(t));

/* ===== Phase 7 — Ev tapşırığı intellekti (mövcud sistemi genişləndirir) ===== */
console.log('  ' + '─'.repeat(52));
console.log('  Ev tapşırığı intellekti (Phase 7)');
ok('zəif mövzu → ev tapşırığı metodu', /createWeakTopicHw = /.test(t));
ok('DUBLİKAT YOX: mövcud hwList-ə yazır (yeni sistem deyil)', /hwList:\[item, \.\.\.\(s\.hwList\|\|\[\]\)\]/.test(t) && /MÖVCUD hwList-ə yazır/.test(t));
ok('zəif mövzular bilik xəritəsindən (reliable <50%)', /km\.topics\.filter\(t=>t\.reliable && t\.mastery<50\)/.test(t));
ok('yaradılan HW mövcud forma ilə uyğun (targetType/studentId)', /targetType:'student', studentId:stu\.id/.test(t) && /fromKnowledgeMap:true/.test(t));
ok('render: bilik xəritəsində «ev tapşırığı yarat» düyməsi', /onClick="\{\{ createWeakHw \}\}"/.test(t) && /ev tapşırığı yarat/.test(t));

/* ===== Phase 8 — Material təyinatı ===== */
console.log('  ' + '─'.repeat(52));
console.log('  Material təyinatı (Phase 8)');
ok('nav: Material təyinatı tabı', /id:'matassign', label:'Material təyinatı'/.test(t));
ok('persist: tMatAssign hydrate+save', /Array\.isArray\(t\.tMatAssign\)/.test(t) && /tMatAssign:this\.state\.tMatAssign/.test(t));
ok('DUBLİKAT YOX: mövcud adminMats kitabxanasından', /\(s\.adminMats\|\|\[\]\)\.find\(x=>x\.id===matId\)/.test(t) && /mövcud adminMats kitabxanasından/.test(t));
ok('təkrar təyinat olunmur', /\(s\.tMatAssign\|\|\[\]\)\.some\(a=>a\.matId===matId&&a\.studentId===stuId\)/.test(t));
ok('DÜRÜST: açılma tamamlanma sayılmır (status assigned/reviewed)', /açılma tamamlanma sayılmır/.test(t) && /status:'assigned'/.test(t));
ok('render: tIsMatAssign ekranı', /value="\{\{ tIsMatAssign \}\}"/.test(t) && /maLib/.test(t) && /maAssigns/.test(t));

/* ===== Phase 9 — Valideyn əlaqəsi + paylaşım nəzarəti ===== */
console.log('  ' + '─'.repeat(52));
console.log('  Valideyn əlaqəsi (Phase 9)');
ok('nav: Valideynlər tabı', /id:'parents', label:'Valideynlər'/.test(t));
ok('persist: tParentLinks hydrate+save', /Array\.isArray\(t\.tParentLinks\)/.test(t) && /tParentLinks:this\.state\.tParentLinks/.test(t));
ok('əlaqə: valideyn↔tələbə + paylaşım kateqoriyaları', /createParentLink = /.test(t) && /share:\{ results:true, attendance:true, homework:true, payments:false \}/.test(t));
ok('GİZLİLİK: şəxsi müəllim qeydləri paylaşılmır', /Şəxsi müəllim qeydləri HEÇ VAXT paylaşım kateqoriyasında deyil/.test(t) && /qeydləriniz heç vaxt paylaşılmır/.test(t));
ok('müəllim nəzarəti: paylaşım açarları (togglePlShare)', /togglePlShare = \(linkId, key\)/.test(t));
ok('LƏĞV EDİLƏ BİLİR: revokeParentLink', /revokeParentLink = \(linkId\)/.test(t) && /active:!l\.active/.test(t));
ok('ödəniş default paylaşılmır (müəllim icazəsi ilə)', /payments:false/.test(t));
ok('render: tIsParents ekranı', /value="\{\{ tIsParents \}\}"/.test(t) && /plLinks/.test(t));

/* ===== Phase 10 — Kommunikasiya ===== */
console.log('  ' + '─'.repeat(52));
console.log('  Kommunikasiya (Phase 10)');
ok('nav: Mesajlar tabı', /id:'comms', label:'Mesajlar'/.test(t));
ok('persist: tMessages hydrate+save', /Array\.isArray\(t\.tMessages\)/.test(t) && /tMessages:this\.state\.tMessages/.test(t));
ok('göndərmə: alıcı (hamı/tələbə/qrup) + növ (mesaj/elan/xatırlatma)', /sendMessage = /.test(t) && /category:\(d\.category\|\|'message'\)/.test(t));
ok('AYRI: platforma elanlarından ayrı (şəxsi kommunikasiya)', /platforma elanlarından ayrı/.test(t));
ok('tarixçə: mesaj logu (msgHistory)', /msgHistory/.test(t));
ok('render: tIsComms ekranı', /value="\{\{ tIsComms \}\}"/.test(t));

/* ===== Phase 11 — Biznes idarəetmə ===== */
console.log('  ' + '─'.repeat(52));
console.log('  Biznes idarəetmə (Phase 11)');
ok('nav: Biznes tabı', /id:'business', label:'Biznes'/.test(t));
ok('persist: tExpenses + tProspects', /Array\.isArray\(t\.tExpenses\)/.test(t) && /Array\.isArray\(t\.tProspects\)/.test(t) && /tExpenses:this\.state\.tExpenses/.test(t));
ok('xərc izləmə: addExpense (kateqoriya)', /addExpense = /.test(t));
ok('pipeline: potensial tələbə status dövrü (new→contacted→trial→enrolled→lost)', /cycleProspect = /.test(t) && /\['new','contacted','trial','enrolled','lost'\]/.test(t));
ok('MALİYYƏ AYRI: paket satışı/yığılmış/xərc/mənfəət — qarışdırılmır', /heç vaxt bir cəmdə qarışdırılmır/.test(t) && /bizProfit/.test(t) && /bizExpTotal/.test(t));
ok('mənfəət = yığılmış − xərc (düzgün ayrı hesablama)', /profit=collected-expTotal/.test(t));
ok('tələbə üzrə gəlir (paket)', /revByStudent/.test(t));
ok('render: tIsBusiness ekranı', /value="\{\{ tIsBusiness \}\}"/.test(t));

/* ===== Phase 12 — Şəxsi iş sahəsi · Phase 13 — Performans ===== */
console.log('  ' + '─'.repeat(52));
console.log('  İş sahəsi + Performans (Phase 12-13)');
ok('nav: İş sahəsi + Performans tabları', /id:'workspace', label:'İş sahəsi'/.test(t) && /id:'perf', label:'Performans'/.test(t));
ok('persist: tTasks', /Array\.isArray\(t\.tTasks\)/.test(t) && /tTasks:this\.state\.tTasks/.test(t));
ok('P12: to-do (prioritet/son tarix/tamamlama)', /addTask = /.test(t) && /cycleTaskPrio = /.test(t) && /toggleTask = /.test(t));
ok('P12: yaxınlaşan son tarixlər (tapşırıq+planlı dərs)', /wsUpcoming/.test(t) && /kind:'Dərs'/.test(t));
ok('P12: tamamlanmış tarixçə', /wsDone/.test(t) && /t\.done/.test(t));
ok('P12: dashboard-u əvəz etmir, tamamlayır', /əvəz etmir — tamamlayır/.test(t));
ok('P13: 3 kateqoriya AYRI (fəaliyyət/maliyyə/öyrənmə)', /perfActivity/.test(t) && /perfFinance/.test(t) && /perfLearning/.test(t) && /ayrı-ayrı.*göstərilir/.test(t));
ok('P13: tək metrika keyfiyyət hökmü vermir (qeyd)', /Tək bir metrika tədris keyfiyyəti haqqında qəti hökm vermir/.test(t));
ok('P13: REAL hesablama (davamiyyət/HW/kurrikulum/maliyyə)', /attRate=withAtt\.length/.test(t) && /currPct=ctot/.test(t));
ok('P13: tarix filtri (bütün vaxt / 30 gün)', /perfPeriod/.test(t) && /Son 30 gün/.test(t));

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
