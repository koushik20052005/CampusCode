import express from "express";
import { requireAuth } from "../middleware/auth.middleware.js";
import { myFeedback, submitFeedback, listFeedback } from "../controllers/feedback.controller.js";
const router=express.Router();
router.get("/hackathon/:hackathonId/my",requireAuth,myFeedback);
router.post("/hackathon/:hackathonId",requireAuth,submitFeedback);
router.get("/hackathon/:hackathonId",requireAuth,listFeedback);
export default router;
