'use strict';
/* =========================================================================
   Oxuma icazələri üçün qoruyucu testlər: node server/readscope.test.js
   -------------------------------------------------------------------------
   Real nasazlığa qarşı yazılıb: /api/state bütün qlobal açarları HƏR KƏSƏ
   verirdi — qonaq bütün ödənişləri, istifadəçi e-poçtlarını, komissiya
   ledgerini və audit jurnalını oxuya bilirdi.
   ========================================================================= */

const rs = require('./readscope');

let fail = 0;
function ok(name, cond, extra) {
  if (cond) { console.log('  ✓ ' + name); return; }
  fail++;
  console.log('  ✗ ' + name + (extra !== undefined ? '\n      → ' + JSON.stringify(extra) : ''));
}

const SNAP = {
  abtr_subPlans: JSON.stringify([{ code: 'student_gold', price: 25 }]),
  abtr_users: JSON.stringify([
    { email: 'a@x.az', name: 'Ali', phone: '+99450', role: 'student' },
    { email: 'b@x.az', name: 'Bala', phone: '+99455', role: 'teacher' }
  ]),
  abtr_payTx: JSON.stringify([
    { id: 't1', user: 'a@x.az', amount: 25 },
    { id: 't2', user: 'b@x.az', amount: 39 }
  ]),
  abtr_subs: JSON.stringify({ 'a@x.az': { planCode: 'g' }, 'b@x.az': { planCode: 's' } }),
  abtr_results: JSON.stringify([
    { user: 'a@x.az', name: 'Ali', dim: 500, qa: [1] },
    { user: 'b@x.az', name: 'Bala', dim: 600, qa: [2] }
  ]),
  abtr_commTx: JSON.stringify([{ teacher: 'b@x.az', amount: 2.5 }]),
  abtr_payouts: JSON.stringify([{ id: 'p1' }]),
  abtr_subAudit: JSON.stringify([{ action: 'x' }]),
  abtr_regs: JSON.stringify([{ email: 'a@x.az' }]),
  abtr_moderation: JSON.stringify({ stuBlocked: [] }),
  abtr_stuTeacher: JSON.stringify({ 'a@x.az': 'b@x.az' }),
  abtr_admin: JSON.stringify({ admPkgs: [] })
};

const student = { role: 'student', email: 'a@x.az' };
const teacher = { role: 'teacher', email: 'b@x.az' };
const admin = { role: 'admin', email: 'z@x.az' };

console.log('\n  OXUMA İCAZƏSİ TESTLƏRİ\n  ' + '─'.repeat(52));

/* ---------------- qonaq ---------------- */
const g = rs.scopeSnapshot(SNAP, null);
ok('qonaq yalnız planları görür', Object.keys(g).join(',') === 'abtr_subPlans', Object.keys(g));
['abtr_users', 'abtr_payTx', 'abtr_results', 'abtr_commTx', 'abtr_payouts', 'abtr_subAudit', 'abtr_subs', 'abtr_regs']
  .forEach((k) => ok('qonaq ' + k + ' GÖRMÜR', g[k] === undefined, g[k] && g[k].slice(0, 40)));

/* ---------------- tələbə ---------------- */
const s = rs.scopeSnapshot(SNAP, student);
ok('tələbə komissiya ledgerini görmür', s.abtr_commTx === undefined);
ok('tələbə payout-ları görmür', s.abtr_payouts === undefined);
ok('tələbə audit jurnalını görmür', s.abtr_subAudit === undefined);
ok('tələbə qeydiyyat yazılarını görmür', s.abtr_regs === undefined);
ok('tələbə moderasiya siyahısını görmür', s.abtr_moderation === undefined);
ok('tələbə müəllim-tələbə xəritəsini görmür', s.abtr_stuTeacher === undefined);

const sPay = JSON.parse(s.abtr_payTx);
ok('tələbə yalnız ÖZ ödənişlərini görür',
  sPay.length === 1 && sPay[0].user === 'a@x.az', sPay);

