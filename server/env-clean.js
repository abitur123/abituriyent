'use strict';
/* =========================================================================
   Env dəyərlərinin təmizlənməsi və yoxlanması
   -------------------------------------------------------------------------
   Açarlar kopyalanarkən tez-tez artıq simvol düşür: sətir sonu, dırnaq,
   boşluq, hətta etiketdən qalan ox (→). HTTP başlığına yalnız ASCII
   qoyula bilər — belə hallarda fetch() anlaşılmaz "ByteString" xətası atır.
   Burada təmizləyib, problemi AYDIN dildə bildiririk.

   ⚠ DİQQƏT — aşağıdakı simvol sinifi DƏQİQ olmalıdır.
   Bir dəfə \s (boşluq) əvəzinə s (hərf) yazılmışdı və Supabase açarının
   baştakı "s" silinirdi (sb_secret_… → b_secret_…) — canlı bazanın
   bağlantısı qırıldı. Dəyişiklikdən sonra mütləq işə salın:
       node server/env-clean.test.js
   ========================================================================= */

/* Kənarlardan silinən: boşluq növləri və dırnaqlar. HƏRF SİLİNMİR. */
const EDGE_CHARS = ['\\s', '"', "'"].join('');
const LEAD_RE = new RegExp('^[' + EDGE_CHARS + ']+');
const TRAIL_RE = new RegExp('[' + EDGE_CHARS + ']+$');

function cleanEnv(v) {
  return String(v == null ? '' : v)
    .replace(/[\r\n\t]/g, '')   /* sətir sonları — hər yerdən */
    .replace(LEAD_RE, '')       /* baş: boşluq və dırnaqlar */
    .replace(TRAIL_RE, '')      /* son: boşluq və dırnaqlar */
    .trim();
}

/* Email üçün ayrıca: bucaqlı mötərizələr də silinir.
   Yalnız burada — çünki MAIL_FROM kimi dəyərlərdə <...> qanunidir. */
function cleanEmailEnv(v) {
  return cleanEnv(v).replace(/^<+/, '').replace(/>+$/, '').trim().toLowerCase();
}

/* HTTP başlığında istifadə oluna bilməyən ilk simvolu tap */
function firstBadChar(s) {
  const str = String(s || '');
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c > 126 || c < 33) return { index: i, code: c, char: str[i] };
  }
  return null;
}

function describeBad(name, bad) {
  return name + ' dəyərində yararsız simvol var: ' + (bad.index + 1) +
    '-ci mövqedə U+' + bad.code.toString(16).toUpperCase().padStart(4, '0') +
    (bad.code === 8594 ? ' (→ ox işarəsi)' : bad.code === 32 ? ' (boşluq)' : '') +
    ' — açar səhv kopyalanıb (etiket, ox və ya boşluq düşüb). ' +
    'Supabase-də açarın yanındakı kopyalama düyməsindən istifadə edin.';
}

module.exports = { cleanEnv, cleanEmailEnv, firstBadChar, describeBad };
