'use strict';
/* =========================================================================
   YIĞIM (MAGNET Merchant API v2.0) adapter yoxlaması
   -------------------------------------------------------------------------
   Real açar/şəbəkə YOXDUR — global.fetch mock edilir. Yoxlanır:
     · createPayment düzgün URL / query / auth başlıqları qurur
     · minor units (manat→qəpik) və currency 944 düzgündür
     · parseCallback /payment/status-dan təsdiq alır (source of truth)
     · status 00→paid, 01..→failed, S0→pending; məbləğ qəpik→manat
     · imza yoxdur, amma IP allow-list işləyir
   ========================================================================= */

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

console.log('\nYığım ödəniş adapteri');
console.log('──────────────────────────────────────────────────');

/* Env — sandbox dəyərləri (uydurma) */
process.env.YIGIM_MERCHANT_ID = 'AZC0001';
process.env.YIGIM_API_KEY = 'TEST_KEY_123';
process.env.YIGIM_API_BASE = 'https://sandbox.api.pay.yigim.az';
process.env.YIGIM_BILLER = 'BLR0001';
process.env.YIGIM_TEMPLATE = 'TPL0001';
process.env.YIGIM_LANGUAGE = 'az';
process.env.YIGIM_CALLBACK_URL = 'https://eva.az/api/pay/callback/yigim';

const yigim = require('./payments/yigim');

/* ---- fetch mock ---- */
let lastReq = null;
let nextResponse = null;
global.fetch = async (urlStr, opts) => {
  lastReq = { url: urlStr, headers: (opts && opts.headers) || {}, method: (opts && opts.method) || 'GET' };
  const body = nextResponse;
  return { ok: true, json: async () => body };
};

(async () => {
  ok('configured() tam konfiqurasiya ilə true', yigim.configured() === true);

  /* ---------- createPayment ---------- */
  nextResponse = { response: { url: 'https://sandbox.api.pay.yigim.az/payment/45617812104414', code: 0, message: 'OK' } };
  const cr = await yigim.createPayment({ orderId: 'ABTR-TEST-1', amount: 10.5, currency: 'AZN', label: 'Gold abunə' });
  ok('createPayment ok + payUrl qaytarır', cr.ok === true && /\/payment\/45617812104414$/.test(cr.payUrl), cr);

  const u = new URL(lastReq.url);
  ok('endpoint /payment/create', u.pathname === '/payment/create', u.pathname);
  ok('auth başlıqları X-Merchant / X-API-Key / X-Type', lastReq.headers['X-Merchant'] === 'AZC0001' && lastReq.headers['X-API-Key'] === 'TEST_KEY_123' && lastReq.headers['X-Type'] === 'JSON', lastReq.headers);
  ok('amount MINOR units (10.50 → 1050)', u.searchParams.get('amount') === '1050', u.searchParams.get('amount'));
  ok('currency numerik 944', u.searchParams.get('currency') === '944', u.searchParams.get('currency'));
  ok('type=SMS (one-step)', u.searchParams.get('type') === 'SMS');
  ok('reference = bizim orderId', u.searchParams.get('reference') === 'ABTR-TEST-1');
  ok('biller / template / callback ötürülür', u.searchParams.get('biller') === 'BLR0001' && u.searchParams.get('template') === 'TPL0001' && u.searchParams.get('callback') === 'https://eva.az/api/pay/callback/yigim', u.search);

  /* code != 0 → rədd */
  nextResponse = { response: { code: 5, message: 'Invalid parameter [amount]' } };
  const crBad = await yigim.createPayment({ orderId: 'ABTR-TEST-2', amount: 5, currency: 'AZN' });
  ok('createPayment code!=0 → provider_rejected', crBad.ok === false && crBad.err === 'provider_rejected', crBad);

  /* ---------- parseCallback (status = source of truth) ---------- */
  nextResponse = { response: { reference: 'ABTR-TEST-1', amount: '1050', currency: '944', rrn: '312345678901', approval: '016355', status: '00', code: 0, message: 'OK' } };
  const paid = await yigim.parseCallback({ reference: 'ABTR-TEST-1' });
  ok('parseCallback status 00 → paid', paid && paid.status === 'paid', paid);
  ok('parseCallback məbləğ qəpik→manat (1050 → 10.5)', paid && paid.amount === 10.5, paid && paid.amount);
  ok('parseCallback providerRef = rrn', paid && paid.providerRef === '312345678901', paid && paid.providerRef);
  ok('parseCallback /payment/status çağırdı', new URL(lastReq.url).pathname === '/payment/status', lastReq.url);

  /* bank imtinası */
  nextResponse = { response: { reference: 'ABTR-TEST-1', amount: '1050', status: '05', code: 0, message: 'Insufficient funds' } };
  const declined = await yigim.parseCallback({ reference: 'ABTR-TEST-1' });
  ok('parseCallback bank imtinası (05) → failed', declined && declined.status === 'failed', declined);

  /* in-progress */
  nextResponse = { response: { reference: 'ABTR-TEST-1', status: 'S0', code: 0 } };
  const prog = await yigim.parseCallback({ reference: 'ABTR-TEST-1' });
  ok('parseCallback in-progress (S0) → pending', prog && prog.status === 'pending', prog);

  /* status oxunmadı (code!=0) → pending (yekunlaşdırma yoxdur) */
  nextResponse = { response: { code: 2, message: 'Invalid API key' } };
  const unk = await yigim.parseCallback({ reference: 'ABTR-TEST-1' });
  ok('status oxunmayanda → pending (paid DEYİL)', unk && unk.status === 'pending', unk);

  /* reference yoxdursa null */
  const none = await yigim.parseCallback({});
  ok('reference yoxdursa null', none === null);

  /* ---------- verifyCallback ---------- */
  ok('verifyCallback imza olmadan true (status gate)', yigim.verifyCallback({ reference: 'x' }, {}) === true);

  process.env.YIGIM_ALLOWED_IPS = '1.2.3.4, 5.6.7.8';
  ok('verifyCallback icazəsiz IP → false', yigim.verifyCallback({ reference: 'x' }, { __clientIp: '9.9.9.9' }) === false);
  ok('verifyCallback icazəli IP → true', yigim.verifyCallback({ reference: 'x' }, { __clientIp: '5.6.7.8' }) === true);
  delete process.env.YIGIM_ALLOWED_IPS;

  /* ---------- configured() natamam ---------- */
  const savedBiller = process.env.YIGIM_BILLER;
  delete process.env.YIGIM_BILLER;
  ok('configured() biller olmadan false', yigim.configured() === false);
  process.env.YIGIM_BILLER = savedBiller;

  console.log('──────────────────────────────────────────────────');
  console.log('  ' + pass + ' keçdi, ' + fail + ' uğursuz');
  if (fail) process.exit(1);
})();
