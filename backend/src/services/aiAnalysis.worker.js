/* =========================================================
   AI ANALYSIS WORKER — automatic R1/R2 scoring

   Flow:
   1. Student submits R1/R2  ->  enqueueAnalysisJob() creates
      a PENDING row in ai_analysis_jobs (idempotent per
      team+round).
   2. startAiAnalysisWorker() runs an in-process loop (no
      Redis needed) that claims one PENDING job at a time
      with SELECT ... FOR UPDATE SKIP LOCKED, marks it
      PROCESSING, calls Gemini, and stores the result in the
      same columns/tables the manual "Analyze" buttons use.
   3. Failed jobs retry with backoff up to max_attempts.
   4. recoverStaleJobs() runs at boot: any job left in
      PROCESSING (e.g. server restarted mid-analysis) goes
      back to PENDING.

   UI states: PENDING -> PROCESSING -> COMPLETED | FAILED
========================================================= */

import pool from "../config/db.js";
import {
  analyzeProjectWithAI,
  analyzeRound2ProjectWithAI,
  computeContentHash,
} from "./ai.service.js";

const POLL_INTERVAL_MS =
  Number(process.env.AI_WORKER_POLL_MS) || 5000;

const STALE_LOCK_MINUTES =
  Number(process.env.AI_WORKER_STALE_MINUTES) || 10;

const MAX_ATTEMPTS = 3;

/* =========================================================
   ENQUEUE — called right after a student R1/R2 submit.
   Idempotent: one pipeline per (hackathon, team, round).
========================================================= */

export async function enqueueAnalysisJob({
  hackathonId,
  teamId,
  round,
  submissionId,
}) {
  if (!hackathonId || !teamId || ![1, 2].includes(round) || !submissionId) {
    throw new Error("enqueueAnalysisJob: invalid job parameters");
  }

  const result = await pool.query(
    `
    INSERT INTO ai_analysis_jobs (
      hackathon_id, team_id, round, submission_id,
      status, attempts, updated_at
    )
    VALUES ($1, $2, $3, $4, 'PENDING', 0, NOW())
    ON CONFLICT (hackathon_id, team_id, round)
    DO UPDATE SET
      submission_id = EXCLUDED.submission_id,
      status = 'PENDING',
      attempts = 0,
      error = NULL,
      result = NULL,
      locked_at = NULL,
      updated_at = NOW()
    RETURNING id, status
    `,
    [hackathonId, teamId, round, submissionId]
  );

  console.log(
    `🤖 AI worker: enqueued R${round} job ${result.rows[0]?.id} (team ${teamId})`
  );
  return result.rows[0];

  return result.rows[0];
}

/* =========================================================
   STATUS — for student/organizer polling
========================================================= */

export async function getTeamJobStatus(hackathonId, teamId) {
  const result = await pool.query(
    `
    SELECT
      round, status, attempts, max_attempts,
      result, error, updated_at, created_at
    FROM ai_analysis_jobs
    WHERE hackathon_id = $1 AND team_id = $2
    ORDER BY round ASC
    `,
    [hackathonId, teamId]
  );
  return result.rows;
}

/* =========================================================
   RECOVER STALE LOCKS (boot)
========================================================= */

export async function recoverStaleJobs() {
  try {
    const result = await pool.query(
      `
      UPDATE ai_analysis_jobs
      SET status = 'PENDING',
          locked_at = NULL,
          updated_at = NOW()
      WHERE status = 'PROCESSING'
        AND locked_at < NOW() - ($1 || ' minutes')::interval
      `,
      [String(STALE_LOCK_MINUTES)]
    );
    if (result.rowCount > 0) {
      console.log(
        `🤖 AI worker: recovered ${result.rowCount} stale job(s) to PENDING`
      );
    }
  } catch (error) {
    console.error(
      "🤖 AI worker: stale-job recovery failed:",
      error?.message || error
    );
  }
}

/* =========================================================
   CLAIM — one job at a time, skip locked rows
========================================================= */

