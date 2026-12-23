import express from "express";

import {
  checkIdea,
  checkIdeaAi,
  getIdeaCheckStats,
} from "../controllers/ideacheck.controller.js";

import { requireAuth } from "../middleware/auth.middleware.js";

const router = express.Router();

/*
  Check a project idea
*/
router.post(
  "/check",
  requireAuth,
  checkIdea
);

router.post("/check/ai", requireAuth, checkIdeaAi);

/*
  Dataset statistics
*/
router.get(
  "/stats",
  requireAuth,
  getIdeaCheckStats
);

export default router;