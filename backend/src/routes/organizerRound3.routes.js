import express from "express";

import {
  getRound3Submissions,
  reviewRound3Submission,
  saveRound3FeedbackDraft,
} from "../controllers/organizerRound3.controller.js";

import { deleteRoundSubmission } from "../controllers/organizerDeleteSubmission.controller.js";

import {
  requireAuth,
  requireRole,
} from "../middleware/auth.middleware.js";

const router = express.Router();

// ============================================================
// ORGANIZER ROUND 3 ROUTES
// ============================================================

// Get all Round 3 submissions
router.get(
  "/hackathons/:hackathonId/submissions",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  getRound3Submissions
);

// Review / select / reject a Round 3 submission
router.patch(
  "/submissions/:submissionId/review",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  reviewRound3Submission
);

router.patch(
  "/submissions/:submissionId/feedback",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  saveRound3FeedbackDraft
);

/* =========================================================
   DELETE ROUND 3 SUBMISSION (student can resubmit)
   DELETE /api/organizer/round3/submissions/:submissionId
========================================================= */

router.delete(
  "/submissions/:submissionId",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  deleteRoundSubmission(3)
);

export default router;