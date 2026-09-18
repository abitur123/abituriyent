'use strict';
/* =========================================================================
   SUAL BANKI İMPORTU — ZIP paketlərindən
   -------------------------------------------------------------------------
   İstifadə:
     node server/import-qbank.js --dir="C:/.../platdorma ucun" --dry-run
     node server/import-qbank.js --dir="C:/.../platdorma ucun"
     node server/import-qbank.js paket1.zip paket2.zip --no-wipe

   Bayraqlar:
     --dry-run   heç nə silinmir/yazılmır — yalnız nə olacağı göstərilir
     --no-wipe   mövcud suallar qalır, yenilər üstünə əlavə olunur
     --dir=YOL   qovluqdakı bütün .zip faylları

   VACİB — bu layihədə suallar üçün SQL cədvəli YOXDUR:
   bütün bank `abtr_state` cədvəlində `abtr_qbank` açarının JSON massividir.
   Ona görə «FK sırası ilə sil / sequence sıfırla» burada mənasızdır;
   ekvivalenti həmin açarın dəyərini əvəz etməkdir. Hesablar, sessiyalar,
   nəticələr, abunəliklər, maliyyə açarlarına TOXUNULMUR.

   ATOMİKLİK barədə dürüst qeyd: Supabase rejimində bank və paketlər BİR
   `saveState` sorğusunda (tək upsert paketi) yazılır — yəni yazma bölünmür.
   Amma şəkillər ondan ƏVVƏL Storage-ə yüklənir və onlar geri qaytarılmır;
   yazma uğursuz olsa, bank toxunulmamış qalır (köhnə dəyər yerindədir) və
   yüklənmiş şəkillər sadəcə istinadsız qalır. Tam çoxmərhələli tranzaksiya
   bu arxitekturada mümkün deyil — bunu vəd etmirəm.
   ========================================================================= */

const fs = require('fs');
const path = require('path');
const os = require('os');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..');

