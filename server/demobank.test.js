'use strict';
/* =========================================================================
   DEMO BANK real bankı ƏVƏZLƏMƏMƏLİDİR + paket redaktəsi hazır olmalıdır
   -------------------------------------------------------------------------
   Canlıda baş verdi: panel açılışda bankda «DIM bankı v3» müəllifli sual
   görmədikdə BÜTÜN bankı 300 demo sualla əvəzləyir və geri yazırdı.
   İdxal olunmuş 550 real sual (236 AI açarı ilə) bu yolla silindi.

   Paket redaktəsində «Yadda saxla» sualları yazırdı, amma statusu heç vaxt
   dəyişmirdi — bankdan doldurulan paket əbədi «Suallar doldurulur» qalırdı.
   ========================================================================= */
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

console.log('\nDemo bank qoruması və paket redaktəsi');
console.log('──────────────────────────────────────────────────');

['Admin.dc.html', 'Student.dc.html', 'Teacher.dc.html'].forEach((f) => {
  const s = read(f);
  ok(f + ': «DIM bankı v3» yoxdursa bank ƏVƏZLƏNMİR',
    !/\.some\(q => q\.author==='DIM bankı v3'\)\) this\.setState\(\{ adminQList: this\.buildQBankList\(\) \}\)/.test(s));
  ok(f + ': demo bank yalnız BOŞ bankda və lokal rejimdə qurulur',
    /if \(\(!this\.state\.adminQList \|\| this\.state\.adminQList\.length===0\) && !\(window\.AbtrBackend && window\.AbtrBackend\.mode==='remote'\)\) this\.setState\(\{ adminQList: this\.buildQBankList\(\) \}\)/.test(s));
});

/* Qərar məntiqi (panel ifadəsinin eynisi) */
{
  const seed = (list, mode) => (!list || list.length === 0) && !(mode === 'remote');
  ok('server rejimində real bank heç vaxt demo ilə əvəzlənmir', seed([{ author: 'İmport' }], 'remote') === false);
  ok('server rejimində BOŞ bank da demo ilə doldurulmur', seed([], 'remote') === false);
  ok('lokal rejimdə dolu bank toxunulmaz qalır', seed([{ author: 'İmport' }], 'local') === false);
  ok('lokal (demo) rejimdə boş bank demo alır', seed([], 'local') === true);
}

{
  const s = read('Admin.dc.html');
  ok('Admin: paket redaktəsi sual sayına görə status təyin edir (draft↔ready)',
    /return full \? \{ status:'ready' \} : \{ status:'draft', published:false, active:false \}/.test(s));
}
{
  const next = (p, n) => (p.status === 'draft' && (p.targetTotal || 0) > 0 && n >= (p.targetTotal || 0)) ? 'ready' : p.status;
  ok('90/90 doldurulan qaralama → ready', next({ status: 'draft', targetTotal: 90 }, 90) === 'ready');
  ok('yarımçıq paket qaralama qalır (45/90)', next({ status: 'draft', targetTotal: 90 }, 45) === 'draft');
  ok('ləğv edilmiş paketin statusu dəyişmir', next({ status: 'cancelled', targetTotal: 90 }, 90) === 'cancelled');
  ok('hədəfsiz köhnə paketə toxunulmur', next({ status: 'draft' }, 10) === 'draft');
}

/* ---------- paket redaktəsi: eyni MƏTNLİ sual iki dəfə düşməsin ----------
   Canlıda: bankda 43 qrup eyni mətnli sual var (ZIP paketləri bir-birini
   təkrarlayır, id-lər fərqli, bəzən variant sırası da). Əlavə olunmuş
   sualın «əkizi» siyahıda qalırdı və eyni sual paketə iki dəfə düşürdü. */
