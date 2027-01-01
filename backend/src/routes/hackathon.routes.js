import express from "express";

/*
|--------------------------------------------------------------------------
| HACKATHON CONTROLLER
|--------------------------------------------------------------------------
*/

import {
  createHackathon,
  getHackathons,
  getPublicHackathons,
  getOrganizerHackathons,
  getHackathonById,
  updateHackathon,
  deleteHackathon,
  updateHackathonStatus,
  updateHackathonBanner,
  updateHackathonPrizes,
  updateHackathonDates,

  submitHackathonForApproval,
  reviewHackathonApproval,
  publishHackathon,
  getPendingHackathonApprovals,

  scheduleHackathonRounds,
  getHackathonRounds,

  generateInviteCodes,
  listInviteCodes,
  revokeInviteCode,
  updateHackathonSettings,

  activateHackathonRound,
  completeHackathonRound,

  joinHackathon,
  leaveHackathon,

  getHackathonParticipants,

  createTeam,
  getHackathonTeams,
} from "../controllers/hackathon.controller.js";

/*
|--------------------------------------------------------------------------
| ROUND LIFECYCLE CONTROLLER
|--------------------------------------------------------------------------
*/

import {
  getRoundLifecycle,
  activateRound as activateLifecycleRound,
  completeRound as completeLifecycleRound,
  reopenRound as reopenLifecycleRound,
} from "../controllers/roundLifecycle.controller.js";

/*
|--------------------------------------------------------------------------
| SPONSOR CONTROLLER (backlink cards)
|--------------------------------------------------------------------------
*/

import {
  listHackathonSponsors,
  createHackathonSponsor,
  updateHackathonSponsor,
  deleteHackathonSponsor,
} from "../controllers/sponsor.controller.js";

import {
  importHackathonParticipants,
  importHackathonParticipantsCsv,
  setImportTempPasswords,
  repairMergedTeams,
  cleanupDuplicateLeaderTeams,
} from "../controllers/participantImport.controller.js";

import {
  mailTest,
  mailDashboard,
  mailParticipants,
  mailCredentials,
} from "../controllers/participantMail.controller.js";

import { organizerDeleteTeam } from "../controllers/team.controller.js";

import {
  getMyAdaption,
  saveMyAdaption,
  getOrganizerAdaption,
} from "../controllers/adaption.controller.js";

/*
|--------------------------------------------------------------------------
| AUTH MIDDLEWARE
|--------------------------------------------------------------------------
*/

import {
  requireAuth,
  requireRole,
} from "../middleware/auth.middleware.js";

const router = express.Router();

/*
|--------------------------------------------------------------------------
| HACKATHON DISCOVERY
|--------------------------------------------------------------------------
|
| GET /api/hackathons
|
*/

router.get(
  "/",
  requireAuth,
  getHackathons
);

/*
|--------------------------------------------------------------------------
| PUBLIC - LIVE HACKATHONS (LANDING PAGE)
|--------------------------------------------------------------------------
|
| GET /api/hackathons/public
|
| No auth: the public landing page lists live events. Only published,
| open/live hackathons, public fields only. Registered here, before
| the /:id route below, so "public" is never read as an id.
*/

router.get(
  "/public",
  getPublicHackathons
);

/*
|--------------------------------------------------------------------------
| ORGANIZER - MY HACKATHONS
|--------------------------------------------------------------------------
|
| GET /api/hackathons/organizer/my-hackathons
|
*/

router.get(
  "/organizer/my-hackathons",
  requireAuth,
  requireRole("ORGANIZER"),
  getOrganizerHackathons
);

/*
|--------------------------------------------------------------------------
| ADMIN - PENDING APPROVALS
|--------------------------------------------------------------------------
|
| GET /api/hackathons/admin/pending-approvals
|
*/

router.get(
  "/admin/pending-approvals",
  requireAuth,
  requireRole("ADMIN", "SUB_ADMIN"),
  getPendingHackathonApprovals
);

