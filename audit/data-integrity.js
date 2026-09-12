/* =========================================================================
   Canlı bazanın bütövlük yoxlaması — YALNIZ OXU
   -------------------------------------------------------------------------
   Heç nə yazılmır, silinmir. Məqsəd: real məlumatda pozuq, uyğunsuz və ya
   məntiqsiz qeydlərin olub-olmadığını görmək.
   ========================================================================= */
const sb = require('../server/db-supabase.js');
const K = process.env.SUPABASE_SERVICE_ROLE_KEY;
const H = { apikey: K, Authorization: 'Bearer ' + K, 'Accept-Profile': 'abtr' };

let pass = 0, warn = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { warn++; console.log('  ! ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 220) : '')); }
};

async function all(table, select) {
  const out = [];
  for (let off = 0; ; off += 1000) {
    const rows = await sb._rest('/' + table + '?select=' + select + '&limit=1000&offset=' + off, { headers: H });
    if (!rows || !rows.length) break;
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}
const low = (v) => String(v == null ? '' : v).trim().toLowerCase();

(async () => {
  console.log('\n  MƏLUMAT BÜTÖVLÜYÜ (canlı, yalnız oxu)\n  ' + '─'.repeat(56));

  /* --- hesablar --- */
  const accsRaw = await sb.loadAccounts();
  const accs = Array.isArray(accsRaw) ? accsRaw : Object.values(accsRaw || {});
  const emails = new Set(accs.map((a) => low(a.email)));
  console.log('  hesab: ' + accs.length);

  ok('hər hesabın e-poçtu var', accs.every((a) => low(a.email)), accs.filter((a) => !low(a.email)).length);
  ok('e-poçtlar unikaldır', emails.size === accs.length, { unikal: emails.size, cem: accs.length });
  ok('hər hesabın rolu düzgündür',
    accs.every((a) => ['student', 'teacher', 'admin'].includes(a.role)),
    accs.filter((a) => !['student', 'teacher', 'admin'].includes(a.role)).map((a) => a.email));
  ok('hər hesabın parol hash-i var',
    accs.every((a) => a.hash && a.salt), accs.filter((a) => !(a.hash && a.salt)).map((a) => a.email));
  ok('müəllimlərin kodu var',
    accs.filter((a) => a.role === 'teacher').every((a) => a.teacherCode),
    accs.filter((a) => a.role === 'teacher' && !a.teacherCode).map((a) => a.email));
  {
    const codes = accs.filter((a) => a.teacherCode).map((a) => a.teacherCode);
    ok('müəllim kodları unikaldır', new Set(codes).size === codes.length, codes.length - new Set(codes).size);
  }
  ok('yaradılma tarixləri etibarlıdır',
    accs.every((a) => !a.createdAt || !isNaN(new Date(a.createdAt).getTime())),
    accs.filter((a) => a.createdAt && isNaN(new Date(a.createdAt).getTime())).map((a) => a.email));

  /* --- nəticələr --- */
  const res = await all('abtr_results', 'id,user_email,date,dim,dim_max,payload');
  console.log('  nəticə: ' + res.length);
  ok('hər nəticənin sahibi mövcud hesabdır',
    res.every((r) => emails.has(low(r.user_email))),
    res.filter((r) => !emails.has(low(r.user_email))).map((r) => r.user_email).slice(0, 5));
  ok('tarixlər etibarlıdır',
    res.every((r) => !isNaN(new Date(r.date).getTime())),
    res.filter((r) => isNaN(new Date(r.date).getTime())).length);
  ok('bal mənfi deyil', res.every((r) => r.dim == null || r.dim >= 0),
    res.filter((r) => r.dim < 0).length);
  ok('bal öz tavanını keçmir',
    res.every((r) => r.dim == null || r.dim_max == null || r.dim <= r.dim_max + 0.05),
    res.filter((r) => r.dim > (r.dim_max || 0) + 0.05).map((r) => ({ d: r.dim, m: r.dim_max })).slice(0, 5));
  {
    const bad = [];
    res.forEach((r) => {
      let p = null; try { p = JSON.parse(r.payload); } catch (e) { bad.push({ id: r.id, why: 'parse' }); return; }
      if (!p || typeof p !== 'object') { bad.push({ id: r.id, why: 'obyekt deyil' }); return; }
      const n = (v) => v == null || (typeof v === 'number' && isFinite(v) && v >= 0);
      if (!n(p.total) || !n(p.correct) || !n(p.wrong) || !n(p.secs)) {
        bad.push({ id: r.id, t: p.total, c: p.correct, w: p.wrong, s: p.secs });
      } else if ((p.correct || 0) + (p.wrong || 0) > (p.total || 0)) {
        bad.push({ id: r.id, why: 'düz+səhv > ümumi', t: p.total, c: p.correct, w: p.wrong });
      }
    });
    ok('sayğaclar mənalıdır (mənfi/NaN/ziddiyyət yoxdur)', bad.length === 0, bad.slice(0, 5));
  }
  {
    const ids = res.map((r) => r.id);
    ok('nəticə id-ləri unikaldır', new Set(ids).size === ids.length, ids.length - new Set(ids).size);
  }

  /* --- abunəliklər --- */
  const subs = await all('abtr_subs', 'email,status,plan_code,period_end');
  console.log('  abunəlik: ' + subs.length);
  ok('hər abunəliyin sahibi mövcud hesabdır',
    subs.every((s) => emails.has(low(s.email))),
    subs.filter((s) => !emails.has(low(s.email))).map((s) => s.email));
  ok('abunəlik statusları tanınandır',
    subs.every((s) => !s.status || ['active', 'cancelled', 'expired', 'trial', 'past_due'].includes(s.status)),
    subs.map((s) => s.status).filter((x, i, a) => a.indexOf(x) === i));

  /* --- maliyyə jurnalı --- */
  const led = await all('abtr_ledger', 'id,kind,user_email,date');
  console.log('  maliyyə yazısı: ' + led.length);
  {
    const ids = led.map((l) => l.id);
    ok('maliyyə yazılarının id-si unikaldır (kvadratik artım yoxdur)',
      new Set(ids).size === ids.length, ids.length - new Set(ids).size);
    const byKind = {};
    led.forEach((l) => { byKind[l.kind] = (byKind[l.kind] || 0) + 1; });
    console.log('    növlər: ' + JSON.stringify(byKind));
  }

  /* --- qlobal açarlar --- */
  const st = await all('abtr_state', 'scope,key,value');
  const globals = st.filter((r) => r.scope === 'global');
  console.log('  qlobal açar: ' + globals.length + ', per-user sətir: ' + (st.length - globals.length));
  {
    const bad = [];
    globals.forEach((r) => {
      const v = r.value;
      if (v == null) return;
      try { JSON.parse(typeof v === 'string' ? v : JSON.stringify(v)); }
      catch (e) { bad.push(r.key); }
    });
    ok('bütün qlobal açarlar etibarlı JSON-dur', bad.length === 0, bad);
  }
  {
    const teacher = globals.find((r) => r.key === 'abtr_teacher');
    let tv = null; try { tv = JSON.parse(teacher ? teacher.value : '{}'); } catch (e) {}
    ok('abtr_teacher OBYEKTDİR (skalyar deyil)',
      tv && typeof tv === 'object' && !Array.isArray(tv), typeof tv);
  }
  {
    const mod = globals.find((r) => r.key === 'abtr_moderation');
    let mv = null; try { mv = JSON.parse(mod ? mod.value : '{}'); } catch (e) {}
    const blocked = []
      .concat((mv && mv.stuBlocked) || [], (mv && mv.tchBlocked) || []);
    ok('bloklanmış hesablar mövcud istifadəçilərdir',
      blocked.every((e) => emails.has(low(e))), blocked.filter((e) => !emails.has(low(e))));
    console.log('    bloklanmış: ' + blocked.length);
  }
  {
    const stu = globals.find((r) => r.key === 'abtr_stuTeacher');
    let mv = null; try { mv = JSON.parse(stu ? stu.value : '{}'); } catch (e) {}
    const pairs = Object.keys(mv || {});
    const bad = pairs.filter((s) => !emails.has(low(s)) || !emails.has(low(mv[s])));
    ok('tələbə→müəllim bağlantılarının hər iki tərəfi mövcuddur', bad.length === 0, bad.slice(0, 5));
    const tchRoles = new Set(accs.filter((a) => a.role === 'teacher').map((a) => low(a.email)));
    const notTeacher = pairs.filter((s) => !tchRoles.has(low(mv[s])));
    ok('bağlantıda «müəllim» tərəfi həqiqətən müəllimdir', notTeacher.length === 0, notTeacher.slice(0, 5));
  }

  /* --- sessiyalar --- */
  const ses = await all('abtr_sessions', 'token,uid,exp');
  const ids = new Set(accs.map((a) => a.id));
  console.log('  sessiya: ' + ses.length);
  ok('hər sessiyanın sahibi mövcud hesabdır',
    ses.every((s) => ids.has(s.uid)), ses.filter((s) => !ids.has(s.uid)).length);
  {
    const expired = ses.filter((s) => s.exp && new Date(s.exp) < new Date());
    console.log('    vaxtı bitmiş (təmizlənə bilər): ' + expired.length);
  }

  console.log('  ' + '─'.repeat(56));
  console.log('  ' + (warn ? pass + ' qaydasında, ' + warn + ' DİQQƏT' : 'hər şey qaydasındadır (' + pass + ')') + '\n');
  process.exit(warn ? 1 : 0);
})().catch((e) => { console.error('XƏTA:', e.message); process.exit(2); });
