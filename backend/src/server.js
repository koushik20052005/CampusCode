import * as Sentry from "@sentry/node";
import { nodeProfilingIntegration } from "@sentry/profiling-node";

Sentry.init({
  dsn: "https://3672f9472a5bd6732f5c4c0b8fb65866@o4512541544087552.ingest.us.sentry.io/4512541572792320",
  integrations: [nodeProfilingIntegration()],
  tracesSampleRate: 1.0,
  profileSessionSampleRate: 1.0,
  profileLifecycle: "trace",
});

import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import helmet from "helmet";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";

import pool from "./config/db.js";

/* =========================================================
   MONITORING MIDDLEWARE
========================================================= */

import {
  monitoringMiddleware,
  startMonitoringRetention,
} from "./middleware/monitoring.middleware.js";
import { startAiAnalysisWorker } from "./services/aiAnalysis.worker.js";
import { startAlertMonitor } from "./services/alert.service.js";

/* =========================================================
   GENERAL ROUTES
========================================================= */

import authRoutes from "./routes/auth.routes.js";
import userRoutes from "./routes/user.routes.js";
import adminUserRoutes from "./routes/adminUser.routes.js";

import hackathonRoutes from "./routes/hackathon.routes.js";
import teamRoutes from "./routes/team.routes.js";
import projectRoutes from "./routes/project.routes.js";

import submissionRoutes from "./routes/submission.routes.js";
import evaluationRoutes from "./routes/evaluation.routes.js";

import notificationRoutes from "./routes/notification.routes.js";

/* =========================================================
   RESULT ROUTES
========================================================= */

import resultsRoutes from "./routes/results.routes.js";
import prizesRoutes from "./routes/prizes.routes.js";
import feedbackRoutes from "./routes/feedback.routes.js";
import leaderboardRoutes from "./routes/leaderboard.routes.js";
import resultRequestRoutes from "./routes/resultRequest.routes.js";
import adminResultRequestRoutes from "./routes/adminResultRequest.routes.js";

/* =========================================================
   ROUND ROUTES
========================================================= */

import round2Routes from "./routes/round2.routes.js";
import round2AIRoutes from "./routes/round2AI.routes.js";
import round2DecisionRoutes from "./routes/round2Decision.routes.js";
import round3Routes from "./routes/round3.routes.js";
import ideaCheckRoutes from "./routes/ideacheck.routes.js";

/* =========================================================
   ORGANIZER ROUTES
========================================================= */

import organizerRound1Routes from "./routes/organizerRound1.routes.js";
import organizerRound2Routes from "./routes/organizerRound2.routes.js";
import organizerRound3Routes from "./routes/organizerRound3.routes.js";
import finalRoutes from "./routes/final.routes.js";
import certificatesRoutes from "./routes/certificates.routes.js";
import quizRoutes from "./routes/quiz.routes.js";

/* v6.1 — automatic DB migrations on boot */
import { runMigrations } from "./config/migrate.js";

/* =========================================================
   STUDENT ROUTES
========================================================= */

import studentResultRoutes from "./routes/studentResult.routes.js";
import studentHackathonRoutes from "./routes/studentHackathon.routes.js";
import studentTeamRoutes from "./routes/studentTeam.routes.js";
import studentProjectRoutes from "./routes/studentProject.routes.js";
import studentWorkspaceRoutes from "./routes/studentWorkspace.routes.js";

import studentRound1Routes from "./routes/studentRound1.routes.js";
import studentRound2Routes from "./routes/studentRound2.routes.js";
import studentRound3Routes from "./routes/studentRound3.routes.js";

import studentNotificationRoutes from "./routes/studentNotification.routes.js";
import studentDigitalIdRoutes from "./routes/studentDigitalId.routes.js";
import studentProfileRoutes from "./routes/studentProfile.routes.js";
import studentHackMateRoutes from "./routes/studentHackMate.routes.js";

/* =========================================================
   DASHBOARD ROUTES
========================================================= */

import studentDashboardRoutes from "./routes/studentDashboard.routes.js";
import organizerDashboardRoutes from "./routes/organizer-dashboard.routes.js";
import adminDashboardRoutes from "./routes/admin-dashboard.routes.js";

/* =========================================================
   AI / RULEBOT
========================================================= */

