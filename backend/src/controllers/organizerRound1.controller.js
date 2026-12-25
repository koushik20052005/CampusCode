import pool from "../config/db.js";

import {
  analyzeProjectWithAI,
  computeContentHash,
} from "../services/ai.service.js";


/* =========================================================
   COMMON ACCESS CHECK
========================================================= */

async function getRound1SubmissionAccess(submissionId, user) {
  const result = await pool.query(
    `
    SELECT
      r1.id,
      r1.hackathon_id,
      r1.team_id,
      r1.submitted_by,
      r1.problem_statement,
      r1.status,
      r1.ai_score,
      r1.ai_feedback,
      r1.ai_recommendation,
      r1.ai_analyzed_at,
      r1.feedback_draft,
      r1.submitted_at,

      h.title AS hackathon_title,
      h.description AS hackathon_description,
      h.organizer_id,

      t.name AS team_name,
      t.status AS team_status,
      t.leader_id

    FROM round1_submissions r1

    INNER JOIN hackathons h
      ON h.id = r1.hackathon_id

    INNER JOIN teams t
      ON t.id = r1.team_id

    WHERE r1.id = $1

    LIMIT 1
    `,
    [submissionId]
  );

  if (result.rows.length === 0) {
    return null;
  }

  const submission = result.rows[0];

  if (user.role === "ADMIN") {
    return submission;
  }

  if (
    user.role === "ORGANIZER" &&
    String(submission.organizer_id) === String(user.id)
  ) {
    return submission;
  }

  return false;
}


/* =========================================================
   GET ROUND 1 SUBMISSIONS
========================================================= */

