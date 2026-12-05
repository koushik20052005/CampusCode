import pool from "../config/db.js";

import {
  analyzeRound2ProjectWithAI,
  computeContentHash,
} from "../services/ai.service.js";

/* =========================================================
   v6.17 — the old inline Gemini scoring is REMOVED.

   This controller used to call Gemini directly and ask it
   to assign 0-100 scores (novelty / relevance / innovation
   / technical / impact) at temperature 0.2, with a prompt
   that contained only the hackathon title — no description,
   no track, no problem statement. Two consequences:

   1. The AI judged the PDF in a vacuum, not against the
      event's actual requirements ("Relevance" had nothing
      to be relevant to).
   2. Every re-analysis re-ran the model at temp 0.2 (and
      could fall back to a different model), so the same
      submission got a different score each time.

   Scoring now goes through the shared facts-based path in
   ai.service.js (temp 0 extraction + deterministic rubric
   in scoring.service.js), grounded in the event's title +
   track + description, with a content-hash cache so an
   unchanged submission returns its stored score.
========================================================= */

// ============================================================
// HELPER — CHECK ORGANIZER / ADMIN ACCESS
// ============================================================

const checkOrganizerAccess = async (
  hackathonId,
  user
) => {
  const result =
    await pool.query(
      `
      SELECT
        id,
        title,
        organizer_id,
        publication_status,
        current_round
      FROM hackathons
      WHERE id = $1
      LIMIT 1
      `,
      [hackathonId]
    );

  if (
    result.rows.length === 0
  ) {
    return {
      allowed: false,
      status: 404,
      message:
        "Hackathon not found",
    };
  }

  const hackathon =
    result.rows[0];

  if (user.role === "ADMIN") {
    return {
      allowed: true,
      hackathon,
    };
  }

  if (
    user.role !== "ORGANIZER" ||
    hackathon.organizer_id !==
      user.id
  ) {
    return {
      allowed: false,
      status: 403,
      message:
        "You do not have permission to manage this hackathon",
    };
  }

  return {
    allowed: true,
    hackathon,
  };
};

// ============================================================
// GET ROUND 2 SUBMISSIONS
// GET /api/organizer/round2/hackathons/:hackathonId/submissions
// ============================================================

