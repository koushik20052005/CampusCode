import express from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { requireAuth } from "../middleware/auth.middleware.js";

import {
  register,
  login,
  getMe,
  preLogin,
  getCaptcha,
  forgotPassword,
  resetPassword,
} from "../controllers/auth.controller.js";
import {
  sendOtp,
  verifyOtpHandler,
} from "../controllers/authOtp.controller.js";

// v6.20 (replaced v6.71): OTP resend — one live code per email+purpose.
// The old otpSendLimiter (express-rate-limit, 1 send / 5 min, running
// BEFORE the controller) counted every attempt — including failed
// captchas — so a user could be told "OTP already sent" when no OTP
// had ever been sent, and the form left them stranded with no resend.
// The limit now lives in the controllers as a check against the
// email_otps table (getLiveOtp, otp.service.js): a new send is blocked
// with a truthful 429 only while an unexpired, unused OTP already
// exists for that email+purpose. Failed captchas / invalid emails
// never create a row, so they never consume the slot; registration
// ("register") and forgot-password ("reset") have separate slots.
const otpVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 12,
  // v6.32: keyed by email (not IP), so students sharing one Wi-Fi
  // network never block each other. Falls back to IP only when no
  // email is present in the body.
  keyGenerator: (req) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    return email || ipKeyGenerator(req.ip);
  },
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many attempts. Try again in 15 minutes." },
});

const router = express.Router();

router.post(
  "/register",
  register
);
router.get("/me", requireAuth, getMe);

router.post(
  "/login",
  login
);

router.post("/pre-login", otpVerifyLimiter, preLogin);
router.get("/captcha", getCaptcha);
router.post("/forgot-password", forgotPassword);
router.post("/reset-password", otpVerifyLimiter, resetPassword);
router.post("/send-otp", sendOtp);
router.post("/verify-otp", otpVerifyLimiter, verifyOtpHandler);

export default router;