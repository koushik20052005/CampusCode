/* =========================================================
   GROQ KEY POOL — rotation + failover (v6.17)

   Groq is the failover provider for AI scoring: when
   every Gemini key is exhausted, cooling down, or
   erroring, scoring falls back to Groq's OpenAI-compatible
   chat completions endpoint. Same rotation + 60s cooldown
   semantics as the Gemini pool (geminiKeys.service.js).

   Env:
     GROQ_API_KEY   — first key
     GROQ_API_KEY_2, _3, ... — extra keys. Read until
                        the first gap, so any number of
                        keys is supported.
     GROQ_API_KEYS  — comma-separated pool, e.g. key1,key2

   All sources are merged (deduplicated) into one pool,
   in this order: GROQ_API_KEY, GROQ_API_KEY_2..N, then
   GROQ_API_KEYS entries.

   Rules (same as the Gemini pool):
   - Keys are tried round-robin. A key that returns a
     retryable error (429/5xx) or a network failure goes on
     a 60s cooldown; the next key is tried immediately.
   - Auth errors (400/401/403) are NOT rotated: a bad key
     config must fail loudly, not silently burn the pool.
   - Keys are NEVER logged in full — only their index.

   If no Groq key is configured, the pool is empty and
   scoring behaves exactly as before (Gemini only).

   In-memory only: a restart resets cooldowns, which is
   safe (cooldowns are an optimization, not state).
========================================================= */

const COOLDOWN_MS = 60 * 1000;

/* Numbered extra keys: GROQ_API_KEY_2, _3, ... Read until
   the first gap (unset/empty) so the pool is unbounded. */
function loadKeys() {
  const pooled = String(process.env.GROQ_API_KEYS || "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
  const keys = [];
  const add = (key) => {
    const trimmed = String(key || "").trim();
    if (trimmed && !keys.includes(trimmed)) {
      keys.push(trimmed);
    }
  };
  // First key, then numbered extras in order (until the
  // first gap), then any comma-separated pool entries.
  add(process.env.GROQ_API_KEY);
  let n = 2;
  while (String(process.env[`GROQ_API_KEY_${n}`] || "").trim()) {
    add(process.env[`GROQ_API_KEY_${n}`]);
    n += 1;
  }
  for (const key of pooled) add(key);
  return keys;
}

let cachedKeys = null;
let cursor = 0;
const cooldownUntil = new Map(); // keyIndex -> epoch ms

function keys() {
  if (!cachedKeys) cachedKeys = loadKeys();
  return cachedKeys;
}

/* Test hook: force a reload after env changes. */
export function reloadGroqKeys() {
  cachedKeys = null;
  cursor = 0;
  cooldownUntil.clear();
}

export function groqKeyCount() {
  return keys().length;
}

function isCoolingDown(index) {
  const until = cooldownUntil.get(index);
  return until && Date.now() < until;
}

/* Next usable key index, round-robin, skipping cooldowns.
   Returns null when every key is cooling down. */
export function nextGroqKeyIndex() {
  const list = keys();
  if (list.length === 0) return null;
  for (let step = 0; step < list.length; step += 1) {
    const index = (cursor + step) % list.length;
    if (!isCoolingDown(index)) {
      cursor = (index + 1) % list.length;
      return index;
    }
  }
  return null;
}

export function getGroqKeyByIndex(index) {
  return keys()[index] || null;
}

export function reportGroqKeyFailure(index, status) {
  // Auth/config errors must surface, not rotate away silently.
  if (status === 400 || status === 401 || status === 403) return;
  cooldownUntil.set(index, Date.now() + COOLDOWN_MS);
}

export function reportGroqKeySuccess(index) {
  cooldownUntil.delete(index);
}
