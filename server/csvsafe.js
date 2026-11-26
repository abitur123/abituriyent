'use strict';
/* =========================================================================
   PART 25 — Təhlükəsiz CSV (formula injection qarşısı + parser)
   -------------------------------------------------------------------------
   CSV FORMULA INJECTION: Excel/Sheets `= + - @` (həm də TAB/CR) ilə başlayan
   xananı FORMULA kimi icra edir — `=HYPERLINK`, `=cmd|...`, `+1+1` və s.
   Qoruma: belə xananın əvvəlinə tək-dırnaq (') əlavə edirik ki, mətn kimi
   qalsın. Bütün ixraclar BU moduldan keçməlidir.
   ========================================================================= */

/* Formula injection-dan təhlükəsiz xana mətni. */
function safeCell(v) {
  let s = (v == null) ? '' : String(v);
  /* Təhlükəli başlanğıc simvolları (həm də öndəki boşluqdan sonra) */
  if (/^[\s]*[=+\-@\t\r]/.test(s)) s = "'" + s;
  return s;
}

/* CSV sahəsi kimi düzgün escape (dırnaq + injection qorunması). */
function csvField(v, delim) {
  const s = safeCell(v);
  const d = delim || ',';
  if (s.indexOf('"') >= 0 || s.indexOf(d) >= 0 || s.indexOf('\n') >= 0 || s.indexOf('\r') >= 0) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

/* Sətir massivlərindən tam CSV (BOM + CRLF). headers: [], rows: [[...]]. */
function toCSV(headers, rows, opts) {
  opts = opts || {};
  const d = opts.delimiter || ',';
  const bom = opts.bom === false ? '' : '﻿';
  const lines = [];
  if (Array.isArray(headers) && headers.length) lines.push(headers.map((h) => csvField(h, d)).join(d));
  (Array.isArray(rows) ? rows : []).forEach((r) => {
    lines.push((Array.isArray(r) ? r : []).map((c) => csvField(c, d)).join(d));
  });
  return bom + lines.join('\r\n');
}

/* Obyekt massivindən CSV (açar sırası fields ilə verilir). */
function objectsToCSV(fields, labels, objects, opts) {
  const head = (labels && labels.length) ? labels : fields;
  const rows = (Array.isArray(objects) ? objects : []).map((o) => fields.map((f) => (o ? o[f] : '')));
  return toCSV(head, rows, opts);
}

/* ---------------- CSV PARSER (idxal üçün) ----------------
   Dırnaqlı sahələr, qaçırılmış dırnaq (""), CRLF/LF, BOM silinməsi.
   Ayırıcı avtomatik: vergül, nöqtəli vergül, tab (başlıq sətrindən). */
function detectDelim(firstLine) {
  const cands = [',', ';', '\t'];
  let best = ',', bestN = -1;
  cands.forEach((d) => { const n = firstLine.split(d).length; if (n > bestN) { bestN = n; best = d; } });
  return best;
}

function parseCSV(text, opts) {
  opts = opts || {};
  if (text == null) return { headers: [], rows: [] };
  let s = String(text);
  if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1); /* BOM */
  const firstNL = s.search(/\r?\n/);
  const firstLine = firstNL < 0 ? s : s.slice(0, firstNL);
  const delim = opts.delimiter || detectDelim(firstLine);

  const records = [];
  let field = '', row = [], inQuotes = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQuotes) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else {
      if (c === '"') inQuotes = true;
      else if (c === delim) { row.push(field); field = ''; }
      else if (c === '\n') { row.push(field); records.push(row); field = ''; row = []; }
      else if (c === '\r') { /* CRLF — \n handle edir */ }
      else field += c;
    }
  }
  if (field.length > 0 || row.length > 0) { row.push(field); records.push(row); }

  /* Boş sonuncu sətirləri at */
  const clean = records.filter((r) => !(r.length === 1 && r[0].trim() === ''));
  if (!clean.length) return { headers: [], rows: [] };
  const headers = clean[0].map((h) => String(h || '').trim());
  const rows = clean.slice(1).map((r) => {
    const obj = {};
    headers.forEach((h, idx) => { obj[h] = (r[idx] != null ? String(r[idx]).trim() : ''); });
    return obj;
  });
  return { headers, rows, delimiter: delim };
}

module.exports = { safeCell, csvField, toCSV, objectsToCSV, parseCSV, detectDelim };
