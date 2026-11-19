'use strict';
/* =========================================================================
   Konfiqurasiya — mühit dəyişənlərindən
   -------------------------------------------------------------------------
   Production-da (NODE_ENV=production) təhlükəsizlik defolt olaraq SIXDIR:
     • demo hesablar seed olunmur
     • admin parolu mütləq env-dən verilməlidir
     • cookie Secure olur (HTTPS tələb edir)
   ========================================================================= */

const { cleanEnv, cleanEmailEnv } = require('./env-clean');

const PROD = process.env.NODE_ENV === 'production';

function bool(v, dflt) {
  if (v === undefined || v === '') return dflt;
  return v === '1' || String(v).toLowerCase() === 'true';
}

const config = {
  PROD,
  PORT: Number(process.env.PORT || 5173),
  /* Production-da bütün interfeyslərə bağlan (reverse proxy arxasında) */
  HOST: process.env.HOST || (PROD ? '0.0.0.0' : '127.0.0.1'),

  /* Sayt HTTPS ilə xidmət olunur? Cookie Secure bayrağını idarə edir.
     Reverse proxy arxasındasınızsa TRUST_PROXY=1 verin. */
  HTTPS: bool(process.env.HTTPS, PROD),
  TRUST_PROXY: bool(process.env.TRUST_PROXY, PROD),

  /* Demo hesablar — production-da defolt SÖNDÜRÜLÜB */
  SEED_DEMO: bool(process.env.SEED_DEMO, !PROD),
  DEMO_PASSWORD: process.env.ABTR_DEMO_PASSWORD || 'Abituriyent2026',
  /* Production-da admin parolu mütləq env-dən */
  ADMIN_EMAIL: cleanEmailEnv(process.env.ABTR_ADMIN_EMAIL) || 'admin@abituriyent.az',
  /* Parol yapışdırılanda dırnaq/boşluq düşə bilir — təmizləyirik */
  ADMIN_PASSWORD: cleanEnv(process.env.ABTR_ADMIN_PASSWORD),
  /* ABTR_ADMIN_PASSWORD_RESET=1 → mövcud admin hesabının parolu
     ABTR_ADMIN_PASSWORD dəyəri ilə yenidən təyin olunur.
     Parol dəyişəndən sonra bu bayrağı SİLİN. */
  ADMIN_PASSWORD_RESET: bool(process.env.ABTR_ADMIN_PASSWORD_RESET, false),

  /* Sessiya */
  SESSION_TTL_DAYS: Number(process.env.SESSION_TTL_DAYS || 30),

  /* Rate limit (brute-force qorunması) */
  RL_LOGIN_MAX: Number(process.env.RL_LOGIN_MAX || 8),          /* pəncərədə cəhd sayı */
  RL_LOGIN_WINDOW_MS: Number(process.env.RL_LOGIN_WINDOW_MS || 15 * 60 * 1000),
  RL_LOGIN_LOCK_MS: Number(process.env.RL_LOGIN_LOCK_MS || 15 * 60 * 1000),
  RL_API_MAX: Number(process.env.RL_API_MAX || 600),            /* dəqiqədə ümumi sorğu */
  /* İmtahan təhvili: ümumi API həddi (dəqiqədə 600) bura çox genişdir.
     Hər təhvil abtr_results-da AYRICA SƏTİRDİR və içində 300-ə qədər
     cavab qeydi ola bilər (~200 KB). Yəni bir tələbə hesabı gündə
     yüz minlərlə sətir yarada bilirdi. Qanuni axın imtahan başına
     BİR təhvil göndərir. 30 seçildi: oflayn növbə boşalanda və ya
     bir neçə nəticə eyni anda göndəriləndə mane olmasın, amma hücumu
     600-dən 30-a, yəni 20 dəfə daraltsın. */
  RL_SUBMIT_MAX: Number(process.env.RL_SUBMIT_MAX || 30),
  RL_SUBMIT_WINDOW_MS: Number(process.env.RL_SUBMIT_WINDOW_MS || 60 * 1000),
  RL_API_WINDOW_MS: Number(process.env.RL_API_WINDOW_MS || 60 * 1000),
  RL_UPLOAD_MAX: Number(process.env.RL_UPLOAD_MAX || 60),
  RL_UPLOAD_WINDOW_MS: Number(process.env.RL_UPLOAD_WINDOW_MS || 60 * 1000),

  /* Yükləmələr */
  UPLOAD_MAX_BYTES: Number(process.env.UPLOAD_MAX_BYTES || 8 * 1024 * 1024),
  /* Bir state açarına yazıla bilən ən böyük dəyər.
     Əvvəl hədd YOX idi: istifadəçi öz açarına 6 MB yazıb hər sorğuda
     geri alırdı (yoxlanıldı). Ağır açarlar üçün ayrıca hədd var. */
  STATE_VALUE_MAX: Number(process.env.ABTR_STATE_VALUE_MAX || 256 * 1024),
  STATE_VALUE_MAX_HEAVY: Number(process.env.ABTR_STATE_VALUE_MAX_HEAVY || 4 * 1024 * 1024),
  BODY_MAX_BYTES: Number(process.env.BODY_MAX_BYTES || 12 * 1024 * 1024),

  /* AI proxy — açar YALNIZ serverdə qalır */
  ANTHROPIC_API_KEY: cleanEnv(process.env.ANTHROPIC_API_KEY),
  /* İkinci provayder: OpenAI-uyğun API (Kimi/Moonshot, DeepSeek, Groq, OpenAI…).
     AI_PROVIDER boş buraxılsa avtomatik seçilir: ANTHROPIC_API_KEY varsa
     'anthropic', yoxsa AI_API_KEY + AI_BASE_URL varsa 'openai'. */
  AI_PROVIDER: String(cleanEnv(process.env.AI_PROVIDER) || '').toLowerCase(),
  AI_BASE_URL: cleanEnv(process.env.AI_BASE_URL).replace(/\/+$/, ''),
  AI_API_KEY: cleanEnv(process.env.AI_API_KEY),
  /* Claude 5 ailəsində düşünmə defolt açıqdır və cavab uzana bilər.
     Vercel funksiyası 60 saniyədə kəsildiyi üçün dərinliyi buradan
     tənzimləyirik: low | medium | high | xhigh | max. Boş buraxılsa
     parametr göndərilmir (provayderin öz defoltu işləyir). */
  AI_EFFORT: String(cleanEnv(process.env.AI_EFFORT) || '').toLowerCase(),
  /* AI istifadə limiti (aylıq, USD) və təxmini qiymətlər (1M token üçün).
     Defoltlar Gemini Flash-Lite üçündür; provayder dəyişəndə yenilənməlidir.
     Bu, dəqiq faktura deyil — limit və hesabat üçün təxmindir. */
  /* Sorğudan əvvəl rezerv üçün fərz edilən giriş tokeni sayı.
     Real istifadə cavabdan sonra dəqiqləşdirilir. */
  AI_RESERVE_IN_TOKENS: Number(process.env.AI_RESERVE_IN_TOKENS || 4000),
  AI_MONTHLY_USD: Number(process.env.ABTR_AI_MONTHLY_USD || 5),
  AI_PRICE_IN: Number(process.env.ABTR_AI_PRICE_IN || 0.10),
  AI_PRICE_OUT: Number(process.env.ABTR_AI_PRICE_OUT || 0.40),
  AI_MODEL: process.env.AI_MODEL || 'claude-sonnet-5',
  AI_MAX_TOKENS: Number(process.env.AI_MAX_TOKENS || 4000),
  RL_AI_MAX: Number(process.env.RL_AI_MAX || 30),
  RL_AI_WINDOW_MS: Number(process.env.RL_AI_WINDOW_MS || 60 * 1000),

  /* Ödəniş provayderi: none | manual | yigim
     'none'   — pullu axınlar bağlıdır (production defoltu)
     'manual' — dərhal təsdiq, YALNIZ inkişaf üçün
     'yigim'  — yigim.az (müqavilədən sonra) */
  PAYMENT_PROVIDER: process.env.PAYMENT_PROVIDER || (PROD ? 'none' : 'manual'),

  /* ---- Email (təsdiq məktubları) ---- */
  MAIL_PROVIDER: process.env.MAIL_PROVIDER || (process.env.RESEND_API_KEY ? 'resend' : 'none'),
  RESEND_API_KEY: process.env.RESEND_API_KEY || '',
  MAIL_FROM: process.env.MAIL_FROM || 'Abituriyent <onboarding@resend.dev>',
  /* Təsdiq linkinin əsas ünvanı — Vercel özü VERCEL_URL verir */
  PUBLIC_URL: (process.env.PUBLIC_URL
    || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL : '')
    || (process.env.VERCEL_URL ? 'https://' + process.env.VERCEL_URL : '')).replace(/[/]+$/, ''),
  VERIFY_TTL_MS: Number(process.env.VERIFY_TTL_MS || 24 * 60 * 60 * 1000),
  /* Təsdiq məktubunun təkrar göndərilmə limiti */
  RL_VERIFY_MAX: Number(process.env.RL_VERIFY_MAX || 5),
  RL_VERIFY_WINDOW_MS: Number(process.env.RL_VERIFY_WINDOW_MS || 60 * 60 * 1000),

  /* Google Sign-In (OAuth) — Client ID Google Cloud Console-dan alınır.
     Verilmirsə «Google ilə davam et» düyməsi görünmür. */
  GOOGLE_CLIENT_ID: (process.env.GOOGLE_CLIENT_ID || '').trim(),

  /* Baza */
  BACKUP_KEEP: Number(process.env.BACKUP_KEEP || 10),
  BACKUP_EVERY_MS: Number(process.env.BACKUP_EVERY_MS || 30 * 60 * 1000)
};