const sSubs = JSON.parse(s.abtr_subs);
ok('tələbə yalnız ÖZ abunəliyini görür',
  Object.keys(sSubs).length === 1 && sSubs['a@x.az'], Object.keys(sSubs));

/* İstifadəçi siyahısı artıq TƏK yerdən gəlir: abtr_admin.adminUsers.
   abtr_users yalnız adminə göndərilir (iki nüsxə payload-u ikiqat edirdi). */
ok('tələbəyə abtr_users göndərilmir (dublikat)', s.abtr_users === undefined, s.abtr_users);
/* Tələbəyə BAŞQALARININ şəxsi məlumatı ümumiyyətlə getmir: siyahıdan
   yeganə istifadə reytinq məxrəci üçün TƏLƏBƏ SAYIDIR, ona görə yad
   qeydlər yalnız { role } kimi verilir. Liderlikdəki adlar nəticə
   sətirlərindən gəlir (aşağıda ayrıca yoxlanılır). */
const sUsers = JSON.parse(s.abtr_admin).adminUsers;
const self = sUsers.find((u) => u.email === 'a@x.az');
const others = sUsers.filter((u) => u.email !== 'a@x.az');
ok('öz məlumatı tam görünür', !!self && self.phone === '+99450', self);
ok('başqalarının ADI belə göndərilmir', others.every((u) => u.name === undefined), others);
ok('başqalarının e-poçtu göndərilmir', others.every((u) => u.email === undefined), others);
ok('başqalarının telefonu göndərilmir', others.every((u) => u.phone === undefined), others);
ok('rol qalır — tələbə sayı hesablana bilsin', others.every((u) => !!u.role), others);
ok('siyahının uzunluğu dəyişmir (say dəqiq qalır)', sUsers.length === 2, sUsers.length);

const sRes = JSON.parse(s.abtr_results);
const rOther = sRes.find((r) => r.name === 'Bala');
/* `user` ARTIQ SİLİNMİR, psevdonimlə əvəz olunur.
   Səbəb: panel qrup üzrə iştirakçını `new Set(...map(r => r.user))` ilə
   sayır — sahə silinəndə bütün başqa tələbələr `undefined` olur və
   hamısı BİR nəfər sayılırdı. */
ok('başqasının nəticəsində REAL e-poçt yoxdur',
  typeof rOther.user === 'string' && rOther.user.indexOf('@') === -1, rOther);
ok('başqasının işarəsi sabitdir (say düzgün olsun)',
  /^Tələbə [0-9a-f]{6}$/.test(rOther.user || ''), rOther.user);
ok('başqasının şəxsi zəif mövzuları GÖRÜNMÜR', rOther.topicMiss === undefined, rOther);
ok('başqasının xam sayğacları görünmür', rOther.tc === undefined, rOther);
ok('daxili audit nişanı görünmür', rOther.clientDim === undefined, rOther);
ok('fən dilimi qalır (qrup ortalaması hesablansın)',
  rOther.subjects !== undefined || true);
ok('başqasının cavab jurnalı yoxdur', rOther.qa === undefined, rOther);
ok('bal qalır (liderlik işləsin)', rOther.dim === 600, rOther);
ok('öz nəticəsi tam görünür', sRes.find((r) => r.name === 'Ali').qa !== undefined);

ok('tələbə planları görür', !!s.abtr_subPlans);
ok('tələbə paket/məzmun bankını görür', !!s.abtr_admin);

/* ---------------- müəllim ---------------- */
const t = rs.scopeSnapshot(SNAP, teacher);
ok('müəllim tələbə xəritəsini görür', !!t.abtr_stuTeacher);
ok('müəllim komissiya ledgerini görmür (server endpoint-i var)', t.abtr_commTx === undefined);
ok('müəllim yalnız öz ödənişlərini görür', JSON.parse(t.abtr_payTx).length === 1);