/*
|--------------------------------------------------------------------------
| CREATE HACKATHON
|--------------------------------------------------------------------------
|
| POST /api/hackathons
|
*/

router.post(
  "/",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  createHackathon
);

/*
|--------------------------------------------------------------------------
| SUBMIT FOR APPROVAL
|--------------------------------------------------------------------------
|
| POST /api/hackathons/:id/submit-approval
|
*/

router.post(
  "/:id/submit-approval",
  requireAuth,
  requireRole("ORGANIZER"),
  submitHackathonForApproval
);

/*
|--------------------------------------------------------------------------
| ADMIN APPROVAL / REJECTION
|--------------------------------------------------------------------------
|
| PATCH /api/hackathons/:id/approval
|
| Body:
|
| {
|   "decision": "APPROVE",
|   "feedback": "Approved"
| }
|
*/

router.patch(
  "/:id/approval",
  requireAuth,
  requireRole("ADMIN"),
  reviewHackathonApproval
);

/*
|--------------------------------------------------------------------------
| PUBLISH HACKATHON
|--------------------------------------------------------------------------
|
| POST /api/hackathons/:id/publish
|
*/

router.post(
  "/:id/publish",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  publishHackathon
);

/*
|--------------------------------------------------------------------------
| ROUND CONFIGURATION
|--------------------------------------------------------------------------
|
| Expected dates are informational.
|
| PUT /api/hackathons/:id/rounds/schedule
|
*/

router.put(
  "/:id/rounds/schedule",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  scheduleHackathonRounds
);

/*
|--------------------------------------------------------------------------
| GET ROUND SCHEDULE
|--------------------------------------------------------------------------
|
| GET /api/hackathons/:id/rounds
|
*/

router.get(
  "/:id/rounds",
  requireAuth,
  getHackathonRounds
);

/*
|--------------------------------------------------------------------------
| INVITE CODES + EVENT SETTINGS (v6.38)
|--------------------------------------------------------------------------
| POST   /api/hackathons/:id/invite-codes  (generate, organizer/admin)
| GET    /api/hackathons/:id/invite-codes  (list, organizer/admin)
| DELETE /api/hackathons/:id/invite-codes/:codeId (revoke unused)
| PUT    /api/hackathons/:id/settings      (show_timer, invite_only)
*/

router.post(
  "/:id/invite-codes",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  generateInviteCodes
);

router.get(
  "/:id/invite-codes",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  listInviteCodes
);

router.delete(
  "/:id/invite-codes/:codeId",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  revokeInviteCode
);

router.put(
  "/:id/settings",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  updateHackathonSettings
);

/*
|--------------------------------------------------------------------------
| NEW ROUND LIFECYCLE STATUS
|--------------------------------------------------------------------------
|
| GET /api/hackathons/:hackathonId/round-lifecycle
|
*/

router.get(
  "/:hackathonId/round-lifecycle",
  requireAuth,
  getRoundLifecycle
);

/*
|--------------------------------------------------------------------------
| NEW ROUND LIFECYCLE - ACTIVATE
|--------------------------------------------------------------------------
|
| POST
| /api/hackathons/:hackathonId/rounds/:roundNumber/lifecycle/activate
|
| Example:
|
| POST /api/hackathons/UUID/rounds/1/lifecycle/activate
|
*/

router.post(
  "/:hackathonId/rounds/:roundNumber/lifecycle/activate",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  activateLifecycleRound
);

/*
|--------------------------------------------------------------------------
| NEW ROUND LIFECYCLE - COMPLETE
|--------------------------------------------------------------------------
|
| POST
| /api/hackathons/:hackathonId/rounds/:roundNumber/lifecycle/complete
|
*/

router.post(
  "/:hackathonId/rounds/:roundNumber/lifecycle/complete",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  completeLifecycleRound
);

