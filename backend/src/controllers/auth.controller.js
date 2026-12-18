import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import pool from "../config/db.js";
import { hasVerified } from "../services/otp.service.js";
import { createCaptcha, verifyCaptcha } from "../services/captcha.service.js";
import { checkPasswordStrength } from "../utils/password.util.js";
import {
  checkLockout, lockoutMessage, recordFailedAttempt, resetAttempts,
} from "../services/authAttempt.service.js";
import {
  generateTfaKey, verifyTfaKey, setStaffTfaKey, clearStaffTfaKey,
} from "../services/staffTfa.service.js";
import { createOtp, getLiveOtp, discardLiveOtp } from "../services/otp.service.js";
import { sendMail, otpEmailTemplate, isMailConfigured } from "../services/mail.service.js";

/* =========================================================
   CREATE JWT
========================================================= */

const createToken = (user, tv) => {
  return jwt.sign(
    {
      id: user.id,
      role: user.role,
      email: user.email,
      ...(tv !== undefined && tv !== null ? { tv } : {}),
    },
    process.env.JWT_SECRET,
    {
      // Configurable lifetime; defaults to 1 day.
      // Set JWT_EXPIRES_IN=7d in .env if longer sessions are needed.
      expiresIn: process.env.JWT_EXPIRES_IN || "1d",
    }
  );
};

/* v6.30 — single active session for ADMIN: every successful admin
   login bumps users.token_version and the new JWT carries tv. Any
   older admin token then fails the middleware check, so the new
   login kicks the old device out. Returns the new version, or null
   if the column does not exist yet (migration pending) — in that
   case the token carries no tv and enforcement starts once the
   column lands. Failed logins never reach this code, so a wrong
   password or 2FA key can never kill the active session. */
const bumpAdminTokenVersion = async (userId) => {
  try {
    const result = await pool.query(
      `UPDATE users SET token_version = token_version + 1 WHERE id = $1 AND role = 'ADMIN' RETURNING token_version`,
      [userId]
    );
    return result.rows[0]?.token_version ?? null;
  } catch (error) {
    if (error.code === "42703") return null; // column not there yet
    throw error;
  }
};


/* =========================================================
   CAMPUSCODE ID
   Every user gets a unique public ID (e.g. CC-8K2N4P)
   used for the Digital ID card QR code.
========================================================= */

const generateCampusCodeId = () => {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  for (let i = 0; i < 6; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `CC-${suffix}`;
};


/* =========================================================
   REGISTER
========================================================= */

export const register = async (req, res) => {
  try {
    const {
      name,
      email,
      password,
      role = "STUDENT",
      age_confirmed,
      college_name,
    } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "Name, email and password are required",
      });
    }

    const pwCheck = checkPasswordStrength(password);
    if (!pwCheck.ok) {
      return res.status(400).json({
        success: false,
        message: pwCheck.message,
      });
    }

    const normalizedEmail =
      email.trim().toLowerCase();

    /*
      v6.6 — STUDENT-ONLY public registration.
      Organizer accounts are created by admins; anyone asking
      for ORGANIZER here is pointed to campuscode@gmail.com.
      SUB_ADMIN is intentionally NOT allowed either.
    */

    if (role === "ORGANIZER") {
      return res.status(403).json({
        success: false,
        message:
          "Organizer accounts are created by our team. Please contact campuscode@gmail.com",
      });
    }

    const allowedRoles = ["STUDENT"];

    if (!allowedRoles.includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Invalid registration role",
      });
    }

    /*
      18+ age declaration (DPDP compliance) — public registration
      requires the student to confirm they are 18 or older. The
      frontend checkbox gates the OTP step; this guard stops anyone
      skipping the UI and posting here directly.
    */
    if (role === "STUDENT" && age_confirmed !== true) {
      return res.status(400).json({
        success: false,
        message:
          "Please confirm that you are 18 years of age or older to create an account.",
      });
    }

    const existingUser = await pool.query(
      "SELECT id FROM users WHERE email = $1",
      [normalizedEmail]
    );

    if (existingUser.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists",
      });
    }

    /*
      v6.10 — email must be verified before the account is created.
      The frontend sends a 6-digit OTP and calls /auth/verify-otp first;
      this guard stops anyone skipping the UI and posting here directly.
      Verification always goes through the email_otps table.
    */
    const verified = await hasVerified(normalizedEmail, "register", 30);
    if (!verified) {
      return res.status(403).json({
        success: false,
        message:
          "Please verify your email with the OTP code before creating your account.",
      });
    }

    const passwordHash =
      await bcrypt.hash(password, 12);

    // College name (optional, shown on the profile). Same 200-char
    // limit as the profile endpoint.
    const cleanCollege =
      typeof college_name === "string" ? college_name.trim().slice(0, 200) : null;

    const result = await pool.query(
      `
      INSERT INTO users
      (name, email, password_hash, role, campus_code_id, age_confirmed, age_confirmed_at, college_name)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING
        id,
        name,
        email,
        role,
        campus_code_id,
        college_name,
        is_active,
        created_at
      `,
      [
        name.trim(),
        normalizedEmail,
        passwordHash,
        role,
        generateCampusCodeId(),
        true,
        new Date(),
        cleanCollege,
      ]
    );

    const user = result.rows[0];

    const token = createToken(user);

    return res.status(201).json({
      success: true,
      message: "Account created successfully",
      token,
      user,
    });

  } catch (error) {

    console.error(
      "Registration error:",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "Unable to create account",
    });
  }
};