export async function getRound1Submissions(req, res) {
  try {
    const { hackathonId } = req.params;

    if (!hackathonId) {
      return res.status(400).json({
        success: false,
        message: "Hackathon ID is required",
      });
    }

    const hackathonResult = await pool.query(
      `
      SELECT
        h.id,
        h.title,
        h.description,
        h.status,
        h.current_round,
        h.organizer_id,
        h.approval_status,
        h.publication_status,

        u.name AS organizer_name,
        u.email AS organizer_email

      FROM hackathons h

      LEFT JOIN users u
        ON u.id = h.organizer_id

      WHERE h.id = $1
      `,
      [hackathonId]
    );

    if (hackathonResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Hackathon not found",
      });
    }

    const hackathon = hackathonResult.rows[0];

    /* -----------------------------------------------------
       ORGANIZER ACCESS
    ----------------------------------------------------- */

    if (
      req.user.role !== "ADMIN" &&
      !(
        req.user.role === "ORGANIZER" &&
        String(hackathon.organizer_id) === String(req.user.id)
      )
    ) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to view this hackathon",
      });
    }

    /* -----------------------------------------------------
       ROUND 1
    ----------------------------------------------------- */

    const roundResult = await pool.query(
      `
      SELECT
        id,
        hackathon_id,
        round_number,
        title,
        start_at,
        end_at,
        status,
        activated_at,
        activated_by,
        completed_at,
        created_at,
        updated_at

      FROM hackathon_rounds

      WHERE hackathon_id = $1
        AND round_number = 1

      LIMIT 1
      `,
      [hackathonId]
    );

    const round = roundResult.rows[0] || null;

    /* -----------------------------------------------------
       SUBMISSIONS
    ----------------------------------------------------- */

    const submissionsResult = await pool.query(
      `
      SELECT
        r1.id,
        r1.hackathon_id,
        r1.team_id,
        r1.submitted_by,

        r1.problem_statement,
        r1.github_url,
        r1.demo_url,
        r1.pdf_url,
        r1.organizer_note,
        r1.adaption_email,
        r1.adaption_project_url,
        r1.adaption_registered,
        r1.status,

        r1.ai_score,
        r1.ai_feedback,
        r1.ai_recommendation,
        r1.ai_analyzed_at,
        r1.feedback_draft,
        r1.novelty_score,
        r1.relevance_score,
        r1.innovation_score,
        r1.technical_score,
        r1.impact_score,

        r1.submitted_at,
        r1.created_at,
        r1.updated_at,

        t.name AS team_name,
        t.status AS team_status,
        t.leader_id,

        leader.name AS leader_name,
        leader.email AS leader_email,

        submitter.name AS submitted_by_name,
        submitter.email AS submitted_by_email,

        d.id AS decision_id,
        d.decision,
        d.organizer_feedback,
        d.score AS decision_score,
        d.decided_by,
        d.decided_at,

        decider.name AS decided_by_name

      FROM round1_submissions r1

      INNER JOIN teams t
        ON t.id = r1.team_id

      LEFT JOIN users leader
        ON leader.id = t.leader_id

      LEFT JOIN users submitter
        ON submitter.id = r1.submitted_by

      LEFT JOIN round1_decisions d
        ON d.hackathon_id = r1.hackathon_id
       AND d.team_id = r1.team_id

      LEFT JOIN users decider
        ON decider.id = d.decided_by

      WHERE r1.hackathon_id = $1

      ORDER BY r1.submitted_at ASC
      `,
      [hackathonId]
    );

    const submissions = [];

    for (const submission of submissionsResult.rows) {
      const membersResult = await pool.query(
        `
        SELECT
          u.id,
          u.name,
          u.email,
          tm.role

        FROM team_members tm

        INNER JOIN users u
          ON u.id = tm.user_id

        WHERE tm.team_id = $1

        ORDER BY
          CASE
            WHEN tm.role = 'LEADER' THEN 0
            ELSE 1
          END,
          u.name
        `,
        [submission.team_id]
      );

      submissions.push({
        id: submission.id,

        hackathon_id: submission.hackathon_id,

        team: {
          id: submission.team_id,
          name: submission.team_name,
          status: submission.team_status,
          leader_id: submission.leader_id,
          leader_name: submission.leader_name,
          leader_email: submission.leader_email,
          members: membersResult.rows,
        },

        submitted_by: {
          id: submission.submitted_by,
          name: submission.submitted_by_name,
          email: submission.submitted_by_email,
        },

        problem_statement: submission.problem_statement,

        github_url: submission.github_url,

        demo_url: submission.demo_url,

        pdf_url: submission.pdf_url,

        organizer_note: submission.organizer_note,
        adaption_email: submission.adaption_email || null,
        adaption_project_url: submission.adaption_project_url || null,
        adaption_registered: submission.adaption_registered === true,

        status: submission.status,

        feedback_draft: submission.feedback_draft,

        ai: {
          score:
            submission.ai_score !== null
              ? Number(submission.ai_score)
              : null,

          feedback: submission.ai_feedback,

          recommendation: submission.ai_recommendation,

          analyzed_at: submission.ai_analyzed_at,

          novelty_score: submission.novelty_score !== null ? Number(submission.novelty_score) : null,
          relevance_score: submission.relevance_score !== null ? Number(submission.relevance_score) : null,
          innovation_score: submission.innovation_score !== null ? Number(submission.innovation_score) : null,
          technical_score: submission.technical_score !== null ? Number(submission.technical_score) : null,
          impact_score: submission.impact_score !== null ? Number(submission.impact_score) : null,
        },

        // v6.53 — top-level timestamps too: the organizer
        // panel reads s.submitted_at / s.created_at directly,
        // and the nested-only shape rendered "Submitted: —".
        submitted_at: submission.submitted_at,
        created_at: submission.created_at,
        updated_at: submission.updated_at,

        submission: {
          submitted_at: submission.submitted_at,
          created_at: submission.created_at,
          updated_at: submission.updated_at,
        },

        decision: submission.decision
          ? {
              id: submission.decision_id,
              decision: submission.decision,
              feedback: submission.organizer_feedback,
              score:
                submission.decision_score !== null &&
                submission.decision_score !== undefined
                  ? Number(submission.decision_score)
                  : null,
              decided_by: submission.decided_by,
              decided_by_name: submission.decided_by_name,
              decided_at: submission.decided_at,
            }
          : null,
      });
    }

    return res.status(200).json({
      success: true,

      hackathon: {
        id: hackathon.id,
        title: hackathon.title,
        description: hackathon.description,
        status: hackathon.status,
        current_round: hackathon.current_round,
        organizer_id: hackathon.organizer_id,
        organizer_name: hackathon.organizer_name,
        organizer_email: hackathon.organizer_email,
        approval_status: hackathon.approval_status,
        publication_status: hackathon.publication_status,
      },

      round: round
        ? {
            id: round.id,
            round_number: round.round_number,
            title: round.title,
            start_at: round.start_at,
            end_at: round.end_at,
            status: round.status,
            activated_at: round.activated_at,
            activated_by: round.activated_by,
            completed_at: round.completed_at,
          }
        : null,

      submissions,

      total_submissions: submissions.length,

      selected_count: submissions.filter(
        (item) => item.decision?.decision === "SELECTED"
      ).length,

      rejected_count: submissions.filter(
        (item) => item.decision?.decision === "REJECTED"
      ).length,

      pending_count: submissions.filter(
        (item) =>
          !item.decision ||
          !["SELECTED", "REJECTED"].includes(
            item.decision.decision
          )
      ).length,
    });
  } catch (error) {
    console.error(
      "GET ROUND 1 SUBMISSIONS ERROR:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to fetch Round 1 submissions",
    });
  }
}