/* Production-da təhlükəli konfiqurasiyanı dayandır */
function assertProductionSafe() {
  const errs = [];
  if (!config.PROD) return errs;

  if (config.SEED_DEMO) {
    errs.push('SEED_DEMO production-da açıqdır — demo hesablar yaradılacaq. SEED_DEMO=0 verin.');
  }
  if (!config.ADMIN_PASSWORD || config.ADMIN_PASSWORD.length < 12) {
    errs.push('ABTR_ADMIN_PASSWORD verilməyib və ya 12 simvoldan qısadır.');
  }
  if (config.PAYMENT_PROVIDER === 'manual') {
    errs.push("PAYMENT_PROVIDER=manual production-da qadağandır — ödəniş dərhal 'uğurlu' sayılır, real pul hərəkəti yoxdur. 'none' və ya 'yigim' seçin.");
  }
  if (config.PAYMENT_PROVIDER === 'yigim') {
    const apiKey = process.env.YIGIM_API_KEY || process.env.YIGIM_SECRET_KEY;
    const miss = [];
    if (!process.env.YIGIM_MERCHANT_ID) miss.push('YIGIM_MERCHANT_ID');
    if (!apiKey) miss.push('YIGIM_API_KEY');
    if (!process.env.YIGIM_API_BASE) miss.push('YIGIM_API_BASE');
    if (!process.env.YIGIM_BILLER) miss.push('YIGIM_BILLER');
    if (!process.env.YIGIM_TEMPLATE) miss.push('YIGIM_TEMPLATE');
    if (miss.length) {
      errs.push('PAYMENT_PROVIDER=yigim, lakin bunlar verilməyib: ' + miss.join(', ') + '.');
    }
  }
  if (!config.HTTPS) {
    errs.push('HTTPS=0 — sessiya cookie-si Secure olmayacaq. HTTPS arxasında işlədin.');
  }
  return errs;
}

