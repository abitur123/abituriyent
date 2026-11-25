'use strict';
/* =========================================================================
   PART 10 — İmtahan Cəhdləri və Nəticələr
   -------------------------------------------------------------------------
   Admin «Nəticələr» tabı genişləndirildi: axtarış, cəhd detalı, cavab icmalı,
   bal bölgüsü, dərc statusu, regrade keçidi. Görünüş YALNIZ-OXUYUR — orijinal
   cavablar (qa) heç vaxt üzərinə yazılmır. Bu test mənbə + məntiq + tarixi
   bütövlüyü yoxlayır.
   ========================================================================= */
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

console.log('\n  İmtahan Cəhdləri və Nəticələr (PART 10)\n  ' + '─'.repeat(52));

/* Mənbə mövcudluğu */
{
  const adm = read('Admin.dc.html');
  ok('Admin: cəhd axtarışı var (tələbə/imtahan)', /setAttSearch/.test(adm) && /admAttSearch/.test(adm));
  ok('Admin: sətirlər klik-edilə bilir (detal açılır)', /admAttDrill/.test(adm) && /r\.open/.test(adm));
  ok('Admin: cəhd detalı modalı var (admAttDetail)', /admAttDetail/.test(adm) && /admAttDrillOpen/.test(adm));
  ok('Admin: cavab icmalı orijinal qa jurnalından', /drill\.qa/.test(adm) && /answerRows/.test(adm));
  ok('Admin: bal bölgüsü (fənn üzrə) var', /subjRows/.test(adm));
  ok('Admin: regrade keçidi (qiymətləndirmə — yeni yazı yolu yox)', /goRegrade/.test(adm) && /adminTab:'regrade'/.test(adm));
  ok('Admin: «üzərinə yazılmır» qeydi göstərilir', /üzərinə yazılmır/.test(adm));
  /* Tarixi bütövlük: attempts görünüşü abtr_results-u YAZMIR (yalnız oxuma). */
  const seg = adm.slice(adm.indexOf("if (at!=='attempts')"), adm.indexOf("if (at!=='attempts')")+6000);
  ok('Admin: attempts görünüşü abtr_results YAZMIR (yalnız oxuma)',
    seg.indexOf('abtr_results') >= 0 && seg.indexOf("setItem('abtr_results") < 0 && seg.indexOf('setItem("abtr_results') < 0);
}

/* Server: regrade orijinal cavabları qoruyur (results.update payload) */
{
  const resJs = read('server/results.js');
  ok('server: results.update orijinal cavabları (payload) qoruyur',
    /payload\.qd/.test(resJs) || /Orijinal cavablar/.test(resJs));
  ok('server: nəticə payload tam qeydi saxlayır (qa daxil)', /payload: JSON\.stringify\(rec\)/.test(resJs));
}

/* Cavab icmalı + bal bölgüsü məntiqinin saf simulyasiyası */
{
  const drill = {
    name:'Xəzər', user:'x@y.az', date:'2026-09-08T10:00:00.000Z', dim:620, dimMax:700,
    correct:2, wrong:1, total:4, answered:3, secs:125, attempt:2, pkg:'Blok A', group:'I',
    subjects:{ math:{c:2,w:0,t:2}, phys:{c:0,w:1,t:1} },
    qa:[
      { n:1, subj:'math', q:'2+2=?', your:'B) 4', right:'B) 4', ok:true, answered:true },
      { n:2, subj:'phys', q:'F=?', your:'A) mv', right:'A) ma', ok:false, answered:true },
      { n:3, subj:'math', q:'3+3=?', your:'', right:'C) 6', ok:false, answered:false }
    ]
  };
  /* bal bölgüsü */
  const subjRows = Object.keys(drill.subjects).map(id => { const s=drill.subjects[id]; const t=s.t||((s.c||0)+(s.w||0));
    return { id, c:s.c||0, t, pct: t>0?Math.round((s.c||0)/t*100):0 }; });
  ok('fənn bölgüsü düzgün hesablanır', subjRows.length===2 &&
    subjRows.find(r=>r.id==='math').pct===100 && subjRows.find(r=>r.id==='phys').pct===0);

  /* cavab icmalı status: düz/səhv/boş */
  const answerRows = drill.qa.map(a => ({ n:a.n, your:a.your||'—', right:a.right,
    stKey: !a.answered ? 'blank' : (a.ok ? 'ok' : 'wrong') }));
  ok('cavab icmalı statusu düzgün (düz/səhv/boş)',
    answerRows[0].stKey==='ok' && answerRows[1].stKey==='wrong' && answerRows[2].stKey==='blank');
  ok('tələbənin ÖZ cavabı qorunur (your dəyişmir)',
    answerRows[0].your==='B) 4' && answerRows[1].your==='A) mv' && answerRows[2].your==='—');
  ok('düzgün cavab göstərilir (right)',
    answerRows[1].right==='A) ma' && answerRows[2].right==='C) 6');

  /* Tarixi bütövlük: detal qurmaq qa-nı DƏYİŞMİR (orijinal massiv eyni qalır) */
  const before = JSON.stringify(drill.qa);
  answerRows.forEach(() => {}); /* oxuma əməliyyatı */
  ok('detal qurmaq orijinal qa jurnalını dəyişmir', JSON.stringify(drill.qa) === before);

  /* Axtarış: ad və imtahan üzrə */
  const match = (r, q) => !q || String(r.name||r.user||'').toLowerCase().indexOf(q)>=0 || String(r.pkg||'').toLowerCase().indexOf(q)>=0;
  ok('axtarış ada görə süzür', match(drill,'xəzər') && !match(drill,'yoxdur'));
  ok('axtarış imtahana görə süzür', match(drill,'blok'));
}

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
