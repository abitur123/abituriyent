'use strict';
/* =========================================================================
   Yığım (yigim.az) ödəniş adapteri
   -------------------------------------------------------------------------
   ⚠ VACİB: bu fayl SKELETdir. Yığım-ın rəsmi inteqrasiya sənədi əlinizə
   çatandan sonra aşağıdakı ❗TODO nöqtələri doldurulmalıdır.

   Uydurma endpoint/imza ilə doldurmaq TƏHLÜKƏLİDİR — ona görə hər naməlum
   nöqtə açıq şəkildə işarələnib və konfiqurasiya olmadan adapter işə düşmür.

   Nüvə (payments/index.js) bu adapterdən yalnız 3 şey gözləyir:
     createPayment(order)      → { ok, payUrl, providerRef }
     verifyCallback(req, raw)  → true/false   (İMZA yoxlaması)
     parseCallback(body, req)  → { orderId, status, amount, providerRef }

   Vəziyyət maşını, idempotency, məbləğ yoxlaması və abunəliyin açılması
   NÜVƏDƏDİR — burada təkrarlamağa ehtiyac yoxdur.
   ========================================================================= */

const crypto = require('crypto');

const CFG = {
  /* ❗TODO: Yığım-ın verdiyi dəyərlər (.env-dən) */
  merchantId: process.env.YIGIM_MERCHANT_ID || '',
  secret: process.env.YIGIM_SECRET_KEY || '',
  /* ❗TODO: real endpoint — sənəddən götürün */
  apiBase: process.env.YIGIM_API_BASE || '',
  /* Ödənişdən sonra istifadəçinin qayıdacağı ünvanlar */
  returnUrl: process.env.YIGIM_RETURN_URL || '',
  cancelUrl: process.env.YIGIM_CANCEL_URL || '',
  /* Callback-in gələcəyi ünvan (Yığım panelində qeyd olunur) */
  callbackUrl: process.env.YIGIM_CALLBACK_URL || '',
  /* Callback yalnız bu IP-lərdən qəbul edilsin (vergüllə) — sənəddən */
  allowedIps: (process.env.YIGIM_ALLOWED_IPS || '').split(',').map((s) => s.trim()).filter(Boolean)
};

function configured() {
  return !!(CFG.merchantId && CFG.secret && CFG.apiBase);
}

/* -------------------------------------------------------------------------
   İMZA
   ❗TODO: Yığım-ın imza qaydası ilə əvəz edin. Tipik variantlar:
     • HMAC-SHA256(secret, sahələrin müəyyən ardıcıllıqla birləşməsi)
     • SHA256(secret + orderId + amount + status)
     • base64(HMAC-SHA512(...))
   Sənəddə DƏQİQ hansı sahələr, hansı ardıcıllıq və hansı kodlaşdırma
   olduğunu yoxlayın — bir simvol fərq imzanı pozur.
   ------------------------------------------------------------------------- */
function sign(payloadString) {
  return crypto.createHmac('sha256', CFG.secret).update(payloadString, 'utf8').digest('hex');
}

/* Sabit vaxtlı müqayisə — timing attack-a qarşı */
function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''), 'utf8');
  const y = Buffer.from(String(b || ''), 'utf8');
  if (x.length !== y.length) return false;
  return crypto.timingSafeEqual(x, y);
}

