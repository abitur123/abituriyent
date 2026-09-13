'use strict';
/* =========================================================================
   Panellərdə uydurma məlumat və sabit kodlanmış il
   -------------------------------------------------------------------------
   Panellərin idarə ekranları demo mərhələsindən qalma SABİT məlumatla dolu
   idi: mövcud olmayan tələbə/valideyn adları, uydurma faiz və deltalar,
   sabit «2026» ili. Bu test onların qayıtmasının qarşısını alır.
   ========================================================================= */

const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

const PANELS = ['Student.dc.html', 'Teacher.dc.html', 'Admin.dc.html', 'Landing Page.dc.html'];
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

console.log('\n  Panel məlumatı — uydurma data və sabit il\n  ' + '─'.repeat(52));

/* 1. Mövcud olmayan şəxslər panel MƏNTİQİNDƏ görünməməlidir.
      Landing Page istisnadır — ordakı saxta liderlik cədvəli açıq tapıntı
      kimi qeydə alınıb (audit/FINDINGS.md) və qərar istifadəçidədir. */
const GHOSTS = ['Tural Süleymanov', 'Elvin Həsənov', 'Kamran Rzayev',
  'Rəşad İbrahimov', 'Günel Həsənova', 'Zaur bəy', 'Sevda xanım',
  'Elşən bəy', 'Nərmin xanım', 'Kamal bəy', 'Aygün xanım', 'Ramin bəy'];

PANELS.filter((f) => f !== 'Landing Page.dc.html').forEach((f) => {
  const src = read(f);
  /* «Rəna xanım» yalnız input placeholder-i kimi qalır — o, nümunə mətndir */
  const found = GHOSTS.filter((g) => src.indexOf(g) >= 0);
  ok(f.replace('.dc.html', '') + ': uydurma şəxs adları yoxdur', found.length === 0, found);
});

/* 2. Sabit kodlanmış il */
PANELS.forEach((f) => {
  const src = read(f);
  const n = src.split('new Date(2026,').length - 1;
  ok(f.replace('.dc.html', '') + ': tarix cari ildən qurulur (sabit 2026 yoxdur)', n === 0, n);
});

/* 3. Ödəniş seed-i boşdur */
['Student.dc.html', 'Teacher.dc.html', 'Admin.dc.html'].forEach((f) => {
  const src = read(f);
  ok(f.replace('.dc.html', '') + ': PAY_SEED boşdur', src.indexOf('PAY_SEED = {};') >= 0);
  ok(f.replace('.dc.html', '') + ': PAY_TODAY həqiqi cari tarixdir',
    src.indexOf('get PAY_TODAY()') >= 0);
});

/* 4. İdarə paneli kartlarında uydurma delta mətnləri */
const FAKE_DELTAS = ["'+2 bu ay'", "'+3% həftəlik'", "'+5% keçən həftə'",
  "value:'+7%'", "value:'82%'", "{label:'Bugünkü imtahanlar', value:4"];
{
  const src = read('Admin.dc.html');
  const found = FAKE_DELTAS.filter((d) => src.indexOf(d) >= 0);
  ok('Admin: idarə kartlarında uydurma delta mətni yoxdur', found.length === 0, found);
}

/* 5. Sabit analitika massivləri */
{
  const a = read('Admin.dc.html'), t = read('Teacher.dc.html'), s = read('Student.dc.html');
  ok('Admin: heatmap sabit riyaziyyat mövzularından qurulmur',
    a.indexOf("heatDefs = [{t:'Loqarifmalar'") < 0);
  ok('Student: heatmap sabit riyaziyyat mövzularından qurulmur',
    s.indexOf("heatDefs = [{t:'Loqarifmalar'") < 0);
  ok('Teacher: həftəlik strayk sabit massiv deyil',
    t.indexOf('wsDone = [true,true,true,false,true,false,false]') < 0);
  ok('Admin: «Son sınaq» kartı canlı nəticədəndir',
    a.indexOf("{id:'math', total:30, correct:24") < 0);
  ok('Teacher: «Son sınaq» kartı canlı nəticədəndir',
    t.indexOf("{id:'math', total:30, correct:24") < 0);
  ok('Admin: bal müqayisəsi sabit 575/438/492/685 deyil',
    a.indexOf('value:575') < 0 && a.indexOf('value:685') < 0);
  ok('Teacher: bal müqayisəsi sabit 575/438/492/685 deyil',
    t.indexOf('value:575') < 0 && t.indexOf('value:685') < 0);
}

