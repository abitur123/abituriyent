'use strict';
/* =========================================================================
   SÜPÜRGƏ 14 — bal yazısının sərhədləri
   -------------------------------------------------------------------------
   verifyRecord() balı serverdə yenidən hesablayır, amma `stage` və `group`
   sahələri client-dən GƏLDİYİ KİMİ qəbul olunur. Bu süpürgə onların
   sərhədlərini yoxlayır:

     · tanınmayan `stage` hansı tavanı açır?
     · tanınmayan `group` nə edir?
     · qeydə əlavə uydurma sahələr yazıla bilirmi?
     · sayğac/mətn təmizləyiciləri həqiqətən işləyirmi?

   Yalnız QA hesabı ilə, yalnız yerli audit serverində.
   ========================================================================= */
const P = require('./probe.js');

const PW = process.env.QA_PW;
if (!PW) { console.error('QA_PW verilməyib'); process.exit(1); }

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

/* Buraxılış (stage 'blok') üçün səhvsiz iş — hər fənnin tavanı */
const PERFECT_BLOK = {
  az:   { c: 20, k: 0,  w: 10, y: 0 },
  math: { c: 13, k: 5,  w: 7,  y: 0 },
  eng:  { c: 23, k: 0,  w: 7,  y: 0 }
};

async function submit(cookie, record) {
  return P.raw('/api/exam/submit', { method: 'POST', body: { record: record }, cookie: cookie });
}