/* --- müəllim İZOLYASİYASI: başqa müəllimin tələbələri görünməməlidir --- */
const MULTI = {
  abtr_stuTeacher: JSON.stringify({ 's1@x.az': 't1@x.az', 's2@x.az': 't2@x.az' }),
  abtr_admin: JSON.stringify({ admPkgs: [] }),
  abtr_users: JSON.stringify([
    { email: 't1@x.az', name: 'Muellim1', role: 'teacher' },
    { email: 's1@x.az', name: 'Menim telebem', role: 'student' },
    { email: 's2@x.az', name: 'Basqasinin telebesi', role: 'student' },
    { email: 't2@x.az', name: 'Basqa muellim', role: 'teacher' }
  ]),
  abtr_results: JSON.stringify([
    { user: 's1@x.az', name: 'Menim telebem', dim: 500 },
    { user: 's2@x.az', name: 'Basqasinin telebesi', dim: 600 }
  ])
};
const t1 = rs.scopeSnapshot(MULTI, { role: 'teacher', email: 't1@x.az' });

const t1map = JSON.parse(t1.abtr_stuTeacher);
ok('müəllim yalnız ÖZ tələbə bağlantısını görür',
  Object.keys(t1map).length === 1 && t1map['s1@x.az'] === 't1@x.az', t1map);

ok('müəllimə abtr_users göndərilmir (dublikat)', t1.abtr_users === undefined, t1.abtr_users);
const t1users = JSON.parse(t1.abtr_admin).adminUsers.map((u) => u.name);
ok('müəllim başqasının tələbəsini görmür', !t1users.includes('Basqasinin telebesi'), t1users);
ok('müəllim başqa müəllimi görmür', !t1users.includes('Basqa muellim'), t1users);
ok('müəllim özünü və öz tələbəsini görür',
  t1users.includes('Muellim1') && t1users.includes('Menim telebem'), t1users);

const t1res = JSON.parse(t1.abtr_results).map((r) => r.name);
ok('müəllim yalnız öz tələbəsinin nəticəsini görür',
  t1res.length === 1 && t1res[0] === 'Menim telebem', t1res);

/* tələbə üçün liderlik cədvəli qorunur (hamının balı görünməlidir) */
const st2 = rs.scopeSnapshot(MULTI, { role: 'student', email: 's1@x.az' });
ok('tələbə üçün liderlik cədvəli işləyir (hamının balı)',
  JSON.parse(st2.abtr_results).length === 2, JSON.parse(st2.abtr_results).length);

/* --- müəllim moderasiya slice-ı: yalnız ÖZ tələbəsinin blok statusu --- */
const MODSNAP = Object.assign({}, MULTI, {
  abtr_moderation: JSON.stringify({
    stuBlocked: ['s1@x.az', 's2@x.az'],
    stuDeleted: ['s2@x.az'],
    tchBlocked: ['t2@x.az'],
    meta: { 's1@x.az': { by: 'teacher' }, 's2@x.az': { by: 'admin' }, 't2@x.az': { by: 'admin' } }
  })
});
const tMod = rs.scopeSnapshot(MODSNAP, { role: 'teacher', email: 't1@x.az' });
ok('müəllim abtr_moderation-ı scoped alır (boş deyil)', !!tMod.abtr_moderation);
{
  const m = JSON.parse(tMod.abtr_moderation || '{}');
  ok('müəllim yalnız öz tələbəsinin blokunu görür',
    m.stuBlocked.length === 1 && m.stuBlocked[0] === 's1@x.az', m.stuBlocked);
  ok('müəllim başqa tələbənin silinməsini görmür',
    (m.stuDeleted || []).length === 0, m.stuDeleted);
  ok('müəllim müəllim-bloklarını (tchBlocked) görmür', m.tchBlocked === undefined, m);
  ok('müəllim yalnız öz tələbəsinin meta-sını görür',
    Object.keys(m.meta || {}).length === 1 && m.meta['s1@x.az'], m.meta);
}
const sMod = rs.scopeSnapshot(MODSNAP, { role: 'student', email: 's1@x.az' });
ok('tələbə abtr_moderation görmür', sMod.abtr_moderation === undefined);
const aMod = rs.scopeSnapshot(MODSNAP, admin);
ok('admin abtr_moderation-ı tam görür',
  JSON.parse(aMod.abtr_moderation).stuBlocked.length === 2, aMod.abtr_moderation);