/* XƏBƏRDARLIQLAR — problemi göstərir, amma trafiki KƏSMİR.
   Bura yalnız «platforma işləyir, lakin nəsə tam düzgün deyil» halları
   düşür. Təhlükəsizlik və pul ilə bağlı hər şey assertProductionSafe-də
   qalır və orada serveri dayandırır. */
function productionWarnings() {
  const warns = [];
  if (!config.PROD) return warns;
  /* Resend-in paylaşılan sınaq göndəricisi YALNIZ hesab sahibinin öz
     ünvanına məktub göndərə bilir. İstehsalatda bu o deməkdir ki, hər yeni
     istifadəçi qeydiyyatdan keçir, təsdiq məktubu HEÇ VAXT çatmır və o adam
     `email_not_verified` ilə həmişəlik bloklanır — yəni platforma yeni
     istifadəçi qəbul edə bilmir. Canlı saytda məhz bu baş verirdi. */
  if (config.MAIL_PROVIDER !== 'none'
      && String(config.MAIL_FROM || '').indexOf('resend.dev') >= 0) {
    warns.push('MAIL_FROM Resend-in sınaq ünvanıdır (resend.dev) — məktub yalnız'
      + ' hesab sahibinə çatır, qalan istifadəçilər e-poçtunu təsdiqləyə bilmir'
      + ' və girişi bağlanır. resend.com/domains-də domen təsdiqləyib MAIL_FROM-u'
      + ' öz domeninizdəki ünvana dəyişin.');
  }
  if (config.MAIL_PROVIDER === 'none') {
    warns.push('MAIL_PROVIDER=none — təsdiq və parol bərpası məktubları'
      + ' göndərilmir, yeni istifadəçilər girə bilməyəcək.');
  }
  return warns;
}

module.exports = { config, assertProductionSafe, productionWarnings };
