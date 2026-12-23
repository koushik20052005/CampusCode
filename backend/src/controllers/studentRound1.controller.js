import pool from "../config/db.js";

import {
  enqueueAnalysisJob,
} from "../services/aiAnalysis.worker.js";
import {
  upsertAdaptionRegistration,
  pendingAdaptionMembers,
} from "./adaption.controller.js";

// OpenVerse: R1 is blocked until leader + EVERY teammate has saved
// their own Adaption registration. Returns true when blocked
// (response already sent). ownEmail null = don't upsert (approve
// path where merged email may belong to the proposing member).
async function adaptionTeamGate(res, adaption, hackathonId, userId, teamId, ownEmail) {
  if (!adaption.isOpenVerse) return false;
  if (ownEmail) {
    await upsertAdaptionRegistration(pool, hackathonId, userId, ownEmail, adaption.project);
  }
  const pending = await pendingAdaptionMembers(pool, hackathonId, teamId);
  if (!pending.length) return false;
  res.status(400).json({
    success: false,
    message: `Adaption registration pending for: ${pending.map((m) => m.name).join(", ")}. Every teammate must register on Adaption Labs (500 free credits) and save it on their CampusCode dashboard before Round 1 can be submitted.`,
    adaption_pending: pending.map((m) => ({ id: m.id, name: m.name })),
  });
  return true;
}
// Adaption gate (OpenVerse): validate types BEFORE any save so a bad
// payload can never 500 after the row is written. Returns clean values
// or {error}. Non-OpenVerse events pass through with nulls.
function cleanAdaption(title, email, projectUrl, registered) {
  const isOpenVerse = /openverse/i.test(title || "");
  if (email !== undefined && email !== null && typeof email !== "string")
    return { error: "Adaption account email must be text" };
  if (projectUrl !== undefined && projectUrl !== null && typeof projectUrl !== "string")
    return { error: "Adaption project link must be text" };
  const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  const cleanProject = typeof projectUrl === "string" ? projectUrl.trim() : "";
  if (cleanProject && (cleanProject.length > 500 || !/^https?:\/\//i.test(cleanProject)))
    return { error: "Adaption project link must be a valid http(s) URL" };
  if (isOpenVerse && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || registered !== true))
    return { error: "Register on Adaption Labs and enter your Adaption account email to unlock submission." };
  return { isOpenVerse, email: cleanEmail || null, project: cleanProject || null, registered: registered === true };
}

/* =========================================================
   GET ROUND 1 STATUS
   GET /api/student/round1/hackathons/:hackathonId
========================================================= */

export async function getRound1Status(req, res) {
  try {
    const studentId = req.user.id;
    const { hackathonId } = req.params;

    if (!hackathonId) {
      return res.status(400).json({
        success: false,
        message: "Hackathon ID is required",
      });
    }


    // -----------------------------------------------------
    // 1. CHECK REGISTRATION
    // -----------------------------------------------------

    const registrationResult = await pool.query(
      `
      SELECT
        hp.id AS participant_id,
        hp.status AS registration_status,

        h.id AS hackathon_id,
        h.title AS hackathon_title,
        h.status AS hackathon_status,
        h.current_round,
        h.start_date,
        h.end_date

      FROM hackathon_participants hp

      INNER JOIN hackathons h
        ON h.id = hp.hackathon_id

      WHERE hp.user_id = $1
        AND hp.hackathon_id = $2

      LIMIT 1
      `,
      [studentId, hackathonId]
    );

    if (registrationResult.rows.length === 0) {
      return res.status(403).json({
        success: false,
        message: "You are not registered for this hackathon",
      });
    }

    const hackathon = registrationResult.rows[0];


    // -----------------------------------------------------
    // 2. GET ROUND 1
    // -----------------------------------------------------

    const roundResult = await pool.query(
      `
      SELECT
        id,
        round_number,
        title,
        start_at,
        end_at,
        status,
        submission_type,
        activated_at,
        completed_at

      FROM hackathon_rounds

      WHERE hackathon_id = $1
        AND round_number = 1

      LIMIT 1
      `,
      [hackathonId]
    );

    if (roundResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Round 1 has not been scheduled",
      });
    }

    const round = roundResult.rows[0];


    // -----------------------------------------------------
    // 3. FIND STUDENT'S TEAM
    // -----------------------------------------------------

    const teamResult = await pool.query(
      `
      SELECT
        t.id AS team_id,
        t.name AS team_name,
        t.status AS team_status,
        t.leader_id AS leader_id

      FROM team_members tm

      INNER JOIN teams t
        ON t.id = tm.team_id

      WHERE tm.user_id = $1
        AND t.hackathon_id = $2

      LIMIT 1
      `,
      [studentId, hackathonId]
    );


    // -----------------------------------------------------
    // STUDENT HAS NO TEAM
    // -----------------------------------------------------

    if (teamResult.rows.length === 0) {
      return res.status(200).json({
        success: true,
        message: "Round 1 status fetched successfully",

        hackathon: {
          id: hackathon.hackathon_id,
          title: hackathon.hackathon_title,
          status: hackathon.hackathon_status,
          current_round: hackathon.current_round,
          start_date: hackathon.start_date,
          end_date: hackathon.end_date,
        },

        round1: {
          ...round,
          accessible: false,
          locked: true,
          reason: "NO_TEAM",
        },

        team: null,

        submission: null,

        decision: null,
      });
    }

    const team = teamResult.rows[0];


    // -----------------------------------------------------
    // 4. GET ROUND 1 SUBMISSION
    //
    // IMPORTANT:
    // Do NOT select ai_score, ai_feedback or ai_analysis
    // because those columns do not exist in round1_submissions.
    // -----------------------------------------------------

    const submissionResult = await pool.query(
      `
      SELECT
        s.id,
        s.hackathon_id,
        s.team_id,
        s.submitted_by,
        submitter.name AS submitted_by_name,
        s.approved_by,
        s.leader_note,
        s.problem_statement,
        s.github_url,
        s.demo_url,
        s.pdf_url,
        s.organizer_note,
        s.adaption_email,
        s.adaption_project_url,
        s.adaption_registered,
        s.status,
        s.submitted_at,
        s.created_at,
        s.updated_at

      FROM round1_submissions s

      LEFT JOIN users submitter
        ON submitter.id = s.submitted_by

      WHERE s.hackathon_id = $1
        AND s.team_id = $2

      LIMIT 1
      `,
      [hackathonId, team.team_id]
    );

    const submission =
      submissionResult.rows.length > 0
        ? submissionResult.rows[0]
        : null;


    // -----------------------------------------------------
    // 5. GET ROUND 1 DECISION
    //
    // THIS IS THE IMPORTANT FIX.
    //
    // Organizer stores the decision in:
    // round1_decisions
    //
    // The StudentPanel expects:
    // data.decision.decision
    // -----------------------------------------------------

    let decision = null;

    if (submission) {
      const decisionResult = await pool.query(
        `
        SELECT
          d.id,
          d.hackathon_id,
          d.team_id,
          d.submission_id AS round1_submission_id,
          d.decision,
          d.organizer_feedback,
          d.score,
          d.decided_by,
          d.decided_at

        FROM round1_decisions d

        WHERE d.hackathon_id = $1
          AND d.team_id = $2

        ORDER BY d.decided_at DESC

        LIMIT 1
        `,
        [hackathonId, team.team_id]
      );

      if (decisionResult.rows.length > 0) {
        const row = decisionResult.rows[0];

        decision = {
          id: row.id,
          hackathon_id: row.hackathon_id,
          team_id: row.team_id,
          round1_submission_id: row.round1_submission_id,
          decision: row.decision,
          organizer_feedback: row.organizer_feedback,
          score: row.score,
          decided_by: row.decided_by,
          decided_at: row.decided_at,
        };
      }
    }


    // -----------------------------------------------------
    // 6. DETERMINE ACCESSIBILITY
    // -----------------------------------------------------

    const accessible =
      round.status === "LIVE" &&
      Number(hackathon.current_round) === 1;

    let reason = null;

    if (!accessible) {
      if (round.status === "SCHEDULED") {
        reason = "ROUND_NOT_ACTIVE";
      } else if (round.status === "COMPLETED") {
        reason = "ROUND_COMPLETED";
      } else if (
        round.status === "LIVE" &&
        Number(hackathon.current_round) !== 1
      ) {
        reason = "ANOTHER_ROUND_ACTIVE";
      } else {
        reason = "ROUND_NOT_AVAILABLE";
      }
    }


    // -----------------------------------------------------
    // 7. RESPONSE
    // -----------------------------------------------------

    return res.status(200).json({
      success: true,

      message: "Round 1 status fetched successfully",

      hackathon: {
        id: hackathon.hackathon_id,
        title: hackathon.hackathon_title,
        status: hackathon.hackathon_status,
        current_round: hackathon.current_round,
        start_date: hackathon.start_date,
        end_date: hackathon.end_date,
      },

      round1: {
        ...round,

        accessible,
        locked: !accessible,
        reason,
      },

      team: {
        id: team.team_id,
        name: team.team_name,
        status: team.team_status,
        leader_id: team.leader_id,
      },

      submission,

      // IMPORTANT:
      // StudentPanel.jsx reads:
      // data?.decision?.decision
      decision,
    });
  } catch (error) {
    console.error(
      "GET ROUND 1 STATUS ERROR:",
      error
    );

    // v6.52 — same ref-code aid as the submit catch, so a
    // future status-load failure names its DB error.
    const dbCode =
      error?.code ? ` (ref ${error.code})` : "";

    return res.status(500).json({
      success: false,
      message: `Failed to fetch Round 1 status${dbCode}`,
    });
  }
}