/* ---------- .env.local (server özü onu yükləmir) ---------- */
(function loadEnv() {
  for (const f of ['.env.local', '.env']) {
    let raw = null;
    try { raw = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { continue; }
    for (const line of raw.split(/\r?\n/)) {
      const i = line.indexOf('=');
      if (i <= 0 || line.trim().startsWith('#')) continue;
      const k = line.slice(0, i).trim();
      if (process.env[k] === undefined) process.env[k] = line.slice(i + 1).trim();
    }
  }
})();

const sb = require('./db-supabase');
const store = require('./store');
const uploads = require('./uploads');

/* ---------- arqumentlər ---------- */
const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const val = (f) => { const a = argv.find((x) => x.startsWith(f + '=')); return a ? a.slice(f.length + 1) : null; };

const DRY = has('--dry-run');
const NO_WIPE = has('--no-wipe');
const DIR = val('--dir');
let ZIPS = argv.filter((a) => /\.zip$/i.test(a) && !a.startsWith('--'));
if (DIR) {
  ZIPS = ZIPS.concat(fs.readdirSync(DIR).filter((f) => /\.zip$/i.test(f)).map((f) => path.join(DIR, f)));
}
if (!ZIPS.length && require.main === module) {
  console.error('Paket verilmədi. Nümunə: node server/import-qbank.js --dir="C:/paketler" --dry-run');
  process.exit(1);
}

/* ---------- uyğunluq cədvəlləri ---------- */
const SUBJ = {
  'riyaziyyat': 'math', 'fizika': 'phys', 'kimya': 'chem', 'biologiya': 'bio',
  'coğrafiya': 'geo', 'tarix': 'hist', 'azərbaycan dili': 'az', 'ədəbiyyat': 'lit',
  'ingilis dili': 'eng', 'rus dili': 'rus', 'informatika': 'inf'
};

/* Azərbaycan «İ» hərfi: JS-də 'İ'.toLowerCase() adi 'i' deyil, 'i' + U+0307
   (birləşən nöqtə) verir. Normalizasiya olmasa «KİMYA» və ya «İnformatika»
   cədvəldə TAPILMIR və suallar xəta ilə atılır. */
const norm = (s) => String(s || '').toLowerCase().replace(/̇/g, '').trim();
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

const subjCode = (name) => SUBJ[norm(name)] || null;

/* Qrup: exam.group (1/4) + İnformatika varsa I-Ri */
function groupOf(examGroup, codes) {
  const g = String(examGroup === undefined || examGroup === null ? '' : examGroup).trim();
  if (codes.includes('inf')) return 'I-Ri';
  if (g === '1' || g === 'I') return 'I';
  if (g === '2' || g === 'II') return 'II';
  if (g === '3' || g === 'III') return 'III';
  if (g === '4' || g === 'IV') return 'IV';
  if (codes.includes('bio')) return 'IV';
  return 'I';
}

/* Sualın kimliyi. Test kitabçasında hər testin nömrələri 1–20 təkrarlanır,
   ona görə test başlığı da açarın bir hissəsidir — yoxsa eyni nömrəli
   suallar «təkrar» sayılıb atılır. */
const uniqKey = (pkg, code, test, number) => pkg + '|' + code + '|' + (test || '') + '|' + number;

/* Variant hərfi → indeks; açıq sualda mətn cavabı. */
function answerOf(raw, opts) {
  const has = !(raw === null || raw === undefined || String(raw).trim() === '');
  if (!has) return { hasKey: false, correct: null, ans: '' };
  const L = String(raw).trim().toUpperCase();
  const i = LETTERS.indexOf(L);
  if (i >= 0 && i < opts.length) return { hasKey: true, correct: i, ans: '' };
  return { hasKey: true, correct: null, ans: String(raw).trim() };
}

/* ---------- ZIP açılması (asılılıq yoxdur — Expand-Archive/unzip) ---------- */
function unzip(zip, dest) {
  fs.mkdirSync(dest, { recursive: true });
  if (process.platform === 'win32') {
    cp.execFileSync('powershell', ['-NoProfile', '-Command',
      'Expand-Archive -LiteralPath "' + zip + '" -DestinationPath "' + dest + '" -Force'], { stdio: 'pipe' });
  } else {
    cp.execFileSync('unzip', ['-o', '-q', zip, '-d', dest], { stdio: 'pipe' });
  }
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  return walk(dest);
}

/* ---------- JSON-un üç forması ---------- */
function groupsOf(j) {
  const out = [];
  const topSubj = (j.exam && j.exam.subject) || j.subject || '';
  if (Array.isArray(j.questions)) out.push({ subject: topSubj, questions: j.questions });
  for (const s of (j.sections || [])) out.push({ subject: s.subject || topSubj, questions: s.questions || [] });
  for (const t of (j.tests || [])) out.push({ subject: t.subject || topSubj, questions: t.questions || [], test: t.test_title || '' });
  return out;
}

/* ---------- şəkil yükləmə (deduplikasiya hash ilə) ---------- */
const imgCache = new Map();
const pendingUploads = [];
async function putImage(file) {
  const mime = MIME[path.extname(file).toLowerCase()];
  if (!mime) return { ok: false, err: 'unsupported_ext', file };
  const buf = fs.readFileSync(file);
  /* Keş açarı MƏZMUN hash-idir: «ad + ölçü» olsaydı, eyni adlı iki fərqli
     şəkil (paketlər arasında) bir-birini əvəz edərdi. */
  const key = require('crypto').createHash('sha256').update(buf).digest('hex');
  if (imgCache.has(key)) return imgCache.get(key);
  if (DRY) { const u = { ok: true, url: '(dry-run)', bytes: buf.length }; imgCache.set(key, u); return u; }
  const r = uploads.saveDataUrl('data:' + mime + ';base64,' + buf.toString('base64'));
  if (r.ok && r.pending) pendingUploads.push(r.pending);
  imgCache.set(key, r);
  return r;
}

/* ========================================================================= */
async function main() {
  const REMOTE = sb.configured();
  const warn = [];
  const errs = [];

  console.log('\n══════════════════════════════════════════════════════════');
  console.log('  SUAL BANKI İMPORTU' + (DRY ? '   [DRY-RUN — heç nə yazılmır]' : ''));
  console.log('  Baza: ' + (REMOTE ? 'Supabase (uzaq)' : 'yerli fayl — ' + store.DB_FILE));
  console.log('  Rejim: ' + (NO_WIPE ? 'ƏLAVƏ ET (--no-wipe)' : 'TAM ƏVƏZ ET'));
  console.log('══════════════════════════════════════════════════════════\n');

  /* ---------- 1) mövcud vəziyyəti oxu ---------- */
  let curBank = [];
  let admin = {};
  if (REMOTE) {
    const st = await sb.loadState(null);
    try { curBank = JSON.parse(st.global['abtr_qbank'] || '[]'); } catch (e) { curBank = []; }
    try { admin = JSON.parse(st.global['abtr_admin'] || '{}'); } catch (e) { admin = {}; }
  } else {
    store.load();
    curBank = store.readJSON('abtr_qbank', [], null, false) || [];
    admin = store.readJSON('abtr_admin', {}, null, false) || {};
  }
  if (!Array.isArray(curBank)) curBank = [];
  const oldPkgs = Array.isArray(admin.admPkgs) ? admin.admPkgs : [];
  console.log('Mövcud bank: ' + curBank.length + ' sual | paket: ' + oldPkgs.length
    + ' | köhnə adminQList: ' + ((admin.adminQList || []).length) + '\n');

  /* ---------- 2) EHTİYAT NÜSXƏ (silmədən əvvəl, həmişə) ---------- */
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const bkDir = path.join(ROOT, 'backups');
  const bkFile = path.join(bkDir, 'backup_' + stamp + '.json');
  if (!DRY) {
    fs.mkdirSync(bkDir, { recursive: true });
    fs.writeFileSync(bkFile, JSON.stringify({
      savedAt: new Date().toISOString(),
      source: REMOTE ? 'supabase' : store.DB_FILE,
      abtr_qbank: curBank,
      abtr_admin_admPkgs: oldPkgs,
      abtr_admin_adminQList: admin.adminQList || []
    }, null, 1), 'utf8');
    console.log('Ehtiyat nüsxə: ' + bkFile + '  (' + (fs.statSync(bkFile).size / 1024).toFixed(1) + ' KB)\n');
  } else {
    console.log('Ehtiyat nüsxə yazılacaqdı: ' + bkFile + '\n');
  }

  /* ---------- 3) paketləri oxu ---------- */
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'abtr-import-'));
  const bySubj = {};
  const newQ = [];
  const newPkgs = [];
  const seen = new Set();                      /* unikallıq: paket + fənn + nömrə */
  let seq = 0;
  let imgOk = 0, imgFail = 0, noKey = 0, dupSkip = 0;

  for (const zip of ZIPS) {
    const pkgName = path.basename(zip).replace(/\.zip$/i, '').replace(/_paket$/i, '');
    let files;
    try { files = unzip(zip, path.join(tmpRoot, pkgName)); }
    catch (e) { errs.push(pkgName + ': ZIP açılmadı — ' + e.message); continue; }

    const jsons = files.filter((f) => /\.json$/i.test(f));
    const imgs = files.filter((f) => /\.(png|jpe?g|webp|gif)$/i.test(f));
    const pdfs = files.filter((f) => /\.pdf$/i.test(f));
    if (pdfs.length) warn.push(pkgName + ': ' + pdfs.length + ' PDF import EDİLMƏDİ (yükləmə modulu PDF qəbul etmir — arxivdə qalır)');
    if (!jsons.length) { errs.push(pkgName + ': JSON tapılmadı'); continue; }

    const imgByName = new Map();
    for (const f of imgs) imgByName.set(path.basename(f).toLowerCase(), f);

    const pkgQIds = [];
    const pkgSubjs = [];
    const slots = {};
    let exam = {};

    for (const jf of jsons) {
      let j;
      try { j = JSON.parse(fs.readFileSync(jf, 'utf8')); }        /* readFileSync utf8 → UTF-8 qorunur */
      catch (e) { errs.push(pkgName + '/' + path.basename(jf) + ': JSON oxunmadı — ' + e.message); continue; }
      exam = j.exam || exam;

      for (const g of groupsOf(j)) {
        const code = subjCode(g.subject);
        if (!code) { errs.push(pkgName + ': tanınmayan fənn «' + g.subject + '» — ' + (g.questions || []).length + ' sual ATILDI'); continue; }
        if (!pkgSubjs.includes(code)) pkgSubjs.push(code);

        for (const q of (g.questions || [])) {
          /* Unikallıq «paket + fənn + nömrə»dir, AMMA test kitabçasında
             (tests forması) hər testin nömrələri 1–20 təkrarlanır — test
             başlığı olmasa 5 testin 4-ü «təkrar» sayılıb ATILIRDI (ölçüldü:
             550 sualdan 80-i itirdi). Ona görə test başlığı da açardadır. */
          const uniq = uniqKey(pkgName, code, g.test, q.number);
          if (seen.has(uniq)) { dupSkip++; continue; }
          seen.add(uniq);

          /* şəkil */
          let imageUrl = '';
          if (q.image) {
            const f = imgByName.get(path.basename(String(q.image)).toLowerCase());
            if (!f) { warn.push(pkgName + ' #' + q.number + ': şəkil tapılmadı — ' + q.image); }
            else {
              const r = await putImage(f);
              if (r.ok) { imageUrl = r.url; imgOk++; }
              else { imgFail++; errs.push(pkgName + ' #' + q.number + ': şəkil yüklənmədi — ' + r.err); }
            }
          } else if (q.has_image) {
            warn.push(pkgName + ' #' + q.number + ': has_image=true, amma fayl göstərilməyib');
          }

          /* variantlar + düzgün cavab */
          const opts = [];
          if (q.options && typeof q.options === 'object') {
            for (const L of LETTERS) if (q.options[L] !== undefined && q.options[L] !== null) opts.push(String(q.options[L]));
          }
          const { hasKey, correct, ans } = answerOf(q.correct_answer, opts);
          if (!hasKey) noKey++;

          seq++;
          const item = {
            id: 'Q' + String(seq).padStart(5, '0'),
            subj: code,
            /* Mənbədə «multiple_choice» olub variantı olmayan sual əslində
               nömrələnmiş ifadələrdən seçim tələb edən KODLU sualdır (canlıda
               5 belə sual variantsız «qapalı» kimi düşmüşdü). */
            type: q.type === 'open' ? 'written' : (opts.length >= 2 ? 'closed' : 'coded'),
            qAz: String(q.text || ''),
            qRu: '',
            opts: opts,
            topic: g.test || (exam.title || ''),
            diff: 'medium',
            author: 'İmport',
            status: 'approved',
            created: new Date().toISOString().slice(0, 10),
            /* mənbənin izi — unikallıq «paket + fənn + nömrə» üçlüyüdür */
            pkg: pkgName,
            srcNo: q.number
          };
          if (correct !== null) item.correct = correct;
          if (ans) item.ans = ans;
          if (!hasKey) item.noKey = true;                   /* «cavab açarı yoxdur» işarəsi */
          if (imageUrl) item.image = imageUrl;
          if (q.note !== undefined && q.note !== null && String(q.note).trim() !== '') {
            item.note = String(q.note).trim();              /* AYRICA sahə — sual mətninə qoşulmur */
          }

          newQ.push(item);
          pkgQIds.push(item.id);
          bySubj[code] = (bySubj[code] || 0) + 1;
          slots[code] = (slots[code] || 0) + 1;
        }
      }
    }

    if (!pkgQIds.length) { warn.push(pkgName + ': sual çıxmadı, paket yaradılmadı'); continue; }
    const grp = groupOf(exam.group, pkgSubjs);
    newPkgs.push({
      id: 'imp-' + grp + '-' + Date.now() + '-' + newPkgs.length,
      no: '#' + String(newPkgs.length + 1).padStart(3, '0'),
      name: (exam.title ? exam.title + ' — ' : '') + pkgName,
      group: grp, part: 'main',
      questions: pkgQIds.length, targetTotal: pkgQIds.length,
      slots: slots, mode: 'auto', qIds: pkgQIds,
      hours: 3, points: 400,
      easy: 0, med: 100, hard: 0,
      subjIds: pkgSubjs,
      price: 0, isFree: true,
      status: 'ready', published: false, active: false,      /* dərc qərarı admindədir */
      created: new Date().toISOString().slice(0, 10),
      source: 'ZIP importu: ' + path.basename(zip)
    });
  }

  /* ---------- 4) yekun bank ---------- */
  const finalBank = NO_WIPE ? curBank.concat(newQ) : newQ;
  const deleted = NO_WIPE ? 0 : curBank.length;

  /* Köhnə paketlərin qIds-i silinən suallara işarə edir — dərcdən çıxarılır */
  const keptOld = oldPkgs.map((p) => ({ ...p, published: false, active: false,
    source: (p.source || '') + ' [bank əvəz olunduğu üçün dərcdən çıxarıldı]' }));
  const finalPkgs = NO_WIPE ? oldPkgs.concat(newPkgs) : newPkgs.concat(keptOld);

  const bankStr = JSON.stringify(finalBank);
  const adminOut = { ...admin, admPkgs: finalPkgs };
  delete adminOut.adminQList;                    /* köhnə qalıq — təsdiqlə təmizlənir */
  delete adminOut.adminUsers;                    /* server oxunuşda özü qurur */
  const adminStr = JSON.stringify(adminOut);

  const HEAVY_MAX = 4 * 1024 * 1024;
  if (bankStr.length > HEAVY_MAX) errs.push('abtr_qbank həddi aşır: ' + (bankStr.length / 1048576).toFixed(2) + ' MB > 4 MB');

  /* ---------- 5) yazma ---------- */
  if (!DRY && !errs.length) {
    if (pendingUploads.length) {
      const res = await Promise.allSettled(pendingUploads);
      const bad = res.filter((x) => x.status === 'rejected');
      if (bad.length) { errs.push(bad.length + ' şəkil Storage-ə yazılmadı — bank YAZILMADI'); }
    }
  }
  let wrote = false;
  if (DRY) {
    console.log('[dry-run] yazma atlandı.\n');
  } else if (errs.length) {
    console.log('XƏTA var — heç nə yazılmadı, bank toxunulmadı.\n');
  } else {
    if (REMOTE) {
      await sb.saveState([
        { scope: 'global', key: 'abtr_qbank', value: bankStr },
        { scope: 'global', key: 'abtr_admin', value: adminStr }
      ]);
    } else {
      store.writeJSON('abtr_qbank', finalBank, null, false);
      store.writeJSON('abtr_admin', adminOut, null, false);
      store.flushNow();
    }
    wrote = true;
  }

  /* ---------- 6) hesabat ---------- */
  const line = '──────────────────────────────────────────────────────────';
  console.log(line);
  console.log('  HESABAT' + (DRY ? '  (nə olacağı — heç nə dəyişmədi)' : ''));
  console.log(line);
  console.log('  Silinən sual        : ' + deleted);
  console.log('  İdxal olunan paket  : ' + newPkgs.length + ' / ' + ZIPS.length);
  console.log('  İdxal olunan sual   : ' + newQ.length);
  for (const k of Object.keys(bySubj).sort()) console.log('      · ' + k.padEnd(6) + bySubj[k]);
  console.log('  Bankda yekun sual   : ' + finalBank.length + '  (' + (bankStr.length / 1024).toFixed(1) + ' KB)');
  console.log('  Köçürülən şəkil     : ' + imgOk + (imgFail ? '  (uğursuz: ' + imgFail + ')' : ''));
  console.log('  Cavab açarı YOX     : ' + noKey + ' sual  → «noKey» işarəsi ilə saxlanıldı');
  if (dupSkip) console.log('  Təkrar (atıldı)     : ' + dupSkip);
  console.log('  Yazıldı             : ' + (wrote ? 'BƏLİ' : 'XEYR'));
  console.log(line);
  if (warn.length) { console.log('  XƏBƏRDARLIQ (' + warn.length + '):'); warn.slice(0, 40).forEach((w) => console.log('   ! ' + w)); }
  if (errs.length) { console.log('  XƏTA (' + errs.length + '):'); errs.slice(0, 40).forEach((e) => console.log('   ✗ ' + e)); }
  if (noKey) {
    console.log('\n  QEYD: açarsız sual daxil olan imtahan serverdə qiymətləndirilə');
    console.log('  bilmir — nəticə «yoxlanılmamış» qalır. Açarları admin panelindən');
    console.log('  doldurduqca həmin suallar avtomatik qiymətlənəcək.');
  }
  console.log('');

  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (e) {}
  if (errs.length) process.exit(1);
}

module.exports = { subjCode, groupOf, groupsOf, uniqKey, answerOf, SUBJ, LETTERS };

if (require.main === module) {
  main().catch((e) => { console.error('\nXƏTA: ' + (e && e.stack || e)); process.exit(1); });
}
