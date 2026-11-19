'use strict';
/* =========================================================================
   Yığım (yigim.az) — MAGNET Merchant API v2.0 adapteri
   -------------------------------------------------------------------------
   Rəsmi sənəd: "YIGIM MAGNET Merchant API v2.0 (EN)" əsasında dolduruldu.
   Axın: One-step payment (type=SMS) — pul kartdan dərhal alınır.

   Nüvə (payments/index.js) bu adapterdən yalnız 3 şey gözləyir:
     createPayment(order, opts)  → { ok, payUrl, providerRef }
     verifyCallback(body, req)   → true/false
     parseCallback(body, req)    → { orderId, status, amount, providerRef }   (async)

   Vəziyyət maşını, idempotency, məbləğ yoxlaması və abunəliyin açılması
   NÜVƏDƏDİR — burada təkrarlanmır.

   ƏSAS TƏHLÜKƏSİZLİK MODELİ (Yığım-da callback İMZASI yoxdur):
   Callback yalnız `?reference=...` gətirir. Həqiqi nəticə SERVER→SERVER
   `/payment/status` sorğusu ilə təsdiqlənir (sənəd: "single source of truth").
   Yəni saxta callback pulsuz abunəlik aça BİLMƏZ — status birbaşa Yığım-dan,
   bizim API açarımızla alınır.
   ========================================================================= */

const AZN_NUMERIC = '944';            // ISO 4217 numeric (sənəd: 944 = AZN)
const PAYMENT_TYPE = 'SMS';           // one-step (pul dərhal alınır)

/* Konfiqurasiya HƏR çağırışda env-dən oxunur — test və yenidən yükləmə üçün. */
function cfg() {
  return {
    merchantId: process.env.YIGIM_MERCHANT_ID || '',          // X-Merchant
    apiKey: process.env.YIGIM_API_KEY || process.env.YIGIM_SECRET_KEY || '', // X-API-Key
    apiBase: (process.env.YIGIM_API_BASE || '').replace(/\/$/, ''),  // sandbox/prod base
    biller: process.env.YIGIM_BILLER || '',                   // terminal (biller) ID — BLR...
    template: process.env.YIGIM_TEMPLATE || '',               // ödəniş səhifə şablonu — TPL...
    language: process.env.YIGIM_LANGUAGE || 'az',             // az | en | ru
    callbackUrl: process.env.YIGIM_CALLBACK_URL || '',        // Yığım bu ünvana ?reference= göndərir
    allowedIps: (process.env.YIGIM_ALLOWED_IPS || '').split(',').map((s) => s.trim()).filter(Boolean)
  };
}

function configured() {
  const c = cfg();
  return !!(c.merchantId && c.apiKey && c.apiBase && c.biller && c.template);
}

/* 'AZN' → '944'; onsuz da numerikdirsə olduğu kimi saxla */
function currencyCode(cur) {
  const s = String(cur || 'AZN').trim().toUpperCase();
  if (s === 'AZN') return AZN_NUMERIC;
  if (/^\d{3}$/.test(s)) return s;
  return AZN_NUMERIC;
}

/* Status (string) → nüvənin başa düşdüyü vəziyyət.
   Sənəd: 00 = Approved (paid); S0/S2 = in-progress; S1 = DMS hold;
   S4 = cancelled; S3/S7 = error; 01..09 = bank imtinası. */
function mapStatus(s) {
  const v = String(s == null ? '' : s).trim();
  if (v === '00') return 'paid';
  if (v === 'S0' || v === 'S1' || v === 'S2') return 'pending';
  return 'failed';
}

/* Hər iki sorğuya eyni auth başlıqları */
function authHeaders() {
  const c = cfg();
  return {
    'X-Merchant': c.merchantId,
    'X-API-Key': c.apiKey,
    'X-Type': 'JSON'
  };
}

