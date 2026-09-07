'use strict';
/* =========================================================================
   subs.js — uzaq (Supabase) yolun testi
   -------------------------------------------------------------------------
   Əsas zəmanət: billing.js bütöv xəritə versə də, bazaya yalnız DƏYİŞƏN
   hesab yazılır və dilimdə olmayan başqa abunəçilər ZƏRƏR GÖRMÜR.
   ========================================================================= */

const store = require('./store');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

const table = new Map();
const globals = Object.create(null);
let upsertCalls = 0;

store.isRemote = () => true;
store.injectGlobal = (k, v) => { globals[k] = v; };
store.readJSON = (k, fb) => {
  if (globals[k] === undefined) return fb;
  try { return JSON.parse(globals[k]); } catch (e) { return fb; }
};
store.writeJSON = (k, v) => { globals[k] = JSON.stringify(v); };
store.sb = {
  subsUpsert: async (rows) => { upsertCalls++; rows.forEach((r) => table.set(r.email, r)); return rows.length; },
  subsLoad: async (emails) => {
    let rows = Array.from(table.values());
    if (Array.isArray(emails)) {
      const set = new Set(emails.map((e) => String(e).toLowerCase()));
      rows = rows.filter((r) => set.has(r.email));
    }
    return rows;
  }
};

const subs = require('./subs');
const sub = (plan, status) => ({ planCode: plan, status: status || 'active', periodEnd: '2026-10-01T00:00:00.000Z' });

(async () => {
  console.log('\n  subs.js — Supabase yolu\n  ' + '─'.repeat(52));

  /* baza: üç abunəçi */
  await subs.inject(null);
  subs.save({ 'a@x.az': sub('student_gold'), 'b@x.az': sub('student_silver'), 'c@x.az': sub('student_gold') });
  await subs.flush();
  ok('abunəliklər cədvələ yazılır', table.size === 3, table.size);

  /* dəyişməyən xəritə yazı doğurmur */
  await subs.inject(null);
  upsertCalls = 0;
  subs.save(JSON.parse(globals[subs.KEY]));
  await subs.flush();
  ok('dəyişməyən xəritə bazaya toxunmur', upsertCalls === 0, upsertCalls);

  /* yalnız dəyişən hesab yazılır */
  await subs.inject(null);
  const m = JSON.parse(globals[subs.KEY]);
  m['a@x.az'].status = 'cancelled';
  const wrote = subs.save(m);
  await subs.flush();
  ok('yalnız dəyişən hesab yazılır', wrote === 1, wrote);
  ok('dəyişiklik bazada görünür',
    JSON.parse(table.get('a@x.az').payload).status === 'cancelled');
  ok('status sütunu da yenilənir', table.get('a@x.az').status === 'cancelled', table.get('a@x.az').status);

  /* ƏN VACİBİ: dar dilimlə yazı başqalarını silmir */
  await subs.inject(['a@x.az']);
  const only = JSON.parse(globals[subs.KEY]);
  ok('dilim yalnız istənən hesabı gətirir',
    Object.keys(only).length === 1 && only['a@x.az'], Object.keys(only));
  only['a@x.az'].status = 'active';
  subs.save(only);
  await subs.flush();
  ok('dar dilimlə yazı digər abunəçiləri silmir',
    table.size === 3 && table.has('b@x.az') && table.has('c@x.az'), Array.from(table.keys()));
  ok('dar dilimdəki dəyişiklik saxlanılır',
    JSON.parse(table.get('a@x.az').payload).status === 'active');

  /* köçürmə */
  table.clear();
  globals[subs.KEY] = JSON.stringify({ 'd@x.az': sub('teacher_gold'), 'e@x.az': sub('student_gold') });
  const moved = await subs.migrate();
  ok('köhnə açardan cədvələ köçürüldü', moved === 2 && table.size === 2, { moved, size: table.size });
  ok('köçürmədən sonra açar boşalır', Object.keys(JSON.parse(globals[subs.KEY])).length === 0);
  ok('boş açar təkrar köçürmə etmir', (await subs.migrate()) === 0);

  console.log('  ' + '─'.repeat(52));
  console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
  process.exit(fail ? 1 : 0);
})();