/* =========================================================
   GET CURRENT USER
========================================================= */

export async function getMe(req, res) {
  try {

    return res.status(200).json({
      success: true,
      user: req.user,
    });

  } catch (error) {

    console.error(
      "GET ME ERROR:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Unable to fetch user",
    });
  }
}


/* =========================================================
   LOGIN
========================================================= */

export const login = async (req, res) => {

  try {

    const {
      email,
      password,
    } = req.body;

    if (!email || !password) {

      return res.status(400).json({
        success: false,
        message:
          "Email and password are required",
      });
    }

    const normalizedEmail =
      email.trim().toLowerCase();

    const result = await pool.query(
      `
      SELECT
        id,
        name,
        email,
        password_hash,
        role,
        is_active,
        tfa_key_hash
      FROM users
      WHERE email = $1
      `,
      [normalizedEmail]
    );

    if (result.rows.length === 0) {

      return res.status(401).json({
        success: false,
        message:
          "Invalid email or password",
      });
    }

    const user = result.rows[0];

    if (!user.is_active) {

      return res.status(403).json({
        success: false,
        message:
          "Your account has been blocked",
      });
    }

    // v6.13 — brute-force lockout (checked here too in case of direct API calls)
    const lock = await checkLockout(normalizedEmail);
    if (lock.locked) {
      return res.status(429).json({
        success: false,
        message: lockoutMessage(lock.retryAfterSec),
      });
    }

    const passwordMatches =
      await bcrypt.compare(
        password,
        user.password_hash
      );

    if (!passwordMatches) {

      // v6.13 — count failures here as well (direct-API brute force)
      const nowLocked = await recordFailedAttempt(normalizedEmail);
      if (nowLocked) {
        const l2 = await checkLockout(normalizedEmail);
        return res.status(429).json({
          success: false,
          message: lockoutMessage(l2.retryAfterSec || 900),
        });
      }
      return res.status(401).json({
        success: false,
        message:
          "Invalid email or password",
      });
    }

    /*
      SUB_ADMIN is a valid authenticated role.

      Sub-admin accounts are created by an ADMIN
      and cannot be created through public registration.
    */

    const validRoles = [
      "STUDENT",
      "ORGANIZER",
      "ADMIN",
      "SUB_ADMIN",
    ];

    if (!validRoles.includes(user.role)) {

      return res.status(403).json({
        success: false,
        message:
          "Your account has an invalid role",
      });
    }

    /*
      Login OTP removed — students log in with password + captcha only.
      The old hasVerified("login") guard is gone, so a fresh
      registration no longer blocks the first login behind the
      5-minute OTP window.
    */

    /*
      v6.20 — CAPTCHA verified here (single-use) for ALL roles, so a
      direct POST /login cannot bypass the bot guard that pre-login
      enforces. Checked after the password, so a wrong password does
      not consume the captcha.
      v6.31 — skipped on the 2FA resubmit (request carries tfaKey):
      the user only reaches the 2FA card after a captcha + password
      check already passed, so a second captcha is redundant. The
      step is still protected by the password + 8-digit 2FA key +
      the 5-fail lockout (a wrong key counts as a failed attempt).
    */
    const isTfaResubmit = String(req.body?.tfaKey || "").trim().length > 0;
    if (!isTfaResubmit) {
      const captchaOk = await verifyCaptcha(req.body?.captchaId, req.body?.captchaText);
      if (!captchaOk) {
        return res.status(400).json({
          success: false,
          message: "Captcha did not match. Try again.",
          captchaFailed: true,
        });
      }
    }

    /*
      v6.13 — staff 2FA: 8-digit key set by admin. Verified here so a
      stolen password alone is useless. Wrong keys also feed the
      brute-force lockout via recordFailedAttempt below.
      v6.20 — a missing key is NOT a failed attempt: password + captcha
      already passed, so the frontend shows the 2FA card and resubmits
      with the key. Only a wrong key counts toward the lockout.
    */
    if (user.role !== "STUDENT" && user.tfa_key_hash) {
      const tfaKey = String(req.body?.tfaKey || "").trim();
      if (!tfaKey) {
        return res.status(401).json({
          success: false,
          message: "Two-factor authentication required.",
          requiresTfa: true,
        });
      }
      if (!verifyTfaKey(tfaKey, user.tfa_key_hash)) {
        const nowLocked = await recordFailedAttempt(normalizedEmail);
        if (nowLocked) {
          const l2 = await checkLockout(normalizedEmail);
          return res.status(429).json({
            success: false,
            message: lockoutMessage(l2.retryAfterSec || 900),
          });
        }
        return res.status(401).json({
          success: false,
          message: "Incorrect 2FA key.",
        });
      }
    }

    // v6.13 — successful login clears the failure counter
    await resetAttempts(normalizedEmail);

    // Imported students start with email-as-temp-password and
    // must change it before using the dashboard. Column arrives
    // with migration 042; tolerate its absence pre-migration.
    let mustChangePassword = false;
    try {
      const flag = await pool.query(
        `SELECT must_change_password FROM users WHERE id = $1`,
        [user.id]
      );
      mustChangePassword = flag.rows[0]?.must_change_password === true;
    } catch (flagError) {
      if (flagError.code !== "42703") throw flagError;
    }

    // v6.30 — ADMIN single session: a new login invalidates every
    // older admin token (the old device gets a session-ended 401).
    // Students/organizers are unaffected. This runs only after
    // password + captcha + 2FA all passed.
    const tv = user.role === "ADMIN" ? await bumpAdminTokenVersion(user.id) : undefined;

    const token =
      createToken(user, tv);

    return res.json({
      success: true,
      message: "Login successful",
      token,

      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        is_active: user.is_active,
        must_change_password: mustChangePassword,
      },
    });

  } catch (error) {

    console.error(
      "LOGIN ERROR:",
      error.message
    );

    console.error(
      "Code:",
      error.code
    );

    console.error(
      "Detail:",
      error.detail
    );

    return res.status(500).json({
      success: false,
      message: "Unable to login",
    });
  }
};

