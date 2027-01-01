import pool from "../config/db.js";

/* =========================================================
   ORGANIZER DELETE SUBMISSION (so student can resubmit)

   DELETE /api/organizer/round{1,2,3}/submissions/:submissionId

   Only that hackathon's organizer (or ADMIN) may delete.
   Deletes ONLY that round's submission row plus its
   decision/score row for that round:
     R1: round1_submissions + round1_decisions
     R2: round2_submissions + round2_decisions
         (round2_ai_analysis cascades from the submission)
     R3: round3_submissions (decision/score/feedback live
         on the submission row itself)
   The stale ai_analysis_jobs row for R1/R2 is also removed
   so the resubmission enqueues a fresh analysis instead of
   pointing at the deleted submission.
   Team, members, participants and other rounds are never
   touched, so the student team can submit that round again.
========================================================= */

const ROUND_TABLES = {
  1: { submissions: "round1_submissions", decisions: "round1_decisions" },
  2: { submissions: "round2_submissions", decisions: "round2_decisions" },
  3: { submissions: "round3_submissions", decisions: null },
};

export function deleteRoundSubmission(round) {
  const tables = ROUND_TABLES[round];

  return async function deleteSubmission(req, res) {
    const client = await pool.connect();
    try {
      const { submissionId } = req.params;

      await client.query("BEGIN");

      const submissionResult = await client.query(
        `
        SELECT
          s.id,
          s.hackathon_id,
          s.team_id,
          s.status,
          s.submitted_at,
          h.organizer_id,
          h.title AS hackathon_title,
          t.name AS team_name
        FROM ${tables.submissions} s
        INNER JOIN hackathons h ON h.id = s.hackathon_id
        INNER JOIN teams t ON t.id = s.team_id
        WHERE s.id = $1
        FOR UPDATE OF s
        `,
        [submissionId]
      );

      if (submissionResult.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({
          success: false,
          message: `Round ${round} submission not found`,
        });
      }

      const submission = submissionResult.rows[0];

      if (
        req.user.role !== "ADMIN" &&
        !(
          req.user.role === "ORGANIZER" &&
          String(submission.organizer_id) === String(req.user.id)
        )
      ) {
        await client.query("ROLLBACK");
        return res.status(403).json({
          success: false,
          message: "Only this hackathon's organizer can delete its submissions",
        });
      }

      let deletedDecisions = 0;
      if (tables.decisions) {
        const decisionResult = await client.query(
          `DELETE FROM ${tables.decisions}
           WHERE hackathon_id = $1 AND team_id = $2`,
          [submission.hackathon_id, submission.team_id]
        );
        deletedDecisions = decisionResult.rowCount;
      }

      let deletedAiJobs = 0;
      if (round === 1 || round === 2) {
        const jobResult = await client.query(
          `DELETE FROM ai_analysis_jobs
           WHERE hackathon_id = $1 AND team_id = $2 AND round = $3`,
          [submission.hackathon_id, submission.team_id, round]
        );
        deletedAiJobs = jobResult.rowCount;
      }

      const deleteResult = await client.query(
        `DELETE FROM ${tables.submissions} WHERE id = $1`,
        [submissionId]
      );

      await client.query("COMMIT");

      return res.status(200).json({
        success: true,
        message: `Round ${round} submission of team "${submission.team_name}" deleted. The team can submit again.`,
        deleted: {
          round,
          submissionId: submission.id,
          hackathonId: submission.hackathon_id,
          teamId: submission.team_id,
          teamName: submission.team_name,
          submissions: deleteResult.rowCount,
          decisions: deletedDecisions,
          aiJobs: deletedAiJobs,
        },
      });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      console.error(`ORGANIZER DELETE ROUND ${round} SUBMISSION ERROR:`, error);
      return res.status(500).json({
        success: false,
        message: `Unable to delete Round ${round} submission`,
      });
    } finally {
      client.release();
    }
  };
}
