'use strict';
/* Email provayderi yoxdur — məktub göndərilmir.
   Təsdiq linki server logunda göstərilir (yalnız inkişaf üçün). */
module.exports = {
  name: 'none',
  configured() { return false; },
  async send({ to, subject }) {
    console.log('[mail:none] göndərilmədi (provayder yoxdur) →', to, '|', subject);
    return { ok: false, err: 'mail_not_configured' };
  }
};
