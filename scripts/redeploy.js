#!/usr/bin/env node
'use strict';
/* =========================================================================
   Vercel redeploy — Deploy Hook ilə.

   İstifadə:
     node --env-file=.env scripts/redeploy.js       (VERCEL_DEPLOY_HOOK .env-dən)
     npm run redeploy                                (eyni şey)
     VERCEL_DEPLOY_HOOK=https://... node scripts/redeploy.js

   Hook URL-i Vercel-də yaradılır:
     Project → Settings → Git → Deploy Hooks → Create Hook
       Name:   redeploy
       Branch: main
     Yaranan URL (https://api.vercel.com/v1/integrations/deploy/prj_.../...)
     .env faylına  VERCEL_DEPLOY_HOOK=...  kimi yapışdırın (repoya DÜŞMÜR).

   Hook sadəcə POST sorğusudur — heç bir açar/parol tələb etmir, URL-in özü
   gizli tokendir. Deploy son main commit-indən başlayır.
   ========================================================================= */

/* .env varsa oxu (Node avtomatik yükləmir) — yoxdursa sistem env-indən götürür. */
(() => {
  try {
    const fs = require('fs'), path = require('path');
    const p = path.join(__dirname, '..', '.env');
    if (!fs.existsSync(p)) return;
    fs.readFileSync(p, 'utf8').split(/\r?\n/).forEach(line => {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (m && process.env[m[1]] === undefined) {
        let v = m[2].trim();
        if ((v[0] === '"' && v.slice(-1) === '"') || (v[0] === "'" && v.slice(-1) === "'")) v = v.slice(1, -1);
        process.env[m[1]] = v;
      }
    });
  } catch (e) {}
})();

const hook = (process.env.VERCEL_DEPLOY_HOOK || '').trim();

if (!hook) {
  console.error('\n✗ VERCEL_DEPLOY_HOOK təyin olunmayıb.\n');
  console.error('  Vercel → Project → Settings → Git → Deploy Hooks → Create Hook');
  console.error('  (Name: redeploy, Branch: main), sonra yaranan URL-i .env-ə yazın:');
  console.error('    VERCEL_DEPLOY_HOOK=https://api.vercel.com/v1/integrations/deploy/prj_.../...\n');
  console.error('  Sonra:  npm run redeploy\n');
  process.exit(1);
}

if (!/^https:\/\/api\.vercel\.com\/v1\/integrations\/deploy\//.test(hook)) {
  console.error('\n✗ VERCEL_DEPLOY_HOOK Vercel deploy hook URL-inə oxşamır.');
  console.error('  Gözlənilən format: https://api.vercel.com/v1/integrations/deploy/prj_.../...\n');
  process.exit(1);
}

(async () => {
  try {
    const res = await fetch(hook, { method: 'POST' });
    const text = await res.text();
    let body; try { body = JSON.parse(text); } catch { body = text; }

    if (!res.ok) {
      console.error('\n✗ Redeploy alınmadı — HTTP ' + res.status);
      console.error('  ', typeof body === 'string' ? body : JSON.stringify(body));
      console.error('  (Hook silinibsə və ya URL səhvdirsə Vercel-də yenidən yaradın.)\n');
      process.exit(1);
    }

    const job = (body && body.job) || {};
    console.log('\n✓ Redeploy başladıldı.');
    if (job.id) console.log('  Job ID:   ' + job.id);
    if (job.state) console.log('  State:    ' + job.state);
    if (job.createdAt) console.log('  Yaradıldı: ' + new Date(job.createdAt).toISOString());
    console.log('\n  Gedişat: Vercel → Project → Deployments.\n');
  } catch (e) {
    console.error('\n✗ Şəbəkə xətası: ' + (e && e.message ? e.message : e) + '\n');
    process.exit(1);
  }
})();
