'use strict';
/* =========================================================================
   PART 21 — Hesabatlar & analitika
   -------------------------------------------------------------------------
   Ən kritik: hesabat kataloqu (_reportData) UYDURMA rəqəm vermir, real
   abtr_results-dan qurulur; tarix (ay) + qrup filtrləri işləyir; export
   ekranla eyni funksiyadan oxuyur (uyğunluq).
   ========================================================================= */
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

console.log('\n  Hesabatlar & analitika (PART 21)\n  ' + '─'.repeat(52));

/* === Mənbə: UYDURMA getdi, real gəldi === */
{
  const adm = read('Admin.dc.html');
  const fnStart = adm.indexOf('_reportData = (key) =>');
  const fnBody = adm.slice(fnStart, fnStart + 4200);
  ok('_reportData real abtr_results-dan oxuyur (_reportAgg)', /_reportAgg\(\)/.test(fnBody) && /_reportAgg = \(\)/.test(adm));
  ok('_reportAgg abtr_results-u süzür', /abtr_results/.test(adm) && /role===['"]student['"]/.test(adm.slice(adm.indexOf('_reportAgg = ()'), adm.indexOf('_reportAgg = ()')+1600)));
  /* charCodeAt fabrikasiyası HƏR hesabat funksiyasından getməlidir */
  ok('_reportData-da charCodeAt uydurması YOXDUR', fnBody.indexOf('charCodeAt') < 0, fnBody.indexOf('charCodeAt'));
  ok('«Son bal»=avg*5 uydurması YOXDUR', fnBody.indexOf('avg*5') < 0 && fnBody.indexOf('s.avg*5') < 0);
  ok('5 hesabat açarı da fərqli real şaxədən qurulur',
    /key==='group'/.test(fnBody) && /key==='monthly'/.test(fnBody) && /key==='parent'/.test(fnBody) && /key==='teacher'/.test(fnBody));
  ok('müəllim hesabatı real xəritədən (abtr_stuTeacher)', /abtr_stuTeacher/.test(fnBody));
}

/* === Filtr: state + setter + UI === */
{
  const adm = read('Admin.dc.html');
  ok('filtr setterləri var (from/to/group/clear)',
    /setRptFrom = /.test(adm) && /setRptTo = /.test(adm) && /setRptGroup = /.test(adm) && /clearRptFilters = /.test(adm));
  ok('filtr UI-si render olunur (ay inputları + qrup pilləri)',
    /setRptFrom/.test(adm) && /rptGroupOpts/.test(adm) && /type="month"/.test(adm));
  ok('filtr dəyərləri scope-a ötürülür', /rptGroupOpts, rptFromVal, rptToVal, rptMatchCount/.test(adm));
}

/* === Export ekranla eyni mənbədən === */
{
  const adm = read('Admin.dc.html');
  const gen = adm.slice(adm.indexOf('genReport = (key, fmt)'), adm.indexOf('genReport = (key, fmt)') + 1800);
  ok('genReport _reportData(key)-dən oxuyur (export=ekran)', /_reportData\(key\)/.test(gen));
  ok('export XSS-ə qarşı qaçışlıdır (AbtrEsc)', /AbtrEsc/.test(gen));
  ok('Excel CSV BOM + CRLF ilə', /\\ufeff/.test(gen) && /\\r\\n/.test(gen));
}

/* === Saf məntiq simulyasiyası: tarix(ay)+qrup filtri, aqreqasiya === */
{
  const results = [
    { role:'student', user:'a@x.az', correct:8, wrong:2, score:80, date:'2026-01-15' },
    { role:'student', user:'a@x.az', correct:6, wrong:4, score:60, date:'2026-02-10' },
    { role:'student', user:'b@x.az', correct:3, wrong:7, score:30, date:'2026-02-20' },
    { role:'teacher', user:'t@x.az', correct:9, wrong:1, score:90, date:'2026-02-01' } /* student deyil → sayılmır */
  ];
  const students = [ { email:'a@x.az', group:'I' }, { email:'b@x.az', group:'II' } ];
  const ym = (d) => { const t = new Date(d); return isNaN(t) ? '' : (t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0')); };
  function agg(from, to, group) {
    const inRange = (d) => { const m=ym(d); if(!m) return !(from||to); if(from&&m<from) return false; if(to&&m>to) return false; return true; };
    const by = {};
    results.filter(r => r.role==='student' && inRange(r.date)).forEach(r => {
      const b = by[r.user] || (by[r.user]={ c:0, w:0, sc:[], n:0 });
      b.c+=r.correct; b.w+=r.wrong; b.n++; if(r.score!=null) b.sc.push(r.score); });
    return students.map(s => { const b=by[s.email]||{c:0,w:0,sc:[],n:0};
      const avg = b.sc.length ? Math.round(b.sc.reduce((a,x)=>a+x,0)/b.sc.length) : 0;
      return { email:s.email, group:s.group, avg, exams:b.n }; })
      .filter(s => group==='all' || s.group===group);
  }
  const all = agg('', '', 'all');
  ok('filtrsiz: hər iki tələbə, teacher sayılmır', all.length===2 && all.find(s=>s.email==='a@x.az').exams===2);
  ok('a@x.az ortası (80+60)/2=70', all.find(s=>s.email==='a@x.az').avg===70);
  const feb = agg('2026-02', '2026-02', 'all');
  ok('tarix filtri (yalnız Fevral) a üçün 1 imtahan', feb.find(s=>s.email==='a@x.az').exams===1 && feb.find(s=>s.email==='a@x.az').avg===60);
  const g1 = agg('', '', 'I');
  ok('qrup filtri (I) yalnız a-nı verir', g1.length===1 && g1[0].email==='a@x.az');
  const jan = agg('2026-01', '2026-01', 'all');
  ok('Yanvar filtri b-ni 0 imtahanla saxlayır (b yalnız Fevralda)', jan.find(s=>s.email==='b@x.az').exams===0);
}

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