/* =========================================================
   GET SINGLE ROUND 1 SUBMISSION
========================================================= */

export async function getRound1Submission(req, res) {
  try {
    const { submissionId } = req.params;

    if (!submissionId) {
      return res.status(400).json({
        success: false,
        message: "Submission ID is required",
      });
    }

    const result = await pool.query(
      `
      SELECT
        r1.id,
        r1.hackathon_id,
        r1.team_id,
        r1.submitted_by,

        r1.problem_statement,
        r1.github_url,
        r1.demo_url,
        r1.pdf_url,
        r1.organizer_note,
        r1.status,

        r1.ai_score,
        r1.ai_feedback,
        r1.ai_recommendation,
        r1.ai_analyzed_at,
        r1.feedback_draft,
        r1.novelty_score,
        r1.relevance_score,
        r1.innovation_score,
        r1.technical_score,
        r1.impact_score,

        r1.submitted_at,

        h.title AS hackathon_title,
        h.organizer_id,

        t.name AS team_name,
        t.status AS team_status,
        t.leader_id,

        submitter.name AS submitted_by_name,
        submitter.email AS submitted_by_email

      FROM round1_submissions r1

      INNER JOIN hackathons h
        ON h.id = r1.hackathon_id

      INNER JOIN teams t
        ON t.id = r1.team_id

      LEFT JOIN users submitter
        ON submitter.id = r1.submitted_by

      WHERE r1.id = $1

      LIMIT 1
      `,
      [submissionId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Round 1 submission not found",
      });
    }

    const submission = result.rows[0];

    if (
      req.user.role !== "ADMIN" &&
      !(
        req.user.role === "ORGANIZER" &&
        String(submission.organizer_id) === String(req.user.id)
      )
    ) {
      return res.status(403).json({
        success: false,
        message:
          "You do not have permission to view this submission",
      });
    }

    const membersResult = await pool.query(
      `
      SELECT
        u.id,
        u.name,
        u.email,
        tm.role

      FROM team_members tm

      INNER JOIN users u
        ON u.id = tm.user_id

      WHERE tm.team_id = $1

      ORDER BY
        CASE
          WHEN tm.role = 'LEADER' THEN 0
          ELSE 1
        END,
        u.name
      `,
      [submission.team_id]
    );

    const decisionResult = await pool.query(
      `
      SELECT
        d.id,
        d.decision,
        d.organizer_feedback,
        d.decided_by,
        d.decided_at,

        u.name AS decided_by_name

      FROM round1_decisions d

      LEFT JOIN users u
        ON u.id = d.decided_by

      WHERE d.hackathon_id = $1
        AND d.team_id = $2

      LIMIT 1
      `,
      [
        submission.hackathon_id,
        submission.team_id,
      ]
    );

    return res.status(200).json({
      success: true,

      submission: {
        id: submission.id,

        hackathon: {
          id: submission.hackathon_id,
          title: submission.hackathon_title,
        },

        team: {
          id: submission.team_id,
          name: submission.team_name,
          status: submission.team_status,
          leader_id: submission.leader_id,
          members: membersResult.rows,
        },

        submitted_by: {
          id: submission.submitted_by,
          name: submission.submitted_by_name,
          email: submission.submitted_by_email,
        },

        problem_statement: submission.problem_statement,

        github_url: submission.github_url,

        demo_url: submission.demo_url,

        pdf_url: submission.pdf_url,

        organizer_note: submission.organizer_note,

        status: submission.status,

        feedback_draft: submission.feedback_draft,

        ai: {
          score:
            submission.ai_score !== null
              ? Number(submission.ai_score)
              : null,

          feedback: submission.ai_feedback,

          recommendation: submission.ai_recommendation,

          analyzed_at: submission.ai_analyzed_at,

          novelty_score: submission.novelty_score !== null ? Number(submission.novelty_score) : null,
          relevance_score: submission.relevance_score !== null ? Number(submission.relevance_score) : null,
          innovation_score: submission.innovation_score !== null ? Number(submission.innovation_score) : null,
          technical_score: submission.technical_score !== null ? Number(submission.technical_score) : null,
          impact_score: submission.impact_score !== null ? Number(submission.impact_score) : null,
        },

        submitted_at: submission.submitted_at,

        decision: decisionResult.rows[0] || null,
      },
    });
  } catch (error) {
    console.error(
      "GET SINGLE ROUND 1 SUBMISSION ERROR:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to fetch Round 1 submission",
    });
  }
}


