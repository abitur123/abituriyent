/* =========================================================================
   QA izlərinin təmizlənməsi
   -------------------------------------------------------------------------
   Audit zamanı yaradılan test hesabları və onların bütün izləri silinir.
   Naxış DAR tutulub: yalnız `qa.*@abituriyent.test` hesabları və məhz
   onlara bağlı sətirlər. Real istifadəçilərə toxunmur.

   Defolt rejim QURU İŞLƏMƏdir — nə siləcəyini yazır, amma silmir.
   Həqiqətən silmək üçün:  node audit/qa-cleanup.js --apply
   ========================================================================= */

const sb = require('../server/db-supabase.js');

const K = process.env.SUPABASE_SERVICE_ROLE_KEY;
const RH = { apikey: K, Authorization: 'Bearer ' + K, 'Accept-Profile': 'abtr' };
const WH = { apikey: K, Authorization: 'Bearer ' + K, 'Content-Type': 'application/json',
  'Content-Profile': 'abtr', 'Accept-Profile': 'abtr', Prefer: 'return=minimal' };

const APPLY = process.argv.indexOf('--apply') >= 0;
const low = (v) => String(v == null ? '' : v).trim().toLowerCase();
/* Hesab naxışı QƏSDƏN dardır — «[QA]» adı tək başına kifayət etmir, çünki
   real istifadəçi adında təsadüfən belə yazı ola bilər. */
const QA_EMAIL = /^qa\.[a-z0-9]*@abituriyent\.test$/i;

let del = 0, kept = 0;

async function wipe(path, label) {
  if (!APPLY) { console.log('  [quru] ' + label); return; }
  await sb._rest(path, { method: 'DELETE', headers: WH });
  console.log('  silindi: ' + label);
}

/* Səhifələnmiş oxu — 1000 sətir limitindən yuxarı da tutulsun */
async function all(table, select) {
  const out = [];
  for (let off = 0; ; off += 1000) {
    const rows = await sb._rest('/' + table + '?select=' + select
      + '&limit=1000&offset=' + off, { headers: RH });
    if (!rows || !rows.length) break;
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

(async () => {
  console.log(APPLY ? '\n=== SİLİNİR ===\n' : '\n=== QURU İŞLƏMƏ (heç nə silinmir) ===\n');

  const accs = await sb.loadAccounts();
  const list = Array.isArray(accs) ? accs : Object.values(accs || {});
  const qa = list.filter((a) => QA_EMAIL.test(String(a.email || '')));
  kept = list.length - qa.length;
  if (!qa.length) { console.log('QA hesabı yoxdur — təmizlənəsi bir şey qalmayıb.\n'); return; }

  console.log('Silinəcək hesablar (' + qa.length + '), toxunulmayan: ' + kept);
  qa.forEach((a) => console.log('  ' + (a.role || '?').padEnd(8) + a.email));
  console.log('');

  const emails = new Set(qa.map((a) => low(a.email)));
  const ids = new Set(qa.map((a) => a.id));
  const inList = (arr) => '(' + arr.map((x) => '"' + x + '"').join(',') + ')';

  /* 1. nəticələr */
  const res = await all('abtr_results', 'id,user_email');
  const hit1 = res.filter((r) => emails.has(low(r.user_email)));
  console.log('nəticə: ' + hit1.length + ' / ' + res.length);
  if (hit1.length) await wipe('/abtr_results?user_email=in.' + inList([...emails]),
    hit1.length + ' nəticə');

  /* 2. sessiyalar */
  const ses = await all('abtr_sessions', 'token,uid');
  const hit2 = ses.filter((s) => ids.has(s.uid));
  console.log('sessiya: ' + hit2.length + ' / ' + ses.length);
  if (hit2.length) await wipe('/abtr_sessions?uid=in.' + inList([...ids]),
    hit2.length + ' sessiya');

  /* 3. abunəliklər */
  const subs = await all('abtr_subs', 'email');
  const hit3 = subs.filter((s) => emails.has(low(s.email)));
  console.log('abunəlik: ' + hit3.length + ' / ' + subs.length);
  if (hit3.length) await wipe('/abtr_subs?email=in.' + inList([...emails]),
    hit3.length + ' abunəlik');

  /* 4. maliyyə jurnalı */
  const led = await all('abtr_ledger', 'id,kind,user_email');
  const hit4 = led.filter((l) => emails.has(low(l.user_email)));
  console.log('maliyyə yazısı: ' + hit4.length + ' / ' + led.length);
  if (hit4.length) await wipe('/abtr_ledger?user_email=in.' + inList([...emails]),
    hit4.length + ' maliyyə yazısı');

  /* 5. per-user state sətirləri */
  const st = await all('abtr_state', 'scope,key');
  const hit5 = st.filter((r) => ids.has(String(r.scope)));
  console.log('state sətri: ' + hit5.length + ' / ' + st.length);
  if (hit5.length) await wipe('/abtr_state?scope=in.' + inList([...ids]),
    hit5.length + ' state sətri');

  /* 6. qlobal açarların içindəki QA qeydləri */
  const GLOBALS = ['abtr_joinReqs', 'abtr_stuTeacher', 'abtr_users'];
  for (const key of GLOBALS) {
    const rows = await sb._rest('/abtr_state?select=value&scope=eq.global&key=eq.' + key, { headers: RH });
    if (!rows || !rows[0]) continue;
    let v = null;
    try { v = JSON.parse(rows[0].value); } catch (e) { continue; }
    let out = v, n = 0;
    if (Array.isArray(v)) {
      out = v.filter((x) => {
        const s = JSON.stringify(x || '');
        const bad = QA_EMAIL.test(String((x && (x.email || x.user || x.teacher)) || ''))
          || [...emails].some((e) => s.toLowerCase().indexOf(e) >= 0);
        if (bad) n++;
        return !bad;
      });
    } else if (v && typeof v === 'object') {
      out = {};
      Object.keys(v).forEach((k) => {
        const bad = emails.has(low(k)) || emails.has(low(v[k]));
        if (bad) n++; else out[k] = v[k];
      });
    }
    console.log(key + ': ' + n + ' QA qeydi');
    if (!n) continue;
    if (!APPLY) { console.log('  [quru] ' + key + ' təmizlənəcək'); continue; }
    await sb._rest('/abtr_state?on_conflict=scope,key', { method: 'POST',
      headers: Object.assign({}, WH, { Prefer: 'resolution=merge-duplicates' }),
      body: JSON.stringify([{ scope: 'global', key: key, value: JSON.stringify(out) }]) });
    console.log('  təmizləndi: ' + key);
  }

  /* 7. hesabların özü — ƏN SONDA */
  console.log('hesab: ' + qa.length);
  for (const a of qa) {
    await wipe('/abtr_accounts?id=eq.' + encodeURIComponent(a.id), 'hesab ' + a.email);
  }

  console.log(APPLY ? '\nTəmizləndi.\n'
    : '\nHeç nə silinmədi. Silmək üçün: node audit/qa-cleanup.js --apply\n');
})().catch((e) => { console.error('XƏTA:', e.message); process.exit(1); });
