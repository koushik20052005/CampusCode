import pool from "../config/db.js";

/* =========================================================
   ORGANIZER DASHBOARD
   Counts are pre-aggregated per table BEFORE joining.
   The previous version joined participants x teams x
   projects x submissions in one FROM and relied on
   COUNT(DISTINCT ...), so Postgres built a cartesian
   product (participants x teams x submissions per
   hackathon) before counting — minutes at OpenVerse
   scale and "Failed to load organizer dashboard".
========================================================= */

export async function getOrganizerDashboard(req, res) {
  try {
    const organizerId = req.user.id;

    const statsQuery = pool.query(
      `
      WITH org_hackathons AS (
        SELECT id, status FROM hackathons WHERE organizer_id = $1
      ),
      participant_stats AS (
        SELECT COUNT(DISTINCT hp.user_id)::integer AS participants
        FROM hackathon_participants hp
        JOIN org_hackathons h ON h.id = hp.hackathon_id
      ),
      team_stats AS (
        SELECT COUNT(t.id)::integer AS teams
        FROM teams t
        JOIN org_hackathons h ON h.id = t.hackathon_id
      ),
      submission_stats AS (
        SELECT
          COUNT(s.id)::integer AS submissions,
          COUNT(s.id) FILTER (WHERE s.status = 'REVIEWED')::integer
            AS reviewed_submissions
        FROM submissions s
        JOIN projects p ON p.id = s.project_id
        JOIN teams t ON t.id = p.team_id
        JOIN org_hackathons h ON h.id = t.hackathon_id
      )
      SELECT
        (SELECT COUNT(*)::integer FROM org_hackathons)
          AS total_hackathons,
        (SELECT COUNT(*)::integer FROM org_hackathons
          WHERE status IN ('OPEN', 'LIVE', 'PAUSED'))
          AS active_hackathons,
        (SELECT participants FROM participant_stats) AS participants,
        (SELECT teams FROM team_stats) AS teams,
        (SELECT submissions FROM submission_stats) AS submissions,
        (SELECT reviewed_submissions FROM submission_stats)
          AS reviewed_submissions
      `,
      [organizerId]
    );

    const hackathonsQuery = pool.query(
      `
      SELECT
        h.id,
        h.title,
        h.description,
        h.organizer_id,
        h.track,
        h.location,
        h.start_date,
        h.end_date,
        h.registration_deadline,
        h.max_teams,
        h.event_type,
        h.settings,
        h.status,
        h.approval_status,
        h.approval_feedback,
        h.approved_by,
        h.approved_at,
        h.publication_status,
        h.published_at,
        h.published_by,
        h.current_round,
        h.created_at,
        h.updated_at,
        COALESCE(pc.participant_count, 0) AS participant_count,
        COALESCE(tc.team_count, 0) AS team_count,
        COALESCE(sc.submission_count, 0) AS submission_count,
        COALESCE(sc.reviewed_submission_count, 0)
          AS reviewed_submission_count
      FROM hackathons h
      LEFT JOIN (
        SELECT hackathon_id,
               COUNT(DISTINCT user_id)::integer AS participant_count
        FROM hackathon_participants
        GROUP BY hackathon_id
      ) pc ON pc.hackathon_id = h.id
      LEFT JOIN (
        SELECT hackathon_id, COUNT(*)::integer AS team_count
        FROM teams
        GROUP BY hackathon_id
      ) tc ON tc.hackathon_id = h.id
      LEFT JOIN (
        SELECT t.hackathon_id,
               COUNT(s.id)::integer AS submission_count,
               COUNT(s.id) FILTER (WHERE s.status = 'REVIEWED')::integer
                 AS reviewed_submission_count
        FROM submissions s
        JOIN projects p ON p.id = s.project_id
        JOIN teams t ON t.id = p.team_id
        GROUP BY t.hackathon_id
      ) sc ON sc.hackathon_id = h.id
      WHERE h.organizer_id = $1
      ORDER BY
        CASE h.status
          WHEN 'LIVE' THEN 1
          WHEN 'OPEN' THEN 2
          WHEN 'PAUSED' THEN 3
          WHEN 'DRAFT' THEN 4
          WHEN 'COMPLETED' THEN 5
          ELSE 6
        END,
        h.created_at DESC
      `,
      [organizerId]
    );

    const [statsResult, hackathonsResult] = await Promise.all([
      statsQuery,
      hackathonsQuery,
    ]);

    const currentHackathon =
      hackathonsResult.rows.find(
        (hackathon) => hackathon.status === "LIVE"
      ) ||
      hackathonsResult.rows.find(
        (hackathon) => hackathon.status === "PAUSED"
      ) ||
      hackathonsResult.rows.find(
        (hackathon) => hackathon.status === "OPEN"
      ) ||
      hackathonsResult.rows[0] ||
      null;

    const stats = statsResult.rows[0] || {};

    return res.status(200).json({
      success: true,

      stats: {
        total_hackathons: Number(
          stats.total_hackathons || 0
        ),

        active_hackathons: Number(
          stats.active_hackathons || 0
        ),

        participants: Number(
          stats.participants || 0
        ),

        teams: Number(
          stats.teams || 0
        ),

        submissions: Number(
          stats.submissions || 0
        ),

        reviewed_submissions: Number(
          stats.reviewed_submissions || 0
        ),
      },

      current_hackathon: currentHackathon,

      hackathons: hackathonsResult.rows,
    });

  } catch (error) {
    console.error(
      "GET ORGANIZER DASHBOARD ERROR:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to load organizer dashboard",

      error:
        process.env.NODE_ENV === "development"
          ? error.message
          : undefined,
    });
  }
}
