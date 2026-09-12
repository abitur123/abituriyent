'use strict';
/* =========================================================================
   ledger.js — uzaq (Supabase) yolun testi
   -------------------------------------------------------------------------
   Ən vacib zəmanət: billing.js massivi bütövlükdə versə də, bazaya YALNIZ
   dəyişən sətirlər yazılır və siyahıdan düşən köhnə yazılar SİLİNMİR.
   ========================================================================= */

const store = require('./store');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

/* ---------------- saxta Supabase ---------------- */
const table = new Map();
const globals = Object.create(null);
let upsertCalls = 0;

store.isRemote = () => true;
store.injectGlobal = (k, v) => { globals[k] = v; };
store.readJSON = (k, fb) => {
  if (globals[k] === undefined) return fb;
  try { return JSON.parse(globals[k]); } catch (e) { return globals[k]; }
};
store.writeJSON = (k, v) => { globals[k] = JSON.stringify(v); };
store.sb = {
  ledgerUpsert: async (rows) => { upsertCalls++; rows.forEach((r) => table.set(r.id, r)); return rows.length; },
  ledgerLoad: async (kind, emails, limit) => {
    let rows = Array.from(table.values()).filter((r) => r.kind === kind);
    if (Array.isArray(emails)) {
      const set = new Set(emails.map((e) => String(e).toLowerCase()));
      rows = rows.filter((r) => set.has(r.user_email));
    }
    rows.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    return rows.slice(0, limit);
  }
};

const ledger = require('./ledger');

const tx = (id, user, amount, day) => ({
  id: id, user: user, amount: amount, status: 'ok', type: 'subscription',
  date: '2026-09-' + String(day).padStart(2, '0') + 'T09:00:00.000Z'
});

(async () => {
  console.log('\n  ledger.js — Supabase yolu\n  ' + '─'.repeat(52));

  /* 1. ilk yazı */
  await ledger.inject({ email: 'admin@x.az', role: 'admin' });
  ledger.save('pay', [tx('t1', 'a@x.az', 25, 1)]);
  await ledger.flush();
  ok('yeni yazı cədvələ düşür', table.size === 1, table.size);

  /* 2. dəyişməyən massiv təkrar yazılmır */
  upsertCalls = 0;
  await ledger.inject({ email: 'admin@x.az', role: 'admin' });
  ledger.save('pay', [tx('t1', 'a@x.az', 25, 1)]);
  await ledger.flush();
  ok('dəyişməyən siyahı bazaya toxunmur', upsertCalls === 0, upsertCalls);

  /* 3. yalnız dəyişən sətir yazılır */
  await ledger.inject({ email: 'admin@x.az', role: 'admin' });
  const cur = JSON.parse(globals['abtr_payTx']);
  cur.unshift(tx('t2', 'b@x.az', 40, 2));
  cur.find((x) => x.id === 't1').status = 'refunded';
  upsertCalls = 0;
  const wrote = ledger.save('pay', cur);
  await ledger.flush();
  ok('yalnız yeni + dəyişən sətirlər yazılır', wrote === 2, wrote);
  ok('dəyişiklik saxlanılır',
    JSON.parse(table.get('pay:t1').payload).status === 'refunded');

  /* 4. ƏN VACİBİ: limitdən düşən yazı bazadan SİLİNMİR */
  await ledger.inject({ email: 'admin@x.az', role: 'admin' });
  ledger.save('pay', [tx('t2', 'b@x.az', 40, 2)]);       /* t1 siyahıda yoxdur */
  await ledger.flush();
  ok('siyahıdan düşən köhnə ödəniş bazada qalır',
    table.has('pay:t1') && table.size === 2, Array.from(table.keys()));

  /* 5. oxucuya görə dilim */
  await ledger.inject({ email: 'a@x.az', role: 'student' });
  const seen = JSON.parse(globals['abtr_payTx']);
  ok('tələbə yalnız öz ödənişlərini görür',
    seen.length === 1 && seen[0].user === 'a@x.az', seen.map((x) => x.user));

  await ledger.inject({ email: 't@x.az', role: 'teacher' }, ['b@x.az']);
  const tseen = JSON.parse(globals['abtr_payTx']);
  ok('müəllim öz tələbəsinin ödənişini görür',
    tseen.length === 1 && tseen[0].user === 'b@x.az', tseen.map((x) => x.user));

  await ledger.inject(null);
  ok('qonaq maliyyə yazısı görmür', JSON.parse(globals['abtr_payTx']).length === 0);

  /* 6. köçürmə */
  table.clear();
  globals['abtr_commTx'] = JSON.stringify([{ id: 'c1', teacher: 't@x.az', amount: 5 }]);
  globals['abtr_subAudit'] = JSON.stringify([{ admin: 'a', target: 'b', action: 'x', at: '2026-09-01' }]);
  const moved = await ledger.migrate();
  ok('köhnə açarlar cədvələ köçürüldü', moved === 2 && table.size === 2, { moved, size: table.size });
  ok('köçürmədən sonra açarlar boşalır',
    JSON.parse(globals['abtr_commTx']).length === 0 && JSON.parse(globals['abtr_subAudit']).length === 0);
  ok('audit yazısı id-siz olsa da sabit açar alır',
    Array.from(table.keys()).some((k) => k.indexOf('audit:') === 0), Array.from(table.keys()));

  /* 7. AUDİT AÇARI MÖVQEDƏN ASILI OLMAMALIDIR
     Audit yazısı siyahının BAŞINA əlavə olunur. Açara massiv indeksi
     qatılanda hər yeni yazı bütün köhnələrin id-sini dəyişirdi və onlar
     yenidən sətir kimi yazılırdı → N yazıdan sonra ~N²/2 sətir. */
  {
    table.clear();
    globals['abtr_subAudit'] = JSON.stringify([]);
    const list = [];
    for (let n = 1; n <= 20; n++) {
      await ledger.inject(null);
      list.unshift({ admin: 'a', target: 'u' + n, action: 'block', at: '2026-09-' + String(n).padStart(2, '0') });
      ledger.save('audit', list.slice());
      await ledger.flush();
    }
    ok('20 audit yazısı cədvəldə 20 sətirdir (kvadratik artım yoxdur)',
      table.size === 20, table.size);
    const ids = Array.from(table.keys());
    ok('bütün açarlar unikaldır', new Set(ids).size === ids.length);
  }

  console.log('  ' + '─'.repeat(52));
  console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
  process.exit(fail ? 1 : 0);
})();