async function claimNextJob(client) {
  const result = await client.query(
    `
    SELECT *
    FROM ai_analysis_jobs
    WHERE status = 'PENDING'
       OR (status = 'FAILED' AND attempts < max_attempts
           AND updated_at < NOW() - (POWER(2, attempts) || ' minutes')::interval)
    ORDER BY created_at ASC
    LIMIT 1
    FOR UPDATE SKIP LOCKED
    `
  );
  if (result.rows.length === 0) return null;

  const job = result.rows[0];
  await client.query(
    `
    UPDATE ai_analysis_jobs
    SET status = 'PROCESSING',
        attempts = attempts + 1,
        locked_at = NOW(),
        updated_at = NOW()
    WHERE id = $1
    `,
    [job.id]
  );
  return { ...job, attempts: job.attempts + 1 };
}

async function finishJob(client, jobId, { status, result = null, error = null }) {
  await client.query(
    `
    UPDATE ai_analysis_jobs
    SET status = $2,
        result = COALESCE($3, result),
        error = $4,
        locked_at = NULL,
        updated_at = NOW()
    WHERE id = $1
    `,
    [jobId, status, result ? JSON.stringify(result) : null, error]
  );
}

/* =========================================================
   ROUND 1 ANALYSIS  (mirrors organizer "Analyze" flow)
========================================================= */

function computeOverallScore(analysis) {
  let overall = analysis.overall_score;
  if (overall === null || overall === undefined) {
    const scores = [
      analysis.novelty_score,
      analysis.relevance_score,
      analysis.innovation_score,
      analysis.technical_score,
      analysis.impact_score,
    ]
      .map(Number)
      .filter((v) => Number.isFinite(v));
    if (scores.length > 0) {
      overall = scores.reduce((a, b) => a + b, 0) / scores.length;
    }
  }
  return overall === null || overall === undefined
    ? null
    : Number(Number(overall).toFixed(2));
}

async function analyzeRound1(client, job) {
  const sub = await client.query(
    `
    SELECT
      r1.id, r1.hackathon_id, r1.team_id,
      r1.problem_statement, r1.status,
      r1.ai_score, r1.ai_feedback, r1.ai_recommendation,
      r1.ai_analyzed_at, r1.ai_content_hash, r1.ai_model_name,
      r1.novelty_score, r1.relevance_score, r1.innovation_score,
      r1.technical_score, r1.impact_score,
      r1.theme_fit_score, r1.feasibility_score, r1.clarity_score,
      r1.theme_verdict, r1.score_breakdown,
      h.title AS hackathon_title,
      h.description AS hackathon_description,
      h.track AS hackathon_track,
      t.name AS team_name
    FROM round1_submissions r1
    INNER JOIN hackathons h ON h.id = r1.hackathon_id
    INNER JOIN teams t ON t.id = r1.team_id
    WHERE r1.id = $1
    LIMIT 1
    `,
    [job.submission_id]
  );
  if (sub.rows.length === 0) {
    throw new Error("Round 1 submission not found");
  }
  const s = sub.rows[0];
  if (s.status === "DRAFT") {
    throw new Error("Draft submissions cannot be analyzed");
  }

  /* v6.17 — determinism cache: unchanged content returns
     its stored score without calling the AI. */
  const contentHash = computeContentHash(
    s.problem_statement
  );
  if (
    s.ai_score !== null &&
    s.ai_score !== undefined &&
    s.ai_content_hash === contentHash
  ) {
    console.log(
      `🤖 AI worker: R1 job ${job.id} served from cache (submission unchanged)`
    );
    return {
      overall_score: Number(s.ai_score),
      novelty_score: s.novelty_score ?? null,
      relevance_score: s.relevance_score ?? null,
      innovation_score: s.innovation_score ?? null,
      technical_score: s.technical_score ?? null,
      impact_score: s.impact_score ?? null,
      theme_fit_score: s.theme_fit_score ?? null,
      feasibility_score: s.feasibility_score ?? null,
      clarity_score: s.clarity_score ?? null,
      theme_verdict: s.theme_verdict || null,
      breakdown:
        s.score_breakdown || [],
      recommendation: s.ai_recommendation || "REVIEW",
      model_name: s.ai_model_name || "Gemini",
    };
  }

  const analysis = await analyzeProjectWithAI({
    submission_id: s.id,
    submission_status: s.status,
    project_id: s.id,
    title: s.team_name || `Round 1 Submission - ${s.id}`,
    track: "ROUND_1",
    problem_statement: s.problem_statement,
    solution: s.problem_statement,
    technologies: "Not specified in Round 1",
    github_url: null,
    live_demo_url: null,
    team_id: s.team_id,
    team_name: s.team_name,
    hackathon_id: s.hackathon_id,
    hackathon_title: s.hackathon_title,
    hackathon_description: s.hackathon_description,
    hackathon_track: s.hackathon_track,
  });
  if (!analysis) throw new Error("Gemini AI returned no analysis");

  const overallScore = computeOverallScore(analysis);

  await client.query(
    `
    UPDATE round1_submissions
    SET ai_score = $1,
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
    `,
    [
      overallScore,
      analysis.feedback || null,
      analysis.recommendation || "REVIEW",
      s.id,
      analysis.novelty_score ?? null,
      analysis.relevance_score ?? null,
      analysis.innovation_score ?? null,
      analysis.technical_score ?? null,
      analysis.impact_score ?? null,
      analysis.theme_fit_score ?? null,
      analysis.feasibility_score ?? null,
      analysis.clarity_score ?? null,
      analysis.theme_verdict || null,
      analysis.breakdown ? JSON.stringify(analysis.breakdown) : null,
      contentHash,
      analysis.model_name || "Gemini",
    ]
  );

  /* v6.16 — best-effort training log. Logging must never
     break scoring (e.g. if migration 014 has not applied
     yet at boot, the job retry covers the main write). */
  try {
    await client.query(
      `
      INSERT INTO ai_score_log (
        hackathon_id, team_id, round, submission_id,
        facts, scores, theme_verdict, recommendation, model_name
      )
      VALUES ($1, $2, 1, $3, $4, $5, $6, $7, $8)
      `,
      [
        s.hackathon_id,
        s.team_id,
        s.id,
        JSON.stringify(analysis.facts || {}),
        JSON.stringify({
          theme_fit_score: analysis.theme_fit_score ?? null,
          innovation_score: analysis.innovation_score_algo ?? null,
          feasibility_score: analysis.feasibility_score ?? null,
          clarity_score: analysis.clarity_score ?? null,
          overall_score: overallScore,
        }),
        analysis.theme_verdict || null,
        analysis.recommendation || "REVIEW",
        analysis.model_name || "Gemini",
      ]
    );
  } catch (logError) {
    console.warn(
      "🤖 AI worker: ai_score_log insert skipped:",
      logError.message
    );
  }

  return {
    overall_score: overallScore,
    novelty_score: analysis.novelty_score ?? null,
    relevance_score: analysis.relevance_score ?? null,
    innovation_score: analysis.innovation_score ?? null,
    technical_score: analysis.technical_score ?? null,
    impact_score: analysis.impact_score ?? null,
    theme_fit_score: analysis.theme_fit_score ?? null,
    feasibility_score: analysis.feasibility_score ?? null,
    clarity_score: analysis.clarity_score ?? null,
    theme_verdict: analysis.theme_verdict || null,
    breakdown: analysis.breakdown || [],
    recommendation: analysis.recommendation || "REVIEW",
    model_name: analysis.model_name || "Gemini",
  };
}

