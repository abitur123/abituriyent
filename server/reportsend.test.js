'use strict';
/* =========================================================================
   «HESABATI GÖNDƏR» — sistem heç nə göndərmir (15-ci qərar)
   -------------------------------------------------------------------------
   Tapıldı: müəllimin «Hesabatlar» ekranında düymə SMS/E-mail kanalı
   seçdirirdi və klikdən sonra yaşıl qutu yazırdı:
   «Hesabat göndərildi! Valideyn ən güncəl hesabatı aldı.»

   Faktiki `sendReport` yalnız 3.5 saniyəlik bayraq qaldırırdı. Heç nə
   göndərilmirdi: serverdə SMS göndərən kod ÜMUMİYYƏTLƏ yoxdur, `mailer`
   isə yalnız hesab təsdiqi və parol bərpası məktublarını göndərir
   (canlıda provayder də qoşulmayıb: /api/health → mail:"none").

   Bu, «düymə yalan danışır» hallarının ən kəskini idi, çünki mətn ÜÇÜNCÜ
   ŞƏXSİN — valideynin — hesabatı aldığını iddia edirdi.

   Düzəliş: düymə real iş görür (hesabat mətnini panoya kopyalayır), mətn
   isə nə baş verdiyini deyir. Kanal seçimi qalır — müəllim özü göndərir.
   ========================================================================= */

const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\n«Hesabatı göndər» — yalan vəd aradan qaldırılıb');
console.log('──────────────────────────────────────────────────');

const root = path.join(__dirname, '..');
const PANELS = ['Student.dc.html', 'Teacher.dc.html', 'Admin.dc.html'];

/* ---------- serverdə göndərmə yolu YOXDUR (iddianın dayağı) ---------- */
const srvFiles = fs.readdirSync(__dirname).filter((f) => /\.js$/.test(f) && !/\.test\.js$/.test(f));
const srvAll = srvFiles.map((f) => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n');
ok('serverdə SMS göndərən kod yoxdur (vəd buna görə yalan idi)',
  !/\bsms\b/i.test(srvAll.replace(/OTP\/SMS|SMS şablon/gi, '')));
const mailer = fs.readFileSync(path.join(__dirname, 'mailer', 'index.js'), 'utf8');
ok('mailer yalnız iki tranzaksiya məktubu göndərir',
  /sendVerification/.test(mailer) && /sendReset/.test(mailer)
  && !/sendReport|sendNotification/.test(mailer));

/* ---------- hər üç panel ---------- */
for (const f of PANELS) {
  const p = fs.readFileSync(path.join(root, f), 'utf8');

  /* İddia MARKUP-dan (istifadəçiyə görünən yerdən) silinməlidir; həmin
     cümlə kod şərhində sitat kimi qalır — nəyin düzəldildiyini izah edir,
     ona görə şərh sətirləri yoxlamadan çıxarılır. */
  const visible = p.replace(/\/\*[\s\S]*?\*\//g, ' ');
  ok(f + ': «valideyn aldı» iddiası görünən mətndən SİLİNİB',
    visible.indexOf('Hesabat göndərildi! Valideyn ən güncəl hesabatı aldı.') < 0);
  ok(f + ': köhnə cümlə yalnız şərhdə, izah üçün qalıb',
    p.indexOf('Hesabat göndərildi! Valideyn ən güncəl hesabatı aldı.') >= 0);
  ok(f + ': mətn artıq state-dən gəlir (rpSentText)',
    p.indexOf('{{ rpSentText }}') >= 0 && /const rpSentText = /.test(p));
  /* Dəyişəni təyin etmək AZDIR: renderVals obyektinə də düşməlidir, yoxsa
     bağlama boş render olunur (ilk cəhdimdə məhz bu olmuşdu). */
  ok(f + ': rpSentText renderVals obyektində qaytarılır',
    /rpSummary, rpSentText,/.test(p));
  ok(f + ': yeni mətn sistemin göndərdiyini iddia etmir',
    /rpSentText[\s\S]{0,400}panoya köçürüldü/.test(p)
    && !/rpSentText[\s\S]{0,400}göndərildi!/.test(p));

  const h = p.slice(p.indexOf('  sendReport = () => {'), p.indexOf('  _reportText = '));
  ok(f + ': sendReport artıq yalnız bayraq qaldırmır',
    h.indexOf('navigator.clipboard.writeText(txt)') >= 0);
  ok(f + ': kopyalama alınmasa bunu bildirir',
    h.indexOf('rpCopyOk:okCopy') >= 0
    && /rpCopyOk === false[\s\S]{0,160}köçürülmədi/.test(p));
  ok(f + ': hesabat mətni kanal və ünvanla qurulur',
    /_reportText = \(contact\)[\s\S]{0,700}'Kanal: ' \+ kanal/.test(p)
    && /_reportText = \(contact\)[\s\S]{0,700}'Ünvan: ' \+ contact/.test(p));
  ok(f + ': düymə etiketi artıq «göndər» demir',
    p.indexOf('</svg>Hesabatı hazırla</button>') >= 0
    && p.indexOf('</svg>Hesabatı göndər</button>') < 0);
  ok(f + ': kanal seçimi qalır (müəllim özü göndərir)',
    p.indexOf("{id:'sms',label:'SMS (nömrə)'") >= 0);
  ok(f + ': markup strukturu dəyişməyib (yaşıl qutu yerindədir)',
    /background:rgba\(16,185,129,\.12\)[\s\S]{0,400}\{\{ rpSentText \}\}/.test(p));
  /* Student və Admin-də hər iki sc-if EYNİ `rpSent` bayrağına bağlı idi və
     `rpNotSent` renderVals-da ümumiyyətlə yox idi: düymə ilə təsdiq qutusu
     eyni anda görünüb-gizlənirdi. Teacher-də düzgün idi. */
  ok(f + ': düymə ayrıca `rpNotSent` bayrağına bağlıdır',
    p.indexOf('<sc-if value="{{ rpNotSent }}"') >= 0
    && (p.match(/<sc-if value="\{\{ rpSent \}\}"/g) || []).length === 1);
  ok(f + ': rpNotSent renderVals-da verilir',
    p.indexOf('rpNotSent:!this.state.rpSent') >= 0);
  ok(f + ': kart başlığı artıq göndərmə vəd etmir',
    p.indexOf('Valideynə hesabat göndər') < 0
    && p.indexOf('Ən güncəl hesabatı SMS və ya e-mail ilə göndər') < 0
    && p.indexOf('Hesabatı hazırlayın və seçdiyiniz kanalla özünüz göndərin') >= 0);
}

console.log('──────────────────────────────────────────────────');
console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
if (fail) process.exit(1);