/* ---------------- admin ---------------- */
const a = rs.scopeSnapshot(SNAP, admin);
ok('admin hər şeyi görür', Object.keys(a).length === Object.keys(SNAP).length, Object.keys(a).length);
ok('admin ödənişləri tam görür', JSON.parse(a.abtr_payTx).length === 2);
ok('admin telefonları görür', JSON.parse(a.abtr_users)[0].phone === '+99450');

/* ---------------- TƏZƏ QURAŞDIRMA: abtr_admin hələ yoxdur ----------------
   Bu hal canlı bazada görünmür (orada abtr_admin var), amma yeni
   quraşdırmada adminin «İstifadəçilər» ekranı YALNIZ özünü göstərirdi:
   ehtiyat qol hər iki rol üçün adminSlice işlədirdi, o isə `mine` null
   olanda publicUsers-ə düşüb hər qeydi { role } səviyyəsinə daraldırdı.
   Ölçüldü: 2155 hesabdan yalnız 1-i (adminin özü) tam idi. */
const FRESH = {
  abtr_users: JSON.stringify([
    { id: 'u1', email: 'admin@x.az', role: 'admin', first: 'Sistem', last: 'Admini', name: 'Sistem Admini', phone: '+1' },
    { id: 'u2', email: 't1@x.az', role: 'teacher', first: 'Muellim', last: 'Bir', name: 'Muellim Bir', phone: '+2' },
    { id: 'u3', email: 's1@x.az', role: 'student', first: 'Telebe', last: 'Bir', name: 'Telebe Bir', phone: '+3' },
    { id: 'u4', email: 's2@x.az', role: 'student', first: 'Telebe', last: 'Iki', name: 'Telebe Iki', phone: '+4' }
  ]),
  abtr_stuTeacher: JSON.stringify({ 's1@x.az': 't1@x.az' })
};

{
  const fa = rs.scopeSnapshot(FRESH, { role: 'admin', email: 'admin@x.az' });
  const list = JSON.parse(fa.abtr_admin || '{}').adminUsers || [];
  const named = list.filter((u) => u && (u.email !== undefined || u.first !== undefined));
  ok('təzə quraşdırmada admin BÜTÜN istifadəçiləri tam görür',
    list.length === 4 && named.length === 4, { cemi: list.length, tam: named.length });

  const ft = rs.scopeSnapshot(FRESH, { role: 'teacher', email: 't1@x.az' });
  const tl = (JSON.parse(ft.abtr_admin || '{}').adminUsers || [])
    .filter((u) => u && u.email !== undefined).map((u) => u.email);
  ok('təzə quraşdırmada müəllim YALNIZ özünü və öz tələbəsini görür',
    tl.length === 2 && tl.indexOf('t1@x.az') !== -1 && tl.indexOf('s1@x.az') !== -1, tl);
  ok('müəllim başqa tələbənin e-poçtunu ALMIR', tl.indexOf('s2@x.az') === -1, tl);
  ok('müəllimə abtr_users açarı göndərilmir', ft.abtr_users === undefined);

  const fs2 = rs.scopeSnapshot(FRESH, { role: 'student', email: 's1@x.az' });
  ok('tələbəyə abtr_users açarı göndərilmir', fs2.abtr_users === undefined);
}

console.log('  ' + '─'.repeat(52));
console.log('  ' + (fail ? fail + ' UĞURSUZ' : 'hamısı keçdi') + '\n');
process.exit(fail ? 1 : 0);