['Admin.dc.html', 'Teacher.dc.html'].forEach((f) => {
  const s = read(f);
  ok(f + ': mətn normallaşdırması düzgün reqeksdir (/\\s+/ — bash «\\s»-i yemir)',
    s.indexOf("_qText = (q) => String((q && q.qAz) || '').replace(/\\s+/g,' ').trim().toLowerCase();") >= 0);
  ok(f + ': əlavə edəndə eyni mətnli sual rədd olunur',
    /s\.pkgEditIds\.some\(id => this\._qText\(bank\.find\(x => x\.id===id\)\) === this\._qText\(q\)\)\) return \{\};/.test(s));
  ok(f + ': namizəd siyahısı əkizi də çıxarır',
    /!ids\.includes\(x\.id\) && !_taken\.has\(this\._qText\(x\)\)/.test(s));
});
{
  const qText = (q) => String((q && q.qAz) || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const bank = [{ id: 'A', qAz: 'Mürəkkəb  maddəni\nseçin' }, { id: 'B', qAz: 'mürəkkəb maddəni seçin ' }, { id: 'C', qAz: 'Başqa sual' }];
  const add = (ids, qid) => { if (ids.includes(qid)) return ids; const q = bank.find(x => x.id === qid);
    if (q && ids.some(id => qText(bank.find(x => x.id === id)) === qText(q))) return ids; return ids.concat([qid]); };
  ok('eyni id ikinci dəfə əlavə olunmur', add(['A'], 'A').length === 1);
  ok('əkiz (başqa id, eyni mətn — boşluq/hərf fərqi ilə) rədd olunur', add(['A'], 'B').length === 1);
  ok('fərqli sual normal əlavə olunur', add(['A'], 'C').length === 2);
}

/* ---------- AI analizi: səbəb göstərilir ----------
   Canlıda tələbə yalnız «Bir problem baş verdi» görürdü; səbəb
   (məs. ai_not_configured) gizli qalırdı. */
{
  const s = read('Student.dc.html');
  ok('AI xətasında serverin kodu saxlanılır', /aiErrCode:\(r && r\.err\) \|\| 'network'/.test(s));
  ['ai_not_configured', 'ai_not_in_plan', 'ai_quota_exceeded', 'rate_limited', 'no_results', 'network'].forEach((c) => {
    ok('«' + c + '» üçün ayrıca mətn var', new RegExp(c + ": az\\?'").test(s));
  });
  ok('tanınmayan kodda köhnə ümumi mətn qalır', /\(M\[code\] \|\| \(az\?'Bir problem baş verdi/.test(s));
  ok('xəta kodu mətnə əlavə olunur (admin səbəbi görsün)', /\+ \(code && code!=='network' \? ' \('\+code\+'\)' : ''\)/.test(s));
  ok('natamam AI cavabı üçün ayrıca mətn var', /bad_ai_response: az\?'/.test(s));
}

/* ---------- AI yollarında abunə yüklənir ----------
   Canlıda: aktiv Gold abunəli tələbə «ai_not_in_plan» alırdı, çünki
   /api/ai/* LIGHT_PATHS-dədir və abunələr yüklənmirdi. Lokal fayl
   rejimində hər şey yükləndiyi üçün bu, yalnız Supabase-də görünürdü. */
{
  const srv = read('server/server.js');
  ok('AI yolları hələ də yüngül yoldur (ağır açarlar yüklənmir)', /'\/api\/auth\/', '\/api\/ai\/'/.test(srv));
  ok('AI yollarında oxucunun öz abunəsi yüklənir',
    /if \(skipHeavy && url\.pathname\.indexOf\('\/api\/ai\/'\) === 0\) \{[\s\S]{0,160}subs\.inject\(\[me\.email\]\)/.test(srv));
  ok('admin üçün yüklənmir (canUseAI admini onsuz da buraxır)', /if \(me && me\.role !== 'admin'\) await subs\.inject\(\[me\.email\]\)/.test(srv));
}

/* ---------- yenilənmədən sonra bölmə qorunur ----------
   İstifadəçi: hər səhifədə F5 ana səhifəyə atırdı. */
[['Student.dc.html', 'abtr_nav_student', 'screen'], ['Teacher.dc.html', 'abtr_nav_teacher', 'screen'], ['Admin.dc.html', 'abtr_nav_admin', 'adminTab']].forEach(([f, key, field]) => {
  const s = read(f);
  ok(f + ': bölmə sessionStorage-a yazılır', s.indexOf("sessionStorage.setItem('" + key + "'") >= 0);
  ok(f + ': açılışda yalnız ağ siyahıdakı bölmə bərpa olunur',
    new RegExp("sessionStorage\\.getItem\\('" + key + "'\\); if \\(_nv && this\\.NAV_KEEP\\.indexOf\\(_nv\\) >= 0").test(s));
});
{
  const s = read('Student.dc.html');
  const m = /NAV_KEEP = \[([^\]]*)\]/.exec(s);
  const list = m ? m[1] : '';
  ok('tələbə: müəllim/admin bölməsi bərpa yolu ilə açılmır', list.indexOf("'teacher'") < 0 && list.indexOf("'admin'") < 0, list);
  ok('tələbə: imtahan ekranı bərpa siyahısında deyil (öz bərpası var)', list.indexOf("'exam'") < 0);
}

/* ---------- sual redaktəsi DİM tipini korlamamalıdır ----------
   Əvvəl saveQ media tipini (theory/image/video) birbaşa yazırdı: redaktə
   olunan closed/coded/written sual `theory` olurdu → imtahanda cavab
   sahəsi çıxmır, həmişə səhv. İstifadəçi 214 açarı redaktə edəcək. */
{
  const s = read('Admin.dc.html');
  ok('media seçimi ayrıca mediaType sahəsinə yazılır', /mediaType:d\.type/.test(s));
  /* İndi cavab tipi _answerTypeOf ilə təyin olunur: açıq seçim (answerType) varsa onu,
     yoxsa _dimType inference. Hər iki halda DİM tipi (closed/coded/written) qorunur,
     media tipi (theory/image/video) birbaşa `type`-a yazılmır. */
  ok('DİM tipi _answerTypeOf ilə qorunur (açıq cavab tipi, media deyil)',
    (s.match(/type:this\._answerTypeOf\(/g) || []).length >= 2);
  ok('saveQ-da artıq düz `type:d.type` yazılmır', !/noKey:\(d\.correct===null\|\|d\.correct===undefined\), type:d\.type,/.test(s));
}
{
  /* _dimType məntiqinin eynisi */
  const dt = (cur, opts, correct) => {
    if (cur && ['closed','coded','written'].indexOf(cur.type) >= 0) return cur.type;
    const has = (opts || []).filter(o => String(o||'').trim()).length;
    if (has >= 2) return 'closed';
    return (correct === null || correct === undefined || correct === '') ? 'written' : 'coded';
  };
  ok('redaktə: mövcud closed sual closed qalır', dt({ type: 'closed' }, ['a','b'], 0) === 'closed');
  ok('redaktə: mövcud coded sual coded qalır', dt({ type: 'coded' }, [], '5') === 'coded');
  ok('redaktə: mövcud written sual written qalır', dt({ type: 'written' }, [], '') === 'written');
  ok('yeni: 2+ variant → closed', dt(null, ['a','b','c'], 1) === 'closed');
  ok('yeni: variantsız, açar var → coded', dt(null, ['',''], '12') === 'coded');
  ok('yeni: variantsız, açar yox → written', dt(null, [], null) === 'written');
  ok('köhnə media (theory) sual redaktədə DİM tipinə çevrilir', dt({ type: 'theory' }, ['a','b'], 0) === 'closed');
}

/* ---------- paket dərc/status qüsurları ---------- */
{
  const s = read('Admin.dc.html');
  ok('dərc yalnız status===ready paketə düymə verir', /isReady: p\.status==='ready' && !p\.published/.test(s));
  ok('togglePublishPkg dərcdən əvvəl dolu+ready yoxlayır', /if \(p0\.status!=='ready' \|\| !full\)/.test(s));
  ok('restore yarımçıq paketi ready etmir', /status:\(\(x\.targetTotal\|\|0\)>0 && \(x\.qIds\|\|0?\[\]\)\.length>=\(x\.targetTotal\|\|0\)\)\?'ready':'draft'/.test(s.replace(/\s+/g,'')) || /status:\(\(x\.targetTotal\|\|0\)>0/.test(s));
  ok('sual silinəndə paketlərdən çıxarılır (_dropQFromPkgs)', /_dropQFromPkgs = \(pkgs, qid\)/.test(s) && /deleteQ = \(i\) =>[\s\S]{0,200}_dropQFromPkgs/.test(s));
  ok('savePkgEdit sual azalanda draft-a qaytarır', /return full \? \{ status:'ready' \} : \{ status:'draft', published:false, active:false \}/.test(s));
}
{
  const drop = (p, qid) => { if (!(p.qIds||[]).includes(qid)) return p;
    const ids=p.qIds.filter(x=>x!==qid); const full=(p.targetTotal||0)>0 && ids.length>=(p.targetTotal||0);
    return { ...p, qIds:ids, published:full?p.published:false }; };
  const r = drop({ qIds:['a','b','c'], targetTotal:3, published:true }, 'b');
  ok('published paketdən sual çıxınca dərcdən düşür', r.published === false && r.qIds.length === 2);
  const pub = (p) => { const full=(p.targetTotal||0)>0 && (p.qIds||[]).length>=(p.targetTotal||0); return p.status==='ready' && full; };
  ok('yarımçıq ready paket dərc oluna bilmir', pub({ status:'ready', qIds:['a'], targetTotal:3 }) === false);
  ok('ləğv edilmiş dolu paket dərc oluna bilmir', pub({ status:'cancelled', qIds:['a','b','c'], targetTotal:3 }) === false);
  ok('hazır və dolu paket dərc oluna bilir', pub({ status:'ready', qIds:['a','b','c'], targetTotal:3 }) === true);
}

/* ---------- Teacher.dc.html: eyni paket dərc/status qüsurları ---------- */
{
  const s = read('Teacher.dc.html');
  ok('Teacher: dərc yalnız status===ready paketə düymə verir', /isReady: p\.status==='ready' && !p\.published/.test(s));
  ok('Teacher: togglePublishPkg dərcdən əvvəl dolu+ready yoxlayır', /if \(p0\.status!=='ready' \|\| !full\)/.test(s));
  ok('Teacher: sual silinəndə paketlərdən çıxarılır (_dropQFromPkgs)', /_dropQFromPkgs = \(pkgs, qid\)/.test(s) && /deleteQ = \(i\) =>[\s\S]{0,260}_dropQFromPkgs/.test(s) && /rejectQ = \(i\) =>[\s\S]{0,260}_dropQFromPkgs/.test(s));
  ok('Teacher: savePkgEdit sual azalanda draft-a qaytarır', /return full \? \{ status:'ready' \} : \{ status:'draft', published:false, active:false \}/.test(s));
}

/* ---------- orta bal = YEKUN DİM balı (buraxılış+blok, 700) ----------
   Əvvəl analitika fərqli şkalalı (300 və 400) balları qarışıq ortalayırdı. */
{
  const st = read('Student.dc.html');
  ok('_finalOf köməkçisi var (best(300)+best(400))', /const _finalOf = \(rows\) =>/.test(st) && /best\(300\) \+ best\(400\)/.test(st));
  ok('orta bal yekun 700-lük (qarışıq şkala ortası deyil)', /const _lvAvgScore = _lvTotal;/.test(st));
  ok('peer müqayisə də yekun 700-lük (_peerFinalMap)', /_peerFinalMap\(subset\)\.filter\(f => f > me\)/.test(st));
  ok('«Sənin balın» kartı yekun _lvTotal', /key:'me', value:\(_lvTotal!==null\?_lvTotal:0\)/.test(st));
  ok('«Qrup ortalaması» peer yekunlarından', /key:'grp'[\s\S]{0,80}_peerFinalMap\(_rkRes\.filter/.test(st));
  const srv = read('server/readscope.js');
  ok('readscope peer-lərə stage/dimMax göndərir', /'stage', 'dimMax'/.test(srv));
}
{
  const finalOf = (rows) => { if (!rows || !rows.some(r => typeof r.dim === 'number')) return null;
    const best = (mx) => { const v = rows.filter(r => (+r.dimMax || 0) === mx && typeof r.dim === 'number').map(r => +r.dim); return v.length ? Math.max.apply(null, v) : 0; };
    return best(300) + best(400); };
  ok('yekun: buraxılış 250 + blok 350 = 600', finalOf([{ dim: 250, dimMax: 300 }, { dim: 350, dimMax: 400 }]) === 600);
  ok('yekun: ən yaxşı buraxılış götürülür (250,280→280)', finalOf([{ dim: 250, dimMax: 300 }, { dim: 280, dimMax: 300 }, { dim: 350, dimMax: 400 }]) === 630);
  ok('yekun: tək fənn (100) daxil edilmir', finalOf([{ dim: 80, dimMax: 100 }]) === 0);
  ok('yekun: nəticə yoxdursa null', finalOf([]) === null);
}

/* ---------- bir alış = buraxılış + blok (700-lük tam sınaq) ---------- */
{
  const st = read('Student.dc.html');
  ok('_pkgMate cütü tapır (eyni qrup+nömrə, digər part)',
    /_pkgMate = \(pkgs, p\) =>[\s\S]{0,160}x\.group===p\.group && \(x\.no\|\|''\)===\(p\.no\|\|''\) && x\.part!==p\.part/.test(st));
  ok('buyPkg cüt paketi də ownedPkgs-ə əlavə edir', /const mate=this\._pkgMate\(s\.admPkgs, p\);[\s\S]{0,80}if\(mate\) ids\.push\(mate\.id\)/.test(st));
  ok('ödəniş yalnız bir dəfə (əsas paket)', /if \(!s\.ownedPkgs\.includes\(id\)\) \{ try \{[\s\S]{0,120}window\.AbtrSub\.pay/.test(st));
}
{
  const mate = (pkgs, p) => (pkgs || []).find(x => x && p && x.id !== p.id && x.published === true && x.group === p.group && (x.no || '') === (p.no || '') && x.part !== p.part) || null;
  const pkgs = [
    { id: 'a', group: 'I', no: '#001', part: 'main', published: true },
    { id: 'b', group: 'I', no: '#001', part: 'blok', published: true },
    { id: 'c', group: 'I', no: '#002', part: 'blok', published: true }
  ];
  ok('blok paketin buraxılış cütü tapılır', mate(pkgs, pkgs[0]) && mate(pkgs, pkgs[0]).id === 'b');
  ok('cüt yoxdursa null (fərqli nömrə)', mate(pkgs, pkgs[2]) === null);
}

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
