'use strict';
/* =========================================================================
   AI sual-generasiya əmrinin oxunması (_parseAqCmd) — say və tip.
   İstifadəçi «1 sual» deyəndə 3 gəlirdi, açıq/qapalı ayrılmırdı. Bu test
   Admin və Teacher panellərindəki PARSE funksiyasını real çıxarıb yoxlayır.
   ========================================================================= */
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\n  AI əmr oxunması (say + tip)\n  ' + '─'.repeat(52));

function extractParse(file) {
  const s = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const i = s.indexOf('_parseAqCmd = (txt) =>');
  if (i < 0) return null;
  const bodyStart = s.indexOf('{', i) + 1;
  const bodyEnd = s.indexOf('return { n, type };', i);
  if (bodyEnd < 0) return null;
  const body = s.slice(bodyStart, bodyEnd) + 'return { n, type };';
  return new Function('txt', body);
}

['Admin.dc.html', 'Teacher.dc.html'].forEach((f) => {
  const short = f.replace('.dc.html', '');
  const parse = extractParse(f);
  ok(short + ': _parseAqCmd mövcuddur', typeof parse === 'function');
  if (!parse) return;
  /* SAY — «1 sual» artıq 1 verir (əvvəl 3 idi) */
  ok(short + ': «1 fizika sualı» → 1 sual', parse('1 fizika sualı düzəlt').n === 1, parse('1 fizika sualı düzəlt').n);
  ok(short + ': «iki qapalı sual» → 2', parse('iki qapalı sual').n === 2, parse('iki qapalı sual').n);
  ok(short + ': «5 orta sual» → 5', parse('kvadrat tənliklərdən 5 orta sual').n === 5);
  ok(short + ': say deyilməyibsə → 1', parse('fizika sualı ver').n === 1);
  ok(short + ': 20-dən çox → 20-yə məhdud', parse('50 sual').n === 20);
  /* TİP — açıq/qapalı/kod ayrılır */
  ok(short + ': «açıq sual» → written', parse('3 açıq sual').type === 'written');
  ok(short + ': «yazılı sual» → written', parse('yazılı sual ver').type === 'written');
  ok(short + ': «kod sual» → coded', parse('kod sual ver').type === 'coded');
  ok(short + ': «qapalı sual» → closed', parse('qapalı sual').type === 'closed');
  ok(short + ': default tip → closed', parse('fizika sualı').type === 'closed');

  /* Söhbət açılanda TƏZƏ başlasın — openCreateQ aqChat sıfırlayır */
  const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const oc = src.slice(src.indexOf('openCreateQ = () =>'), src.indexOf('openCreateQ = () =>') + 400);
  ok(short + ': openCreateQ TƏZƏ chat başladır (aqChat:[])', /aqChat:\s*\[\]/.test(oc));
});

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
