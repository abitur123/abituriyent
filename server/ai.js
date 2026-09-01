'use strict';
/* =========================================================================
   AI proxy — Anthropic Messages API
   -------------------------------------------------------------------------
   Panellər `window.claude.complete(...)` çağırır. Bu funksiya Design Component
   host-unun verdiyi funksiyadır və adi domendə MÖVCUD DEYİL.
   abtr-ai.js həmin funksiyanı bu endpoint-ə yönləndirən shim ilə əvəz edir.

   API açarı YALNIZ serverdə qalır — brauzerə heç vaxt göndərilmir.
   Entitlement serverdə yoxlanılır: AI funksiyaları yalnız Gold planlarda.
   ========================================================================= */

const { config } = require('./config');
const billing = require('./billing');

const API_URL = 'https://api.anthropic.com/v1/messages';
const API_VERSION = '2023-06-01';

/* Hansı rol üçün hansı feature tələb olunur */
function aiFeatureFor(role) {
  return role === 'teacher' ? 'ai_question_generator' : 'ai_analysis';
}

/* İstifadəçinin AI-a girişi varmı (AUDIT-008 — serverdə) */
function canUseAI(user) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const pl = billing.activePlan(user.email);
  if (!pl) return false;
  const feats = pl.features || [];
  return feats.some((f) => String(f).startsWith('ai_'));
}

/* Panellərin göndərdiyi müxtəlif formaları normallaşdır:
     complete(prompt)                              → string
     complete({ messages:[...], max_tokens, model })
     content: string | [{type:'text'|'image', ...}]  */
function normalize(input) {
  if (typeof input === 'string') {
    return { messages: [{ role: 'user', content: input }], max_tokens: config.AI_MAX_TOKENS, model: config.AI_MODEL };
  }
  const o = input || {};
  let messages = Array.isArray(o.messages) ? o.messages : [];
  if (!messages.length && o.prompt) messages = [{ role: 'user', content: String(o.prompt) }];

  messages = messages.map((m) => {
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    let content = m.content;
    if (typeof content === 'string') return { role, content };
    if (Array.isArray(content)) {
      const parts = content.map((c) => {
        if (!c || typeof c !== 'object') return { type: 'text', text: String(c || '') };
        if (c.type === 'text') return { type: 'text', text: String(c.text || '') };
        if (c.type === 'image') {
          const src = c.source || {};
          /* data-URL gəlirsə base64-ə çevir */
          if (src.type === 'base64' && src.data) {
            return { type: 'image', source: { type: 'base64', media_type: src.media_type || 'image/png', data: String(src.data).replace(/^data:[^,]+,/, '') } };
          }
          if (typeof c.data === 'string' && c.data.startsWith('data:')) {
            const m2 = c.data.match(/^data:([^;]+);base64,(.*)$/);
            if (m2) return { type: 'image', source: { type: 'base64', media_type: m2[1], data: m2[2] } };
          }
          return null;
        }
        return { type: 'text', text: String(c.text || '') };
      }).filter(Boolean);
      return { role, content: parts.length ? parts : [{ type: 'text', text: '' }] };
    }
    return { role, content: String(content || '') };
  }).filter((m) => m.content && (typeof m.content === 'string' ? m.content.trim() : m.content.length));

  const max = Math.min(Number(o.max_tokens) || config.AI_MAX_TOKENS, 8000);
  return { messages, max_tokens: max, model: o.model || config.AI_MODEL, system: o.system || undefined };
}

/* Cavabı panellərin gözlədiyi kimi DÜZ MƏTN qaytarırıq
   (window.claude.complete string qaytarırdı) */
function textOf(apiResponse) {
  const c = apiResponse && apiResponse.content;
  if (!Array.isArray(c)) return '';
  return c.filter((x) => x && x.type === 'text').map((x) => x.text).join('').trim();
}

async function complete(input) {
  if (!config.ANTHROPIC_API_KEY) {
    return { ok: false, err: 'ai_not_configured' };
  }
  const body = normalize(input);
  if (!body.messages.length) return { ok: false, err: 'empty_prompt' };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 90000);
  try {
    const r = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': config.ANTHROPIC_API_KEY,
        'anthropic-version': API_VERSION
      },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
    const j = await r.json().catch(() => null);
    if (!r.ok) {
      const msg = (j && j.error && j.error.message) || ('http_' + r.status);
      /* Açar və digər həssas detallar client-ə getmir */
      console.error('[ai] API xətası:', r.status, msg);
      return { ok: false, err: r.status === 429 ? 'rate_limited' : 'upstream_error' };
    }
    return { ok: true, text: textOf(j), usage: j && j.usage };
  } catch (e) {
    if (e.name === 'AbortError') return { ok: false, err: 'timeout' };
    console.error('[ai] xəta:', e.message);
    return { ok: false, err: 'network_error' };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { complete, canUseAI, aiFeatureFor, normalize, textOf, configured: () => !!config.ANTHROPIC_API_KEY };