export const getRound2Submissions =
  async (req, res) => {
    try {
      const {
        hackathonId,
      } = req.params;

      // --------------------------------------------------------
      // Check organizer/admin access
      // --------------------------------------------------------

      const access =
        await checkOrganizerAccess(
          hackathonId,
          req.user
        );

      if (!access.allowed) {
        return res
          .status(access.status)
          .json({
            success: false,
            message:
              access.message,
          });
      }

      const hackathon =
        access.hackathon;

      // --------------------------------------------------------
      // Get Round 2
      // --------------------------------------------------------

      const roundResult =
        await pool.query(
          `
          SELECT
            id,
            round_number,
            title,
            status,
            start_at,
            end_at,
            activated_at,
            activated_by,
            completed_at
          FROM hackathon_rounds
          WHERE hackathon_id = $1
            AND round_number = 2
          LIMIT 1
          `,
          [hackathonId]
        );

      if (
        roundResult.rows.length ===
        0
      ) {
        return res.status(404).json({
          success: false,
          message:
            "Round 2 not found",
        });
      }

      const round =
        roundResult.rows[0];

      // --------------------------------------------------------
      // Get submissions + AI analysis + organizer decision
      // --------------------------------------------------------

      const submissionsResult =
        await pool.query(
          `
          SELECT
            rs.id,
            rs.hackathon_id,
            rs.team_id,
            rs.submitted_by,

            rs.github_url,
            rs.demo_url,
            rs.pdf_url,
            rs.organizer_note,
            rs.pdf_file_name,
            rs.pdf_file_path,
            rs.extracted_text,

            rs.status,
            rs.feedback_draft,
            rs.submitted_at,
            rs.created_at,
            rs.updated_at,

            t.name AS team_name,

            u.name AS submitted_by_name,
            u.email AS submitted_by_email,

            ai.id AS ai_analysis_id,
            ai.novelty_score,
            ai.relevance_score,
            ai.innovation_score,
            ai.technical_score,
            ai.impact_score,
            ai.overall_score,
            ai.recommendation,
            ai.feedback AS ai_feedback,
            ai.model_name,
            ai.created_at AS ai_analyzed_at,

            d.id AS decision_id,
            d.decision,
            d.organizer_feedback,
            d.score AS decision_score,
            d.decided_by,
            d.decided_at

          FROM round2_submissions rs

          LEFT JOIN teams t
            ON t.id = rs.team_id

          LEFT JOIN users u
            ON u.id = rs.submitted_by

          LEFT JOIN round2_ai_analysis ai
            ON ai.round2_submission_id = rs.id

          LEFT JOIN round2_decisions d
            ON d.round2_submission_id = rs.id

          WHERE rs.hackathon_id = $1

          ORDER BY
            rs.submitted_at DESC NULLS LAST,
            rs.created_at DESC
          `,
          [hackathonId]
        );

      // --------------------------------------------------------
      // Format submissions
      // --------------------------------------------------------

      const submissions =
        submissionsResult.rows.map(
          (row) => ({
            id: row.id,

            hackathon_id:
              row.hackathon_id,

            team: {
              id: row.team_id,
              name: row.team_name,
            },

            submitted_by: {
              id: row.submitted_by,
              name:
                row.submitted_by_name,
              email:
                row.submitted_by_email,
            },

            github_url:
              row.github_url,

            demo_url:
              row.demo_url,

            pdf: {
              url: row.pdf_url,
              file_name:
                row.pdf_file_name,
              file_path:
                row.pdf_file_path,
            },

            organizer_note:
              row.organizer_note,

            extracted_text:
              row.extracted_text,

            status: row.status,

            feedback_draft: row.feedback_draft,

            submitted_at:
              row.submitted_at,
            created_at:
              row.created_at,
            updated_at:
              row.updated_at,

            ai_analysis:
              row.ai_analysis_id
                ? {
                    id:
                      row.ai_analysis_id,

                    novelty_score:
                      row.novelty_score,

                    relevance_score:
                      row.relevance_score,

                    innovation_score:
                      row.innovation_score,

                    technical_score:
                      row.technical_score,

                    impact_score:
                      row.impact_score,

                    overall_score:
                      row.overall_score,

                    recommendation:
                      row.recommendation,

                    feedback:
                      row.ai_feedback,

                    model_name:
                      row.model_name,

                    analyzed_at:
                      row.ai_analyzed_at,
                  }
                : null,

            organizer_decision:
              row.decision_id
                ? {
                    id:
                      row.decision_id,

                    decision:
                      row.decision,

                    feedback:
                      row.organizer_feedback,

                    score:
                      row.decision_score !==
                        null &&
                      row.decision_score !==
                        undefined
                        ? Number(
                            row.decision_score
                          )
                        : null,

                    decided_by:
                      row.decided_by,

                    decided_at:
                      row.decided_at,
                  }
                : null,
          })
        );

      return res.status(200).json({
        success: true,

        hackathon: {
          id: hackathon.id,
          title: hackathon.title,
          publication_status:
            hackathon.publication_status,
          current_round:
            hackathon.current_round,
        },

        round: {
          id: round.id,
          number:
            round.round_number,
          title: round.title,
          status: round.status,
          start_at:
            round.start_at,
          end_at: round.end_at,
          activated_at:
            round.activated_at,
          completed_at:
            round.completed_at,
        },

        count:
          submissions.length,

        submissions,
      });
    } catch (error) {
      console.error(
        "Get Round 2 submissions error:",
        error
      );

      return res.status(500).json({
        success: false,
        message:
          "Failed to get Round 2 submissions",
        error: error.message,
      });
    }
  };

