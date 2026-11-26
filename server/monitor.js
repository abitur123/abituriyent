'use strict';
/* =========================================================================
   PART 28 — Texniki monitorinq & sistem sağlamlığı
   -------------------------------------------------------------------------
   DÜRÜSTLÜK: yalnız REAL ölçülən metrikalar. Ölçülə bilməyən (məs. Supabase
   daxili performansı, serverless-də davamlı uptime) «unavailable» kimi
   göstərilir — UYDURMA metrika yoxdur. Alertlər real həddən keçəndə yaranır
   və DUBLİKAT alert yaradılmır (eyni açar pəncərə daxilində birləşir).

   Qeyd: serverless (Vercel) rejimində bu sayğaclar HƏR instansiya üçün
   ayrıdır və soyuq başlanğıcda sıfırlanır — ona görə snapshot «scope»
   sahəsi ilə bunu açıq bildirir.
   ========================================================================= */

const CAP = 2000;                 /* saxlanan son sorğu sayı */
const buf = [];                   /* { t, ms, status, api } */
let startedAt = Date.now();
let totalEver = 0;

function record(rec) {
  if (!rec) return;
  totalEver++;
  buf.push({ t: Date.now(), ms: Number(rec.ms) || 0, status: Number(rec.status) || 0, api: !!rec.api });
  if (buf.length > CAP) buf.splice(0, buf.length - CAP);
}

function pctl(sorted, p) {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[i];
}

/* Sorğu metrikaları — pəncərə (ms) daxilində. */
function metrics(windowMs) {
  const now = Date.now();
  const win = windowMs || 15 * 60 * 1000;
  const rows = buf.filter((r) => now - r.t <= win);
  const total = rows.length;
  const serverErr = rows.filter((r) => r.status >= 500).length;
  const clientErr = rows.filter((r) => r.status >= 400 && r.status < 500).length;
  const lat = rows.map((r) => r.ms).sort((a, b) => a - b);
  const sum = lat.reduce((a, b) => a + b, 0);
  const lastMin = buf.filter((r) => now - r.t <= 60000).length;
  return {
    windowMin: Math.round(win / 60000),
    total, serverErrors: serverErr, clientErrors: clientErr,
    errorRate: total ? Math.round((serverErr / total) * 10000) / 10000 : 0,
    avgMs: total ? Math.round(sum / total) : 0,
    p95Ms: Math.round(pctl(lat, 95)),
    maxMs: lat.length ? lat[lat.length - 1] : 0,
    rpm: lastMin,
    sampled: buf.length, totalEver
  };
}

/* Proses resursları (REAL — Node prosesi). */
function resources() {
  let mem = null;
  try { const m = process.memoryUsage(); mem = { rssMB: Math.round(m.rss / 1048576), heapMB: Math.round(m.heapUsed / 1048576) }; } catch (e) {}
  return { memory: mem, uptimeSec: Math.round((Date.now() - startedAt) / 1000) };
}

/* Həddlər — real dəyərlərlə müqayisə olunur. */
const TH = { errorRateWarn: 0.05, errorRateCrit: 0.15, p95Warn: 1500, p95Crit: 4000, memWarnMB: 400, memCritMB: 800 };

/* Alert qiymətləndirmə — yalnız real metrikadan. */
function evaluate(m, res, opts) {
  opts = opts || {};
  const th = Object.assign({}, TH, opts.thresholds || {});
  const out = [];
  const add = (key, level, metric, value, msg) => out.push({ key, level, metric, value, msg });
  if (m.total >= (opts.minSamples || 20)) {
    if (m.errorRate >= th.errorRateCrit) add('error_rate', 'critical', 'errorRate', m.errorRate, 'Server xəta nisbəti kritikdir (' + Math.round(m.errorRate * 100) + '%)');
    else if (m.errorRate >= th.errorRateWarn) add('error_rate', 'warning', 'errorRate', m.errorRate, 'Server xəta nisbəti yüksəkdir (' + Math.round(m.errorRate * 100) + '%)');
    if (m.p95Ms >= th.p95Crit) add('latency', 'critical', 'p95Ms', m.p95Ms, 'Cavab vaxtı (p95) çox yüksəkdir (' + m.p95Ms + 'ms)');
    else if (m.p95Ms >= th.p95Warn) add('latency', 'warning', 'p95Ms', m.p95Ms, 'Cavab vaxtı (p95) yüksəkdir (' + m.p95Ms + 'ms)');
  }
  if (res && res.memory && res.memory.rssMB) {
    if (res.memory.rssMB >= th.memCritMB) add('memory', 'critical', 'rssMB', res.memory.rssMB, 'Yaddaş istifadəsi kritikdir (' + res.memory.rssMB + 'MB)');
    else if (res.memory.rssMB >= th.memWarnMB) add('memory', 'warning', 'rssMB', res.memory.rssMB, 'Yaddaş istifadəsi yüksəkdir (' + res.memory.rssMB + 'MB)');
  }
  if (opts.dbError) add('database', 'critical', 'dbError', 1, 'Verilənlər bazası xətası: ' + String(opts.dbError).slice(0, 120));
  return out;
}

/* DUBLİKAT alert qarşısı — eyni açar pəncərə daxilində birləşir. */
function dedupeAlerts(existing, incoming, windowMs, now) {
  const list = Array.isArray(existing) ? existing.slice() : [];
  const win = windowMs || 30 * 60 * 1000;
  const t = now || Date.now();
  let added = 0;
  (incoming || []).forEach((a) => {
    const prior = list.find((x) => x && x.key === a.key && (t - new Date(x.lastAt).getTime()) <= win);
    if (prior) {
      prior.count = (prior.count || 1) + 1;
      prior.lastAt = new Date(t).toISOString();
      if (a.level === 'critical') prior.level = 'critical';
      prior.value = a.value;
    } else {
      list.unshift({ id: 'al_' + t.toString(36) + '_' + Math.random().toString(36).slice(2, 6),
        key: a.key, level: a.level, metric: a.metric, value: a.value, msg: a.msg,
        firstAt: new Date(t).toISOString(), lastAt: new Date(t).toISOString(), count: 1 });
      added++;
    }
  });
  return { list: list.slice(0, 500), added };
}

function reset() { buf.length = 0; startedAt = Date.now(); totalEver = 0; }

module.exports = { record, metrics, resources, evaluate, dedupeAlerts, TH, reset };
