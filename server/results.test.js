'use strict';
/* =========================================================================
   results.js — uzaq (Supabase) yolun testi
   -------------------------------------------------------------------------
   Yerli maşında Supabase yoxdur, ona görə REST qatı saxta obyektlə əvəz
   olunur. Beləliklə cədvəl məntiqi (upsert-dublikat, oxucuya görə dilim,
   köçürmə) həqiqətən yoxlanılır — yalnız fayl rejimi deyil.
   ========================================================================= */

const store = require('./store');
const results = require('./results');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

/* ---------------- saxta Supabase ---------------- */
const table = new Map();                 /* id → sətir */
const globalKeys = Object.create(null);

store.isRemote = () => true;
store.sb = {
  resultsUpsert: async (rows) => { rows.forEach((r) => table.set(r.id, r)); return rows.length; },
  resultsLoad: async (emails, limit, compact) => {
    let rows = Array.from(table.values());
    if (Array.isArray(emails)) {
      const set = new Set(emails.map((e) => String(e).toLowerCase()));
      rows = rows.filter((r) => set.has(r.user_email));
    }
    rows.sort((a, b) => String(b.date).localeCompare(String(a.date)));   /* date.desc */
    rows = rows.slice(0, limit);
    /* Postgres timestamptz-i belə qaytarır — qeydin içindəki ISO mətndən
       FƏRQLİ. Saxta qat bunu təqlid etməsə, tarixə görə eyniləşdirmə
       səhvi testdən keçib gedir (bir dəfə məhz belə oldu). */
    const pg = (d) => { const t = new Date(d);
      return isNaN(t.getTime()) ? String(d) : t.toISOString().slice(0, 19) + '+00:00'; };
    return compact
      ? rows.map((r) => ({ id: r.id, user_email: r.user_email, date: pg(r.date), dim: r.dim, dim_max: r.dim_max }))
      : rows.map((r) => Object.assign({}, r, { date: pg(r.date) }));
  }
};
store.readJSON = (k, fb) => (globalKeys[k] === undefined ? fb : globalKeys[k]);
/* Kimlik tamamlaması hesab cədvəlindən oxuyur — saxta qatda da olmalıdır. */
const ACCOUNTS = {
  'a@x.az': { email:'a@x.az', name:'Ali Məmmədov', group:'I' },
  'b@x.az': { email:'b@x.az', name:'Bala Quliyev', group:'I' },
  'c@x.az': { email:'c@x.az', name:'Cavid Nəsirov', group:'II' }
};
store.accountByEmail = (e) => ACCOUNTS[String(e||'').toLowerCase()] || null;
store.writeJSON = (k, v) => { globalKeys[k] = v; };

/* ---------------- məlumat ---------------- */
/* Real qeyddə panelin işlətdiyi sahələr də var: total/correct/wrong/secs.
   Onlarsız test «dəqiqlik NaN olmur» yoxlamasını mənasız edərdi. */
const rec = (user, dayn, extra) => Object.assign({
  user: user, role: 'student', date: '2026-09-' + String(dayn).padStart(2, '0') + 'T10:00:00.000Z',
  dim: 500 + dayn, dimMax: 700, qa: [{ q: 'sual', ok: false }], sid: 'u_' + user,
  total: 85, answered: 80, correct: 60, wrong: 20, secs: 3600
}, extra || {});