// ============================================================
// ANALYZE ROUND 2 SUBMISSION WITH GEMINI
// POST /api/organizer/round2/submissions/:submissionId/analyze
// ============================================================

export const analyzeRound2Submission =
  async (req, res) => {
    try {
      const {
        submissionId,
      } = req.params;

      // --------------------------------------------------------
      // Get submission + hackathon
      // --------------------------------------------------------
      // v6.17 — description + track are fetched too: they ARE
      // the event's problem statement / theme / type, and the
      // shared scoring path judges the submission against
      // them (the old code fetched only the title).

      const submissionResult =
        await pool.query(
          `
          SELECT
            rs.id,
            rs.hackathon_id,
            rs.team_id,
            rs.submitted_by,
            rs.github_url,
            rs.pdf_url,
            rs.pdf_file_name,
            rs.extracted_text,
            rs.status,

            h.title AS hackathon_title,
            h.description AS hackathon_description,
            h.track AS hackathon_track,
            h.organizer_id,
            h.publication_status,
            h.current_round

          FROM round2_submissions rs

          INNER JOIN hackathons h
            ON h.id = rs.hackathon_id

          WHERE rs.id = $1
          LIMIT 1
          `,
          [submissionId]
        );

      if (
        submissionResult.rows.length ===
        0
      ) {
        return res.status(404).json({
          success: false,
          message:
            "Round 2 submission not found",
        });
      }

      const submission =
        submissionResult.rows[0];

      // --------------------------------------------------------
      // Permission
      // --------------------------------------------------------

      if (
        req.user.role !== "ADMIN" &&
        (
          req.user.role !==
            "ORGANIZER" ||
          submission.organizer_id !==
            req.user.id
        )
      ) {
        return res.status(403).json({
          success: false,
          message:
            "You do not have permission to analyze this submission",
        });
      }

      // --------------------------------------------------------
      // Check extracted PDF text
      // --------------------------------------------------------

      if (
        !submission.extracted_text ||
        !submission.extracted_text.trim()
      ) {
        return res.status(400).json({
          success: false,
          message:
            "No extracted PDF text is available for AI analysis",
        });
      }

      // --------------------------------------------------------
      // Prepare AI context
      // --------------------------------------------------------

      const githubUrl =
        submission.github_url ||
        "Not provided";

      const pdfText =
        submission.extracted_text.trim();

      const maxCharacters = 30000;

      const limitedPdfText =
        pdfText.length >
        maxCharacters
          ? pdfText.substring(
              0,
              maxCharacters
            ) +
            "\n\n[PDF text truncated for AI analysis]"
          : pdfText;

      // --------------------------------------------------------
      // DETERMINISM CACHE (v6.17)
      // Same PDF text + GitHub URL -> same stored score, every
      // time. The AI is NOT re-run for unchanged content, so a
      // re-analysis can no longer return a different score.
      // Only changed content is re-scored.
      // --------------------------------------------------------

      const contentHash = computeContentHash(
        limitedPdfText,
        githubUrl
      );

      const existingResult =
        await pool.query(
          `
          SELECT *
          FROM round2_ai_analysis
          WHERE round2_submission_id = $1
          LIMIT 1
          `,
          [submission.id]
        );

      if (
        existingResult.rows.length > 0 &&
        existingResult.rows[0]
          .content_hash === contentHash
      ) {
        return res.status(200).json({
          success: true,

          message:
            "Round 2 submission analysis returned from cache (submission unchanged)",

          cached: true,

          submission_id:
            submission.id,

          analysis:
            existingResult.rows[0],
        });
      }

      // --------------------------------------------------------
      // Mark submission UNDER_REVIEW
      // --------------------------------------------------------

      await pool.query(
        `
        UPDATE round2_submissions
        SET
          status = 'UNDER_REVIEW',
          updated_at = NOW()
        WHERE id = $1
        `,
        [submission.id]
      );

      // --------------------------------------------------------
      // Score via the shared facts-based path (v6.17).
      // Temp-0 extraction + deterministic rubric, grounded in
      // the event's title + track + description. The LLM never
      // assigns a score directly anymore.
      // --------------------------------------------------------

      const analysis =
        await analyzeRound2ProjectWithAI({
          hackathon_title:
            submission.hackathon_title,
          hackathon_description:
            submission.hackathon_description,
          hackathon_track:
            submission.hackathon_track,
          github_url:
            submission.github_url,
          pdf_text: limitedPdfText,
        });

      // --------------------------------------------------------
      // Normalize recommendation (defensive: the rubric
      // already returns exactly one of these)
      // --------------------------------------------------------

      const allowedRecommendations =
        [
          "SELECT",
          "REVIEW",
          "REJECT",
        ];

      let recommendation =
        String(
          analysis.recommendation ||
            "REVIEW"
        )
          .trim()
          .toUpperCase();

      if (
        !allowedRecommendations.includes(
          recommendation
        )
      ) {
        recommendation =
          "REVIEW";
      }

      // --------------------------------------------------------
      // Build feedback (same shape the worker stores, so the
      // organizer screen reads manual + automatic analyses
      // identically)
      // --------------------------------------------------------

      const feedback = {
        strengths:
          Array.isArray(
            analysis.strengths
          )
            ? analysis.strengths
            : [],

        weaknesses:
          Array.isArray(
            analysis.weaknesses
          )
            ? analysis.weaknesses
            : [],

        suggestions:
          Array.isArray(
            analysis.suggestions
          )
            ? analysis.suggestions
            : [],

        feedback:
          String(
            analysis.feedback || ""
          ),
      };

      // --------------------------------------------------------
      // Save AI analysis (incl. algorithmic criteria +
      // content hash for the determinism cache)
      // --------------------------------------------------------

      const analysisResult =
        await pool.query(
          `
          INSERT INTO round2_ai_analysis (
            round2_submission_id,
            novelty_score,
            relevance_score,
            innovation_score,
            technical_score,
            impact_score,
            overall_score,
            recommendation,
            feedback,
            model_name,
            theme_fit_score,
            feasibility_score,
            clarity_score,
            theme_verdict,
            score_breakdown,
            content_hash,
            created_at
          )
          VALUES (
            $1,
            $2,
            $3,
            $4,
            $5,
            $6,
            $7,
            $8,
            $9,
            $10,
            $11,
            $12,
            $13,
            $14,
            $15,
            $16,
            NOW()
          )
          ON CONFLICT (round2_submission_id)
          DO UPDATE SET
            novelty_score =
              EXCLUDED.novelty_score,

            relevance_score =
              EXCLUDED.relevance_score,

            innovation_score =
              EXCLUDED.innovation_score,

            technical_score =
              EXCLUDED.technical_score,

            impact_score =
              EXCLUDED.impact_score,

            overall_score =
              EXCLUDED.overall_score,

            recommendation =
              EXCLUDED.recommendation,

            feedback =
              EXCLUDED.feedback,

            model_name =
              EXCLUDED.model_name,

            theme_fit_score =
              EXCLUDED.theme_fit_score,

            feasibility_score =
              EXCLUDED.feasibility_score,

            clarity_score =
              EXCLUDED.clarity_score,

            theme_verdict =
              EXCLUDED.theme_verdict,

            score_breakdown =
              EXCLUDED.score_breakdown,

            content_hash =
              EXCLUDED.content_hash,

            created_at =
              NOW()

          RETURNING *
          `,
          [
            submission.id,
            analysis.novelty_score,
            analysis.relevance_score,
            analysis.innovation_score,
            analysis.technical_score,
            analysis.impact_score,
            analysis.overall_score,
            recommendation,
            JSON.stringify(
              feedback
            ),
            analysis.model_name,
            analysis.theme_fit_score ?? null,
            analysis.feasibility_score ?? null,
            analysis.clarity_score ?? null,
            analysis.theme_verdict || null,
            analysis.breakdown
              ? JSON.stringify(
                  analysis.breakdown
                )
              : null,
            contentHash,
          ]
        );

      // --------------------------------------------------------
      // Mark submission REVIEWED
      // --------------------------------------------------------

      await pool.query(
        `
        UPDATE round2_submissions
        SET
          status = 'REVIEWED',
          updated_at = NOW()
        WHERE id = $1
        `,
        [submission.id]
      );

      // --------------------------------------------------------
      // Success
      // --------------------------------------------------------

      return res.status(200).json({
        success: true,

        message:
          "Round 2 submission analyzed successfully",

        cached: false,

        submission_id:
          submission.id,

        analysis:
          analysisResult.rows[0],
      });
    } catch (error) {
      console.error(
        "Analyze Round 2 submission error:",
        error
      );

      // Restore status if possible
      try {
        if (
          req.params.submissionId
        ) {
          await pool.query(
            `
            UPDATE round2_submissions
            SET
              status = 'SUBMITTED',
              updated_at = NOW()
            WHERE id = $1
              AND status = 'UNDER_REVIEW'
            `,
            [
              req.params
                .submissionId,
            ]
          );
        }
      } catch (statusError) {
        console.error(
          "Failed to restore submission status:",
          statusError
        );
      }

      return res.status(500).json({
        success: false,
        message:
          "Failed to analyze Round 2 submission",
        error:
          error.message,
      });
    }
  };