import aiRoutes from "./routes/ai.routes.js";
import rulebotRoutes from "./routes/rulebot.routes.js";
import aiAnalysisRoutes from "./routes/aiAnalysis.routes.js";

/* =========================================================
   MONITORING ROUTES
========================================================= */

import monitoringRoutes from "./routes/monitoring.routes.js";
import partnerRoutes from "./routes/partner.routes.js";

/* =========================================================
   ENVIRONMENT
========================================================= */

dotenv.config();

/* =========================================================
   STARTUP SECURITY CHECKS — fail fast, never boot insecure
========================================================= */

const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET || JWT_SECRET.length < 32) {
  console.error(
    "❌ FATAL: JWT_SECRET must be set and at least 32 characters long. Refusing to start."
  );
  process.exit(1);
}

const app = express();

// Render (and most hosts) run behind a reverse proxy.
// Trust the first proxy hop so express-rate-limit reads the
// real client IP from X-Forwarded-For instead of throwing
// ERR_ERL_UNEXPECTED_X_FORWARDED_FOR.
app.set("trust proxy", 2); // Cloudflare edge + Render load balancer

const PORT = process.env.PORT || 5000;

/* =========================================================
   SECURITY HEADERS
========================================================= */

app.use(helmet());

/* =========================================================
   RATE LIMITING
========================================================= */

// Strict limiter for auth endpoints (brute-force protection)
// v6.32: raised 20 -> 100 and GETs skipped. One login page visit used to
// cost 2-3 hits (captcha + /me + login) from a shared campus/hostel IP, so
// ~10 students on one Wi-Fi tripped the whole network. Reads are not login
// attempts; brute force runs on POSTs, which keep this limiter plus the
// per-account lockout (5 fails -> 15 min).
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // 100 attempts per IP per window
  standardHeaders: "draft-7",
  legacyHeaders: false,
  skip: (req) => req.method === "GET",
  // v6.32: with Cloudflare in front, req.ip alone is a shared edge IP, so
  // key by CF-Connecting-IP (set by Cloudflare, unspoofable through it).
  keyGenerator: (req) =>
    req.headers["cf-connecting-ip"] || ipKeyGenerator(req.ip),
  message: {
    success: false,
    message: "Too many attempts. Please try again in 15 minutes.",
  },
});

// General API limiter
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  // v6.32: same Cloudflare shared-IP problem as authLimiter — key by the
  // real client IP from CF-Connecting-IP, not the edge IP.
  keyGenerator: (req) =>
    req.headers["cf-connecting-ip"] || ipKeyGenerator(req.ip),
  message: {
    success: false,
    message: "Too many requests. Please slow down.",
  },
});

app.use("/api/", apiLimiter);

/* =========================================================
   CORS
========================================================= */

app.use(
  cors({
    origin: (origin, callback) => {
      const clientUrl =
        process.env.CLIENT_URL ||
        "http://localhost:5173";

      // Explicit allowlist only — no wildcard origins. Any
      // *.vercel.app preview is NOT allowed; production runs on
      // campuscode.co.in. Requests without an Origin header (curl,
      // Postman, server-to-server) are also allowed.
      const ALLOWED_ORIGINS = new Set(
        [
          clientUrl,
          "https://www.campuscode.co.in",
          "https://campuscode.co.in",
          "https://partner.campuscode.co.in",
          "https://campus-code-ten.vercel.app",
          "http://localhost:5173",
          "http://localhost:3000",
        ].filter(Boolean)
      );
      if (!origin || ALLOWED_ORIGINS.has(origin)) {
        return callback(null, true);
      }
      return callback(
        new Error(`CORS blocked for origin: ${origin}`)
      );
    },

    credentials: true,
  })
);

/* =========================================================
   BODY PARSER
========================================================= */

/* Participant CSV import carries the whole CSV as JSON text
   (~360kb for 1,000 rows) — scoped larger limit for that route. */
app.use(
  /^\/api\/hackathons\/[^/]+\/(import-participants\/(csv|repair-teams)|mail-credentials)$/,
  express.json({ limit: "8mb" })
);

app.use(express.json({ limit: "256kb" }));

/* =========================================================
   LIVE API MONITORING
   Must be before API routes
========================================================= */

app.use(monitoringMiddleware);

/* =========================================================
   ROOT ROUTE
========================================================= */

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "CampusCode API is running",
  });
});