/* =========================================================
   SUBMIT ROUND 1 IDEA
   POST /api/student/round1/hackathons/:hackathonId/submit

   Body:
   {
     "problem_statement": "Our idea..."
   }
========================================================= */

export async function submitRound1(req, res) {
  // v6.50 — kept outside try so the catch can name the round type.
  let isDemoRound = false;

  try {
    const studentId = req.user.id;
    const { hackathonId } = req.params;
    const {
      problem_statement,
      github_url,
      demo_url,
      pdf_url,
      organizer_note,
      adaption_email,
      adaption_project_url,
      adaption_registered,
    } = req.body;


    // -----------------------------------------------------
    // 1. VALIDATE
    // -----------------------------------------------------

    if (!hackathonId) {
      return res.status(400).json({
        success: false,
        message: "Hackathon ID is required",
      });
    }


    // -----------------------------------------------------
    // 2. CHECK REGISTRATION + HACKATHON
    // -----------------------------------------------------

    const hackathonResult = await pool.query(
      `
      SELECT
        h.id,
        h.title,
        h.status,
        h.publication_status,
        h.current_round

      FROM hackathons h

      INNER JOIN hackathon_participants hp
        ON hp.hackathon_id = h.id

      WHERE h.id = $1
        AND hp.user_id = $2

      LIMIT 1
      `,
      [hackathonId, studentId]
    );

    if (hackathonResult.rows.length === 0) {
      return res.status(403).json({
        success: false,
        message:
          "You are not registered for this hackathon",
      });
    }

    const hackathon =
      hackathonResult.rows[0];


    const adaption = cleanAdaption(hackathon.title, adaption_email, adaption_project_url, adaption_registered);
    if (adaption.error) {
      return res.status(400).json({ success:false, message: adaption.error });
    }
    // -----------------------------------------------------
    // 3. CHECK ROUND 1
    // -----------------------------------------------------

    const roundResult = await pool.query(
      `
      SELECT
        id,
        round_number,
        title,
        start_at,
        end_at,
        status,
        submission_type,
        activated_at,
        completed_at

      FROM hackathon_rounds

      WHERE hackathon_id = $1
        AND round_number = 1

      LIMIT 1
      `,
      [hackathonId]
    );

    if (roundResult.rows.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Round 1 has not been scheduled",
      });
    }

    const round = roundResult.rows[0];

    if (
      round.status !== "LIVE" ||
      Number(hackathon.current_round) !== 1
    ) {
      return res.status(403).json({
        success: false,
        message:
          "Round 1 submission is not currently open",

        round_status: round.status,
        current_round: hackathon.current_round,
      });
    }


    // -----------------------------------------------------
    // 3b. VALIDATE PAYLOAD FOR THIS ROUND'S SUBMISSION TYPE
    // v6.45 — 'demo' rounds take links, not a statement.
    // -----------------------------------------------------

    isDemoRound =
      round.submission_type === "demo";

    const cleanGithub =
      typeof github_url === "string" ? github_url.trim() : "";
    const cleanDemo =
      typeof demo_url === "string" ? demo_url.trim() : "";
    const cleanPdf =
      typeof pdf_url === "string" ? pdf_url.trim() : "";
    const cleanOrganizerNote =
      typeof organizer_note === "string" ? organizer_note.trim() : "";

    let cleanProblemStatement = null;

    if (isDemoRound) {
      if (!cleanGithub || !cleanDemo) {
        return res.status(400).json({
          success: false,
          message:
            "GitHub link and live demo link are required",
        });
      }
    } else {
      if (
        !problem_statement ||
        typeof problem_statement !== "string" ||
        !problem_statement.trim()
      ) {
        return res.status(400).json({
          success: false,
          message: "Problem statement is required",
        });
      }

      cleanProblemStatement =
        problem_statement.trim();

      if (cleanProblemStatement.length < 20) {
        return res.status(400).json({
          success: false,
          message:
            "Problem statement must contain at least 20 characters",
        });
      }
    }


    // -----------------------------------------------------
    // 4. FIND STUDENT'S TEAM
    // -----------------------------------------------------

    const teamResult = await pool.query(
      `
      SELECT
        t.id AS team_id,
        t.name AS team_name,
        t.status AS team_status,
        t.leader_id AS leader_id

      FROM team_members tm

      INNER JOIN teams t
        ON t.id = tm.team_id

      WHERE tm.user_id = $1
        AND t.hackathon_id = $2

      LIMIT 1
      `,
      [studentId, hackathonId]
    );

    if (teamResult.rows.length === 0) {
      return res.status(403).json({
        success: false,
        message:
          "You must join or create a team before submitting Round 1",
      });
    }

    const team = teamResult.rows[0];

    if (await adaptionTeamGate(res, adaption, hackathonId, studentId, team.team_id, adaption.email)) return;

    // -----------------------------------------------------
    // 5. CHECK EXISTING SUBMISSION
    //
    // TEAM APPROVAL FLOW (2026-10-25):
    // - No submission yet -> member proposes (PENDING_APPROVAL),
    //   leader submits directly (SUBMITTED).
    // - DRAFT (leader asked for changes) -> resubmit re-proposes.
    // - PENDING_APPROVAL -> one proposal at a time, 409.
    // - SUBMITTED -> final, 409.
    // -----------------------------------------------------

    const existingResult = await pool.query(
      `
      SELECT
        s.id,
        s.problem_statement,
        s.github_url,
        s.demo_url,
        s.pdf_url,
        s.organizer_note,
        s.status,
        s.submitted_at,
        s.created_at,
        s.updated_at,
        s.submitted_by,
        submitter.name AS submitted_by_name

      FROM round1_submissions s

      LEFT JOIN users submitter
        ON submitter.id = s.submitted_by

      WHERE s.hackathon_id = $1
        AND s.team_id = $2

      LIMIT 1
      `,
      [hackathonId, team.team_id]
    );

    const isLeader =
      team.leader_id === studentId;

    // v6.51 — the status / timestamp / approver for this save,
    // computed in JS, not in SQL. The old queries used
    // `CASE WHEN $n = 'SUBMITTED' THEN ...` inside the SQL, and
    // Postgres could not determine those parameters' types
    // (error 42P08, "ambiguous parameter"), so EVERY Round 1
    // submit failed with a 500. Plain values + COALESCE keep
    // every parameter's type inferable from its column.
    const newStatus =
      isLeader ? "SUBMITTED" : "PENDING_APPROVAL";
    const newSubmittedAt =
      isLeader ? new Date() : null;
    const newApprovedBy =
      isLeader ? studentId : null;

    const existing =
      existingResult.rows.length > 0
        ? existingResult.rows[0]
        : null;

    if (existing?.status === "PENDING_APPROVAL") {
      return res.status(409).json({
        success: false,
        message:
          isDemoRound
            ? "Your team's demo is already awaiting leader approval"
            : "Your team's idea is already awaiting leader approval",

        submission: existing,
      });
    }

    if (existing?.status === "SUBMITTED") {
      return res.status(409).json({
        success: false,
        message:
          "Your team has already submitted Round 1",

        submission: existing,
      });
    }

    // v6.50 — a decided submission (organizer already picked
    // SELECTED / REJECTED) must not fall through to INSERT:
    // the UNIQUE (hackathon_id, team_id) row already exists,
    // so INSERT would throw a 500 instead of a clear answer.
    if (
      existing?.status === "SELECTED" ||
      existing?.status === "REJECTED"
    ) {
      return res.status(409).json({
        success: false,
        message:
          "Round 1 has already been decided for your team",

        submission: existing,
      });
    }

    // DRAFT (leader asked for changes): re-propose the same row.
    // v6.50 — any other existing row is UPDATED too, never
    // INSERTed: the UNIQUE (hackathon_id, team_id) row already
    // exists, so a fresh INSERT would throw a 500 ("Failed to
    // submit Round 1 idea") instead of saving the submission.
    // Otherwise: create a fresh proposal / direct submission.

    let submission;

    if (existing) {
      const updatedResult = isDemoRound
        ? await pool.query(
          `
          UPDATE round1_submissions
          SET
            github_url = $1,
            demo_url = $2,
            pdf_url = $3,
            organizer_note = $4,
            status = $5,
            leader_note = NULL,
            approved_by = COALESCE($7, approved_by),
            submitted_at = COALESCE($8, submitted_at),
            adaption_email = $9,
            adaption_project_url = $10,
            adaption_registered = $11,
            updated_at = NOW()
          WHERE id = $6
          RETURNING
            id,
            hackathon_id,
            team_id,
            submitted_by,
            problem_statement,
            github_url,
            demo_url,
            pdf_url,
            organizer_note,
            status,
            submitted_at,
            created_at,
            updated_at
          `,
          [
            cleanGithub,
            cleanDemo,
            cleanPdf || null,
            cleanOrganizerNote,
            newStatus,
            existing.id,
            newApprovedBy,
            newSubmittedAt,
            adaption.email,
            adaption.project,
            adaption.registered,
          ]
        )
        : await pool.query(
          `
          UPDATE round1_submissions
          SET
            problem_statement = $1,
            status = $2,
            leader_note = NULL,
            approved_by = COALESCE($4, approved_by),
            submitted_at = COALESCE($5, submitted_at),
            adaption_email = $6,
            adaption_project_url = $7,
            adaption_registered = $8,
            updated_at = NOW()
          WHERE id = $3
          RETURNING
            id,
            hackathon_id,
            team_id,
            submitted_by,
            problem_statement,
            github_url,
            demo_url,
            pdf_url,
            organizer_note,
            status,
            submitted_at,
            created_at,
            updated_at
          `,
          [
            cleanProblemStatement,
            newStatus,
            existing.id,
            newApprovedBy,
            newSubmittedAt,
            adaption.email,
            adaption.project,
            adaption.registered,
          ]
        );

      submission = updatedResult.rows[0];
    } else {
      const submissionResult = isDemoRound
        ? await pool.query(
          `
          INSERT INTO round1_submissions (
            hackathon_id,
            team_id,
            submitted_by,
            github_url,
            demo_url,
            pdf_url,
            organizer_note,
            status,
            submitted_at,
            adaption_email,
            adaption_project_url,
            adaption_registered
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
            $12
          )

          RETURNING
            id,
            hackathon_id,
            team_id,
            submitted_by,
            problem_statement,
            github_url,
            demo_url,
            pdf_url,
            organizer_note,
            status,
            submitted_at,
            created_at,
            updated_at
          `,
          [
            hackathonId,
            team.team_id,
            studentId,
            cleanGithub,
            cleanDemo,
            cleanPdf || null,
            cleanOrganizerNote,
            newStatus,
            newSubmittedAt,
            adaption.email,
            adaption.project,
            adaption.registered,
          ]
        )
        : await pool.query(
          `
          INSERT INTO round1_submissions (
            hackathon_id,
            team_id,
            submitted_by,
            problem_statement,
            status,
            submitted_at,
            adaption_email,
            adaption_project_url,
            adaption_registered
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
            $9
          )

          RETURNING
            id,
            hackathon_id,
            team_id,
            submitted_by,
            problem_statement,
            github_url,
            demo_url,
            pdf_url,
            organizer_note,
            status,
            submitted_at,
            created_at,
            updated_at
          `,
          [
            hackathonId,
            team.team_id,
            studentId,
            cleanProblemStatement,
            newStatus,
            newSubmittedAt,
            adaption.email,
            adaption.project,
            adaption.registered,
          ]
        );

      submission = submissionResult.rows[0];
    }


    // -----------------------------------------------------
    // 6. WHAT HAPPENS NEXT DEPENDS ON WHO SUBMITTED
    // - Leader -> final: enqueue AI analysis.
    // - Member -> proposal: notify the leader, no AI yet.
    // -----------------------------------------------------

    if (submission.status === "SUBMITTED") {
      // v6.45 — demo rounds carry links, not a statement, so
      // there is nothing for the idea analyzer to score.
      if (!isDemoRound) {
        enqueueAnalysisJob({
          hackathonId,
          teamId: team.team_id,
          round: 1,
          submissionId: submission.id,
        }).catch((queueError) => {
          console.error(
            "AI ANALYSIS ENQUEUE FAILED (R1):",
            queueError?.message || queueError
          );
        });
      }
    } else {
      await notifyUser(
        team.leader_id,
        isDemoRound
          ? "Round 1 demo awaiting your approval"
          : "Round 1 idea awaiting your approval",
        isDemoRound
          ? `A teammate proposed a Round 1 demo for "${hackathon.title}". Open Rounds to review and approve it.`
          : `A teammate proposed a Round 1 idea for "${hackathon.title}". Open Rounds to review and approve it.`,
        hackathonId
      );
    }


    // -----------------------------------------------------
    // 7. RESPONSE
    // -----------------------------------------------------

    return res.status(existing ? 200 : 201).json({
      success: true,

      message:
        submission.status === "SUBMITTED"
          ? isDemoRound
            ? "Round 1 demo submitted successfully"
            : "Round 1 idea submitted successfully"
          : isDemoRound
            ? "Round 1 demo sent to your team leader for approval"
            : "Round 1 idea sent to your team leader for approval",

      submission: {
        ...submission,
        adaption_email: adaption.email,
        adaption_project_url: adaption.project,
        adaption_registered: adaption.registered,

        team_name:
          team.team_name,

        hackathon_title:
          hackathon.title,
      },
    });
  } catch (error) {
    console.error(
      "SUBMIT ROUND 1 ERROR:",
      error
    );

    // v6.50 — the old message always said "idea" even for demo
    // rounds, which hid what actually failed. Name the round
    // type, and append the Postgres error code (e.g. 23505
    // unique violation, 23502 not-null, 42703 missing column)
    // so the next screenshot tells support exactly what broke.
    // The full error stays in the server log only.
    const dbCode =
      error?.code ? ` (ref ${error.code})` : "";

    return res.status(500).json({
      success: false,
      message:
        `Failed to submit Round 1 ${isDemoRound ? "demo" : "idea"}${dbCode}. Please try again — if it keeps failing, mail your links to hello@campuscode.co.in.`,
    });
  }
}


