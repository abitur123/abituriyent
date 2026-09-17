'use strict';
/* =========================================================================
   SÜPÜRGƏ 18 — dəstək yazışmalarının məxfiliyi (17-ci tapıntı)
   -------------------------------------------------------------------------
   Əvvəl `abtr_supportThreads` tam siyahı kimi HƏR KƏSƏ gedirdi: bir tələbə
   başqa tələbənin dəstək mesajının mətnini oxuya bilirdi (canlı ölçüldü).

   Bu süpürgə canlı serverdə yoxlayır:
     · tələbə A öz yazışmasını görür;
     · tələbə B onu GÖRMÜR və mesaj mətnini oxuya bilmir;
     · müəllim də görmür;
     · admin hamısını görür (dəstək növbəsi işləməlidir);
     · tələbənin yazısı BAŞQALARININ sətrini silmir.

   Sınaq datası `qa.support.` prefiksi ilə yaranır və sonda ADMIN ilə
   təmizlənir (ortaq siyahıdan sətri yalnız admin tam silə bilir).
   ========================================================================= */
const P = require('./probe.js');

const PW = process.env.QA_PW;
if (!PW) { console.error('QA_PW verilməyib'); process.exit(1); }

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
const read = async (cookie) => {
  const r = await P.raw('/api/state', { cookie });
  try { return JSON.parse(((r.body && r.body.state) || {}).abtr_supportThreads || '[]'); }
  catch (e) { return []; }
};
const SECRET = '[QA] MEXFI DESTEK MESAJI';

(async () => {
  console.log('\n  SÜPÜRGƏ 18 — dəstək yazışmalarının məxfiliyi');
  console.log('  ────────────────────────────────────────────');

  const S1 = await P.login('qa.student@abituriyent.test', PW);
  const S2 = await P.login('qa.student2@abituriyent.test', PW);
  const T = await P.login('qa.teacher@abituriyent.test', PW);
  const A = await P.login(process.env.QA_ADMIN_EMAIL || 'admin@abituriyent.az',
    process.env.QA_ADMIN_PW || 'Abituriyent2026');
  ok('girişlər', S1.ok && S2.ok && T.ok && A.ok, { S1: S1.ok, S2: S2.ok, T: T.ok, A: A.ok });
  if (!(S1.ok && S2.ok && T.ok && A.ok)) {
    console.log('  SÜPÜRGƏ 18: ' + pass + ' keçdi, ' + fail + ' uğursuz');
    process.exit(1);
  }

  const id = 'qa.support.' + Date.now() + '@abituriyent.test';
  const before = await read(S1.cookie);
  const beforeAll = (await read(A.cookie)).length;
  const th = { id, name: '[QA] Dəstək sınağı', email: id, role: 'Tələbə', student: true,
    group: 'I', unread: 1, resolved: false, msgs: [{ me: false, text: SECRET, at: '00:00' }],
    updated: Date.now() };

  const w = await P.raw('/api/state', { method: 'POST', cookie: S1.cookie,
    body: { patch: { abtr_supportThreads: JSON.stringify([th].concat(before).slice(0, 300)) } } });
  ok('tələbə dəstək yazışması yarada bilir',
    ((w.body && w.body.applied) || []).indexOf('abtr_supportThreads') >= 0, w.body);

  const b = await read(S2.cookie);
  ok('BAŞQA tələbə həmin yazışmanı GÖRMÜR', !b.some((x) => x && x.id === id), { say: b.length });
  ok('BAŞQA tələbə mesaj MƏTNİNİ oxuya bilmir',
    JSON.stringify(b).indexOf(SECRET) < 0);
  ok('tələbə yalnız ÖZ sətirlərini alır',
    b.every((x) => {
      const own = String((x && (x.id || x.email)) || '').toLowerCase();
      return own === 'qa.student2@abituriyent.test';
    }), b.map((x) => x && x.id).slice(0, 4));

  const t = await read(T.cookie);
  ok('MÜƏLLİM tələbənin dəstək yazışmasını görmür', !t.some((x) => x && x.id === id), { say: t.length });

  const a = await read(A.cookie);
  ok('ADMIN yazışmanı görür (dəstək növbəsi işləyir)', a.some((x) => x && x.id === id));
  ok('tələbənin yazısı BAŞQALARININ sətrini silmədi', a.length >= beforeAll, { evvel: beforeAll, indi: a.length });

  /* ---- təmizlik: ortaq siyahıdan sətri yalnız ADMIN silə bilir ---- */
  const cur = await read(A.cookie);
  const kept = cur.filter((x) => !/^qa\.support\./.test(String((x && x.id) || '')));
  await P.raw('/api/state', { method: 'POST', cookie: A.cookie,
    body: { patch: { abtr_supportThreads: JSON.stringify(kept) } } });
  const after = await read(A.cookie);
  ok('QA sınaq datası təmizləndi',
    !after.some((x) => /^qa\.support\./.test(String((x && x.id) || ''))), { qalan: after.length });

  console.log('  ────────────────────────────────────────────');
  console.log('  SÜPÜRGƏ 18: ' + pass + ' keçdi, ' + fail + ' uğursuz');
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