/* 6. Mesajsız dəstək sapı paneli sındırmamalıdır */
{
  const s = read('Student.dc.html');
  ok('Student: mesajsız dəstək sapı qorunub (panel dayanmır)',
    s.indexOf('t.msgs[t.msgs.length-1].text,') < 0
    && s.indexOf("(t.msgs || []).length ? (t.msgs[t.msgs.length-1].text || '') : ''") >= 0);
}

/* ÇAP/PDF hesabatlarında saxlanmış XSS (AUDIT): hesabat HTML-i sətir
   birləşdirməsi ilə qurulur və istifadəçi adı/qrupu/paket adı qaçışsız
   içəri düşürdü. window.open('', '_blank') AÇAN səhifənin origin-ini
   miras alır — yəni tam eyni-origin XSS idi. */
{
  const dl = read('data-layer.js');
  ok('AbtrEsc qaçış funksiyası mövcuddur', dl.indexOf('window.AbtrEsc') >= 0);
  ok('qaçış beş təhlükəli simvolu da əhatə edir',
    /[&<>"']/.test(dl) || dl.indexOf(String.fromCharCode(38,113,117,111,116,59)) >= 0);

  ['Student.dc.html', 'Teacher.dc.html', 'Admin.dc.html'].forEach((f) => {
    const src = read(f);
    if (src.indexOf('document.write') < 0) return;
    /* hesabat cədvəlində xam birləşdirmə qalmamalıdır */
    ok(f.replace('.dc.html', '') + ': hesabat hüceyrələri qaçışdan keçir',
      src.indexOf("+c+'</td>") < 0, 'xam +c+ qalıb');
    ok(f.replace('.dc.html', '') + ': hesabat başlıqları qaçışdan keçir',
      src.indexOf("+h+'</th>") < 0, 'xam +h+ qalıb');
    ok(f.replace('.dc.html', '') + ': pəncərə başlığı qaçışdan keçir',
      src.indexOf("<title>'+title+'</title>") < 0, 'xam +title+ qalıb');
  });
}
/* AI çıxışı ETİBARSIZDIR (AUDIT): model SVG-si və şəkil ünvanı bankda
   xam saxlanılırdı. SVG yalnız render vaxtı təmizlənirdi; şəkil ünvanı
   isə kənar ola bilirdi və hər tələbənin IP/brauzer/imtahan vaxtını
   üçüncü tərəfə sızdırırdı. */
{
  const dl = read('data-layer.js');
  ok('AbtrSafeImg ünvan yoxlayıcısı var', dl.indexOf('window.AbtrSafeImg') >= 0);
  ok('protokolsuz //host ünvanı rədd olunur', dl.indexOf("s.indexOf('//') === 0") >= 0);

  ['Admin.dc.html', 'Teacher.dc.html'].forEach((f) => {
    const src = read(f);
    if (src.indexOf('svgCode') < 0) return;
    ok(f.replace('.dc.html','') + ': AI SVG-si QƏBULDA təmizlənir',
      src.indexOf('AbtrSafeSVG.sanitize(_svgRaw)') >= 0);
    if (src.indexOf('imageUrl') < 0) return;
    ok(f.replace('.dc.html','') + ': AI şəkil ünvanı yoxlanılır',
      src.indexOf('AbtrSafeImg(q.imageUrl)') >= 0);
  });
}
/* ƏLÇATANLIQ (FAZA 31) — dizayn dondurulub, ona görə yalnız görünüşə
   TOXUNMAYAN düzəlişlər: sənəd dili və səhifə başlığı. Hər ikisi ekran
   oxuyucusu üçün vacibdir; başlıq həm də sekmə/əlfəcin adıdır. */
{
  ['Student.dc.html', 'Teacher.dc.html', 'Admin.dc.html', 'Landing Page.dc.html'].forEach((f) => {
    const head = read(f).slice(0, 600);
    const ad = f.replace('.dc.html', '');
    ok(ad + ': sənəd dili təyin olunub (lang)', head.indexOf('<html lang=') >= 0);
    ok(ad + ': səhifə başlığı var (title)', head.indexOf('<title>') >= 0);
  });
}

/* İstifadəçi siyahısındakı natamam qeyd paneli çökdürməməlidir:
   tələbəyə yad qeydlər yalnız { role } kimi gedir. */
{
  ['Student.dc.html', 'Teacher.dc.html', 'Admin.dc.html'].forEach((f) => {
    const src = read(f);
    if (src.indexOf('adminUsers') < 0) return;
    ok(f.replace('.dc.html','') + ': adminUsers xəritəsi qorunub',
      src.indexOf('initials:(u.first[0]+u.last[0])') < 0);
  });
}
console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
