/* Test hesablarını silir (yalnız verilmiş naxışa uyğun olanları). */
const store = require('../server/store');
const PATTERN = new RegExp(process.env.DEL_PATTERN || '^$');

(async () => {
  await store.hydrate(null);
  const hit = Object.values(store.accounts()).filter((a) => PATTERN.test(String(a.email || '')));
  if (!hit.length) { console.log('silinəsi hesab yoxdur'); return; }
  const sb = store.sb;
  for (const a of hit) {
    const path = '/abtr_accounts?id=eq.' + encodeURIComponent(a.id);
    try {
      await sb._rest(path, { method: 'DELETE', headers: {
        apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: 'Bearer ' + process.env.SUPABASE_SERVICE_ROLE_KEY,
        'Content-Type': 'application/json',
        'Content-Profile': 'abtr', 'Accept-Profile': 'abtr',
        Prefer: 'return=minimal' } });
      console.log('  silindi: ' + a.email + ' (' + a.role + ')');
    } catch (e) { console.log('  XƏTA ' + a.email + ': ' + e.message); }
  }
})();