(async () => {
  console.log('\n  SÜPÜRGƏ 14 — bal yazısının sərhədləri');
  console.log('  ────────────────────────────────────────────');

  const login = await P.login('qa.student@abituriyent.test', PW);
  ok('QA tələbə girişi', !!(login && login.cookie), login && login.res && login.res.body);
  if (!login || !login.cookie) { console.log('  SÜPÜRGƏ 14: ' + pass + ' keçdi, ' + (fail + 1) + ' uğursuz'); process.exit(1); }
  const C = login.cookie;

  /* 1. Səhvsiz Buraxılış işi — həqiqi tavan nə qədərdir */
  let r = await submit(C, { stage: 'blok', tc: PERFECT_BLOK, dim: 300, total: 60, correct: 60, wrong: 0, secs: 100 });
  const perfect = r.body && r.body.result ? r.body.result.dim : undefined;
  ok('səhvsiz Buraxılış qəbul olundu', r.status === 200, { status: r.status, body: r.body });
  /* DİM rəsmi düsturu ilə səhvsiz iş TAM 300-dür (əvvəl düstur səhvi ilə 277.3 idi). */
  ok('səhvsiz Buraxılış işi DİM düsturu ilə 300 alır', perfect === 300, { dim: perfect });
  console.log('     → səhvsiz iş: ' + perfect + ' bal (tavan 300)');

  /* Server client-in İDDİASINA inanmamalıdır: yarımçıq iş «300» iddiası ilə gəlir. */
  const HALF_BLOK = { az: { c: 10, k: 0, w: 5, y: 0 }, math: { c: 7, k: 2, w: 3, y: 0 }, eng: { c: 11, k: 0, w: 3, y: 0 } };
  r = await submit(C, { stage: 'blok', tc: HALF_BLOK, dim: 300, total: 60, correct: 30, wrong: 30, secs: 100,
    date: new Date(Date.now() + 7).toISOString() });
  const half = r.body && r.body.result ? r.body.result.dim : undefined;
  console.log('     → yarımçıq iş, iddia 300: yazılan ' + half);
  ok('iddia edilən 300 yarımçıq işdə olduğu kimi YAZILMIR', typeof half === 'number' && half < 300, { dim: half });

  /* 2. TANINMAYAN stage — hansı tavanı açır? */
  r = await submit(C, {
    stage: 'uydurma-merhele',
    tc: { a: { c: 22, k: 5, w: 3, y: 0 }, b: { c: 22, k: 5, w: 3, y: 0 }, d: { c: 22, k: 5, w: 3, y: 0 } },
    dim: 999, total: 90, correct: 90, wrong: 0, secs: 100
  });
  const fake = r.body && r.body.result ? r.body.result.dim : undefined;
  console.log('     → tanınmayan stage: ' + fake + ' bal');
  ok('tanınmayan stage səhvsiz Buraxılışdan YÜKSƏK bal vermir',
    !(typeof fake === 'number' && typeof perfect === 'number' && fake > perfect), { uydurma: fake, sehvsiz: perfect });

  /* 3. TANINMAYAN qrup — çəkisiz fənlərlə tavan */
  r = await submit(C, {
    stage: 'main', group: 'UYDURMA',
    tc: { x: { c: 22, k: 5, w: 3, y: 0 }, y: { c: 22, k: 5, w: 3, y: 0 }, z: { c: 22, k: 5, w: 3, y: 0 } },
    dim: 999, total: 90, correct: 90, wrong: 0, secs: 100
  });
  const grp = r.body && r.body.result ? r.body.result.dim : undefined;
  console.log('     → tanınmayan qrup: ' + grp + ' bal');
  ok('tanınmayan qrup 400-ü keçmir', !(typeof grp === 'number' && grp > 400), { dim: grp });

  /* 4. Uydurma sahələr qeydə düşürmü */
  r = await submit(C, {
    stage: 'blok', tc: PERFECT_BLOK, dim: 1, total: 60, correct: 60, wrong: 0, secs: 100,
    uydurmaSahe: 'X'.repeat(5000), role: 'admin', user: 'admin@abituriyent.az', scoredBy: 'client'
  });
  const rec = (r.body && r.body.result) || {};
  ok('qeydin sahibi sessiyadan götürülür (client-dən yox)',
    rec.user !== 'admin@abituriyent.az', { user: rec.user });
  ok('rol client-dən qəbul olunmur', rec.role !== 'admin', { role: rec.role });
  ok('scoredBy həmişə server-dir', rec.scoredBy === 'server' || rec.scoredBy === undefined, { scoredBy: rec.scoredBy });
  ok('uydurma sahə qeydə DÜŞMÜR', rec.uydurmaSahe === undefined,
    { uzunluq: rec.uydurmaSahe ? String(rec.uydurmaSahe).length : 0 });

  /* 5. Sayğac təmizliyi */
  r = await submit(C, { stage: 'blok', tc: PERFECT_BLOK, dim: 1, total: 1e9, correct: -5, wrong: 1e9, secs: -1 });
  const c2 = (r.body && r.body.result) || {};
  ok('total mənalı hədd daxilindədir', !(c2.total > 500), { total: c2.total });
  ok('correct mənfi deyil', !(c2.correct < 0), { correct: c2.correct });
  ok('correct + wrong ≤ total', !(c2.total != null && c2.correct + c2.wrong > c2.total),
    { t: c2.total, c: c2.correct, w: c2.wrong });

  /* 6. Tanınmayan mərhələ AÇIQ ŞƏKİLDƏ rədd olunur */
  r = await submit(C, { stage: 'uydurma-merhele', tc: { a: { c: 22, k: 5, w: 3, y: 0 } }, dim: 1 });
  ok('tanınmayan stage 400 bad_stage verir',
    r.status === 400 && r.body && r.body.err === 'bad_stage', { status: r.status, body: r.body });

  /* 7. 'single' tək fəndir — üç uydurma fənlə 300 alınmamalıdır */
  r = await submit(C, {
    stage: 'single',
    tc: { a: { c: 22, k: 5, w: 3, y: 0 }, b: { c: 22, k: 5, w: 3, y: 0 }, d: { c: 22, k: 5, w: 3, y: 0 } },
    dim: 300, total: 90, correct: 90, wrong: 0, secs: 100
  });
  const sing = (r.body && r.body.result) || {};
  console.log('     → single + 3 uydurma fən: ' + sing.dim + ' / ' + sing.dimMax);
  ok('single tavanı 100-dür', sing.dimMax === 100, { dimMax: sing.dimMax });
  ok('single balı 100-ü keçmir', !(sing.dim > 100), { dim: sing.dim });

  /* 8. Ad saxtakarlığı — liderlik cədvəli ADA görə qruplaşdırır */
  r = await submit(C, { stage: 'blok', tc: PERFECT_BLOK, dim: 1, name: 'Basqasinin Adi', total: 60, correct: 60, wrong: 0, secs: 10 });
  const nm = (r.body && r.body.result) || {};
  ok('ad client-dən qəbul olunmur (sessiyadan götürülür)',
    nm.name !== 'Basqasinin Adi', { name: nm.name });

  console.log('  ────────────────────────────────────────────');
  console.log('  SÜPÜRGƏ 14: ' + pass + ' keçdi, ' + fail + ' uğursuz');
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