/* =========================================================
   HEALTH CHECK
========================================================= */

app.get("/api/health", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT NOW() AS time"
    );

    res.json({
      success: true,
      service: "CampusCode Backend",
      status: "healthy",
      database: "connected",
      databaseTime: result.rows[0].time,
    });
  } catch (error) {
    console.error(
      "Database health check failed:",
      error.message
    );

    res.status(500).json({
      success: false,
      service: "CampusCode Backend",
      status: "unhealthy",
      database: "disconnected",
      error: {
        message:
          error?.message ||
          "Database connection failed",
        code:
          error?.code ||
          "NO_CODE",
      },
    });
  }
});

/* =========================================================
   AUTH
========================================================= */

app.use(
  "/api/auth",
  authLimiter,
  authRoutes
);

/* =========================================================
   USERS
========================================================= */

app.use(
  "/api/users",
  userRoutes
);

/* =========================================================
   ADMIN USERS
========================================================= */

app.use(
  "/api/users/admin",
  adminUserRoutes
);

/* =========================================================
   HACKATHONS
========================================================= */

app.use(
  "/api/hackathons",
  hackathonRoutes
);

/* =========================================================
   TEAMS
========================================================= */

app.use(
  "/api/teams",
  teamRoutes
);

/* =========================================================
   PROJECTS
========================================================= */

app.use(
  "/api/projects",
  projectRoutes
);

/* =========================================================
   SUBMISSIONS
========================================================= */

app.use(
  "/api/submissions",
  submissionRoutes
);

/* =========================================================
   EVALUATIONS
========================================================= */

app.use(
  "/api/evaluations",
  evaluationRoutes
);

/* =========================================================
   NOTIFICATIONS
========================================================= */

app.use(
  "/api/notifications",
  notificationRoutes
);

/* =========================================================
   RESULTS
========================================================= */

app.use(
  "/api/results",
  resultsRoutes
);

app.use(
  "/api/prizes",
  prizesRoutes
);

app.use(
  "/api/feedback",
  feedbackRoutes
);

/* =========================================================
   LEADERBOARD
========================================================= */

app.use(
  "/api/leaderboard",
  leaderboardRoutes
);

/* =========================================================
   RESULT REQUESTS
========================================================= */

app.use(
  "/api/result-requests",
  resultRequestRoutes
);

app.use(
  "/api/admin/result-requests",
  adminResultRequestRoutes
);

/* =========================================================
   ROUND 2
========================================================= */

app.use(
  "/api/round2",
  round2Routes
);

app.use(
  "/api/round2-ai",
  round2AIRoutes
);

app.use(
  "/api/round2-decision",
  round2DecisionRoutes
);

/* =========================================================
   ROUND 3
========================================================= */

app.use(
  "/api/round3",
  round3Routes
);

/* =========================================================
   STUDENT RESULTS
========================================================= */

app.use(
  "/api/student/results",
  studentResultRoutes
);

/* =========================================================
   STUDENT HACKATHONS
========================================================= */

app.use(
  "/api/student/hackathons",
  studentHackathonRoutes
);

/* =========================================================
   STUDENT TEAM
========================================================= */

app.use(
  "/api/student/team",
  studentTeamRoutes
);

/* =========================================================
   STUDENT PROJECT
========================================================= */

app.use(
  "/api/student/project",
  studentProjectRoutes
);

/* =========================================================
   STUDENT WORKSPACE
========================================================= */

app.use(
  "/api/student/workspace",
  studentWorkspaceRoutes
);

/* =========================================================
   STUDENT ROUND 1
========================================================= */

app.use(
  "/api/student/round1",
  studentRound1Routes
);

/* =========================================================
   STUDENT ROUND 2
========================================================= */

app.use(
  "/api/student/round2",
  studentRound2Routes
);

/* =========================================================
   STUDENT ROUND 3
========================================================= */

app.use(
  "/api/student/round3",
  studentRound3Routes
);

/* =========================================================
   STUDENT NOTIFICATIONS
========================================================= */

app.use(
  "/api/student/notifications",
  studentNotificationRoutes
);

/* =========================================================
   STUDENT DIGITAL ID
========================================================= */

app.use(
  "/api/student/digital-id",
  studentDigitalIdRoutes
);

/* =========================================================
   STUDENT PROFILE
========================================================= */