/* =========================================================
   ROUND 2 ANALYSIS  (mirrors organizer "Analyze" flow)
========================================================= */

async function analyzeRound2(client, job) {
  const sub = await client.query(
    `
    SELECT
      rs.id, rs.hackathon_id, rs.team_id,
      rs.github_url, rs.extracted_text, rs.status,
      h.title AS hackathon_title,
      h.description AS hackathon_description,
      h.track AS hackathon_track
    FROM round2_submissions rs
    INNER JOIN hackathons h ON h.id = rs.hackathon_id
    WHERE rs.id = $1
    LIMIT 1
    `,
    [job.submission_id]
  );
  if (sub.rows.length === 0) {
    throw new Error("Round 2 submission not found");
  }
  const s = sub.rows[0];
  if (s.status === "DRAFT") {
    throw new Error("Draft submissions cannot be analyzed");
  }

  /* v6.17 — determinism cache. The hash covers exactly the
     inputs the AI receives (PDF text truncated at 30000
     chars, same as the manual analyze path, + GitHub URL),
     so a worker score and a manual re-analysis agree. */
  const githubUrl =
    typeof s.github_url === "string" && s.github_url.trim()
      ? s.github_url.trim()
      : "Not provided";
  const pdfText = String(s.extracted_text || "").trim();
  const limitedPdfText =
    pdfText.length > 30000
      ? pdfText.substring(0, 30000) +
        "\n\n[PDF text truncated for AI analysis]"
      : pdfText;
  const contentHash = computeContentHash(
    limitedPdfText,
    githubUrl
  );
  const existingResult = await client.query(
    `
    SELECT *
    FROM round2_ai_analysis
    WHERE round2_submission_id = $1
    LIMIT 1
    `,
    [s.id]
  );
  if (
    existingResult.rows.length > 0 &&
    existingResult.rows[0].content_hash === contentHash
  ) {
    const row = existingResult.rows[0];
    console.log(
      `🤖 AI worker: R2 job ${job.id} served from cache (submission unchanged)`
    );
    return {
      overall_score: row.overall_score ?? null,
      theme_fit_score: row.theme_fit_score ?? null,
      feasibility_score: row.feasibility_score ?? null,
      clarity_score: row.clarity_score ?? null,
      theme_verdict: row.theme_verdict || null,
      breakdown: row.score_breakdown || [],
      recommendation: row.recommendation || "REVIEW",
      model_name: row.model_name || "Gemini",
    };
  }

  const analysis = await analyzeRound2ProjectWithAI({
    hackathon_title: s.hackathon_title,
    hackathon_description: s.hackathon_description,
    hackathon_track: s.hackathon_track,
    github_url: s.github_url,
    pdf_text: s.extracted_text || "",
  });
  if (!analysis) throw new Error("Gemini AI returned no analysis");

  const allowed = ["SELECT", "REJECT", "REVIEW"];
  let recommendation = String(analysis.recommendation || "REVIEW")
    .trim()
    .toUpperCase();
  if (!allowed.includes(recommendation)) recommendation = "REVIEW";

  const feedback = {
    strengths: Array.isArray(analysis.strengths) ? analysis.strengths : [],
    weaknesses: Array.isArray(analysis.weaknesses) ? analysis.weaknesses : [],
    suggestions: Array.isArray(analysis.suggestions) ? analysis.suggestions : [],
    feedback: String(analysis.feedback || ""),
  };

  await client.query(
    `
    INSERT INTO round2_ai_analysis (
      round2_submission_id,
      novelty_score, relevance_score, innovation_score,
      technical_score, impact_score, overall_score,
      recommendation, feedback, model_name,
      theme_fit_score, feasibility_score, clarity_score,
      theme_verdict, score_breakdown, content_hash, created_at
    )
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,NOW())
    ON CONFLICT (round2_submission_id)
    DO UPDATE SET
      novelty_score = EXCLUDED.novelty_score,
      relevance_score = EXCLUDED.relevance_score,
      innovation_score = EXCLUDED.innovation_score,
      technical_score = EXCLUDED.technical_score,
      impact_score = EXCLUDED.impact_score,
      overall_score = EXCLUDED.overall_score,
      recommendation = EXCLUDED.recommendation,
      feedback = EXCLUDED.feedback,
      model_name = EXCLUDED.model_name,
      theme_fit_score = EXCLUDED.theme_fit_score,
      feasibility_score = EXCLUDED.feasibility_score,
      clarity_score = EXCLUDED.clarity_score,
      theme_verdict = EXCLUDED.theme_verdict,
      score_breakdown = EXCLUDED.score_breakdown,
      content_hash = EXCLUDED.content_hash,
      created_at = NOW()
    `,
    [
      s.id,
      analysis.novelty_score ?? null,
      analysis.relevance_score ?? null,
      analysis.innovation_score ?? null,
      analysis.technical_score ?? null,
      analysis.impact_score ?? null,
      analysis.overall_score ?? null,
      recommendation,
      JSON.stringify(feedback),
      analysis.model_name || "Gemini",
      analysis.theme_fit_score ?? null,
      analysis.feasibility_score ?? null,
      analysis.clarity_score ?? null,
      analysis.theme_verdict || null,
      analysis.breakdown ? JSON.stringify(analysis.breakdown) : null,
      contentHash,
    ]
  );

  /* v6.16 — best-effort training log (see Round 1 path). */
  try {
    await client.query(
      `
      INSERT INTO ai_score_log (
        hackathon_id, team_id, round, submission_id,
        facts, scores, theme_verdict, recommendation, model_name
      )
      VALUES ($1, $2, 2, $3, $4, $5, $6, $7, $8)
      `,
      [
        s.hackathon_id,
        s.team_id,
        s.id,
        JSON.stringify(analysis.facts || {}),
        JSON.stringify({
          theme_fit_score: analysis.theme_fit_score ?? null,
          innovation_score: analysis.innovation_score_algo ?? null,
          feasibility_score: analysis.feasibility_score ?? null,
          clarity_score: analysis.clarity_score ?? null,
          overall_score: analysis.overall_score ?? null,
        }),
        analysis.theme_verdict || null,
        recommendation,
        analysis.model_name || "Gemini",
      ]
    );
  } catch (logError) {
    console.warn(
      "🤖 AI worker: ai_score_log insert skipped:",
      logError.message
    );
  }

  return {
    overall_score: analysis.overall_score ?? null,
    theme_fit_score: analysis.theme_fit_score ?? null,
    feasibility_score: analysis.feasibility_score ?? null,
    clarity_score: analysis.clarity_score ?? null,
    theme_verdict: analysis.theme_verdict || null,
    breakdown: analysis.breakdown || [],
    recommendation,
    model_name: analysis.model_name || "Gemini",
  };
}

