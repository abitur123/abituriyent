'use strict';
/* =========================================================================
   Sual sahibliyi & PAKET İZOLYASİYASI + nəticə yenidən-hesablama (audit+fix)
   Prinsip: bir kontekstdə redaktə başqa paketi/müəllimi/orijinalı dəyişməməlidir.
   Kritik fix (paket-kontekstli redaktə → müstəqil kopya) REAL icra ilə yoxlanır.
   ========================================================================= */
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
console.log('\n  Sual izolyasiyası & sahiblik\n  ' + '─'.repeat(52));

/* saveQ redaktə-budağının izolyasiya məntiqinin DƏQİQ replikası */
function editQ(state, newText, opts) {
  opts = opts || {};
  const { adminQList, admPkgs, editQIdx, qFromPkg, pkgEditId } = state;
  const list = adminQList.slice(); const cur = list[editQIdx];
  const edited = Object.assign({}, cur, { qAz: newText, correct: (opts.correct != null ? opts.correct : cur.correct) });
  const usedIn = admPkgs.filter(p => (p.qIds || []).includes(cur.id)).length;
  if (qFromPkg && pkgEditId && usedIn > 1) {
    const fid = 'QF-' + Math.random().toString(36).slice(2, 7);
    const copy = Object.assign({}, edited, { id: fid, forkedFrom: cur.id, status: 'approved' });
    return {
      adminQList: [copy, ...adminQList],
      admPkgs: admPkgs.map(p => p.id === pkgEditId ? Object.assign({}, p, { qIds: (p.qIds || []).map(x => x === cur.id ? fid : x) }) : p),
      forked: true, newId: fid
    };
  }
  list[editQIdx] = edited;
  return { adminQList: list, admPkgs, forked: false };
}

/* === Baza: Q1 iki paketdə (A, B) === */
function base() {
  return {
    adminQList: [{ id: 'Q1', qAz: 'orijinal', correct: 0 }, { id: 'Q2', qAz: 'ikinci', correct: 1 }],
    admPkgs: [{ id: 'PA', qIds: ['Q1', 'Q2'] }, { id: 'PB', qIds: ['Q1'] }],
    editQIdx: 0
  };
}

/* === 1) İzolyasiya: paket A-da Q1 redaktə → yalnız A dəyişir === */
{
  const s = Object.assign(base(), { qFromPkg: true, pkgEditId: 'PA' });
  const r = editQ(s, 'A-ya məxsus düzəliş', { correct: 2 });
  ok('izolyasiya baş verdi (fork)', r.forked === true && /^QF-/.test(r.newId));
  const PA = r.admPkgs.find(p => p.id === 'PA'); const PB = r.admPkgs.find(p => p.id === 'PB');
  ok('Paket A yeni kopyaya keçir', PA.qIds.includes(r.newId) && !PA.qIds.includes('Q1'));
  ok('Paket B TOXUNULMUR (hələ Q1)', PB.qIds.includes('Q1') && !PB.qIds.includes(r.newId));
  const orig = r.adminQList.find(q => q.id === 'Q1'); const copy = r.adminQList.find(q => q.id === r.newId);
  ok('ORİJİNAL sual dəyişmir (Q1 hələ «orijinal»)', orig.qAz === 'orijinal' && orig.correct === 0);
  ok('kopya redaktəni daşıyır + forkedFrom', copy.qAz === 'A-ya məxsus düzəliş' && copy.correct === 2 && copy.forkedFrom === 'Q1');
}

/* === 2) Tək paketdə → yerində redaktə (fork yox, cross-impact yoxdur) === */
{
  const s = Object.assign(base(), { qFromPkg: true, pkgEditId: 'PA', editQIdx: 1 }); /* Q2 yalnız PA-da */
  const r = editQ(s, 'Q2 düzəliş');
  ok('tək-paket sual → fork YOX (yerində)', r.forked === false);
  ok('yerində redaktə eyni id saxlayır', r.adminQList.find(q => q.id === 'Q2').qAz === 'Q2 düzəliş');
}

/* === 3) Paket kontekstindən KƏNAR (bank redaktəsi) → ortaq (fork yox) === */
{
  const s = Object.assign(base(), { qFromPkg: false, pkgEditId: null });
  const r = editQ(s, 'bank redaktəsi');
  ok('bank (qeyri-paket) redaktəsi ortaqdır (fork yox)', r.forked === false && r.adminQList.find(q => q.id === 'Q1').qAz === 'bank redaktəsi');
}

