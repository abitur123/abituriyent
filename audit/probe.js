/* Audit üçün ortaq köməkçi: üç rolun sessiyasını EYNİ ANDA saxlayır. */
const http = require('http');
const HOST = '127.0.0.1', PORT = Number(process.env.AUDIT_PORT || 5174);

function raw(path, { method = 'GET', body = null, cookie = '', headers: extra = null } = {}) {
  return new Promise((resolve) => {
    const data = body == null ? null : JSON.stringify(body);
    const req = http.request({ host: HOST, port: PORT, path, method,
      headers: Object.assign({ 'content-type': 'application/json' }, cookie ? { cookie } : {}, extra || {}) },
      (res) => { let b = ''; res.on('data', (c) => b += c);
        res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch (e) {}
          resolve({ status: res.statusCode, body: j, text: b, setCookie: res.headers['set-cookie'] || [] }); }); });
    req.on('error', (e) => resolve({ status: 0, body: null, text: String(e.message), setCookie: [] }));
    if (data) req.write(data);
    req.end();
  });
}
const jar = (r) => (r.setCookie || []).map((x) => x.split(';')[0]).join('; ');

async function login(email, password) {
  const r = await raw('/api/auth/login', { method: 'POST', body: { email, password } });
  return { ok: r.status === 200 && r.body && r.body.ok, cookie: jar(r), res: r };
}
const as = (cookie) => (path, opts = {}) => raw(path, Object.assign({ cookie }, opts));

/* nəticələri toplamaq */
const results = [];
function check(name, cond, extra) {
  results.push({ name, pass: !!cond, extra: cond ? undefined : extra });
  console.log((cond ? '  ✓ ' : '  ✗ ') + name + (cond || extra === undefined ? '' : '  → ' + JSON.stringify(extra).slice(0, 240)));
  return !!cond;
}
function summary(title) {
  const f = results.filter((r) => !r.pass);
  console.log('\n  ' + '─'.repeat(56));
  console.log('  ' + title + ': ' + (results.length - f.length) + ' keçdi, ' + f.length + ' uğursuz');
  return { total: results.length, failed: f.length, failures: f };
}
module.exports = { raw, jar, login, as, check, summary, results };
