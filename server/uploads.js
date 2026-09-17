'use strict';
/* =========================================================================
   Yükləmələr — şəkil/audio diskdə, bazada yalnız URL
   -------------------------------------------------------------------------
   Əvvəl: base64 data-URL → abtr_admin blobu → db.json şişirdi.
   İndi:  fayl server/data/uploads/ altında, bazaya `/uploads/<hash>.png` yazılır.

   Frontend dəyişmir: <img src> həm data-URL, həm adi URL qəbul edir.
   abtr-upload.js data-URL-ləri yazıdan ƏVVƏL yükləyib URL ilə əvəz edir.
   ========================================================================= */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { config } = require('./config');
const sb = require('./db-supabase');

const DIR = process.env.ABTR_DATA_DIR
  ? path.join(path.resolve(process.env.ABTR_DATA_DIR), 'uploads')
  : path.join(__dirname, 'data', 'uploads');

const EXT = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/jpg': '.jpg',
  'image/gif': '.gif', 'image/webp': '.webp', 'image/svg+xml': '.svg',
  'audio/mpeg': '.mp3', 'audio/mp3': '.mp3', 'audio/wav': '.wav',
  'audio/ogg': '.ogg', 'audio/webm': '.weba', 'audio/mp4': '.m4a'
};

const MIME_OF_EXT = Object.keys(EXT).reduce((m, k) => { if (!m[EXT[k]]) m[EXT[k]] = k; return m; }, {});

function ensureDir() { try { fs.mkdirSync(DIR, { recursive: true }); } catch (e) {} }
ensureDir();

/* SVG XSS riski daşıyır — yalnız raster və audio qəbul edirik */
const ALLOWED = new Set(Object.keys(EXT).filter((m) => m !== 'image/svg+xml'));

/* data:image/png;base64,AAA... → { ok, url, bytes } */
function saveDataUrl(dataUrl) {
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(String(dataUrl || ''));
  if (!m) return { ok: false, err: 'not_data_url' };
  const mime = m[1].toLowerCase();
  if (!ALLOWED.has(mime)) return { ok: false, err: 'unsupported_type', mime };

  let buf;
  try { buf = Buffer.from(m[2], 'base64'); } catch (e) { return { ok: false, err: 'bad_base64' }; }
  if (!buf.length) return { ok: false, err: 'empty' };
  if (buf.length > config.UPLOAD_MAX_BYTES) {
    return { ok: false, err: 'too_large', bytes: buf.length, max: config.UPLOAD_MAX_BYTES };
  }
  if (!sniffOk(buf, mime)) return { ok: false, err: 'content_mismatch' };

  /* məzmun hash-i → eyni fayl iki dəfə saxlanmır (deduplikasiya) */
  const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 32);
  const name = hash + (EXT[mime] || '.bin');

  /* Supabase Storage (Vercel) — fayl sistemi müvəqqətidir */
  if (sb.configured()) {
    return { ok: true, pending: sb.uploadFile(name, buf, mime), url: sb.publicUrl(name), bytes: buf.length, mime };
  }

  const full = path.join(DIR, name);
  try {
    if (!fs.existsSync(full)) fs.writeFileSync(full, buf);
  } catch (e) {
    return { ok: false, err: 'write_failed' };
  }
  return { ok: true, url: '/uploads/' + name, bytes: buf.length, mime };
}

/* Magic-byte yoxlaması — uzantı/mime saxtalaşdırıla bilər */
function sniffOk(buf, mime) {
  const b = buf;
  const is = (...sig) => sig.every((v, i) => b[i] === v);
  if (mime === 'image/png') return is(0x89, 0x50, 0x4e, 0x47);
  if (mime === 'image/jpeg' || mime === 'image/jpg') return is(0xff, 0xd8, 0xff);
  if (mime === 'image/gif') return is(0x47, 0x49, 0x46);
  if (mime === 'image/webp') return is(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45;

  /* AUDIO — əvvəl burada `return true` idi: `audio/mpeg` adı ilə
     İSTƏNİLƏN bayt (məsələn HTML) qəbul olunurdu. Brauzer onu icra
     etmirdi (cavab `Content-Type: audio/*` + `nosniff` ilə gedir),
     amma server öz diskində saxta məzmun saxlayırdı. İndi hər audio
     tipi öz imzası ilə yoxlanılır. */
  const at = (i, ...sig) => sig.every((v, k) => b[i + k] === v);
  if (mime === 'audio/mpeg' || mime === 'audio/mp3') {
    if (is(0x49, 0x44, 0x33)) return true;                 /* ID3 teqi */
    return b[0] === 0xff && (b[1] & 0xe0) === 0xe0;        /* frame sync */
  }
  if (mime === 'audio/wav') return is(0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x41, 0x56, 0x45);
  if (mime === 'audio/ogg') return is(0x4f, 0x67, 0x67, 0x53);
  if (mime === 'audio/mp4') return at(4, 0x66, 0x74, 0x79, 0x70);   /* ....ftyp */
  if (mime === 'audio/webm') return is(0x1a, 0x45, 0xdf, 0xa3);

  /* Siyahıda olmayan tip ALLOWED-dan onsuz da keçmir */
  return false;
}

/* Fayl oxu (statik xidmət) — path traversal bağlıdır */
function resolve(name) {
  const clean = path.basename(String(name || ''));
  if (!/^[a-f0-9]{32}\.[a-z0-9]{2,5}$/i.test(clean)) return null;
  const full = path.join(DIR, clean);
  if (!full.startsWith(DIR)) return null;
  if (!fs.existsSync(full)) return null;
  return { path: full, mime: MIME_OF_EXT[path.extname(clean).toLowerCase()] || 'application/octet-stream' };
}

function stats() {
  if (sb.configured()) return { count: -1, bytes: -1, backend: 'supabase' };
  try {
    const files = fs.readdirSync(DIR);
    let bytes = 0;
    for (const f of files) { try { bytes += fs.statSync(path.join(DIR, f)).size; } catch (e) {} }
    return { count: files.length, bytes };
  } catch (e) { return { count: 0, bytes: 0 }; }
}

module.exports = { saveDataUrl, resolve, stats, DIR, ALLOWED };