// ============================================================
// ORGANIZER DECISION
// PATCH /api/organizer/round2/submissions/:submissionId/decision
// ============================================================

export const decideRound2Submission =
  async (req, res) => {
    try {
      const {
        submissionId,
      } = req.params;

      const {
        decision,
        feedback,
        score,
      } = req.body;

      // --------------------------------------------------------
      // Validate decision
      // --------------------------------------------------------

      const normalizedDecision =
        String(decision || "")
          .trim()
          .toUpperCase();

      if (
        ![
          "SELECTED",
          "REJECTED",
        ].includes(
          normalizedDecision
        )
      ) {
        return res.status(400).json({
          success: false,
          message:
            "Decision must be SELECTED or REJECTED",
        });
      }

      // --------------------------------------------------------
      // Validate feedback
      // --------------------------------------------------------

      const organizerFeedback =
        typeof feedback ===
        "string"
          ? feedback.trim()
          : null;

      // --------------------------------------------------------
      // Validate score (organizer score, out of 100 — same as R3)
      // --------------------------------------------------------

      const normalizedScore = Number(score);

      if (
        score === undefined ||
        score === null ||
        score === "" ||
        !Number.isFinite(normalizedScore) ||
        normalizedScore < 0 ||
        normalizedScore > 100
      ) {
        return res.status(400).json({
          success: false,
          message:
            "Please enter a score between 0 and 100",
        });
      }

      // --------------------------------------------------------
      // Get submission
      // --------------------------------------------------------

      const submissionResult =
        await pool.query(
          `
          SELECT
            rs.id,
            rs.hackathon_id,
            rs.team_id,
            rs.status,

            h.organizer_id,
            h.current_round,
            h.title AS hackathon_title

          FROM round2_submissions rs

          INNER JOIN hackathons h
            ON h.id = rs.hackathon_id

          WHERE rs.id = $1
          LIMIT 1
          `,
          [submissionId]
        );

      if (
        submissionResult.rows
          .length === 0
      ) {
        return res.status(404).json({
          success: false,
          message:
            "Round 2 submission not found",
        });
      }

      const submission =
        submissionResult.rows[0];

      // --------------------------------------------------------
      // Permission
      // --------------------------------------------------------

      if (
        req.user.role !== "ADMIN" &&
        (
          req.user.role !==
            "ORGANIZER" ||
          submission.organizer_id !==
            req.user.id
        )
      ) {
        return res.status(403).json({
          success: false,
          message:
            "You do not have permission to decide this submission",
        });
      }

      // --------------------------------------------------------
      // Check submission status
      // --------------------------------------------------------

      const allowedStatuses = [
        "SUBMITTED",
        "UNDER_REVIEW",
        "REVIEWED",
      ];

      if (
        !allowedStatuses.includes(
          submission.status
        )
      ) {
        return res.status(400).json({
          success: false,
          message:
            "This submission cannot be reviewed in its current state",
          current_status:
            submission.status,
        });
      }

      // --------------------------------------------------------
      // Check whether AI analysis exists
      // --------------------------------------------------------

      const analysisResult =
        await pool.query(
          `
          SELECT
            id,
            recommendation,
            overall_score
          FROM round2_ai_analysis
          WHERE round2_submission_id = $1
          LIMIT 1
          `,
          [submission.id]
        );

      /*
        AI analysis is advisory only.

        Organizer/Admin remains the final decision-maker.

        Therefore we allow a decision even if AI analysis
        has not been generated.
      */

      // --------------------------------------------------------
      // Submission status
      // --------------------------------------------------------

      const submissionStatus =
        normalizedDecision ===
        "REJECTED"
          ? "REJECTED"
          : "REVIEWED";

      // --------------------------------------------------------
      // TEAM STATUS
      // --------------------------------------------------------

      const teamStatus =
        normalizedDecision ===
        "SELECTED"
          ? "FINALIST"
          : "DISQUALIFIED";

      // --------------------------------------------------------
      // Transaction
      // --------------------------------------------------------

      const client =
        await pool.connect();

      try {
        await client.query(
          "BEGIN"
        );

        // ------------------------------------------------------
        // Lock submission
        // ------------------------------------------------------

        const lockedSubmissionResult =
          await client.query(
            `
            SELECT
              id,
              hackathon_id,
              team_id,
              status
            FROM round2_submissions
            WHERE id = $1
            FOR UPDATE
            `,
            [submission.id]
          );

        if (
          lockedSubmissionResult
            .rows.length === 0
        ) {
          throw new Error(
            "Round 2 submission disappeared during transaction"
          );
        }

        const lockedSubmission =
          lockedSubmissionResult
            .rows[0];

        // ------------------------------------------------------
        // Check existing decision
        // ------------------------------------------------------

        const existingDecision =
          await client.query(
            `
            SELECT
              id
            FROM round2_decisions
            WHERE round2_submission_id = $1
            LIMIT 1
            `,
            [submission.id]
          );

        let decisionResult;

        if (
          existingDecision.rows
            .length > 0
        ) {
          // ----------------------------------------------------
          // Update existing decision
          // ----------------------------------------------------

          decisionResult =
            await client.query(
              `
              UPDATE round2_decisions
              SET
                decision = $1,
                decided_by = $2,
                organizer_feedback = $3,
                score = $4,
                decided_at = NOW()
              WHERE round2_submission_id = $5
              RETURNING *
              `,
              [
                normalizedDecision,
                req.user.id,
                organizerFeedback,
                normalizedScore,
                submission.id,
              ]
            );
        } else {
          // ----------------------------------------------------
          // Create decision
          // ----------------------------------------------------

          decisionResult =
            await client.query(
              `
              INSERT INTO round2_decisions (
                hackathon_id,
                team_id,
                round2_submission_id,
                decision,
                decided_by,
                organizer_feedback,
                score,
                decided_at
              )
              VALUES (
                $1,
                $2,
                $3,
                $4,
                $5,
                $6,
                $7,
                NOW()
              )
              RETURNING *
              `,
              [
                submission.hackathon_id,
                submission.team_id,
                submission.id,
                normalizedDecision,
                req.user.id,
                organizerFeedback,
                normalizedScore,
              ]
            );
        }

        // ------------------------------------------------------
        // Update submission status
        // ------------------------------------------------------

        await client.query(
          `
          UPDATE round2_submissions
          SET
            status = $1,
            updated_at = NOW()
          WHERE id = $2
          `,
          [
            submissionStatus,
            submission.id,
          ]
        );

        // ------------------------------------------------------
        // Update team status
        // ------------------------------------------------------

        await client.query(
          `
          UPDATE teams
          SET
            status = $1,
            updated_at = NOW()
          WHERE id = $2
          `,
          [
            teamStatus,
            submission.team_id,
          ]
        );

        /*
          IMPORTANT:

          We intentionally DO NOT update:

            hackathons.current_round

          Selecting one team for Round 3 must NOT automatically
          move the entire hackathon to Round 3.

          Round 3 activation is handled separately by the
          hackathon round activation endpoint.
        */

        // ------------------------------------------------------
        // Get updated team
        // ------------------------------------------------------

        const updatedTeamResult =
          await client.query(
            `
            SELECT
              id,
              name,
              status
            FROM teams
            WHERE id = $1
            LIMIT 1
            `,
            [submission.team_id]
          );

        const updatedTeam =
          updatedTeamResult.rows[0] ||
          null;

        // ------------------------------------------------------
        // COMMIT
        // ------------------------------------------------------

        await client.query(
          "COMMIT"
        );

        // ------------------------------------------------------
        // Success
        // ------------------------------------------------------

        return res.status(200).json({
          success: true,

          message:
            normalizedDecision ===
            "SELECTED"
              ? "Round 2 submission selected successfully."
              : "Round 2 submission rejected successfully.",

          decision:
            normalizedDecision,

          submission: {
            id: submission.id,

            status:
              submissionStatus,

            team_id:
              submission.team_id,

            hackathon_id:
              submission.hackathon_id,

            decision:
              normalizedDecision,
          },

          team: updatedTeam
            ? {
                id:
                  updatedTeam.id,

                name:
                  updatedTeam.name,

                status:
                  updatedTeam.status,
              }
            : {
                id:
                  submission.team_id,

                status:
                  teamStatus,
              },

          organizer_feedback:
            organizerFeedback,

          ai_analysis_available:
            analysisResult.rows
              .length > 0,

          decision_record:
            decisionResult.rows[0],
        });
      } catch (transactionError) {
        await client.query(
          "ROLLBACK"
        );

        throw transactionError;
      } finally {
        client.release();
      }
    } catch (error) {
      console.error(
        "Decide Round 2 submission error:",
        error
      );

      return res.status(500).json({
        success: false,

        message:
          "Failed to decide Round 2 submission",

        error:
          error.message,
      });
    }
  };
