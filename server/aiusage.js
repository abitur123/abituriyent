'use strict';
/* =========================================================================
   AI istifadə metrikası və aylıq limit
   -------------------------------------------------------------------------
   Hər Premium istifadəçiyə aylıq təxmini AI xərci limiti verilir
   (defolt $5, ABTR_AI_MONTHLY_USD ilə dəyişir). Sayğac SERVERDƏ saxlanılır —
   client-də saxlansaydı sadəcə redaktə edilərdi.

   Saxlama: qlobal `abtr_aiUsage` açarı, SERVER_ONLY.
     { "<email>": { period, spentUsd, requests, tokensIn, tokensOut,
                    extraUsd, byFeature: { FEATURE: {n, usd} }, updatedAt } }
   readscope: admin hamısını, istifadəçi yalnız öz xanasını görür.

   Dövr: təqvim ayı (YYYY-MM). Ay dəyişəndə sayğac özü sıfırlanır —
   ayrıca cron lazım deyil.
   ========================================================================= */

const store = require('./store');
const { config } = require('./config');

const KEY = 'abtr_aiUsage';

/* Tanınan feature etiketləri. Naməlum dəyər CHAT sayılır ki, köhnə
   çağırışlar (feature göndərməyənlər) da qeydə düşsün. */
const FEATURES = new Set([
  'CHAT',
  'QUESTION_EXPLANATION',
  'WRONG_ANSWER_EXPLANATION',
  'TOPIC_EXPLANATION',
  'RESULT_ANALYSIS',
  'STUDENT_ANALYSIS',
  'CLASS_ANALYSIS',
  'STUDY_PLAN',
  'QUESTION_GENERATION'
]);

function normFeature(f) {
  const s = String(f || '').trim().toUpperCase();
  return FEATURES.has(s) ? s : 'CHAT';
}

function period(d) {
  const t = d || new Date();
  return t.getUTCFullYear() + '-' + String(t.getUTCMonth() + 1).padStart(2, '0');
}

function all() {
  const v = store.readJSON(KEY, {}, null, false);
  return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
}

function blank() {
  return {
    period: period(), spentUsd: 0, requests: 0,
    tokensIn: 0, tokensOut: 0, extraUsd: 0,
    byFeature: {}, updatedAt: new Date().toISOString()
  };
}

/* İstifadəçinin CARİ dövr qeydi. Ay dəyişibsə sayğac sıfırlanır,
   admin verdiyi əlavə kredit isə saxlanılır. */
function recordFor(map, email) {
  const k = String(email || '').toLowerCase();
  let r = map[k];
  if (!r || typeof r !== 'object') r = blank();
  if (r.period !== period()) {
    const carry = Number(r.extraUsd) || 0;
    r = blank();
    r.extraUsd = carry;
  }
  map[k] = r;
  return r;
}

/* Provayder cavabındakı usage sahələri fərqlidir:
   OpenAI-uyğun → prompt_tokens / completion_tokens
   Anthropic    → input_tokens / output_tokens */
function tokensOf(usage) {
  const u = usage || {};
  const inp = Number(u.prompt_tokens != null ? u.prompt_tokens : u.input_tokens) || 0;
  const out = Number(u.completion_tokens != null ? u.completion_tokens : u.output_tokens) || 0;
  return { inp, out };
}

/* Qiymətlər 1M token üçün USD — provayderə görə env-dən verilir.
   Dəqiq faktura deyil, TƏXMİNİ xərcdir (limit üçün kifayətdir). */
function costOf(inp, out) {
  return (inp / 1e6) * config.AI_PRICE_IN + (out / 1e6) * config.AI_PRICE_OUT;
}

function limitFor(rec) {
  return config.AI_MONTHLY_USD + (Number(rec.extraUsd) || 0);
}

/* Sorğudan ƏVVƏL: limit aşılıbmı? */
function check(email) {
  const map = all();
  const rec = recordFor(map, email);
  const limit = limitFor(rec);
  const spent = Number(rec.spentUsd) || 0;
  return {
    ok: spent < limit,
    spentUsd: spent, limitUsd: limit,
    remainingUsd: Math.max(0, limit - spent),
    period: rec.period
  };
}

