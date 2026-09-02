'use strict';
/* =========================================================================
   Env dəyərlərinin təmizlənməsi və yoxlanması
   -------------------------------------------------------------------------
   Açarlar kopyalanarkən tez-tez artıq simvol düşür: sətir sonu, dırnaq,
   boşluq, hətta etiketdən qalan ox (→). HTTP başlığına yalnız ASCII
   qoyula bilər — belə hallarda fetch() anlaşılmaz "ByteString" xətası atır.
   Burada təmizləyib, problemi AYDIN dildə bildiririk.
   ========================================================================= */

function cleanEnv(v) {
  return String(v == null ? '' : v)
    .replace(/[\r\n\t]/g, '')          /* sətir sonları */
    .replace(/^[s"']+/, '')           /* baş boşluq və dırnaqlar */
    .replace(/[s"']+$/, '')           /* son boşluq və dırnaqlar */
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