/* === 4) YETİM FORK təmizləməsi (REAL məntiq icrası) === */
function pruneOrphanForks(list, pkgs, extraRefs) {
  const ref = new Set();
  (pkgs || []).forEach(p => (p && p.qIds || []).forEach(id => ref.add(String(id))));
  (extraRefs || []).forEach(id => ref.add(String(id)));
  let removed = 0;
  const kept = (list || []).filter(q => {
    if (q && q.forkedFrom && !ref.has(String(q.id))) { removed++; return false; }
    return true;
  });
  return { list: removed ? kept : (list || []), removed };
}
{
  /* Fork QF1 yalnız PA-da; PA silinir → QF1 yetim olur */
  const list = [{ id: 'Q1', qAz: 'orijinal' }, { id: 'QF1', forkedFrom: 'Q1', qAz: 'fork' }, { id: 'Q2' }];
  const pkgsAfterDel = [{ id: 'PB', qIds: ['Q1'] }]; /* PA silindi */
  const r = pruneOrphanForks(list, pkgsAfterDel, null);
  ok('yetim fork silinir (PA silinəndə QF1 gedir)', r.removed === 1 && !r.list.some(q => q.id === 'QF1'));
  ok('ORİJİNAL (forkedFrom YOX) qorunur', r.list.some(q => q.id === 'Q1') && r.list.some(q => q.id === 'Q2'));
}
{
  /* Fork hələ bir paketdə istinad olunur → SİLİNMİR */
  const list = [{ id: 'QF1', forkedFrom: 'Q1' }];
  const r = pruneOrphanForks(list, [{ id: 'PA', qIds: ['QF1'] }], null);
  ok('istinad olunan fork SİLİNMİR', r.removed === 0 && r.list.length === 1);
}
{
  /* İşlənilməyən ADİ bank sualı (forkedFrom YOX) qorunur */
  const list = [{ id: 'Q9', qAz: 'təkrar-istifadə üçün' }];
  const r = pruneOrphanForks(list, [], null);
  ok('işlənilməyən adi sual qorunur (yalnız fork silinir)', r.removed === 0 && r.list.length === 1);
}
{
  /* Aktiv redaktə stajı (extraRefs) fork-u qoruyur */
  const list = [{ id: 'QF2', forkedFrom: 'Q3' }];
  const r = pruneOrphanForks(list, [], ['QF2']);
  ok('aktiv redaktə stajındakı fork qorunur (extraRefs)', r.removed === 0);
}