/* =========================================================
   ANALYZE ROUND 1 SUBMISSION WITH GEMINI AI
========================================================= */

export async function analyzeRound1Submission(req, res) {
  try {
    const { submissionId } = req.params;

    if (!submissionId) {
      return res.status(400).json({
        success: false,
        message: "Submission ID is required",
      });
    }

    const result = await pool.query(
      `
      SELECT
        r1.id,
        r1.hackathon_id,
        r1.team_id,
        r1.submitted_by,
        r1.problem_statement,
        r1.github_url,
        r1.demo_url,
        r1.pdf_url,
        r1.organizer_note,
        r1.status,

        /* v6.17 — cached-score columns for the determinism
           cache: a re-analysis of unchanged content returns
           these stored values without calling Gemini. */
        r1.ai_score,
        r1.ai_feedback,
        r1.ai_recommendation,
        r1.ai_analyzed_at,
        r1.ai_content_hash,
        r1.ai_model_name,
        r1.novelty_score,
        r1.relevance_score,
        r1.innovation_score,
        r1.technical_score,
        r1.impact_score,
        r1.theme_fit_score,
        r1.feasibility_score,
        r1.clarity_score,
        r1.theme_verdict,
        r1.score_breakdown,

        h.title AS hackathon_title,
        h.description AS hackathon_description,
        h.track AS hackathon_track,
        h.organizer_id,

        t.name AS team_name

      FROM round1_submissions r1

      INNER JOIN hackathons h
        ON h.id = r1.hackathon_id

      INNER JOIN teams t
        ON t.id = r1.team_id

      WHERE r1.id = $1

      LIMIT 1
      `,
      [submissionId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Round 1 submission not found",
      });
    }

    const submission = result.rows[0];

    /* -----------------------------------------------------
       ACCESS
    ----------------------------------------------------- */

    if (
      req.user.role !== "ADMIN" &&
      !(
        req.user.role === "ORGANIZER" &&
        String(submission.organizer_id) === String(req.user.id)
      )
    ) {
      return res.status(403).json({
        success: false,
        message:
          "You do not have permission to analyze this submission",
      });
    }

    /* -----------------------------------------------------
       STATUS
    ----------------------------------------------------- */

    // Organizer/admin may analyze or re-analyze any submitted
    // Round 1 entry, including member-submitted entries still
    // pending leader approval. Only drafts have nothing to score.
    if (submission.status === "DRAFT") {
      return res.status(400).json({
        success: false,
        message: "Draft submissions cannot be analyzed",
      });
    }

    // v6.45 — demo submissions carry links, not a statement,
    // so there is nothing for the idea analyzer to score.
    if (!submission.problem_statement) {
      return res.status(400).json({
        success: false,
        message: "Demo submissions cannot be analyzed",
      });
    }

    /* -----------------------------------------------------
       DETERMINISM CACHE (v6.17)
       Same submission text -> same stored score, every
       time. Only changed content is re-scored. The hash
       covers exactly the text fed to the AI.
    ----------------------------------------------------- */

    const contentHash = computeContentHash(
      submission.problem_statement
    );

    if (
      submission.ai_score !== null &&
      submission.ai_score !== undefined &&
      submission.ai_content_hash === contentHash
    ) {
      return res.status(200).json({
        success: true,

        message:
          "AI analysis returned from cache (submission unchanged)",

        cached: true,

        analysis: {
          id: submission.id,

          submission_id: submission.id,

          score: Number(submission.ai_score),

          overall_score: Number(submission.ai_score),

          novelty_score:
            submission.novelty_score ?? null,

          relevance_score:
            submission.relevance_score ?? null,

          innovation_score:
            submission.innovation_score ?? null,

          technical_score:
            submission.technical_score ?? null,

          impact_score:
            submission.impact_score ?? null,

          theme_fit_score:
            submission.theme_fit_score ?? null,

          feasibility_score:
            submission.feasibility_score ?? null,

          clarity_score:
            submission.clarity_score ?? null,

          theme_verdict:
            submission.theme_verdict ?? null,

          feedback:
            submission.ai_feedback,

          recommendation:
            submission.ai_recommendation,

          model_name:
            submission.ai_model_name || "Gemini",

          analyzed_at:
            submission.ai_analyzed_at,
        },
      });
    }

    /* -----------------------------------------------------
       AI INPUT
    ----------------------------------------------------- */

    const aiInput = {
      submission_id: submission.id,

      submission_status: submission.status,

      project_id: submission.id,

      title:
        submission.team_name ||
        `Round 1 Submission - ${submission.id}`,

      track: "ROUND_1",

      problem_statement:
        submission.problem_statement,

      /*
       * Round 1 currently contains only the
       * problem statement.
       */
      solution:
        submission.problem_statement,

      technologies:
        "Not specified in Round 1",

      github_url: null,

      live_demo_url: null,

      team_id: submission.team_id,

      team_name: submission.team_name,

      hackathon_id: submission.hackathon_id,

      hackathon_title:
        submission.hackathon_title,

      hackathon_description:
        submission.hackathon_description,

      /* v6.17 — event track grounds scoring in the event's
         actual requirements (see ai.service.js). */
      hackathon_track:
        submission.hackathon_track,
    };

    /* -----------------------------------------------------
       GEMINI
    ----------------------------------------------------- */

    const analysis =
      await analyzeProjectWithAI(aiInput);

    if (!analysis) {
      return res.status(502).json({
        success: false,
        message:
          "Gemini AI returned no analysis",
      });
    }

    /* -----------------------------------------------------
       OVERALL SCORE
    ----------------------------------------------------- */

    let overallScore =
      analysis.overall_score;

    if (
      overallScore === null ||
      overallScore === undefined
    ) {
      const scores = [
        analysis.novelty_score,
        analysis.relevance_score,
        analysis.innovation_score,
        analysis.technical_score,
        analysis.impact_score,
      ]
        .map(Number)
        .filter((value) =>
          Number.isFinite(value)
        );

      if (scores.length > 0) {
        overallScore =
          scores.reduce(
            (sum, value) => sum + value,
            0
          ) / scores.length;
      }
    }

    if (
      overallScore !== null &&
      overallScore !== undefined
    ) {
      overallScore = Number(
        Number(overallScore).toFixed(2)
      );
    }

    /* -----------------------------------------------------
       SAVE AI RESULT
    ----------------------------------------------------- */

    /* v6.17 — write the FULL breakdown + content hash +
       model, so a later re-analysis of unchanged content
       can be served from cache. (Previously only the four
       columns above were written here, while the worker
       wrote all of them.) */
    const savedResult = await pool.query(
      `
      UPDATE round1_submissions

      SET
        ai_score = $1,
        ai_feedback = $2,
        ai_recommendation = $3,
        ai_analyzed_at = NOW(),
        novelty_score = $5,
        relevance_score = $6,
        innovation_score = $7,
        technical_score = $8,
        impact_score = $9,
        theme_fit_score = $10,
        feasibility_score = $11,
        clarity_score = $12,
        theme_verdict = $13,
        score_breakdown = $14,
        ai_content_hash = $15,
        ai_model_name = $16,
        updated_at = NOW()

      WHERE id = $4

      RETURNING
        id,
        ai_score,
        ai_feedback,
        ai_recommendation,
        ai_analyzed_at
      `,
      [
        overallScore,

        analysis.feedback || null,

        analysis.recommendation ||
          "REVIEW",

        submission.id,

        analysis.novelty_score ?? null,
        analysis.relevance_score ?? null,
        analysis.innovation_score ?? null,
        analysis.technical_score ?? null,
        analysis.impact_score ?? null,
        analysis.theme_fit_score ?? null,
        analysis.feasibility_score ?? null,
        analysis.clarity_score ?? null,
        analysis.theme_verdict || null,
        analysis.breakdown
          ? JSON.stringify(analysis.breakdown)
          : null,
        contentHash,
        analysis.model_name || "Gemini",
      ]
    );

    const saved = savedResult.rows[0];

    /* -----------------------------------------------------
       RESPONSE
    ----------------------------------------------------- */

    return res.status(200).json({
      success: true,

      message:
        "Gemini AI analysis completed successfully",

      cached: false,

      analysis: {
        id: saved.id,

        submission_id: submission.id,

        score:
          saved.ai_score !== null
            ? Number(saved.ai_score)
            : null,

        overall_score: overallScore,

        novelty_score:
          analysis.novelty_score ?? null,

        relevance_score:
          analysis.relevance_score ?? null,

        innovation_score:
          analysis.innovation_score ?? null,

        technical_score:
          analysis.technical_score ?? null,

        impact_score:
          analysis.impact_score ?? null,

        theme_fit_score:
          analysis.theme_fit_score ?? null,

        feasibility_score:
          analysis.feasibility_score ?? null,

        clarity_score:
          analysis.clarity_score ?? null,

        theme_verdict:
          analysis.theme_verdict ?? null,

        feedback:
          saved.ai_feedback,

        recommendation:
          saved.ai_recommendation,

        model_name:
          analysis.model_name || "Gemini",

        analyzed_at:
          saved.ai_analyzed_at,
      },
    });
  } catch (error) {
    console.error(
      "ROUND 1 GEMINI ANALYSIS ERROR:",
      error
    );

    /* -----------------------------------------------------
       GEMINI KEY ERROR
    ----------------------------------------------------- */

    if (
      error.message?.includes(
        "GEMINI_API_KEY"
      )
    ) {
      return res.status(503).json({
        success: false,
        message:
          "Gemini AI service is not configured",
      });
    }

    /* -----------------------------------------------------
       GEMINI API ERROR
    ----------------------------------------------------- */

    if (
      error.message?.includes(
        "Gemini API request failed"
      ) ||
      error.message?.includes(
        "Gemini API error"
      )
    ) {
      return res.status(502).json({
        success: false,
        message:
          "Gemini AI service request failed",
        error:
          process.env.NODE_ENV === "development"
            ? error.message
            : undefined,
      });
    }

    return res.status(500).json({
      success: false,
      message:
        "Failed to analyze Round 1 submission",

      error:
        process.env.NODE_ENV === "development"
          ? error.message
          : undefined,
    });
  }
}