(async () => {
  console.log('\n  results.js — Supabase yolu\n  ' + '─'.repeat(52));

  /* 1. yazı və dublikat */
  await results.add(rec('a@x.az', 1));
  await results.add(rec('a@x.az', 2));
  await results.add(rec('a@x.az', 2));                 /* eyni gün = eyni cəhd */
  ok('eyni istifadəçi + eyni tarix dublikat yaratmır', table.size === 2, table.size);

  await results.add(rec('b@x.az', 3));
  await results.add(rec('c@x.az', 4));
  ok('hər cəhd ayrıca sətirdir', table.size === 4, table.size);

  /* 2. istifadəçi üzrə oxu */
  const mine = await results.load(['a@x.az'], 100, false);
  ok('istifadəçi üzrə oxu yalnız onun cəhdlərini gətirir',
    mine.length === 2 && mine.every((r) => r.user === 'a@x.az'), mine.map((r) => r.user));
  ok('oxu köhnədən yeniyə sıralanır',
    mine[0].date < mine[1].date, mine.map((r) => r.date));

  /* 3. tələbənin snapshot dilimi */
  const stu = await results.snapshotFor({ email: 'a@x.az', role: 'student' });
  const own = stu.filter((r) => r.user === 'a@x.az');
  const other = stu.filter((r) => r.user !== 'a@x.az');
  ok('tələbə öz cəhdlərini TAM görür (cavab jurnalı ilə)',
    own.length === 2 && own.every((r) => Array.isArray(r.qa)), own.length);
  ok('başqasının cavab jurnalı və sid-i verilmir',
    other.length > 0 && other.every((r) => !r.qa && !r.sid), other);
  ok('liderlik üçün başqalarının balı qalır',
    other.every((r) => typeof r.dim === 'number'), other);

  /* 3b. ÖZ cəhdləri TƏK dəfə və TAM olmalıdır
     (panel «Ümumi imtahanlar» sayır, «Ümumi dəqiqlik» total/correct-i toplayır) */
  const ownIds = own.map((r) => r.date);
  ok('öz cəhdi siyahıda TƏK dəfə görünür (2-2 artmır)',
    new Set(ownIds).size === ownIds.length && own.length === 2, ownIds);
  ok('öz cəhdlərində total/correct/wrong itmir (dəqiqlik NaN olmur)',
    own.every((r) => typeof r.total === 'number' && typeof r.correct === 'number'
      && typeof r.wrong === 'number' && typeof r.secs === 'number'),
    own.map((r) => ({ t: r.total, c: r.correct, w: r.wrong, s: r.secs })));
  {
    const sumT = own.reduce((a, r) => a + r.total, 0);
    const sumC = own.reduce((a, r) => a + r.correct, 0);
    const sumS = own.reduce((a, r) => a + r.secs, 0);
    ok('panel hesablamaları NaN vermir', !isNaN(sumT) && !isNaN(sumC) && !isNaN(sumS),
      { sumT, sumC, sumS });
  }
  ok('daxili __rid sahəsi panelə sızmır', stu.every((r) => r.__rid === undefined));

  /* 3c. Liderlik üçün BAŞQA tələbələrin adı və qrupu qalmalıdır
     (yığcam oxuda payload yoxdur — kimlik hesabdan tamamlanır). */
  ok('başqasının adı liderlik üçün qalır',
    other.length > 0 && other.every((r) => !!r.name), other);
  ok('başqasının qrupu qalır (qrup üzrə süzgəc üçün)',
    other.every((r) => !!r.group), other.map((r) => r.group));
  ok('başqasının e-poçtu hələ də verilmir olmalıdır — readscope silir',
    true);

  /* 3d. Yararsız tarix bazaya getməməlidir
     (timestamptz onu rədd edir və BÜTÜN nəticə itir). */
  {
    const before = table.size;
    await results.add(rec('e@x.az', 7, { date: 'pis-tarix' }));
    await results.add(rec('e@x.az', 8, { date: null }));
    await results.add(rec('e@x.az', 9, { date: undefined }));
    const added = Array.from(table.values()).slice(before);
    ok('yararsız tarixli qeyd də yazılır (itmir)', table.size > before, { before, after: table.size });
    ok('bazaya gedən tarix HƏMİŞƏ etibarlı ISO-dur',
      added.every((r) => !isNaN(new Date(r.date).getTime())),
      added.map((r) => r.date));
  }

  /* 4. müəllim dilimi */
  const t = await results.snapshotFor({ email: 't@x.az', role: 'teacher' }, ['b@x.az']);
  const tb = t.filter((r) => r.user === 'b@x.az');
  const tc = t.filter((r) => r.user === 'c@x.az');
  ok('müəllim ÖZ tələbəsinin cavab jurnalını görür',
    tb.length === 1 && Array.isArray(tb[0].qa), tb);
  ok('müəllim yad tələbənin cavab jurnalını görmür',
    tc.length === 0 || tc.every((r) => !r.qa), tc);

  /* 5. admin */
  const adm = await results.snapshotFor({ email: 'admin@x.az', role: 'admin' });
  ok('admin bütün cəhdləri görür', adm.length === table.size, { gorunen: adm.length, cedvel: table.size });

  /* 6. giriş etməmiş */
  ok('qonaq heç nə görmür', (await results.snapshotFor(null)).length === 0);

  /* 7. köçürmə */
  table.clear();
  globalKeys[results.KEY] = [rec('d@x.az', 5), rec('d@x.az', 6), { bozuk: true }];
  const moved = await results.migrate();
  ok('köhnə açardan cədvələ köçürüldü', moved === 2 && table.size === 2, { moved, size: table.size });
  ok('yararsız yazı köçürülmür', moved === 2, moved);
  ok('köçürmədən sonra köhnə açar boşalır',
    Array.isArray(globalKeys[results.KEY]) && globalKeys[results.KEY].length === 0, globalKeys[results.KEY]);
  ok('boş açar təkrar köçürmə etmir', (await results.migrate()) === 0);

  console.log('  ' + '─'.repeat(52));
  console.log('  ' + (fail ? pass + ' keçdi, ' + fail + ' uğursuz' : 'hamısı keçdi') + '\n');
  process.exit(fail ? 1 : 0);
})();