/* =========================================================
   v6.10 — PRE-LOGIN credential check (no token issued).
   Used by the login OTP step: verifies email+password are
   correct BEFORE sending the OTP, so OTP emails can't be
   triggered for arbitrary addresses.
   ========================================================= */
export const preLogin = async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }
    // v6.13 — brute-force lockout
    const normalized = String(email).trim().toLowerCase();
    const lock = await checkLockout(normalized);
    if (lock.locked) {
      return res.status(429).json({ success: false, message: lockoutMessage(lock.retryAfterSec) });
    }
    // pre-login is rate-limited and needs the correct password anyway.
    const normalizedEmail = String(email).trim().toLowerCase();
    const result = await pool.query(
      `SELECT id, password_hash, is_active, role, tfa_key_hash FROM users WHERE email = $1`,
      [normalizedEmail]
    );
    if (result.rows.length === 0) {
      return res.status(401).json({ success: false, message: "Invalid email or password" });
    }
    const user = result.rows[0];
    if (!user.is_active) {
      return res.status(403).json({ success: false, message: "Your account has been blocked" });
    }
    const ok = await bcrypt.compare(String(password), user.password_hash);
    if (!ok) {
      // v6.13 — count the failure; lock the account at the threshold
      const nowLocked = await recordFailedAttempt(normalized);
      if (nowLocked) {
        const l2 = await checkLockout(normalized);
        return res.status(429).json({ success: false, message: lockoutMessage(l2.retryAfterSec || 900) });
      }
      return res.status(401).json({ success: false, message: "Invalid email or password" });
    }
    /*
      CAPTCHA verified here (single-use) for ALL roles. Login OTP is
      removed, so students no longer get a captcha check at send-otp —
      without this, student login would have no bot guard at all.
    */
    const captchaOk = await verifyCaptcha(req.body?.captchaId, req.body?.captchaText);
    if (!captchaOk) {
      return res.status(400).json({
        success: false,
        message: "Captcha did not match. Try again.",
        captchaFailed: true,
      });
    }
    // Login OTP removed — nobody needs an email OTP to log in.
    // Staff with a 2FA key still go through the 2FA step.
    const requiresOtp = false;
    const requiresTfa = Boolean(user.tfa_key_hash);
    return res.status(200).json({ success: true, message: "Credentials valid.", requiresOtp, requiresTfa, role: user.role });
  } catch (err) {
    console.error("[auth] pre-login error:", err.message);
    return res.status(500).json({ success: false, message: "Unable to verify credentials." });
  }
};
/* =========================================================
   v6.11 — CAPTCHA + forgot/reset password (all free).
   ========================================================= */