/* =========================================================
   DECIDE ROUND 1
========================================================= */

export async function decideRound1(req, res) {
  try {
    const { submissionId } = req.params;

    const {
      decision,
      organizer_feedback,
      score,
    } = req.body;

    /* -----------------------------------------------------
       VALIDATION
    ----------------------------------------------------- */

    if (!submissionId) {
      return res.status(400).json({
        success: false,
        message: "Submission ID is required",
      });
    }

    const normalizedDecision =
      String(decision || "")
        .trim()
        .toUpperCase();

    if (
      !["SELECTED", "REJECTED"].includes(
        normalizedDecision
      )
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Decision must be SELECTED or REJECTED",
      });
    }

    // Organizer score for this round, out of 100 (same as R3).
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

    /* -----------------------------------------------------
       GET SUBMISSION
    ----------------------------------------------------- */

    const result = await pool.query(
      `
      SELECT
        r1.id,
        r1.hackathon_id,
        r1.team_id,
        r1.submitted_by,
        r1.status AS submission_status,

        h.title AS hackathon_title,
        h.organizer_id,

        t.name AS team_name,
        t.status AS team_status

      FROM round1_submissions r1

      INNER JOIN hackathons h
        ON h.id = r1.hackathon_id

      INNER JOIN teams t
        ON t.id = r1.team_id

      WHERE r1.id = $1

      LIMIT 1
      `,
      [submissionId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Round 1 submission not found",
      });
    }

    const submission = result.rows[0];

    /* -----------------------------------------------------
       ACCESS
    ----------------------------------------------------- */

    if (
      req.user.role !== "ADMIN" &&
      !(
        req.user.role === "ORGANIZER" &&
        String(submission.organizer_id) ===
          String(req.user.id)
      )
    ) {
      return res.status(403).json({
        success: false,
        message:
          "You do not have permission to make this decision",
      });
    }

    /* -----------------------------------------------------
       DRAFT
    ----------------------------------------------------- */

    if (
      submission.submission_status === "DRAFT" ||
      submission.submission_status === "PENDING_APPROVAL"
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Only leader-approved submissions can be selected or rejected",
      });
    }

    /* -----------------------------------------------------
       ROUND 1
    ----------------------------------------------------- */

    const roundResult = await pool.query(
      `
      SELECT
        id,
        status

      FROM hackathon_rounds

      WHERE hackathon_id = $1
        AND round_number = 1

      LIMIT 1
      `,
      [submission.hackathon_id]
    );

    if (roundResult.rows.length === 0) {
      return res.status(400).json({
        success: false,
        message:
          "Round 1 has not been created",
      });
    }

    const round = roundResult.rows[0];

    if (round.status !== "LIVE" && round.status !== "COMPLETED") {
      return res.status(400).json({
        success: false,
        message:
          "Round 1 must be LIVE or COMPLETED before reviewing submissions",
      });
    }

    /* -----------------------------------------------------
       SAVE DECISION
    ----------------------------------------------------- */

    const decisionResult = await pool.query(
      `
      INSERT INTO round1_decisions (
        hackathon_id,
        team_id,
        submission_id,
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

      ON CONFLICT (
        hackathon_id,
        team_id
      )

      DO UPDATE SET
        submission_id =
          EXCLUDED.submission_id,

        decision =
          EXCLUDED.decision,

        decided_by =
          EXCLUDED.decided_by,

        organizer_feedback =
          EXCLUDED.organizer_feedback,

        score =
          EXCLUDED.score,

        decided_at =
          NOW()

      RETURNING
        id,
        hackathon_id,
        team_id,
        submission_id,
        decision,
        decided_by,
        organizer_feedback,
        score,
        decided_at
      `,
      [
        submission.hackathon_id,

        submission.team_id,

        submission.id,

        normalizedDecision,

        req.user.id,

        organizer_feedback
          ? String(
              organizer_feedback
            ).trim()
          : null,

        normalizedScore,
      ]
    );

    const savedDecision =
      decisionResult.rows[0];

    /* -----------------------------------------------------
       UPDATE SUBMISSION STATUS
    ----------------------------------------------------- */

    await pool.query(
      `
      UPDATE round1_submissions

      SET
        status = $1,
        updated_at = NOW()

      WHERE id = $2
      `,
      [
        normalizedDecision,
        submission.id,
      ]
    );

    /* -----------------------------------------------------
       UPDATE TEAM STATUS
    ----------------------------------------------------- */

    const teamStatus =
      normalizedDecision === "SELECTED"
        ? "FINALIST"
        : "DISQUALIFIED";

    await pool.query(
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

    /* -----------------------------------------------------
       RESPONSE
    ----------------------------------------------------- */

    return res.status(200).json({
      success: true,

      message:
        normalizedDecision === "SELECTED"
          ? "Team selected for Round 2"
          : "Team rejected from the hackathon",

      decision: {
        ...savedDecision,

        team_name:
          submission.team_name,

        team_status:
          teamStatus,

        hackathon_title:
          submission.hackathon_title,
      },
    });
  } catch (error) {
    console.error(
      "ROUND 1 DECISION ERROR:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Failed to save Round 1 decision",

      error:
        process.env.NODE_ENV ===
        "development"
          ? error.message
          : undefined,
    });
  }
}


