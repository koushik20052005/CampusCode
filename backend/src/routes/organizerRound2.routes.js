import express from "express";

import {
  getRound2Submissions,
  analyzeRound2Submission,
  decideRound2Submission,
  saveRound2FeedbackDraft,
} from "../controllers/organizerRound2.controller.js";

import { deleteRoundSubmission } from "../controllers/organizerDeleteSubmission.controller.js";

import {
  requireAuth,
  requireRole,
} from "../middleware/auth.middleware.js";

const router = express.Router();

// ============================================================
// GET ALL ROUND 2 SUBMISSIONS
// GET /api/organizer/round2/hackathons/:hackathonId/submissions
// ============================================================

router.get(
  "/hackathons/:hackathonId/submissions",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  getRound2Submissions
);

// ============================================================
// AI ANALYZE ROUND 2 SUBMISSION
// POST /api/organizer/round2/submissions/:submissionId/analyze
// ============================================================

router.post(
  "/submissions/:submissionId/analyze",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  analyzeRound2Submission
);

// ============================================================
// ORGANIZER ACCEPT / REJECT
// PATCH /api/organizer/round2/submissions/:submissionId/decision
// ============================================================

router.patch(
  "/submissions/:submissionId/decision",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  decideRound2Submission
);

router.patch(
  "/submissions/:submissionId/feedback",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  saveRound2FeedbackDraft
);

/* =========================================================
   DELETE ROUND 2 SUBMISSION (student can resubmit)
   DELETE /api/organizer/round2/submissions/:submissionId
========================================================= */

router.delete(
  "/submissions/:submissionId",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  deleteRoundSubmission(2)
);

export default router;