'use strict';
/* =========================================================================
   Spec 13 — Arxiv/Bərpa məcburi ssenariləri (Admin + Teacher).
   -------------------------------------------------------------------------
   İki qat:
   (A) REAL kodun davranış təminatları — Admin.dc.html / Teacher.dc.html
       içindəki arxiv/bərpa handler-lərinə static yoxlama (model sürüşməsi yox).
   (B) Sahiblik/izolyasiya — REAL server/keys.js (canWrite + teacherSlotWrite).
   Arxiv = saf soft-flag; nəticə/cavab/ödəniş/versiya TOXUNULMUR; bərpa in-place
   (eyni ID, dublikat yox) və heç vaxt published:true qaytarmır (imtahan açılmır).
   ========================================================================= */
const fs = require('fs');
const path = require('path');
const keys = require('./keys');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const A = read('Admin.dc.html');
const T = read('Teacher.dc.html');

/* Bir handler/VM bloku çıxaran kiçik köməkçi: açar cümlədən sonrakı N simvol */
const near = (s, anchor, span) => { const i = s.indexOf(anchor); return i < 0 ? '' : s.slice(i, i + (span || 600)); };

console.log('\nSpec 13 — Arxiv/Bərpa ssenariləri');
console.log('──────────────────────────────────────────────────');

/* ===== Ssenari 1 — Admin paketi arxivləyir ===== */
{
  // aktiv brauzer arxivi gizlədir, ayrıca arxiv bölməsi var
  ok('S1: Admin aktiv brauzeri arxivi gizlədir (activeP=!isArchived)',
    /const activeP = pkgs\.filter\(p => !p\.isArchived\)/.test(A));
  ok('S1: Admin arxiv bölməsi yalnız arxivlənmişləri göstərir (arch=isArchived)',
    /const arch = pkgs\.filter\(p => p\.isArchived\)/.test(A));
  const arc = near(A, "title:'Paketi arxivləşdirmək', danger:false", 900);
  ok('S1: Admin arxiv status=archived + published/active false qoyur',
    /status:'archived', published:false, active:false/.test(arc));
  ok('S1: Admin arxiv suallara/nəticələrə TOXUNMUR (qIds/abtr_results yoxdur)',
    arc.indexOf('qIds:') < 0 && arc.indexOf('abtr_results') < 0, arc.slice(0, 120));
  ok('S1: Admin arxiv yalnız admPkgs-i dəyişir (abtr_teacher yox)',
    arc.indexOf('abtr_teacher') < 0);
}

/* ===== Ssenari 2 — Teacher A öz paketini arxivləyir ===== */
{
  ok('S2: Teacher aktiv brauzeri arxivi gizlədir (active=!isArchived)',
    /const active = pkgs\.filter\(p => !p\.isArchived\)/.test(T));
  ok('S2: Teacher arxiv bölməsi yalnız arxivlənmişləri göstərir (arch=isArchived)',
    /const arch = pkgs\.filter\(p => p\.isArchived\)/.test(T));
  ok('S2: Teacher öz paketini bərpa edə bilir (restoreAdmPkg var)',
    /restoreAdmPkg = \(id\) =>/.test(T));
  // Teacher B görə bilmir → yazı yalnız öz xanaya (real keys)
  const curMap = { 'a@x.az': { admPkgs: [{ id: 'A-P1', status: 'ready' }] }, 'b@x.az': { admPkgs: [{ id: 'B-P1', status: 'ready' }] } };
  const incoming = { 'a@x.az': { admPkgs: [{ id: 'A-P1', status: 'archived' }] } };
  const d = keys.teacherSlotWrite(curMap, 'a@x.az', incoming);
  ok('S2: Teacher A arxivi yalnız öz xanasına yazılır', d.ok && d.map['a@x.az'].admPkgs[0].status === 'archived');
  ok('S2: Teacher B-nin paketi dəyişmir (admin/B toxunulmur)',
    d.map['b@x.az'].admPkgs[0].id === 'B-P1' && d.map['b@x.az'].admPkgs[0].status === 'ready');
}

/* Faithful arxiv/bərpa modeli — REAL kodla eyni forma (static yoxlamalar
   aşağıda modelin koda uyğunluğunu təsbit edir). */
function archive(pkg, by) {
  return Object.assign({}, pkg, {
    prevStatus: (pkg.published ? 'published' : (pkg.status || 'ready')),
    status: 'archived', published: false, active: false,
    archivedAt: new Date().toISOString(), archivedBy: by
  });
}
function restore(pkg, by) {
  const full = (pkg.targetTotal || 0) > 0 && (pkg.qIds || []).length >= (pkg.targetTotal || 0);
  const y = Object.assign({}, pkg, {
    status: full ? 'ready' : 'draft', published: false, active: false,
    restoredAt: new Date().toISOString(), restoredBy: by
  });
  delete y.prevStatus;
  return y;
}