/* =========================================================
   GET ROUND 1 DECISION FOR TEAM
========================================================= */

export async function getRound1Decision(req, res) {
  try {
    const {
      hackathonId,
      teamId,
    } = req.params;

    if (!hackathonId || !teamId) {
      return res.status(400).json({
        success: false,
        message:
          "Hackathon ID and Team ID are required",
      });
    }

    /* -----------------------------------------------------
       IMPORTANT SECURITY CHECK
       Verify that the organizer actually owns
       this hackathon.
    ----------------------------------------------------- */

    const hackathonResult =
      await pool.query(
        `
        SELECT
          id,
          organizer_id,
          title

        FROM hackathons

        WHERE id = $1

        LIMIT 1
        `,
        [hackathonId]
      );

    if (
      hackathonResult.rows.length === 0
    ) {
      return res.status(404).json({
        success: false,
        message: "Hackathon not found",
      });
    }

    const hackathon =
      hackathonResult.rows[0];

    if (
      req.user.role !== "ADMIN" &&
      String(hackathon.organizer_id) !==
        String(req.user.id)
    ) {
      return res.status(403).json({
        success: false,
        message:
          "You are not authorized to view decisions for this hackathon",
      });
    }

    /* -----------------------------------------------------
       GET DECISION
    ----------------------------------------------------- */

    const result = await pool.query(
      `
      SELECT
        d.id,
        d.hackathon_id,
        d.team_id,
        d.submission_id,
        d.decision,
        d.organizer_feedback,
        d.decided_by,
        d.decided_at,

        u.name AS decided_by_name

      FROM round1_decisions d

      LEFT JOIN users u
        ON u.id = d.decided_by

      WHERE d.hackathon_id = $1
        AND d.team_id = $2

      LIMIT 1
      `,
      [
        hackathonId,
        teamId,
      ]
    );

    return res.status(200).json({
      success: true,

      decision:
        result.rows[0] || null,
    });
  } catch (error) {
    console.error(
      "GET ROUND 1 DECISION ERROR:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Failed to fetch Round 1 decision",
    });
  }
}
/*
=========================================================
SAVE FEEDBACK DRAFT (no decision)
PATCH /organizer/round1/submissions/:submissionId/feedback
Lets the organizer save a feedback note without
finalizing SELECTED/REJECTED.
=========================================================
*/
export async function saveRound1FeedbackDraft(req, res) {
  try {
    const { submissionId } = req.params;
    const { feedback_draft } = req.body;

    if (!submissionId) {
      return res.status(400).json({ success: false, message: "Submission ID is required" });
    }

    const check = await pool.query(
      `SELECT r1.id, h.organizer_id
       FROM round1_submissions r1
       INNER JOIN hackathons h ON h.id = r1.hackathon_id
       WHERE r1.id = $1 LIMIT 1`,
      [submissionId]
    );

    if (!check.rows.length) {
      return res.status(404).json({ success: false, message: "Submission not found" });
    }

    if (req.user.role !== "ADMIN" && check.rows[0].organizer_id !== req.user.id) {
      return res.status(403).json({ success: false, message: "Not your hackathon" });
    }

    await pool.query(
      `UPDATE round1_submissions SET feedback_draft = $1, updated_at = NOW() WHERE id = $2`,
      [feedback_draft?.trim() || null, submissionId]
    );

    return res.json({ success: true, message: "Feedback draft saved" });
  } catch (error) {
    console.error("SAVE R1 FEEDBACK DRAFT ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to save feedback draft" });
  }
}