/* Sorğudan SONRA: istifadəni yaz */
function add(email, feature, usage) {
  try {
    const map = all();
    const rec = recordFor(map, email);
    const { inp, out } = tokensOf(usage);
    const usd = costOf(inp, out);
    const f = normFeature(feature);

    rec.requests += 1;
    rec.tokensIn += inp;
    rec.tokensOut += out;
    rec.spentUsd = Number((Number(rec.spentUsd) + usd).toFixed(6));
    if (!rec.byFeature[f]) rec.byFeature[f] = { n: 0, usd: 0 };
    rec.byFeature[f].n += 1;
    rec.byFeature[f].usd = Number((rec.byFeature[f].usd + usd).toFixed(6));
    rec.updatedAt = new Date().toISOString();

    store.writeJSON(KEY, map, null, false);
    return { usd, tokensIn: inp, tokensOut: out };
  } catch (e) { return null; }
}

/* SORĞUDAN ƏVVƏL pessimist rezerv.
   Səbəb: check() ilə add() arasında provayder çağırışı var (90 saniyəyə
   qədər). Paralel sorğular eyni köhnə `spent` dəyərini oxuyub hamısı
   keçirdi — 1 kreditlə N əməliyyat. İndi xərc ƏVVƏLCƏ yazılır.
   `settle()` qaytarır: cavabdan sonra real xərclə dəqiqləşdirilir. */
function reserve(email, maxTokens) {
  const map = all();
  const rec = recordFor(map, email);
  /* Ən pis hal: girişin təxmini + icazə verilən maksimal çıxış */
  const est = costOf(config.AI_RESERVE_IN_TOKENS || 4000,
    Math.max(1, Number(maxTokens) || config.AI_MAX_TOKENS));
  const limit = limitFor(rec);
  const spent = Number(rec.spentUsd) || 0;
  if (spent + est > limit) {
    return { ok: false, spentUsd: spent, limitUsd: limit,
      remainingUsd: Math.max(0, limit - spent), estUsd: est, period: rec.period };
  }
  rec.spentUsd = Number((spent + est).toFixed(6));
  rec.reservedUsd = Number(((Number(rec.reservedUsd) || 0) + est).toFixed(6));
  rec.updatedAt = new Date().toISOString();
  store.writeJSON(KEY, map, null, false);
  return { ok: true, estUsd: est, spentUsd: rec.spentUsd, limitUsd: limit, period: rec.period };
}

/* Rezervi real xərclə əvəz edir. usage yoxdursa (uğursuz sorğu) rezerv
   geri qaytarılır — amma YALNIZ provayderə çatmayan xətalarda çağırılır;
   timeout halında rezerv SAXLANILIR, çünki provayder tokenləri onsuz da
   yaradıb və fakturaya yazıb. */
function settle(email, feature, usage, estUsd, refundAll) {
  try {
    const map = all();
    const rec = recordFor(map, email);
    const est = Number(estUsd) || 0;
    /* əvvəl rezervi geri al */
    rec.spentUsd = Number(Math.max(0, (Number(rec.spentUsd) || 0) - est).toFixed(6));
    rec.reservedUsd = Number(Math.max(0, (Number(rec.reservedUsd) || 0) - est).toFixed(6));
    if (refundAll) {
      rec.updatedAt = new Date().toISOString();
      store.writeJSON(KEY, map, null, false);
      return { usd: 0, refunded: est };
    }
    const { inp, out } = tokensOf(usage);
    /* Provayder usage vermədisə (timeout, pozuq cavab) rezervi SAXLA */
    const usd = (inp || out) ? costOf(inp, out) : est;
    const f = normFeature(feature);
    rec.requests += 1;
    rec.tokensIn += inp;
    rec.tokensOut += out;
    rec.spentUsd = Number(((Number(rec.spentUsd) || 0) + usd).toFixed(6));
    if (!rec.byFeature[f]) rec.byFeature[f] = { n: 0, usd: 0 };
    rec.byFeature[f].n += 1;
    rec.byFeature[f].usd = Number((rec.byFeature[f].usd + usd).toFixed(6));
    rec.updatedAt = new Date().toISOString();
    store.writeJSON(KEY, map, null, false);
    return { usd: usd, tokensIn: inp, tokensOut: out };
  } catch (e) { return null; }
}

