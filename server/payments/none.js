'use strict';
/* Ödəniş provayderi qoşulmayıb — bütün pullu axınlar bağlıdır.
   Production-da provayder hazır olana qədər DEFOLT budur. */
module.exports = {
  name: 'none',
  async createPayment() {
    return { ok: false, err: 'payments_disabled' };
  },
  verifyCallback() { return false; },
  parseCallback() { return null; }
};
