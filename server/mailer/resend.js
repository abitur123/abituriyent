'use strict';
/* =========================================================================
   Resend (resend.com) adapteri — npm asılılığı yoxdur, sadə REST API
   -------------------------------------------------------------------------
   RESEND_API_KEY  — resend.com → API Keys
   MAIL_FROM       — göndərən ünvan.
                     Domen təsdiqlənməyibsə 'onboarding@resend.dev' işlədin;
                     bu halda Resend YALNIZ hesab sahibinin e-poçtuna göndərir
                     (sınaq üçün kifayətdir).
   ========================================================================= */

const { config } = require('../config');

const API = 'https://api.resend.com/emails';

function configured() { return !!config.RESEND_API_KEY; }

module.exports = {
  name: 'resend',
  configured,
  async send({ to, subject, html, text }) {
    if (!configured()) return { ok: false, err: 'resend_not_configured' };

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
      const r = await fetch(API, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + config.RESEND_API_KEY,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: config.MAIL_FROM,
          to: [to],
          subject,
          html,
          text
        }),
        signal: ctrl.signal
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) {
        /* Ən çox rast gəlinən: domen təsdiqlənməyib və başqasına göndərilir */
        const msg = (j && (j.message || j.error)) || ('http_' + r.status);
        return { ok: false, err: String(msg).slice(0, 200), status: r.status };
      }
      return { ok: true, id: j && j.id };
    } catch (e) {
      return { ok: false, err: e.name === 'AbortError' ? 'timeout' : 'network_error' };
    } finally {
      clearTimeout(timer);
    }
  }
};
