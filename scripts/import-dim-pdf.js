'use strict';
/* =========================================================================
   DİM PDF → ixtisas keçid balları (specialty_cutoffs) importer — Mərhələ 1
   -------------------------------------------------------------------------
   İstifadə:  node scripts/import-dim-pdf.js <qrup I..IV> <pdf-yolu> [--json out.json]
   pdf-parse v2 (PDFParse) təmiz Azərbaycan mətni çıxarır. Sütun-ardıcıl oxunur.

   Sətir formatı (keçid balları cədvəli):
     [*]<6 rəqəm kod> <ad...>  \t  <Ə|Q>  <bal> (<d.s. bal>)
   Ad bir neçə sətirə qırıla bilər; bal/forma sonrakı sətirdə ola bilər.
   Mötərizə qaydaları:
     «315.4 (315.4)» → cutoff=315.4, sf=315.4, sf_status='ok'
     «80.2 (-)»      → sf=null, sf_status='dash'
     «85.5»          → mötərizə yox → yalnız ödənişli, sf_status='paidOnly'
     «- (88.2)»      → cutoff=null, sf=88.2, sf_status='ok'
   Keçilən sətirlər: korlanmış kiril başlıqlar, «DİM-2026 …», «Subbakalavrlar üzrə».
   ========================================================================= */
const fs = require('fs');
const path = require('path');

const CODE_RE = /^\s*(\*)?\s*(\d{6})\b(.*)$/;              /* [*]kod + qalıq */
/* forma + bal (+ mötərizə): Ə|Q  <bal|-> ( <bal|-> )  */
const SCORE_RE = /(Ə|Q)\s+([\d.]+|-)\s*(?:\(\s*([\d.]+|-)\s*\))?\s*$/;
const SKIP_RE = /^(DİM-2026|Subbakalavrlar üzrə|Azərbaycan bölməsi|Rus bölməsi)\b/i;
/* korlanmış kiril font başlıqları (ãðóï, áþëìÿñè və s.) — latın/azəri hərfi azdırsa at */
function isGarbled(s) { const az = (s.match(/[A-Za-zƏəÜüÖöÇçŞşĞğİıâ]/g) || []).length; const weird = (s.match(/[ãäåæçèéêëìíîïðñòóôõö÷øùúûüýþÿ]/g) || []).length; return weird > 3 && weird > az; }

function parseScore(token) {
  const m = token.match(/^([\d.]+|-)\s*(?:\(\s*([\d.]+|-)\s*\))?$/);
  if (!m) return null;
  const cut = m[1] === '-' ? null : parseFloat(m[1]);
  const sfRaw = m[2];
  let sf = null, status;
  if (sfRaw === undefined) status = 'paidOnly';                     /* mötərizə yoxdur */
  else if (/^-$/.test(sfRaw)) { sf = null; status = 'dash'; }       /* (-) */
  else { sf = parseFloat(sfRaw); status = 'ok'; }
  return { cutoff: cut, sf, status };
}

function parse(text, group) {
  const lines = text.split('\n').map((l) => l.replace(/ /g, ' ').replace(/\s+$/,'')).filter((l) => l.trim() !== '');
  const rows = [];
  let section = 'az';
  let university = null;
  let pending = null;   /* {aptitude, code, nameParts:[]} */
  const finalize = (sc, nameTail) => {
    if (!pending) return;
    if (nameTail) pending.nameParts.push(nameTail);
    const name = pending.nameParts.join(' ').replace(/\s+/g, ' ').trim();
    if (university && name) {
      rows.push({ id: group + '-' + pending.code, group, section, universityName: university,
        specialtyCode: pending.code, specialtyName: name, educationForm: sc.form,
        aptitude: !!pending.aptitude, cutoffScore: sc.cutoff, stateFundedCutoffScore: sc.sf, sfStatus: sc.status });
    }
    pending = null;
  };

  for (let raw of lines) {
    const line = raw.replace(/\t/g, ' ').trim();
    if (/Azərbaycan bölməsi/i.test(line)) { section = 'az'; continue; }
    if (/Rus bölməsi/i.test(line)) { section = 'ru'; continue; }
    if (SKIP_RE.test(line) || isGarbled(line)) { if (!pending) continue; /* skip but keep pending */ continue; }

    const sm = line.match(SCORE_RE);
    const cm = line.match(CODE_RE);

    if (cm) {
      /* yeni giriş başlayır; əvvəlki pending bal almadısa — universitet başlığı idi */
      if (pending && pending.nameParts.length && !pending._scored) { university = (pending.nameParts.join(' ').replace(/\s+/g,' ').trim()) || university; pending = null; }
      pending = { aptitude: !!cm[1], code: cm[2], nameParts: [] };
      let rest = cm[3] || '';
      const rsm = rest.match(SCORE_RE);
      if (rsm) {
        const before = rest.slice(0, rest.length - rsm[0].length).trim();
        const sc = parseScore((rsm[2]) + (rsm[3] !== undefined ? ' (' + rsm[3] + ')' : ''));
        if (sc) { sc.form = rsm[1]; finalize(sc, before); continue; }
      }
      if (rest.trim()) pending.nameParts.push(rest.trim());
      continue;
    }

    if (sm && pending) {
      const before = line.slice(0, line.length - sm[0].length).trim();
      const sc = parseScore((sm[2]) + (sm[3] !== undefined ? ' (' + sm[3] + ')' : ''));
      if (sc) { sc.form = sm[1]; finalize(sc, before); continue; }
    }

    /* kod yox, bal yox → davam edən ad (pending varsa) və ya universitet başlığı */
    if (pending) pending.nameParts.push(line);
    else university = line;   /* başlıq (2 sətirə qırıla bilər — sonuncunu götürür) */
  }
  return rows;
}

function report(rows, group) {
  const nullBoth = rows.filter((r) => r.cutoffScore == null && r.stateFundedCutoffScore == null);
  const sf = { ok: 0, dash: 0, paidOnly: 0 };
  rows.forEach((r) => { sf[r.sfStatus] = (sf[r.sfStatus] || 0) + 1; });
  const unis = new Set(rows.map((r) => r.universityName)).size;
  console.log('── Qrup ' + group + ' validasiya ──');
  console.log('  sətir:', rows.length, '| universitet:', unis, '| bölmə az/ru:', rows.filter(r=>r.section==='az').length + '/' + rows.filter(r=>r.section==='ru').length);
  console.log('  sf_status:', JSON.stringify(sf));
  console.log('  hər iki bal null:', nullBoth.length);
  console.log('  nümunə:', JSON.stringify(rows.slice(0, 3), null, 0).slice(0, 400));
}

if (require.main === module) {
  const group = process.argv[2];
  const pdfPath = process.argv[3];
  if (!group || !pdfPath) { console.error('İstifadə: node scripts/import-dim-pdf.js <I..IV> <pdf> [--json out.json]'); process.exit(1); }
  const { PDFParse } = require('pdf-parse');
  (async () => {
    const p = new PDFParse({ data: fs.readFileSync(pdfPath) });
    const r = await p.getText();
    const rows = parse(r.text, group);
    report(rows, group);
    const ji = process.argv.indexOf('--json');
    if (ji > 0 && process.argv[ji + 1]) { fs.writeFileSync(process.argv[ji + 1], JSON.stringify(rows, null, 0)); console.log('  yazıldı →', process.argv[ji + 1]); }
  })().catch((e) => { console.error('XƏTA:', e.message); process.exit(1); });
}

module.exports = { parse, parseScore, report };