module.exports = {
  name: 'yigim',
  configured,

  /* ---------------------------------------------------------------------
     Ödəniş yaradılması
     Yığım-a sifariş göndərilir, cavabda ödəniş səhifəsinin URL-i alınır.
     İstifadəçi həmin URL-ə yönləndirilir.
     --------------------------------------------------------------------- */
  async createPayment(order, opts) {
    if (!configured()) {
      return { ok: false, err: 'yigim_not_configured' };
    }

    /* Yığım məbləği çox güman ki QƏPİKLƏ gözləyir (int).
       ❗TODO: sənəddə manat/qəpik olduğunu təsdiqləyin. */
    const amountMinor = Math.round(Number(order.amount) * 100);

    /* ❗TODO: sahə adlarını sənədə uyğunlaşdırın */
    const payload = {
      merchant_id: CFG.merchantId,
      order_id: order.orderId,
      amount: amountMinor,
      currency: order.currency || 'AZN',
      description: order.label,
      return_url: (opts && opts.returnUrl) || CFG.returnUrl,
      cancel_url: CFG.cancelUrl,
      callback_url: CFG.callbackUrl
    };

    /* ❗TODO: imzalanacaq sətrin qaydası sənəddən */
    payload.signature = sign([
      payload.merchant_id, payload.order_id, payload.amount, payload.currency
    ].join('|'));

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    try {
      /* ❗TODO: dəqiq yol (məs. /api/v1/payments) sənəddən */
      const r = await fetch(CFG.apiBase.replace(/\/$/, '') + '/payments', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: ctrl.signal
      });
      const j = await r.json().catch(() => null);

      if (!r.ok || !j) {
        console.error('[yigim] createPayment uğursuz:', r.status, j && j.message);
        return { ok: false, err: 'provider_rejected' };
      }

      /* ❗TODO: cavab sahələrinin adları sənədə uyğunlaşdırılmalıdır */
      const payUrl = j.payment_url || j.redirect_url || j.url;
      const ref = j.transaction_id || j.payment_id || j.id;
      if (!payUrl) {
        console.error('[yigim] cavabda ödəniş URL-i yoxdur:', j);
        return { ok: false, err: 'no_pay_url' };
      }
      return { ok: true, payUrl, providerRef: ref || null };
    } catch (e) {
      console.error('[yigim] şəbəkə xətası:', e.message);
      return { ok: false, err: e.name === 'AbortError' ? 'timeout' : 'network_error' };
    } finally {
      clearTimeout(timer);
    }
  },

  /* ---------------------------------------------------------------------
     Callback imzasının yoxlanması — ƏN KRİTİK HİSSƏ
     Bu yoxlama olmadan istənilən şəxs «ödəniş uğurludur» sorğusu göndərib
     pulsuz abunəlik ala bilər.
     --------------------------------------------------------------------- */
  verifyCallback(body, req, rawBody) {
    if (!configured()) return false;

    /* İstəyə bağlı IP filtri (sənəddə IP siyahısı varsa) */
    if (CFG.allowedIps.length) {
      const ip = (req && req.__clientIp) || '';
      if (!CFG.allowedIps.includes(ip)) {
        console.warn('[yigim] callback icazəsiz IP-dən:', ip);
        return false;
      }
    }

    /* ❗TODO: imza sahəsinin adı və hesablanma qaydası sənəddən.
       Aşağıdakı yalnız NÜMUNƏDİR — dəyişdirilməlidir. */
    const given = body && (body.signature || body.sign || body.hash);
    if (!given) return false;

    const expected = sign([
      CFG.merchantId,
      body.order_id,
      body.amount,
      body.status
    ].join('|'));

    return safeEqual(given, expected);
  },

  /* ---------------------------------------------------------------------
     Callback-i nüvənin başa düşdüyü formaya çevir
     --------------------------------------------------------------------- */
  parseCallback(body) {
    if (!body) return null;

    /* ❗TODO: status dəyərlərini sənədə uyğunlaşdırın
       (məs. 'success' / 'approved' / '1' / 'COMPLETED') */
    const raw = String(body.status || body.state || '').toLowerCase();
    let status = 'failed';
    if (['paid', 'success', 'successful', 'approved', 'completed', 'ok', '1'].includes(raw)) status = 'paid';
    else if (['expired', 'timeout'].includes(raw)) status = 'expired';

    /* ❗TODO: qəpik→manat çevrilməsi sənədə görə düzəldilməlidir */
    const amountMinor = Number(body.amount);
    const amount = Number.isFinite(amountMinor) ? amountMinor / 100 : null;

    return {
      orderId: body.order_id || body.orderId,
      status,
      amount,
      providerRef: body.transaction_id || body.payment_id || body.id || null
    };
  }
};