/*
|--------------------------------------------------------------------------
| NEW ROUND LIFECYCLE - REOPEN
|--------------------------------------------------------------------------
|
| Development/testing utility.
|
*/

router.post(
  "/:hackathonId/rounds/:roundNumber/lifecycle/reopen",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  reopenLifecycleRound
);

/*
|--------------------------------------------------------------------------
| EXISTING / COMPATIBILITY ROUND ACTIVATE
|--------------------------------------------------------------------------
|
| POST /api/hackathons/:id/rounds/:roundNumber/activate
|
| IMPORTANT:
| This uses the existing hackathon.controller function.
|
*/

router.post(
  "/:id/rounds/:roundNumber/activate",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  activateHackathonRound
);

/*
|--------------------------------------------------------------------------
| EXISTING / COMPATIBILITY ROUND COMPLETE
|--------------------------------------------------------------------------
|
| POST /api/hackathons/:id/rounds/:roundNumber/complete
|
*/

router.post(
  "/:id/rounds/:roundNumber/complete",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  completeHackathonRound
);

/*
|--------------------------------------------------------------------------
| HACKATHON STATUS
|--------------------------------------------------------------------------
|
| PATCH /api/hackathons/:id/status
|
*/

router.patch(
  "/:id/status",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  updateHackathonStatus
);

/*
|--------------------------------------------------------------------------
| UPDATE EVENT DATES (v6.21 — organizer date editor)
|
| PATCH /api/hackathons/:id/dates
| Body: { start_date, end_date } — ISO strings; "" clears a date.
| Organizer of the event, or ADMIN. Blocked while LIVE.
*/

router.patch(
  "/:id/dates",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  updateHackathonDates
);

/*
|--------------------------------------------------------------------------
| UPDATE EVENT BANNERS (v6.18 — banner system)
|
| PATCH /api/hackathons/:id/banner
| Body: { banner_web_url, banner_mobile_url }
| Organizer of the event, or ADMIN. Either URL may be "" to clear.
*/

router.patch(
  "/:id/banner",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  updateHackathonBanner
);

/*
|--------------------------------------------------------------------------
| UPDATE EVENT PRIZES
|
| PATCH /api/hackathons/:id/prizes
| Body: { prize_pool, prize_details } — free text, "" clears.
| Organizer of the event, or ADMIN. Editable in any state.
*/

router.patch(
  "/:id/prizes",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  updateHackathonPrizes
);

/*
|--------------------------------------------------------------------------
| STUDENT REGISTRATION
|--------------------------------------------------------------------------
|
| POST /api/hackathons/:id/join
|
*/

router.post(
  "/:id/join",
  requireAuth,
  joinHackathon
);

/*
|--------------------------------------------------------------------------
| STUDENT LEAVE
|--------------------------------------------------------------------------
|
| DELETE /api/hackathons/:id/leave
|
*/

router.delete(
  "/:id/leave",
  requireAuth,
  leaveHackathon
);

/*
|--------------------------------------------------------------------------
| CREATE TEAM
|--------------------------------------------------------------------------
|
| POST /api/hackathons/:id/teams
|
*/

router.post(
  "/:id/teams",
  requireAuth,
  createTeam
);

/*
|--------------------------------------------------------------------------
| GET TEAMS
|--------------------------------------------------------------------------
|
| GET /api/hackathons/:id/teams
|
*/

router.get(
  "/:id/teams",
  requireAuth,
  getHackathonTeams
);

/*
|--------------------------------------------------------------------------
| ORGANIZER DELETE TEAM
|
| DELETE /api/hackathons/:id/teams/:teamId
| Removes a cancelled/split shell team; ownership + no-work
| guard checked in controller. Students stay registered.
*/

router.delete(
  "/:id/teams/:teamId",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  organizerDeleteTeam
);

/* Adaption Labs per-student registration (OpenVerse) */
router.get("/:id/adaption/me", requireAuth, getMyAdaption);
router.post("/:id/adaption/me", requireAuth, saveMyAdaption);
router.get(
  "/:id/adaption/organizer",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  getOrganizerAdaption
);