/* GET /api/auth/captcha → { captchaId, svg } */
export const getCaptcha = async (req, res) => {
  try {
    const c = await createCaptcha();
    return res.status(200).json({ success: true, ...c });
  } catch (err) {
    console.error("[auth] captcha error:", err.message);
    return res.status(500).json({ success: false, message: "Could not load captcha." });
  }
};

/* POST /api/auth/forgot-password { email } → sends reset OTP */
export const forgotPassword = async (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, message: "Enter a valid email address." });
    }
    // v6.11 — captcha blocks bots from spamming reset emails
    const captchaOk = await verifyCaptcha(req.body?.captchaId, req.body?.captchaText);
    if (!captchaOk) {
      return res.status(400).json({
        success: false,
        message: "Captcha did not match. Try again.",
        captchaFailed: true,
      });
    }
    // Don't reveal whether the email exists
    const { rows } = await pool.query(`SELECT id FROM users WHERE email = $1`, [email]);
    if (rows.length === 0) {
      return res.status(200).json({
        success: true,
        message: "If this email is registered, a reset code was sent.",
        delivered: false,
      });
    }
    // v6.71 — send-rate limit, counted only on successful sends (same
    // rule as registration, but a separate slot per purpose: a "register"
    // OTP never blocks a "reset" one). A failed captcha above never
    // reaches here, so it never consumes the slot.
    const live = await getLiveOtp(email, "reset");
    if (live) {
      const retryAfter = Math.max(
        1,
        Math.ceil((new Date(live.expires_at).getTime() - Date.now()) / 1000)
      );
      return res.status(429).json({
        success: false,
        alreadySent: true,
        retryAfter,
        message:
          "A reset code was already sent to this email. Enter it below, or request a new one when the timer ends.",
      });
    }
    const { otp } = await createOtp(email, "reset");
    const result = await sendMail({
      to: email,
      subject: `Your CampusCode password reset code is ${otp}`,
      html: otpEmailTemplate(otp, "reset"),
    });
    const devMode = !isMailConfigured() && process.env.NODE_ENV !== "production";
    // The email did not go out, so this attempt is not a send: discard
    // the OTP so an immediate retry is not blocked by the live-OTP check
    // above. (In dev mode the code IS delivered in the response, so the
    // OTP stays live.)
    if (!result.sent && !devMode) await discardLiveOtp(email, "reset");
    return res.status(200).json({
      success: true,
      message: result.sent
        ? "Reset code sent to your email. It expires in 5 minutes."
        : "Could not send email right now. Try again later.",
      delivered: result.sent,
      ...(devMode ? { dev_otp: otp } : {}),
    });
  } catch (err) {
    console.error("[auth] forgot-password error:", err.message);
    return res.status(500).json({ success: false, message: "Try again later." });
  }
};

/* POST /api/auth/reset-password { email, otp, newPassword } */
export const resetPassword = async (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const otp = String(req.body?.otp || "").trim();
    const newPassword = String(req.body?.newPassword || "");
    if (!email || !otp || !newPassword) {
      return res.status(400).json({ success: false, message: "Email, code and new password are required." });
    }
    const pwCheck = checkPasswordStrength(newPassword);
    if (!pwCheck.ok) {
      return res.status(400).json({ success: false, message: pwCheck.message });
    }
    const { verifyOtp } = await import("../services/otp.service.js");
    const v = await verifyOtp(email, otp, "reset");
    if (!v.ok) {
      return res.status(400).json({ success: false, message: v.reason });
    }
    const hash = await bcrypt.hash(newPassword, 12);
    const { rowCount } = await pool.query(
      `UPDATE users SET password_hash = $1 WHERE email = $2`,
      [hash, email]
    );
    if (!rowCount) {
      return res.status(404).json({ success: false, message: "Account not found." });
    }
    return res.status(200).json({ success: true, message: "Password reset. You can log in now." });
  } catch (err) {
    console.error("[auth] reset-password error:", err.message);
    return res.status(500).json({ success: false, message: "Try again later." });
  }
};