/* ===== Ssenari 3 — Teacher paketi bərpa edir ===== */
{
  const orig = { id: 'T-P7', pkgOwnerId: 'a@x.az', name: 'Kimya 1', targetTotal: 20, qIds: new Array(20).fill(0).map((_, i) => 'q' + i), status: 'archived', prevStatus: 'ready' };
  const r = restore(orig, 'a@x.az');
  ok('S3: bərpa eyni ID saxlayır', r.id === 'T-P7');
  ok('S3: bərpa yeni paket yaratmır (eyni obyekt, dublikat yox)', r.id === orig.id && r.pkgOwnerId === orig.pkgOwnerId);
  ok('S3: suallar qorunur (qIds dəyişmir)', (r.qIds || []).length === 20);
  ok('S3: status archived deyil (aktivə qayıdır)', r.status === 'ready');
  ok('S3: prevStatus təmizlənir', r.prevStatus === undefined);
  ok('S3: bərpa published:true QAYTARMIR', r.published === false);
  // REAL kod: in-place map + delete prevStatus + heç vaxt published:true
  const tr = near(T, '_restoreAdmPkgNow = (id) =>', 700);
  ok('S3: REAL Teacher restore in-place map (dublikat yox)', /admPkgs\|\|\[\]\)\.map\(x=>\{ if\(x\.id!==id\) return x;/.test(tr));
  ok('S3: REAL Teacher restore prevStatus silir', /delete y\.prevStatus/.test(tr));
  ok('S3: REAL Teacher restore published:false (imtahan açılmır)', /published:false, active:false, restoredAt/.test(tr));
}

/* ===== Ssenari 4 — Admin paketi bərpa edir ===== */
{
  const orig = { id: 'A-P3', pkgOwnerId: 'admin', name: 'Blok I', targetTotal: 40, qIds: new Array(40).fill(0).map((_, i) => 'q' + i), status: 'archived', prevStatus: 'published' };
  const r = restore(orig, 'admin@eva.az');
  ok('S4: Admin bərpa eyni ID + data saxlayır', r.id === 'A-P3' && (r.qIds || []).length === 40);
  ok('S4: Admin bərpa aktivə qaytarır (ready)', r.status === 'ready');
  ok('S4: Admin bərpa əvvəl DƏRC olsa belə published:true qaytarmır', r.published === false);
  const ar = near(A, 'restore: () => this.askConfirm({ title:\'Paketi bərpa etmək\'', 2000);
  ok('S4: REAL Admin restore in-place (x.id!==p.id ? x : ...)', /x => x\.id!==p\.id \? x :/.test(ar));
  ok('S4: REAL Admin restore prevStatus silir', /delete y\.prevStatus/.test(ar));
  ok('S4: REAL Admin restore published:false + restoredAt/By', /published:false, active:false, restoredAt:new Date\(\)\.toISOString\(\), restoredBy:_by/.test(ar));
  ok('S4: REAL Admin restore nəticələrə toxunmur (abtr_results yoxdur)', ar.indexOf('abtr_results') < 0);
}

/* ===== Ssenari 5 — Arxiv ayrılığı (sahiblik izolyasiyası, REAL keys) ===== */
{
  const curMap = {
    'a@x.az': { admPkgs: [{ id: 'A-P1', status: 'ready' }] },
    'b@x.az': { admPkgs: [{ id: 'B-P1', status: 'ready' }] }
  };
  // Teacher A öz paketini arxivləyir
  const d = keys.teacherSlotWrite(curMap, 'a@x.az', { 'a@x.az': { admPkgs: [{ id: 'A-P1', status: 'archived' }] } });
  ok('S5: A-nın arxivi yalnız A xanasında', d.map['a@x.az'].admPkgs[0].status === 'archived');
  ok('S5: A-nın arxivi B xanasında GÖRÜNMÜR', d.map['b@x.az'].admPkgs[0].status === 'ready' && d.map['b@x.az'].admPkgs.length === 1);
  // Admin paketi abtr_admin-dədir; müəllim ora YAZA BİLMİR → admin arxivi müəllimə keçmir
  ok('S5: Admin paketləri (abtr_admin) müəllimə açıq deyil', keys.canWrite('abtr_admin', 'teacher') === false);
  ok('S5: Teacher arxiv siyahısı yalnız öz paketlərindən qurulur (pkgs=admPkgs map)',
    /const pkgs = \(this\.state\.admPkgs\|\|\[\]\)\.map\(p => \{[\s\S]{0,160}return \(\{ \.\.\.p,/.test(T));
}

/* ===== Ssenari 6 — Tarixi imtahan datası (arxivləmə saf əməliyyat) ===== */
{
  // completed+incomplete cəhdlər abtr_results-dadır; arxiv handler ora yazmır
  const arcA = near(A, "title:'Paketi arxivləşdirmək', danger:false", 900);
  const arcT = near(T, 'archiveAdmPkg = (id) =>', 900);
  ok('S6: Admin arxiv nəticə/cavab/balı dəyişmir (abtr_results yazısı yoxdur)',
    arcA.indexOf("setItem('abtr_results") < 0 && arcA.indexOf('abtr_results') < 0);
  ok('S6: Teacher arxiv nəticə/cavab/balı dəyişmir (abtr_results yazısı yoxdur)',
    arcT.indexOf("setItem('abtr_results") < 0);
  ok('S6: arxiv yenidən hesablama/açar düzəlişi tetikləmir (recalc/regrade yoxdur)',
    arcA.indexOf('regrade') < 0 && arcA.indexOf('recalc') < 0 && arcT.indexOf('regrade') < 0);
  // model: arxiv paketin qIds/points/nəticə sahəsinə toxunmur
  const orig = { id: 'P', status: 'ready', qIds: ['a', 'b'], points: 100 };
  const a = archive(orig, 'admin');
  ok('S6: model — arxiv qIds/points saxlayır', (a.qIds || []).length === 2 && a.points === 100);
}

/* ===== Ssenari 7 — Aktiv imtahan (arxiv cəhdi pozmur) ===== */
{
  const arcA = near(A, "title:'Paketi arxivləşdirmək', danger:false", 900);
  const arcT = near(T, 'archiveAdmPkg = (id) =>', 900);
  // arxiv imtahan sessiyasını/cəhdləri silmir — yalnız admPkgs status
  ok('S7: Admin arxiv imtahan sessiyasını silmir (examSess/attempt yazısı yoxdur)',
    arcA.indexOf('examSess') < 0 && arcA.indexOf('attempt') < 0 && arcA.indexOf('.splice') < 0);
  ok('S7: Teacher arxiv imtahan sessiyasını silmir', arcT.indexOf('examSess') < 0 && arcT.indexOf('attempt') < 0);
  ok('S7: arxiv yeni cəhd yaratmır (yalnız status/flag dəyişir)',
    /status:'archived', published:false, active:false/.test(arcA));
}

/* ===== Ssenari 8 — Təkrar arxiv/bərpa (tək qeyd, dublikat yox) ===== */
{
  let pkg = { id: 'X-1', pkgOwnerId: 'a@x.az', name: 'N', targetTotal: 2, qIds: ['a', 'b'], status: 'ready', published: true };
  const id0 = pkg.id;
  pkg = archive(pkg, 'a@x.az');
  ok('S8: 1-ci arxiv → archived + prevStatus=published', pkg.status === 'archived' && pkg.prevStatus === 'published');
  pkg = restore(pkg, 'a@x.az');
  ok('S8: 1-ci bərpa → ready, prevStatus silinib, published:false', pkg.status === 'ready' && pkg.prevStatus === undefined && pkg.published === false);
  pkg = archive(pkg, 'a@x.az');
  ok('S8: 2-ci arxiv → archived, prevStatus=ready (dərc deyil)', pkg.status === 'archived' && pkg.prevStatus === 'ready');
  pkg = restore(pkg, 'a@x.az');
  ok('S8: 2-ci bərpa → ready', pkg.status === 'ready');
  ok('S8: ID bütün keçidlərdə sabit (tək qeyd)', pkg.id === id0);
  ok('S8: statuslar yalnız qanuni dəyərlər (archived/ready/draft)',
    ['archived', 'ready', 'draft'].indexOf(pkg.status) >= 0);
}

/* ===== Ssenari 9 — İcazəsiz giriş (backend + DB səviyyəsində rədd) ===== */
{
  // Teacher A, Teacher B-nin paketini dəyişməyə cəhd (bütöv xəritə göndərir)
  const curMap = { 'a@x.az': { admPkgs: [{ id: 'A-P1' }] }, 'b@x.az': { admPkgs: [{ id: 'B-P1', status: 'ready' }] } };
  const attack = { 'a@x.az': { admPkgs: [] }, 'b@x.az': { admPkgs: [{ id: 'B-P1', status: 'archived' }] } };
  const d = keys.teacherSlotWrite(curMap, 'a@x.az', attack);
  ok('S9: Teacher A, B-nin paketini ARXİVLƏYƏ BİLMİR (B-P1 ready qalır)',
    d.map['b@x.az'].admPkgs[0].status === 'ready');
  ok('S9: Teacher admin arxivinə (abtr_admin) YAZA BİLMİR', keys.canWrite('abtr_admin', 'teacher') === false);
  ok('S9: Tələbə admin arxivinə yaza bilmir', keys.canWrite('abtr_admin', 'student') === false);
  ok('S9: Qonaq admin arxivinə yaza bilmir', keys.canWrite('abtr_admin', 'guest') === false);
  // abtr_teacher yazısı auth tələb edir (sessiya yoxdursa rədd)
  ok('S9: auth olmadan müəllim xanası yazıla bilmir', keys.teacherSlotWrite(curMap, '', attack).ok === false);
}

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