/*
|--------------------------------------------------------------------------
| GET PARTICIPANTS
|--------------------------------------------------------------------------
|
| GET /api/hackathons/:id/participants
|
*/

router.get(
  "/:id/participants",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  getHackathonParticipants
);

/*
|--------------------------------------------------------------------------
| SPONSORS (backlink cards)
|
| GET    /api/hackathons/:id/sponsors            (any signed-in user)
| POST   /api/hackathons/:id/sponsors            (organizer/admin)
| PUT    /api/hackathons/:id/sponsors/:sponsorId (organizer/admin)
| DELETE /api/hackathons/:id/sponsors/:sponsorId (organizer/admin)
|
| Ownership (this event's organizer, or ADMIN) is checked in the
| controller, same as the banner/dates endpoints.
*/

router.get(
  "/:id/sponsors",
  requireAuth,
  listHackathonSponsors
);

router.post(
  "/:id/sponsors",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  createHackathonSponsor
);

router.put(
  "/:id/sponsors/:sponsorId",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  updateHackathonSponsor
);

router.delete(
  "/:id/sponsors/:sponsorId",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  deleteHackathonSponsor
);

/*
|--------------------------------------------------------------------------
| PARTICIPANT IMPORT (Unstop CSV migration)
|
| POST /api/hackathons/:id/import-participants (organizer/admin)
| Idempotent bulk import of users + teams + registrations.
| Ownership checked in controller. dryRun:true = validate only.
*/

router.post(
  "/:id/import-participants",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  importHackathonParticipants
);

/* CSV upload variant (organizer UI): raw Unstop CSV parsed
   server-side, counts-only response, no passwords. */
router.post(
  "/:id/import-participants/csv",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  importHackathonParticipantsCsv
);

/* Temp passwords: password = student's email, forced change
   on first login. New import-batch accounts only. */
router.post(
  "/:id/import-participants/set-temp-passwords",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  setImportTempPasswords
);

/* Repair duplicate-name teams merged by chunked import. */
router.post(
  "/:id/import-participants/repair-teams",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  repairMergedTeams
);

/* Cleanup duplicate leader teams (rename shells). Dry-run by
   default; real run needs dryRun:false in the body. */
router.post(
  "/:id/import-participants/cleanup-duplicate-teams",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  cleanupDuplicateLeaderTeams
);

/* ZeptoMail bulk mail: test, participant announcement,
   credential mails from uploaded sheet rows. */
router.get(
  "/:id/mail-dashboard",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  mailDashboard
);
router.post(
  "/:id/mail-test",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  mailTest
);
router.post(
  "/:id/mail-participants",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  mailParticipants
);
router.post(
  "/:id/mail-credentials",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  mailCredentials
);

/*
|--------------------------------------------------------------------------
| GET SINGLE HACKATHON
|--------------------------------------------------------------------------
|
| IMPORTANT:
| Keep this AFTER the specific routes above.
|
| GET /api/hackathons/:id
|
*/

router.get(
  "/:id",
  requireAuth,
  getHackathonById
);

/*
|--------------------------------------------------------------------------
| UPDATE HACKATHON
|--------------------------------------------------------------------------
|
| PUT /api/hackathons/:id
|
*/

router.put(
  "/:id",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  updateHackathon
);

/*
|--------------------------------------------------------------------------
| DELETE HACKATHON
|--------------------------------------------------------------------------
|
| DELETE /api/hackathons/:id
|
| Organizer:
|   Can delete own unpublished/non-live hackathon.
|
| Admin:
|   Can delete any hackathon.
|
*/

router.delete(
  "/:id",
  requireAuth,
  requireRole("ORGANIZER", "ADMIN"),
  deleteHackathon
);

/*
|--------------------------------------------------------------------------
| EXPORT
|--------------------------------------------------------------------------
*/

export default router;