/*
=========================================================
SAVE FEEDBACK DRAFT (no decision)
PATCH /organizer/round2/submissions/:submissionId/feedback
=========================================================
*/
export async function saveRound2FeedbackDraft(req, res) {
  try {
    const { submissionId } = req.params;
    const { feedback_draft } = req.body;

    if (!submissionId) {
      return res.status(400).json({ success: false, message: "Submission ID is required" });
    }

    const check = await pool.query(
      `SELECT r2.id, h.organizer_id
       FROM round2_submissions r2
       INNER JOIN hackathons h ON h.id = r2.hackathon_id
       WHERE r2.id = $1 LIMIT 1`,
      [submissionId]
    );

    if (!check.rows.length) {
      return res.status(404).json({ success: false, message: "Submission not found" });
    }

    if (req.user.role !== "ADMIN" && check.rows[0].organizer_id !== req.user.id) {
      return res.status(403).json({ success: false, message: "Not your hackathon" });
    }

    await pool.query(
      `UPDATE round2_submissions SET feedback_draft = $1, updated_at = NOW() WHERE id = $2`,
      [feedback_draft?.trim() || null, submissionId]
    );

    return res.json({ success: true, message: "Feedback draft saved" });
  } catch (error) {
    console.error("SAVE R2 FEEDBACK DRAFT ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to save feedback draft" });
  }
}