/* =========================================================
   NOTIFY USER (best-effort)
   A notification failure must never break the main flow.
========================================================= */

async function notifyUser(userId, title, message, hackathonId) {
  if (!userId) return;

  try {
    await pool.query(
      `
      INSERT INTO notifications (
        user_id,
        title,
        message,
        type
      )
      VALUES ($1, $2, $3, 'GENERAL')
      `,
      [userId, title, message]
    );
  } catch (notifyError) {
    console.error(
      "R1 NOTIFY FAILED:",
      notifyError?.message || notifyError
    );
  }
}


/* =========================================================
   FIND CALLER'S TEAM + ITS PENDING SUBMISSION
   Shared by approve / reject. Returns { team, submission }
   or sends the error response itself (returns null).
========================================================= */

async function findTeamPendingSubmission(req, res, studentId, hackathonId) {
  const teamResult = await pool.query(
    `
    SELECT
      t.id AS team_id,
      t.name AS team_name,
      t.leader_id AS leader_id,
      h.title AS hackathon_title

    FROM team_members tm

    INNER JOIN teams t
      ON t.id = tm.team_id

    INNER JOIN hackathons h
      ON h.id = t.hackathon_id

    WHERE tm.user_id = $1
      AND t.hackathon_id = $2

    LIMIT 1
    `,
    [studentId, hackathonId]
  );

  if (teamResult.rows.length === 0) {
    res.status(403).json({
      success: false,
      message:
        "You must be part of a team for this hackathon",
    });
    return null;
  }

  const team = teamResult.rows[0];

  if (team.leader_id !== studentId) {
    res.status(403).json({
      success: false,
      message:
        "Only the team leader can approve or reject a Round 1 proposal",
    });
    return null;
  }

  const submissionResult = await pool.query(
    `
    SELECT
      id,
      hackathon_id,
      team_id,
      submitted_by,
      problem_statement,
      github_url,
      demo_url,
      pdf_url,
      organizer_note,
      adaption_email,
      adaption_project_url,
      adaption_registered,
      status,
      submitted_at

    FROM round1_submissions

    WHERE hackathon_id = $1
      AND team_id = $2

    LIMIT 1
    `,
    [hackathonId, team.team_id]
  );

  const submission =
    submissionResult.rows.length > 0
      ? submissionResult.rows[0]
      : null;

  if (!submission || submission.status !== "PENDING_APPROVAL") {
    res.status(409).json({
      success: false,
      message:
        "There is no Round 1 proposal awaiting approval right now",
    });
    return null;
  }

  // v6.45 — the approval path branches on the round's type.
  const roundResult = await pool.query(
    `
    SELECT submission_type
    FROM hackathon_rounds
    WHERE hackathon_id = $1
      AND round_number = 1
    LIMIT 1
    `,
    [hackathonId]
  );

  return {
    team,
    submission,
    submissionType:
      roundResult.rows[0]?.submission_type === "demo"
        ? "demo"
        : "idea",
  };
}


