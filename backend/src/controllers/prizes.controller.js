import pool from "../config/db.js";

async function hackathonAccess(req, hackathonId) {
  const r = await pool.query("SELECT id,title,organizer_id FROM hackathons WHERE id=$1", [hackathonId]);
  if (!r.rows.length) return null;
  const h = r.rows[0];
  h.isOrganizer = req.user.role === "ADMIN" || (req.user.role === "ORGANIZER" && req.user.id === h.organizer_id);
  return h;
}

// Rank by total R1+R2+R3 — must mirror results.controller.js exactly:
// only SELECTED Round 3 teams are ranked; R1/R2 prefer the organizer
// decision score (round1_decisions/round2_decisions keyed by
// hackathon_id+team_id) and fall back to AI scores. The previous query
// joined decisions on a non-existent submission_id column and read a
// non-existent round2_submissions.ai_score, so it always threw, the
// catch returned no rows, rank was null and every prize showed
// "Not eligible" — even for the Rank 1 team.
async function teamRank(hackathonId, teamId) {
  if (!teamId) return null;
  try {
    const r = await pool.query(`
      WITH totals AS (
        SELECT r3.team_id,
          COALESCE(
            (SELECT d.score FROM round1_decisions d WHERE d.hackathon_id=r3.hackathon_id AND d.team_id=r3.team_id LIMIT 1),
            (SELECT s.ai_score FROM round1_submissions s WHERE s.hackathon_id=r3.hackathon_id AND s.team_id=r3.team_id ORDER BY s.submitted_at DESC NULLS LAST LIMIT 1),
            0)
          + COALESCE(
            (SELECT d.score FROM round2_decisions d WHERE d.hackathon_id=r3.hackathon_id AND d.team_id=r3.team_id LIMIT 1),
            (SELECT ai.overall_score FROM round2_ai_analysis ai JOIN round2_submissions s ON s.id=ai.round2_submission_id WHERE s.hackathon_id=r3.hackathon_id AND s.team_id=r3.team_id ORDER BY ai.created_at DESC NULLS LAST LIMIT 1),
            0)
          + COALESCE(r3.score, 0) AS total,
          t.name AS team_name
        FROM round3_submissions r3
        JOIN teams t ON t.id = r3.team_id
        WHERE r3.hackathon_id=$1 AND r3.decision='SELECTED'
      ), ranked AS (
        SELECT team_id, ROW_NUMBER() OVER (ORDER BY total DESC, team_name ASC) AS rnk FROM totals
      )
      SELECT rnk FROM ranked WHERE team_id=$2`, [hackathonId, teamId]);
    return r.rows[0] ? Number(r.rows[0].rnk) : null;
  } catch (e) {
    console.error("teamRank failed", e);
    return null;
  }
}

async function studentTeam(hackathonId, userId) {
  const r = await pool.query(
    `SELECT t.id, t.name FROM teams t LEFT JOIN team_members tm ON tm.team_id=t.id
     WHERE t.hackathon_id=$1 AND (t.leader_id=$2 OR tm.user_id=$2) LIMIT 1`, [hackathonId, userId]);
  return r.rows[0] || null;
}

function eligible(prize, team, rank) {
  if (!prize.is_active) return false;
  if (prize.eligibility_type === "all") return !!team;
  if (prize.eligibility_type === "team") return !!team && String(prize.team_id) === String(team.id);
  return rank != null && rank >= (prize.rank_from || 1) && rank <= (prize.rank_to || prize.rank_from || 1);
}

export async function listPrizes(req, res) {
  try {
    const { hackathonId } = req.params;
    const h = await hackathonAccess(req, hackathonId);
    if (!h) return res.status(404).json({ success: false, message: "Hackathon not found" });
    const prizes = (await pool.query(
      `SELECT p.*, t.name AS team_name,
        (SELECT COUNT(*)::int FROM prize_claims c WHERE c.prize_id=p.id) AS claimed_count
       FROM prizes p LEFT JOIN teams t ON t.id=p.team_id
       WHERE p.hackathon_id=$1 ORDER BY p.rank_from NULLS LAST, p.created_at`, [hackathonId])).rows;
    const team = await studentTeam(hackathonId, req.user.id);
    const rank = await teamRank(hackathonId, team?.id);
    const myClaims = (await pool.query("SELECT * FROM prize_claims WHERE hackathon_id=$1 AND user_id=$2", [hackathonId, req.user.id])).rows;
    const byPrize = Object.fromEntries(myClaims.map(c => [c.prize_id, c]));
    res.json({ success: true, hackathon: { id: h.id, title: h.title }, my_team: team, my_rank: rank,
      prizes: prizes.map(p => ({ ...p, description: (h.isOrganizer || byPrize[p.id]) ? (p.description || "") : "", claim_link: (h.isOrganizer || byPrize[p.id]) ? (p.claim_link || "") : "", eligible: eligible(p, team, rank), my_claim: byPrize[p.id] || null })) });
  } catch (e) { console.error(e); res.status(500).json({ success: false, message: "Unable to load prizes" }); }
}