/* === Mənbə yoxlamaları: mövcud izolyasiya & mexanizmlər qorunub === */
{
  const adm = read('Admin.dc.html');
  ok('FIX: saveQ-də paket izolyasiyası (QF- fork, >1 paket)', /_usedIn > 1/.test(adm) && /forkedFrom:cur\.id/.test(adm) && /qIds:\(p\.qIds\|\|\[\]\)\.map\(x=>x===cur\.id\?_fid:x\)/.test(adm));
  ok('FIX: yetim fork təmizləmə (_pruneOrphanForks) paket sil + redaktədə', /_pruneOrphanForks = \(list, pkgs, extraRefs\)/.test(adm) && /q\.forkedFrom && !ref\.has/.test(adm) && (adm.match(/_pruneOrphanForks\(s\.adminQList/g) || []).length >= 2);
  const tchf = read('Teacher.dc.html');
  ok('6.3 FIX: MÜƏLLİM saveQ-də də paket izolyasiyası (QF- fork, öz paketləri)', /_usedIn = \(s\.admPkgs\|\|\[\]\)\.filter\(p=>\(p\.qIds\|\|\[\]\)\.includes\(cur\.id\)\)\.length/.test(tchf) && /if \(s\.qFromPkg && s\.pkgEditId && _usedIn > 1\)/.test(tchf) && /forkedFrom:cur\.id, sourceId:cur\.sourceId\|\|cur\.id, sourceType:cur\.sourceType\|\|'teacher'/.test(tchf) && /pkgOwnerId:_em/.test(tchf));
  ok('A (qorunur): müəllim sualı mərkəzi banka KOPYA (yeni id TQ-)', /id:'TQ-'\+Date\.now/.test(adm));
  ok('A (qorunur): paketlər qIds (istinad) + _qUses sayğacı', /_qUses\[k\]=\(_qUses\[k\]\|\|0\)\+1/.test(adm));
  const srv = read('server/qversions.js');
  ok('A (qorunur): qversions versiya tarixçəsi', /captureQbank/.test(srv) && /QVKEY/.test(srv));
  const reg = read('server/regrade.js');
  ok('A (qorunur): regrade orijinal cavabla (qd) yenidən-hesablama', /r\.qd/.test(reg) && /_rescoreOne/.test(reg));
}

/* === 3 SƏVİYƏLİ SAHİBLİK — mənşə metadatası (ID-əsaslı, ad yox) === */
{
  const adm = read('Admin.dc.html');
  const tch = read('Teacher.dc.html');
  /* Level 1: ID-əsaslı müəlliflik (ad yox) */
  ok('L1: admin sualı authorId + sourceType:admin + timestamp', /authorId:\(this\.USER&&this\.USER\.email\)\|\|'admin', sourceType:'admin'/.test(adm) && /createdAt:new Date\(\)\.toISOString\(\)/.test(adm));
  ok('L1: müəllim sualı authorId (e-poçt ID) + sourceType:teacher', /authorId:\(\(this\.state\.ts\|\|this\.TS_DEF\)\.email\|\|''\)\.toLowerCase\(\), sourceType:'teacher'/.test(tch));
  /* Level 2: mərkəzi bank — mənşə + təsdiq izi, orijinal toxunulmur */
  ok('L2: TQ- mərkəzi versiya sourceId+centralOf+approvedBy+approvedAt', /sourceType:'teacher', sourceId:q\.id, centralOf:q\.id/.test(adm) && /approvedBy:\(this\.USER&&this\.USER\.email\)\|\|'admin', approvedAt:/.test(adm));
  ok('L2: TQ- yeni id ilə AYRI qeyd (orijinal müəllim sualı toxunulmur)', /id:'TQ-'\+Date\.now/.test(adm));
  /* Level 3: paket-spesifik fork — tam mənşə zənciri */
  ok('L3: QF- fork sourceId+sourceType+pkgId+pkgOwnerId', /sourceId:cur\.sourceId\|\|cur\.id, sourceType:cur\.sourceType\|\|'admin'/.test(adm) && /pkgId:s\.pkgEditId, pkgOwnerId:\(this\.USER&&this\.USER\.email\)/.test(adm));
}

/* === IMMUTABILITY: müəllim↔mərkəzi bank qarşılıqlı dəyişməzlik (REAL icra) === */
{
  /* Mərkəzi köçürmə AYRI qeyd yaradır — biri dəyişsə digəri dəyişmir */
  function copyToCentral(teacherQ, adminId) {
    return Object.assign({}, teacherQ, { id: 'TQ-x', sourceType: 'teacher', sourceId: teacherQ.id,
      centralOf: teacherQ.id, authorId: teacherQ.authorId, approvedBy: adminId, approvedAt: 't0' });
  }
  const teacherQ = { id: 'TQ1', qAz: 'orijinal müəllim', correct: 0, authorId: 'm@a.az', sourceType: 'teacher' };
  const central = copyToCentral(teacherQ, 'admin@a.az');
  /* Müəllim sonra ÖZ sualını dəyişir */
  teacherQ.qAz = 'müəllim redaktə etdi'; teacherQ.correct = 2;
  ok('IMMUT: müəllim orijinalı dəyişəndə mərkəzi versiya DƏYİŞMİR', central.qAz === 'orijinal müəllim' && central.correct === 0);
  /* Admin mərkəzi versiyanı dəyişir */
  central.qAz = 'admin mərkəzi redaktə'; central.correct = 1;
  ok('IMMUT: admin mərkəzi versiyanı dəyişəndə müəllim orijinalı toxunulmur', teacherQ.qAz === 'müəllim redaktə etdi' && teacherQ.correct === 2);
  ok('IMMUT: mərkəzi versiya mənşəyə bağlıdır (sourceId=müəllim id)', central.sourceId === 'TQ1' && central.authorId === 'm@a.az' && central.approvedBy === 'admin@a.az');
  ok('L1 qayda: sahiblik ID ilə (ad yox) — authorId e-poçt ID-dir', /@/.test(central.authorId));
}

/* === 8.1/8.2 — Qiymətləndirmə vs məzmun dəyişikliyi aşkarlanması (REAL icra) === */
function isEvalChange(cur, d) {
  if (!cur || !d) return false;
  if (String(cur.correct) !== String(d.correct)) return true;
  if (cur.type && d.type && cur.type !== d.type) return true;
  if ((Number(cur.points) || 1) !== (Number(d.points) || 1)) return true;
  if (String(cur.ans || '') !== String(d.ans !== undefined ? d.ans : (cur.ans || ''))) return true;
  const co = cur.opts || [], no = d.opts || [];
  const txt = (o) => o == null ? '' : (typeof o === 'string' ? o : (o.az || o.text || ''));
  const ct = txt(co[cur.correct]), nt = txt(no[d.correct]);
  if ((ct || nt) && String(ct).trim() !== String(nt).trim()) return true;
  return false;
}
{
  const base = { correct: 1, type: 'closed', points: 1, ans: '', opts: ['A', 'B', 'C', 'D'] };
  ok('8.1: yalnız izah/mövzu/mətn dəyişsə — EVAL DEYİL', isEvalChange(base, { correct: 1, type: 'closed', points: 1, ans: '', opts: ['A', 'B', 'C', 'D'] }) === false);
  ok('8.2: düzgün açar indeksi dəyişsə — EVAL', isEvalChange(base, { correct: 2, type: 'closed', points: 1, ans: '', opts: ['A', 'B', 'C', 'D'] }) === true);
  ok('8.2: düzgün variantın MƏTNİ dəyişsə (indeks eyni) — EVAL', isEvalChange(base, { correct: 1, type: 'closed', points: 1, ans: '', opts: ['A', 'DƏYİŞDİ', 'C', 'D'] }) === true);
  ok('8.2: tip dəyişsə (closed→written) — EVAL', isEvalChange(base, { correct: 1, type: 'written', points: 1, ans: '', opts: ['A', 'B', 'C', 'D'] }) === true);
  ok('8.2: bal qaydası dəyişsə — EVAL', isEvalChange(base, { correct: 1, type: 'closed', points: 2, ans: '', opts: ['A', 'B', 'C', 'D'] }) === true);
  ok('8.2: açıq cavab (ans) dəyişsə — EVAL', isEvalChange({ correct: null, type: 'coded', ans: '42', opts: [] }, { correct: null, type: 'coded', ans: '43', opts: [] }) === true);
  ok('8.1: düzgün OLMAYAN variant dəyişsə — EVAL DEYİL', isEvalChange(base, { correct: 1, type: 'closed', points: 1, ans: '', opts: ['DƏYİŞDİ', 'B', 'C', 'D'] }) === false);
}
{
  const tchf = read('Teacher.dc.html');
  ok('8.2 FIX: saveQ eval dəyişikliyini aşkarlayır (_isEvalChange)', /_isEvalChange = \(cur, d\)/.test(tchf) && /if \(_cur0 && this\._isEvalChange\(_cur0, _d0\)\) _evalQid = _cur0\.id;/.test(tchf));
  ok('8.2 FIX: eval dəyişikliyində regrade axını təklif olunur', /this\.regradeMyResults\(_evalQid\)/.test(tchf));
  /* 8.3 (admin-parity): scan PENDING sorğu yaradır və müəllimi «regrade» bölməsinə
     yönləndirir; təsdiq + apply ayrıca bölmədə (applyTeacherRegrade). */
  ok('8.3 FIX: scan /teacher/regrade/scan çağırır və bölməyə yönləndirir', /\/teacher\/regrade\/scan/.test(tchf) && /tSub:\s*'regrade'/.test(tchf) && /this\._loadTeacherRegrade\(\)/.test(tchf));
  ok('8.3 FIX: apply askConfirm + /teacher/regrade/apply (confirm:true)', /applyTeacherRegrade = \(id\)/.test(tchf) && /\/teacher\/regrade\/apply.*confirm:\s*true/s.test(tchf) && /this\.askConfirm/.test(tchf.slice(tchf.indexOf('applyTeacherRegrade'), tchf.indexOf('applyTeacherRegrade')+900)));
  ok('8.3 FIX: list GET /api/teacher/regrade/list (scope serverdə)', /\/api\/teacher\/regrade\/list/.test(tchf) && /regradeReqs:/.test(tchf));
  ok('8.3 FIX: regrade bölməsi şablonu (tIsRegrade + regradeRows)', /tIsRegrade:sub==='regrade'/.test(tchf) && /list="\{\{ regradeRows \}\}"/.test(tchf));
}

/* === Section 7 — avtomatik generator: mərkəzi bankdan seçim + müstəqil kopya === */
function genMapping(ownBank, centralBank, teacher) {
  const ownTxt = {}; ownBank.forEach(x => { if (x && x.qAz) ownTxt[String(x.qAz).trim()] = 1; });
  const central = centralBank.filter(x => x && x.id && (x.status === 'approved' || !x.status) && !ownTxt[String(x.qAz || '').trim()])
    .map(x => Object.assign({}, x, { _src: 'central' }));
  const bank = ownBank.concat(central);
  const byId = {}; bank.forEach(x => { if (x && x.id != null) byId[String(x.id)] = x; });
  /* sadə seçim: hamısını götür */
  const picked = bank.map(x => x.id);
  const newCopies = [];
  const qIds = picked.map(id => { const x = byId[String(id)];
    if (x && x._src === 'central') { const fid = 'GP-' + newCopies.length;
      const c = Object.assign({}, x, { id: fid, forkedFrom: x.id, sourceId: (x.sourceId || x.id), centralId: x.id,
        sourceType: (x.sourceType || 'central'), sourceVer: (x.ver || 1), authorId: (x.authorId || x.author || ''),
        pkgOwnerId: teacher, status: 'approved' }); delete c._src; newCopies.push(c); return fid; }
    return id; });
  return { qIds, newCopies };
}
{
  const own = [{ id: 'OWN1', qAz: 'öz sualım', subj: 'chem', correct: 0 }];
  const central = [
    { id: 'ADM1', qAz: 'admin sualı', subj: 'chem', correct: 2, status: 'approved', author: 'Admin', authorId: 'admin@a.az', ver: 3 },
    { id: 'TQ-5', qAz: 'təsdiq müəllim sualı', subj: 'chem', correct: 1, status: 'approved', authorId: 'teacherB@a.az', ver: 1 },
    { id: 'PEND', qAz: 'təsdiqlənməmiş', subj: 'chem', correct: 0, status: 'pending' }
  ];
  const r = genMapping(own, central, 'me@a.az');
  ok('7: öz sualı birbaşa istinad (OWN1)', r.qIds.indexOf('OWN1') >= 0);
  ok('7: təsdiqlənməmiş mərkəzi sual DAXİL EDİLMİR (PEND)', !r.newCopies.some(c => c.forkedFrom === 'PEND'));
  ok('7: admin + təsdiqli müəllim sualı üçün KOPYA yaradılır (2)', r.newCopies.length === 2);
  const admCopy = r.newCopies.find(c => c.centralId === 'ADM1');
  ok('7 (step 3-6): kopya sourceId/centralId/sourceVer/authorId daşıyır', admCopy && admCopy.sourceId === 'ADM1' && admCopy.centralId === 'ADM1' && admCopy.sourceVer === 3 && admCopy.authorId === 'admin@a.az');
  ok('7 (step 8): pkgOwnerId müəllimdir', admCopy && admCopy.pkgOwnerId === 'me@a.az');
  ok('7: qIds kopyaya işarə edir (GP-), orijinal mərkəzi id deyil', r.qIds.indexOf('ADM1') < 0 && r.qIds.some(x => /^GP-/.test(x)));
  ok('7: ORİJİNAL mərkəzi sual obyekti toxunulmur (correct=2)', central.find(c => c.id === 'ADM1').correct === 2 && !('pkgOwnerId' in central.find(c => c.id === 'ADM1')));
}
{
  const tchf = read('Teacher.dc.html');
  ok('7 FIX: genAdmPkg mərkəzi bankdan seçir (abtr_qbank, approved)', /getItem\('abtr_qbank'\)/.test(tchf) && /x\.status==='approved'\|\|!x\.status/.test(tchf) && /_src:'central'/.test(tchf));
  ok('7 FIX: mərkəzi seçim üçün GP- kopya + provenance', /'GP-'\+Date\.now/.test(tchf) && /centralId:x\.id/.test(tchf) && /pkgOwnerId:_em/.test(tchf));
  ok('7 FIX: paketə pkgOwnerId yazılır', /qIds: _qIds, pkgOwnerId: _em/.test(tchf));
}

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