/* =========================================================
   APPROVE ROUND 1 PROPOSAL (team leader only)
   POST /api/student/round1/hackathons/:hackathonId/approve
   Body: { problem_statement? } — leader may edit before approving.
   Approval IS the submission: status -> SUBMITTED + AI enqueued.
========================================================= */

export async function approveRound1(req, res) {
  try {
    const studentId = req.user.id;
    const { hackathonId } = req.params;
    const {
      problem_statement,
      github_url,
      demo_url,
      pdf_url,
      organizer_note,
      adaption_email,
      adaption_project_url,
      adaption_registered,
    } = req.body;

    const found = await findTeamPendingSubmission(
      req, res, studentId, hackathonId
    );

    if (!found) return;

    const { team, submission, submissionType } = found;
    const isDemoRound = submissionType === "demo";

    // v6.45 — leader may edit before approving. In demo mode the
    // merged values (edit ?? proposal) must satisfy the same
    // required set as a fresh demo submission.
    let cleanProblemStatement = null;
    let cleanGithub = null;
    let cleanDemo = null;
    let cleanPdf = null;
    let cleanOrganizerNote = null;

    if (isDemoRound) {
      cleanGithub =
        typeof github_url === "string"
          ? github_url.trim()
          : submission.github_url;
      cleanDemo =
        typeof demo_url === "string"
          ? demo_url.trim()
          : submission.demo_url;
      cleanPdf =
        typeof pdf_url === "string"
          ? pdf_url.trim()
          : submission.pdf_url;
      cleanOrganizerNote =
        typeof organizer_note === "string"
          ? organizer_note.trim()
          : submission.organizer_note;

      if (!cleanGithub || !cleanDemo || !cleanOrganizerNote) {
        return res.status(400).json({
          success: false,
          message:
            "GitHub link, live demo link and note for the organizer are required",
        });
      }
    } else {
      if (problem_statement !== undefined) {
        if (
          typeof problem_statement !== "string" ||
          !problem_statement.trim()
        ) {
          return res.status(400).json({
            success: false,
            message: "Problem statement is required",
          });
        }

        cleanProblemStatement = problem_statement.trim();

        if (cleanProblemStatement.length < 20) {
          return res.status(400).json({
            success: false,
            message:
              "Problem statement must contain at least 20 characters",
          });
        }
      }
    }

    // Adaption gate on approve too: merged (leader edit ?? member's
    // stored values) must pass, so a direct API approve cannot bypass
    // or blank the member's Adaption signup.
    const adaption = cleanAdaption(
      team.hackathon_title,
      adaption_email !== undefined ? adaption_email : submission.adaption_email,
      adaption_project_url !== undefined ? adaption_project_url : submission.adaption_project_url,
      adaption_registered !== undefined ? adaption_registered : submission.adaption_registered
    );
    if (adaption.error) {
      return res.status(400).json({ success: false, message: adaption.error });
    }

    if (await adaptionTeamGate(res, adaption, hackathonId, studentId, team.team_id,
      adaption_email !== undefined ? adaption.email : null)) return;

    const updatedResult = isDemoRound
      ? await pool.query(
        `
        UPDATE round1_submissions
        SET
          github_url = COALESCE($1, github_url),
          demo_url = COALESCE($2, demo_url),
          pdf_url = COALESCE($3, pdf_url),
          organizer_note = COALESCE($4, organizer_note),
          status = 'SUBMITTED',
          approved_by = $5,
          leader_note = NULL,
          submitted_at = NOW(),
          adaption_email = $7,
          adaption_project_url = $8,
          adaption_registered = $9,
          updated_at = NOW()
        WHERE id = $6
        RETURNING
          id,
          hackathon_id,
          team_id,
          submitted_by,
          approved_by,
          problem_statement,
          github_url,
          demo_url,
          pdf_url,
          organizer_note,
          status,
          submitted_at,
          created_at,
          updated_at
        `,
        [
          cleanGithub || null,
          cleanDemo || null,
          cleanPdf || null,
          cleanOrganizerNote || null,
          studentId,
          submission.id,
          adaption.email,
          adaption.project,
          adaption.registered,
        ]
      )
      : await pool.query(
        `
        UPDATE round1_submissions
        SET
          problem_statement = COALESCE($1, problem_statement),
          status = 'SUBMITTED',
          approved_by = $2,
          leader_note = NULL,
          submitted_at = NOW(),
          adaption_email = $4,
          adaption_project_url = $5,
          adaption_registered = $6,
          updated_at = NOW()
        WHERE id = $3
        RETURNING
          id,
          hackathon_id,
          team_id,
          submitted_by,
          approved_by,
          problem_statement,
          github_url,
          demo_url,
          pdf_url,
          organizer_note,
          status,
          submitted_at,
          created_at,
          updated_at
        `,
        [cleanProblemStatement, studentId, submission.id, adaption.email, adaption.project, adaption.registered]
      );

    const approved = updatedResult.rows[0];

    // v6.45 — demo approvals carry no statement to analyze.
    if (!isDemoRound) {
      enqueueAnalysisJob({
        hackathonId,
        teamId: team.team_id,
        round: 1,
        submissionId: approved.id,
      }).catch((queueError) => {
        console.error(
          "AI ANALYSIS ENQUEUE FAILED (R1 APPROVE):",
          queueError?.message || queueError
        );
      });
    }

    await notifyUser(
      submission.submitted_by,
      isDemoRound
        ? "Your Round 1 demo was approved"
        : "Your Round 1 idea was approved",
      isDemoRound
        ? `Your team leader approved the Round 1 demo for this hackathon. It is now officially submitted.`
        : `Your team leader approved the Round 1 idea for this hackathon. It is now officially submitted.`,
      hackathonId
    );

    return res.status(200).json({
      success: true,
      message: isDemoRound
        ? "Round 1 demo approved and submitted"
        : "Round 1 idea approved and submitted",
      submission: { ...approved, adaption_email: adaption.email, adaption_project_url: adaption.project, adaption_registered: adaption.registered },
    });
  } catch (error) {
    console.error(
      "APPROVE ROUND 1 ERROR:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to approve Round 1 proposal",
    });
  }
}