/* =========================================================
   PROCESS ONE JOB
========================================================= */

async function processJob(job) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const claimed = await claimNextJob(client);
    await client.query("COMMIT");
    if (!claimed) return false;

    console.log(
      `🤖 AI worker: analyzing R${claimed.round} (team ${claimed.team_id}, attempt ${claimed.attempts})`
    );

    try {
      const result =
        claimed.round === 1
          ? await analyzeRound1(client, claimed)
          : await analyzeRound2(client, claimed);

      const fin = await pool.connect();
      try {
        await finishJob(fin, claimed.id, { status: "COMPLETED", result });
      } finally {
        fin.release();
      }
      console.log(`🤖 AI worker: R${claimed.round} job ${claimed.id} COMPLETED`);
    } catch (jobError) {
      const fin = await pool.connect();
      try {
        const failed =
          claimed.attempts >= (claimed.max_attempts || MAX_ATTEMPTS);
        await finishJob(fin, claimed.id, {
          status: failed ? "FAILED" : "PENDING",
          error: jobError?.message || "Unknown analysis error",
        });
        console.error(
          `🤖 AI worker: R${claimed.round} job ${claimed.id} error (attempt ${claimed.attempts}):`,
          jobError?.message || jobError
        );
      } finally {
        fin.release();
      }
    }
    return true;
  } finally {
    client.release();
  }
}

