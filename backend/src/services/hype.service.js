import pool from "../config/db.js";

export const HYPE_LEVELS = [
  { name: "LEGEND", min: 500 },
  { name: "PRO", min: 200 },
  { name: "BUILDER", min: 50 },
  { name: "ROOKIE", min: 0 },
];

export function hypeLevel(score) {
  return HYPE_LEVELS.find((l) => score >= l.min)?.name || "ROOKIE";
}

export async function awardHype(userId, points, reason, eventId = null, dedupeKey = null) {
  try {
    const r = await pool.query(
      `INSERT INTO hype_transactions (user_id, points, reason, event_id, dedupe_key)
       VALUES ($1,$2,$3,$4,$5) ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`,
      [userId, points, reason, eventId, dedupeKey]
    );
    return r.rows.length > 0;
  } catch (e) {
    console.error("awardHype failed:", e.message);
    return false;
  }
}

export async function getHype(userId) {
  const r = await pool.query(
    `SELECT id, points, reason, event_id, created_at
     FROM hype_transactions WHERE user_id = $1 ORDER BY created_at DESC, id DESC`,
    [userId]
  );
  let running = 0;
  const chronological = [...r.rows].reverse().map((t) => {
    running += t.points;
    return { ...t, running_total: running };
  });
  const score = running;
  const level = hypeLevel(score);
  const next = [...HYPE_LEVELS].reverse().find((l) => l.min > score) || null;
  return {
    score, level,
    next_level: next ? next.name : null,
    next_level_at: next ? next.min : null,
    transactions: chronological.reverse(),
  };
}