/* =========================================================
   REJECT ROUND 1 PROPOSAL (team leader only)
   POST /api/student/round1/hackathons/:hackathonId/reject
   Body: { note? } — sent back to DRAFT with the leader's note,
   so the team can fix it and propose again.
========================================================= */

export async function rejectRound1(req, res) {
  try {
    const studentId = req.user.id;
    const { hackathonId } = req.params;
    const { note } = req.body;

    const found = await findTeamPendingSubmission(
      req, res, studentId, hackathonId
    );

    if (!found) return;

    const { submission, submissionType } = found;
    const isDemoRound = submissionType === "demo";

    const cleanNote =
      typeof note === "string" ? note.trim().slice(0, 1000) : null;

    const updatedResult = await pool.query(
      `
      UPDATE round1_submissions
      SET
        status = 'DRAFT',
        leader_note = $1,
        updated_at = NOW()
      WHERE id = $2
      RETURNING
        id,
        hackathon_id,
        team_id,
        submitted_by,
        problem_statement,
        github_url,
        demo_url,
        pdf_url,
        organizer_note,
        status,
        leader_note,
        submitted_at,
        created_at,
        updated_at
      `,
      [cleanNote || null, submission.id]
    );

    await notifyUser(
      submission.submitted_by,
      isDemoRound
        ? "Your Round 1 demo needs changes"
        : "Your Round 1 idea needs changes",
      cleanNote
        ? `Your team leader asked for changes: ${cleanNote}`
        : isDemoRound
          ? `Your team leader asked for changes to the Round 1 demo. Open Rounds to revise it.`
          : `Your team leader asked for changes to the Round 1 idea. Open Rounds to revise it.`,
      hackathonId
    );

    return res.status(200).json({
      success: true,
      message:
        "Round 1 proposal sent back for changes",
      submission: updatedResult.rows[0],
    });
  } catch (error) {
    console.error(
      "REJECT ROUND 1 ERROR:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to reject Round 1 proposal",
    });
  }
}