async function httpGet(path, params, timeoutMs) {
  const c = cfg();
  const qs = new URLSearchParams(params).toString();
  const urlStr = c.apiBase + path + (qs ? ('?' + qs) : '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs || 30000);
  try {
    const r = await fetch(urlStr, { method: 'GET', headers: authHeaders(), signal: ctrl.signal });
    const j = await r.json().catch(() => null);
    return { httpOk: r.ok, json: j };
  } finally {
    clearTimeout(timer);
  }
}

/* GET /payment/status — tək həqiqət mənbəyi. `response` obyektini qaytarır (yoxsa null). */
async function getStatus(reference) {
  if (!reference) return null;
  try {
    const { json } = await httpGet('/payment/status', { reference }, 20000);
    const resp = json && json.response;
    if (!resp || Number(resp.code) !== 0) {
      if (resp) console.warn('[yigim] status code != 0:', resp.code, resp.message);
      return null;
    }
    return resp;
  } catch (e) {
    console.error('[yigim] getStatus şəbəkə xətası:', e.message);
    return null;
  }
}

module.exports = {
  name: 'yigim',
  configured,
  getStatus,
  mapStatus,

  /* ---------------------------------------------------------------------
     Ödəniş yaradılması — GET /payment/create (type=SMS).
     Cavabda ödəniş səhifəsinin URL-i alınır, istifadəçi ora yönləndirilir.
     --------------------------------------------------------------------- */
  async createPayment(order, opts) {
    if (!configured()) return { ok: false, err: 'yigim_not_configured' };
    const c = cfg();

    /* Sənəd: amount MINOR vahiddədir (1050 = 10.50 AZN). order.amount manatladır. */
    const amountMinor = Math.round(Number(order.amount) * 100);
    if (!(amountMinor > 0)) return { ok: false, err: 'bad_amount' };

    const params = {
      reference: order.orderId,            // bizim unikal sifariş nömrəsi (ABTR-...)
      type: PAYMENT_TYPE,                  // SMS = one-step
      amount: String(amountMinor),
      currency: currencyCode(order.currency),
      biller: c.biller,
      template: c.template,
      language: c.language,
      callback: (opts && opts.callbackUrl) || c.callbackUrl
    };
    if (order.label) params.description = order.label;

    try {
      const { httpOk, json } = await httpGet('/payment/create', params, 30000);
      const resp = json && json.response;
      if (!httpOk || !resp || Number(resp.code) !== 0 || !resp.url) {
        console.error('[yigim] createPayment uğursuz:', resp && resp.code, resp && resp.message);
        return { ok: false, err: 'provider_rejected' };
      }
      /* providerRef create-də yoxdur; rrn sonra /payment/status-dan gəlir. */
      return { ok: true, payUrl: resp.url, providerRef: null };
    } catch (e) {
      console.error('[yigim] createPayment şəbəkə xətası:', e.message);
      return { ok: false, err: e.name === 'AbortError' ? 'timeout' : 'network_error' };
    }
  },

  /* ---------------------------------------------------------------------
     Callback yoxlaması.
     Yığım callback-ində İMZA YOXDUR (yalnız ?reference=...). Həqiqi yoxlama
     parseCallback-dakı server→server status sorğusudur. Burada yalnız
     (varsa) IP allow-list yoxlanır.
     --------------------------------------------------------------------- */
  verifyCallback(body, req) {
    if (!configured()) return false;
    const c = cfg();
    if (c.allowedIps.length) {
      const ip = (req && req.__clientIp) || '';
      if (!c.allowedIps.includes(ip)) {
        console.warn('[yigim] callback icazəsiz IP-dən:', ip);
        return false;
      }
    }
    return true;
  },

  /* ---------------------------------------------------------------------
     Callback-i nüvənin formasına çevir — ASYNC.
     reference-i götür, /payment/status çağır, həqiqi nəticəni qaytar.
     status 'pending' olanda nüvə sifarişi yekunlaşdırmır (route 200 ack edir).
     --------------------------------------------------------------------- */
  async parseCallback(body) {
    const reference = body && (body.reference || body.orderId || body.order_id);
    if (!reference) return null;

    const st = await getStatus(reference);
    /* Status oxunmadısa (şəbəkə/naməlum reference) — yekunlaşdırma, sonra təkrar yoxlanar */
    if (!st) return { orderId: reference, status: 'pending' };

    const amountMinor = Number(st.amount);
    return {
      orderId: reference,
      status: mapStatus(st.status),
      amount: Number.isFinite(amountMinor) ? amountMinor / 100 : null,
      providerRef: st.rrn || st.approval || null
    };
  }
};
