'use strict';
/* İnkişaf/demo rejimi — ödəniş dərhal təsdiqlənir.
   PRODUCTION-DA İSTİFADƏ ETMƏYİN: real pul hərəkəti yoxdur.
   config.assertProductionSafe() bunu production-da bloklayır. */
module.exports = {
  name: 'manual',
  async createPayment(order) {
    return {
      ok: true,
      providerRef: 'manual_' + order.orderId,
      payUrl: null,        /* yönləndirmə yoxdur */
      autoConfirm: true    /* nüvə dərhal confirmPayment() çağıracaq */
    };
  },
  verifyCallback() { return true; },
  parseCallback(body) {
    return { orderId: body && body.orderId, status: 'paid', amount: body && body.amount };
  }
};
