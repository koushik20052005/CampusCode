/* =========================================================
   GEMINI KEY POOL — rotation + failover

   v6.16 (Oct 25, 2026) — FirstCommit '26 reliability.

   Env:
     GEMINI_API_KEY   — first key (still supported)
     GEMINI_API_KEY_2, _3, ... — extra keys, one per
                        Google Cloud project, so each has
                        its own per-minute quota. Read
                        until the first gap, so any number
                        of keys is supported.
     GEMINI_API_KEYS  — comma-separated pool, e.g.
                        key1,key2,key3 (5-10 keys for events)

   All sources are merged (deduplicated) into one pool,
   in this order: GEMINI_API_KEY, GEMINI_API_KEY_2..N,
   then GEMINI_API_KEYS entries.

   Rules:
   - Keys are tried round-robin. A key that returns a
     retryable error (429/5xx) or a network failure goes on
     a 60s cooldown; the next key is tried immediately.
   - Auth errors (400/401/403) are NOT rotated: a bad key
     config must fail loudly, not silently burn the pool.
   - Keys are NEVER logged in full — only their index.

   Important honesty note (Oct 24 discussion): keys in the
   SAME Google project share that project's total quota.
   Rotation saves you from a dead key, not from the quota
   ceiling. Pair with the worker's call pacing + a quota
   increase for flagship events.

   In-memory only: a restart resets cooldowns, which is
   safe (cooldowns are an optimization, not state).
========================================================= */

const COOLDOWN_MS = 60 * 1000;

/* Numbered extra keys: GEMINI_API_KEY_2, _3, ... Each one
   should come from its own Google Cloud project so each
   has its own per-minute quota. Read until the first gap
   (unset/empty) so the pool is unbounded. */
function loadKeys() {
  const pooled = String(process.env.GEMINI_API_KEYS || "")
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
  add(process.env.GEMINI_API_KEY);
  let n = 2;
  while (String(process.env[`GEMINI_API_KEY_${n}`] || "").trim()) {
    add(process.env[`GEMINI_API_KEY_${n}`]);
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
export function reloadGeminiKeys() {
  cachedKeys = null;
  cursor = 0;
  cooldownUntil.clear();
}

export function geminiKeyCount() {
  return keys().length;
}

function isCoolingDown(index) {
  const until = cooldownUntil.get(index);
  return until && Date.now() < until;
}

/* Next usable key index, round-robin, skipping cooldowns.
   Returns null when every key is cooling down. */
export function nextKeyIndex() {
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

export function getKeyByIndex(index) {
  return keys()[index] || null;
}

export function reportKeyFailure(index, status) {
  // Auth/config errors must surface, not rotate away silently.
  if (status === 400 || status === 401 || status === 403) return;
  cooldownUntil.set(index, Date.now() + COOLDOWN_MS);
}

export function reportKeySuccess(index) {
  cooldownUntil.delete(index);
}
