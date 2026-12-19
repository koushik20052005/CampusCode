import express from "express";

import {
  getMyProfile,
  getPublicProfile,
  updateMyProfile,
  getAllUsers,
  changeMyPassword,
  getMyHype,
  awardHypeManual,
} from "../controllers/user.controller.js";

import {
  requireAuth,
  requireRole,
} from "../middleware/auth.middleware.js";

const router = express.Router();

/* =========================================================
   MY PROFILE
========================================================= */

router.get(
  "/me",
  requireAuth,
  getMyProfile
);

/* =========================================================
   PUBLIC DIGITAL ID PROFILE
========================================================= */

router.get(
  "/public/:campusCodeId",
  getPublicProfile
);

/* =========================================================
   UPDATE MY PROFILE
========================================================= */

router.put(
  "/me",
  requireAuth,
  updateMyProfile
);

/* Change password (forced first-login change for imported
   students + voluntary change with current password). */
router.post(
  "/me/change-password",
  requireAuth,
  changeMyPassword
);

/* =========================================================
   ADMIN — GET ALL USERS
========================================================= */

router.get(
  "/admin/all",
  requireAuth,
  requireRole("ADMIN"),
  getAllUsers
);

router.get("/me/hype", requireAuth, getMyHype);
router.post("/hype/award", requireAuth, requireRole("ORGANIZER", "ADMIN"), awardHypeManual);

export default router;