/* Admin: əlavə kredit ver (və ya çıx) */
function grant(email, usd) {
  const map = all();
  const rec = recordFor(map, email);
  rec.extraUsd = Math.max(0, Number((Number(rec.extraUsd) + Number(usd || 0)).toFixed(4)));
  rec.updatedAt = new Date().toISOString();
  store.writeJSON(KEY, map, null, false);
  return { email: String(email).toLowerCase(), extraUsd: rec.extraUsd, limitUsd: limitFor(rec) };
}

/* Admin: ümumi mənzərə */
/* AI sorğu XƏTALARININ qeydi (real — fabrikasiya yox). Qlobal `__meta` açarında
   saxlanılır: ümumi say + son 20 xəta {at, feature, code}. Admin monitorinqi
   üçün. email açarları ilə qarışmır (email `__` ilə başlaya bilməz). */
function addError(feature, code) {
  try {
    const map = all();
    const m = (map.__meta && typeof map.__meta === 'object') ? map.__meta : { errors: 0, recent: [], periodErrors: {} };
    m.errors = (Number(m.errors) || 0) + 1;
    const cur = period();
    m.periodErrors = m.periodErrors || {};
    m.periodErrors[cur] = (Number(m.periodErrors[cur]) || 0) + 1;
    m.recent = Array.isArray(m.recent) ? m.recent : [];
    m.recent.unshift({ at: new Date().toISOString(), feature: normFeature(feature), code: String(code || 'error').slice(0, 48) });
    if (m.recent.length > 20) m.recent = m.recent.slice(0, 20);
    map.__meta = m;
    store.writeJSON(KEY, map, null, false);
  } catch (e) { /* monitorinq əsas axını bloklamır */ }
}

function summary() {
  const map = all();
  const cur = period();
  const rows = [];
  let totalUsd = 0, totalReq = 0;
  const byFeature = {};

  Object.keys(map).forEach((email) => {
    if (email.indexOf('__') === 0) return;        /* __meta kimi xidməti açarlar */
    const r = map[email] || {};
    if (r.period !== cur) return;                 /* keçmiş aylar sadalanmır */
    const spent = Number(r.spentUsd) || 0;
    const limit = config.AI_MONTHLY_USD + (Number(r.extraUsd) || 0);
    totalUsd += spent;
    totalReq += Number(r.requests) || 0;
    Object.keys(r.byFeature || {}).forEach((f) => {
      if (!byFeature[f]) byFeature[f] = { n: 0, usd: 0 };
      byFeature[f].n += r.byFeature[f].n || 0;
      byFeature[f].usd += r.byFeature[f].usd || 0;
    });
    rows.push({
      email: email, requests: r.requests || 0,
      tokensIn: r.tokensIn || 0, tokensOut: r.tokensOut || 0,
      spentUsd: Number(spent.toFixed(4)), extraUsd: Number(r.extraUsd) || 0,
      limitUsd: Number(limit.toFixed(2)),
      remainingUsd: Number(Math.max(0, limit - spent).toFixed(4)),
      byFeature: r.byFeature || {}, updatedAt: r.updatedAt || null
    });
  });

  rows.sort((a, b) => b.spentUsd - a.spentUsd);
  const meta = (map.__meta && typeof map.__meta === 'object') ? map.__meta : {};
  return {
    period: cur,
    monthlyLimitUsd: config.AI_MONTHLY_USD,
    priceIn: config.AI_PRICE_IN, priceOut: config.AI_PRICE_OUT,
    totalUsd: Number(totalUsd.toFixed(4)), totalRequests: totalReq,
    errorsTotal: Number(meta.errors) || 0,
    errorsThisPeriod: Number((meta.periodErrors || {})[cur]) || 0,
    recentErrors: Array.isArray(meta.recent) ? meta.recent.slice(0, 20) : [],
    byFeature: byFeature, users: rows
  };
}

module.exports = {
  reserve, settle: settle, KEY, FEATURES, normFeature, period, check, add, grant, summary, costOf, tokensOf, addError };