export async function createPrize(req, res) {
  try {
    const { hackathonId } = req.params;
    const h = await hackathonAccess(req, hackathonId);
    if (!h) return res.status(404).json({ success: false, message: "Hackathon not found" });
    if (!h.isOrganizer) return res.status(403).json({ success: false, message: "Organizer only" });
    const b = req.body || {};
    if (!b.title?.trim()) return res.status(400).json({ success: false, message: "Prize title required" });
    const r = await pool.query(
      `INSERT INTO prizes (hackathon_id,title,description,prize_value,claim_link,eligibility_type,rank_from,rank_to,team_id,quantity,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [hackathonId, b.title.trim(), b.description || "", b.prize_value || "", b.claim_link || "", b.eligibility_type || "rank",
       b.rank_from || null, b.rank_to || b.rank_from || null, b.team_id || null, b.quantity || 1, req.user.id]);
    res.status(201).json({ success: true, prize: r.rows[0] });
  } catch (e) { console.error(e); res.status(500).json({ success: false, message: "Unable to create prize" }); }
}

export async function updatePrize(req, res) {
  try {
    const cur = (await pool.query("SELECT * FROM prizes WHERE id=$1", [req.params.prizeId])).rows[0];
    if (!cur) return res.status(404).json({ success: false, message: "Prize not found" });
    const h = await hackathonAccess(req, cur.hackathon_id);
    if (!h?.isOrganizer) return res.status(403).json({ success: false, message: "Organizer only" });
    if (req.method === "DELETE") { await pool.query("DELETE FROM prizes WHERE id=$1", [cur.id]); return res.json({ success: true }); }
    const b = { ...cur, ...req.body };
    const r = await pool.query(
      `UPDATE prizes SET title=$2,description=$3,prize_value=$4,claim_link=$5,eligibility_type=$6,rank_from=$7,rank_to=$8,team_id=$9,quantity=$10,is_active=$11,updated_at=NOW() WHERE id=$1 RETURNING *`,
      [cur.id, b.title, b.description || "", b.prize_value || "", b.claim_link || "", b.eligibility_type, b.rank_from || null, b.rank_to || null, b.team_id || null, b.quantity || 1, b.is_active !== false]);
    res.json({ success: true, prize: r.rows[0] });
  } catch (e) { console.error(e); res.status(500).json({ success: false, message: "Unable to update prize" }); }
}

export async function claimPrize(req, res) {
  try {
    const prize = (await pool.query("SELECT * FROM prizes WHERE id=$1", [req.params.prizeId])).rows[0];
    if (!prize) return res.status(404).json({ success: false, message: "Prize not found" });
    const team = await studentTeam(prize.hackathon_id, req.user.id);
    const rank = await teamRank(prize.hackathon_id, team?.id);
    if (!eligible(prize, team, rank)) return res.status(403).json({ success: false, message: "You are not eligible for this prize" });
    const b = req.body || {};
    if (!b.claimant_name?.trim() || !b.whatsapp?.trim())
      return res.status(400).json({ success: false, message: "Name and WhatsApp number required" });
    const count = (await pool.query("SELECT COUNT(*)::int c FROM prize_claims WHERE prize_id=$1", [prize.id])).rows[0].c;
    const existing = (await pool.query("SELECT id FROM prize_claims WHERE prize_id=$1 AND user_id=$2", [prize.id, req.user.id])).rows[0];
    if (!existing && prize.quantity && count >= prize.quantity * 10)
      return res.status(409).json({ success: false, message: "Prize claims are full" });
    const r = await pool.query(
      `INSERT INTO prize_claims (prize_id,hackathon_id,team_id,user_id,claimant_name,whatsapp,upi_id,delivery_address)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (prize_id,user_id) DO UPDATE SET claimant_name=EXCLUDED.claimant_name,whatsapp=EXCLUDED.whatsapp,upi_id=EXCLUDED.upi_id,delivery_address=EXCLUDED.delivery_address,updated_at=NOW()
       RETURNING *`,
      [prize.id, prize.hackathon_id, team?.id || null, req.user.id, b.claimant_name.trim(), b.whatsapp.trim(), b.upi_id || "", b.delivery_address || ""]);
    res.status(201).json({ success: true, claim: r.rows[0], claim_link: prize.claim_link || "", description: prize.description || "" });
  } catch (e) { console.error(e); res.status(500).json({ success: false, message: "Unable to claim prize" }); }
}

export async function listClaims(req, res) {
  try {
    const h = await hackathonAccess(req, req.params.hackathonId);
    if (!h) return res.status(404).json({ success: false, message: "Hackathon not found" });
    if (!h.isOrganizer) return res.status(403).json({ success: false, message: "Organizer only" });
    const r = await pool.query(
      `SELECT c.*, p.title AS prize_title, t.name AS team_name, u.email
       FROM prize_claims c JOIN prizes p ON p.id=c.prize_id
       LEFT JOIN teams t ON t.id=c.team_id LEFT JOIN users u ON u.id=c.user_id
       WHERE c.hackathon_id=$1 ORDER BY c.created_at DESC`, [req.params.hackathonId]);
    res.json({ success: true, claims: r.rows });
  } catch (e) { console.error(e); res.status(500).json({ success: false, message: "Unable to load claims" }); }
}

export async function updateClaim(req, res) {
  try {
    const claim = (await pool.query("SELECT * FROM prize_claims WHERE id=$1", [req.params.claimId])).rows[0];
    if (!claim) return res.status(404).json({ success: false, message: "Claim not found" });
    const h = await hackathonAccess(req, claim.hackathon_id);
    if (!h?.isOrganizer) return res.status(403).json({ success: false, message: "Organizer only" });
    const status = String(req.body?.status || "").toUpperCase();
    if (!["CLAIMED","APPROVED","DELIVERED","REJECTED"].includes(status))
      return res.status(400).json({ success: false, message: "Invalid status" });
    const r = await pool.query("UPDATE prize_claims SET status=$2,updated_at=NOW() WHERE id=$1 RETURNING *", [claim.id, status]);
    res.json({ success: true, claim: r.rows[0] });
  } catch (e) { console.error(e); res.status(500).json({ success: false, message: "Unable to update claim" }); }
}
