/* Vercel serverless giriş nöqtəsi — bütün /api/* sorğuları buraya gəlir.
   Bütün məntiq server/server.js-dədir (adi Node serveri ilə eyni kod). */
const { handler } = require('../server/server.js');

module.exports = (req, res) =>
  handler(req, res).catch((e) => {
    console.error('[vercel]', e);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
    }
    res.end(JSON.stringify({ ok: false, err: 'server_error' }));
  });