/* =========================================================
   WORKER LOOP
========================================================= */

let workerTimer = null;
let workerRunning = false;

/* v6.4 — worker health for diagnostics */
const workerHealth = {
  started: false,
  startedAt: null,
  lastTickAt: null,
  lastTickOk: null,
  lastJobAt: null,
  lastError: null,
  processedCount: 0,
};

export function getWorkerHealth() {
  return { ...workerHealth, pollIntervalMs: POLL_INTERVAL_MS };
}

export function startAiAnalysisWorker() {
  if (workerTimer) return; // already running

  // v6.4 — loud boot check: the queue table must exist
  pool
    .query("SELECT 1 FROM ai_analysis_jobs LIMIT 1")
    .then(() => console.log("🤖 AI worker: ai_analysis_jobs table OK"))
    .catch((e) =>
      console.error(
        "🤖 AI worker: ai_analysis_jobs table MISSING — auto-analysis will fail silently! Run migrations. Error:",
        e.message
      )
    );

  recoverStaleJobs();

  const tick = async () => {
    if (workerRunning) return; // one job at a time
    workerRunning = true;
    workerHealth.lastTickAt = new Date().toISOString();
    try {
      const didWork = await processJob();
      workerHealth.lastTickOk = true;
      if (didWork) {
        workerHealth.lastJobAt = new Date().toISOString();
        workerHealth.processedCount += 1;
      }
    } catch (error) {
      workerHealth.lastTickOk = false;
      workerHealth.lastError = error?.message || String(error);
      console.error("🤖 AI worker tick failed:", error?.message || error);
    } finally {
      workerRunning = false;
    }
  };

  workerTimer = setInterval(tick, POLL_INTERVAL_MS);
  if (typeof workerTimer.unref === "function") workerTimer.unref();
  workerHealth.started = true;
  workerHealth.startedAt = new Date().toISOString();
  console.log(
    `🤖 AI analysis worker started (poll every ${POLL_INTERVAL_MS}ms)`
  );

  // Kick off immediately instead of waiting for the first interval
  tick();
}

export function stopAiAnalysisWorker() {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}