app.use(
  "/api/student/profile",
  studentProfileRoutes
);

/* =========================================================
   STUDENT HACKMATE
========================================================= */

app.use(
  "/api/student/hackmate",
  studentHackMateRoutes
);

/* =========================================================
   STUDENT DASHBOARD
========================================================= */

app.use(
  "/api/student/dashboard",
  studentDashboardRoutes
);

/* =========================================================
   ORGANIZER ROUND 1
========================================================= */

app.use(
  "/api/organizer/round1",
  organizerRound1Routes
);

/* =========================================================
   ORGANIZER ROUND 2
========================================================= */

app.use(
  "/api/organizer/round2",
  organizerRound2Routes
);

/* =========================================================
   ORGANIZER ROUND 3
========================================================= */

app.use(
  "/api/organizer/round3",
  organizerRound3Routes
);

/* =========================================================
   CERTIFICATES (Module 8)
========================================================= */

app.use(
  "/api/certificates",
  certificatesRoutes
);

/* =========================================================
   QUIZ (v1 — Nov 1 quiz)
========================================================= */

app.use(
  "/api/quizzes",
  quizRoutes
);

/* =========================================================
   ORGANIZER FINAL
========================================================= */

app.use(
  "/api/organizer/final",
  finalRoutes
);

/* =========================================================
   IDEA CHECK
========================================================= */

app.use(
  "/api/ideacheck",
  ideaCheckRoutes
);

/* =========================================================
   ORGANIZER DASHBOARD
========================================================= */

app.use(
  "/api/dashboard",
  organizerDashboardRoutes
);

/* =========================================================
   ADMIN DASHBOARD
========================================================= */

app.use(
  "/api/dashboard",
  adminDashboardRoutes
);

/* =========================================================
   GEMINI AI
========================================================= */

app.use(
  "/api/ai",
  aiRoutes
);

/* =========================================================
   RULEBOT
========================================================= */

app.use(
  "/api/rulebot",
  rulebotRoutes
);

/* =========================================================
   AI ANALYSIS JOBS (auto R1/R2 scoring status)
========================================================= */

app.use(
  "/api/analysis",
  aiAnalysisRoutes
);

/* =========================================================
   SYSTEM MONITORING
========================================================= */

app.use(
  "/api/monitoring",
  monitoringRoutes
);

app.use("/api/partners", partnerRoutes);

/* =========================================================
   404 HANDLER
========================================================= */

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "API route not found",
    path: req.originalUrl,
  });
});

/* =========================================================
   SENTRY ERROR HANDLER
   Must be after all routes, before the custom error handler.
   Captures unhandled errors and sends them to Sentry.
========================================================= */

Sentry.setupExpressErrorHandler(app);

/* =========================================================
   GLOBAL ERROR HANDLER
========================================================= */

app.use(
  (
    error,
    req,
    res,
    next
  ) => {
    req.monitoringError =
      error?.message ||
      "Unknown server error";

    console.error(
      "Server error:",
      {
        message:
          error?.message ||
          "Unknown server error",

        code:
          error?.code ||
          "NO_CODE",

        name:
          error?.name ||
          "UnknownError",

        stack:
          error?.stack ||
          null,
      }
    );

    res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
);

/* =========================================================
   START SERVER
========================================================= */

app.listen(
  PORT,
  () => {
    console.log(
      `CampusCode API running on port ${PORT}`
    );

    // v6.1 — apply pending DB migrations automatically.
    // Non-blocking: boot continues even if this fails;
    // check Render logs for [migrate] lines.
    runMigrations().catch((err) =>
      console.error(
        "[migrate] FAILED:",
        err.message
      )
    );

    console.log(
      "System Monitoring API: /api/monitoring"
    );

    console.log(
      "Live API Monitoring Middleware: ENABLED"
    );

    // Prune monitoring logs older than retention window (default 30 days)
    startMonitoringRetention();

    // Automatic R1/R2 AI analysis worker (persistent queue, no Redis)
    // Disabled with AI_WORKER_ENABLED=false (e.g. local dev without DB)
    if (process.env.AI_WORKER_ENABLED !== "false") {
      startAiAnalysisWorker();
    }

    // v6.15 — self-monitoring: email alerts on DB outage / error spikes
    // Set ALERT_EMAIL on Render to enable (your real email address)
    startAlertMonitor();
  }
);