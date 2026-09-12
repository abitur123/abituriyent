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

/* Hansı provayder işləyir: açıq təyinat > avtomatik seçim */
function provider() {
  const p = config.AI_PROVIDER;
  if (p === 'anthropic' || p === 'openai') return p;
  if (config.ANTHROPIC_API_KEY) return 'anthropic';
  if (config.AI_API_KEY && config.AI_BASE_URL) return 'openai';
  return '';
}

function apiKey() {
  return provider() === 'anthropic'
    ? config.ANTHROPIC_API_KEY
    : (config.AI_API_KEY || config.ANTHROPIC_API_KEY);
}

/* Konfiqurasiya tam olmalıdır: açar + (openai üçün) base URL */
function isConfigured() {
  const pr = provider();
  if (!pr || !apiKey()) return false;
  if (pr === 'openai' && !config.AI_BASE_URL) return false;
  return true;
}

/* Daxili (Anthropic) formatı OpenAI-uyğun formata çevir */
function toOpenAI(body) {
  const msgs = body.messages.map((m) => {
    if (typeof m.content === 'string') return { role: m.role, content: m.content };
    const parts = m.content.map((c) => (c.type === 'text'
      ? { type: 'text', text: c.text }
      : { type: 'image_url', image_url: { url: 'data:' + c.source.media_type + ';base64,' + c.source.data } }));
    return { role: m.role, content: parts };
  });
  if (body.system) msgs.unshift({ role: 'system', content: body.system });
  return { model: body.model, max_tokens: body.max_tokens, messages: msgs };
}

/* Anthropic üçün cavab dərinliyi (output_config.effort).
   Yalnız AI_EFFORT təyin olunanda göndərilir. */
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
function withEffort(body) {
  const e = config.AI_EFFORT;
  if (!e || EFFORTS.indexOf(e) < 0) return body;
  return Object.assign({}, body, { output_config: { effort: e } });
}

function textOfOpenAI(j) {
  const c = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
  if (typeof c === 'string') return c.trim();
  if (Array.isArray(c)) return c.filter((x) => x && x.type === 'text').map((x) => x.text).join('').trim();
  return '';
}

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
  /* MODEL və SYSTEM client-dən QƏBUL EDİLMİR. Əvvəl hər ikisi sorğu
     gövdəsindən götürülürdü: abunə olan istənilən istifadəçi ən bahalı
     modeli seçib platformanın açarı ilə məhdudiyyətsiz LLM işlədə
     bilirdi, xərc isə sabit qiymətlə (ucuz model üzrə) yazılırdı. */
  return { messages, max_tokens: max, model: config.AI_MODEL };
}

/* Cavabı panellərin gözlədiyi kimi DÜZ MƏTN qaytarırıq
   (window.claude.complete string qaytarırdı) */
function textOf(apiResponse) {
  const c = apiResponse && apiResponse.content;
  if (!Array.isArray(c)) return '';
  return c.filter((x) => x && x.type === 'text').map((x) => x.text).join('').trim();
}

async function complete(input) {
  if (!isConfigured()) {
    return { ok: false, err: 'ai_not_configured' };
  }
  const pr = provider();
  const body = normalize(input);
  if (!body.messages.length) return { ok: false, err: 'empty_prompt' };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 90000);
  try {
    const url = pr === 'openai'
      ? config.AI_BASE_URL + '/chat/completions'
      : API_URL;
    const headers = pr === 'openai'
      ? { 'content-type': 'application/json', authorization: 'Bearer ' + apiKey() }
      : { 'content-type': 'application/json', 'x-api-key': apiKey(), 'anthropic-version': API_VERSION };

    const r = await fetch(url, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(pr === 'openai' ? toOpenAI(body) : withEffort(body)),
      signal: ctrl.signal
    });
    const j = await r.json().catch(() => null);
    if (!r.ok) {
      /* Provayderlərin xəta formatı fərqlidir: OpenAI {error:{message}},
         NVIDIA {title,detail}, bəziləri düz mətn. Hamısını jurnala salırıq
         ki, diaqnoz təxminə qalmasın. Client-ə yalnız ümumi kod gedir. */
      let msg = (j && j.error && (j.error.message || j.error))
        || (j && (j.detail || j.title || j.message))
        || (j ? JSON.stringify(j).slice(0, 300) : ('http_' + r.status));
      if (typeof msg !== 'string') msg = JSON.stringify(msg).slice(0, 300);
      /* Açar və digər həssas detallar client-ə getmir */
      console.error('[ai] API xətası (' + pr + '):', r.status, msg);
      return { ok: false, err: r.status === 429 ? 'rate_limited' : 'upstream_error',
        upstreamStatus: r.status, upstreamMessage: String(msg).slice(0, 300) };
    }
    return { ok: true, text: pr === 'openai' ? textOfOpenAI(j) : textOf(j), usage: j && j.usage };
  } catch (e) {
    if (e.name === 'AbortError') return { ok: false, err: 'timeout' };
    console.error('[ai] xəta:', e.message);
    return { ok: false, err: 'network_error' };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { complete, canUseAI, aiFeatureFor, normalize, textOf, textOfOpenAI, toOpenAI,
  provider, configured: isConfigured };
