import bcrypt from "bcryptjs";
import pool from "../config/db.js";
import { getHype, awardHype } from "../services/hype.service.js";
import { checkPasswordStrength } from "../utils/password.util.js";

/* =========================================================
   CHANGE MY PASSWORD
   Used by the forced first-login change for imported
   students (temp password = their email) and available to
   any signed-in user who knows their current password.
========================================================= */

export async function changeMyPassword(req, res) {
  try {
    const currentPassword = String(req.body?.currentPassword || "");
    const newPassword = String(req.body?.newPassword || "");
    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "Current and new password are required.",
      });
    }
    const result = await pool.query(
      `SELECT id, email, password_hash FROM users WHERE id = $1`,
      [req.user.id]
    );
    const user = result.rows[0];
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }
    const matches = await bcrypt.compare(currentPassword, user.password_hash);
    if (!matches) {
      return res.status(401).json({
        success: false,
        message: "Current password is incorrect.",
      });
    }
    if (newPassword.toLowerCase() === user.email.toLowerCase()) {
      return res.status(400).json({
        success: false,
        message: "New password cannot be your email address.",
      });
    }
    const strength = checkPasswordStrength(newPassword);
    if (!strength.ok) {
      return res.status(400).json({ success: false, message: strength.message });
    }
    const passwordHash = await bcrypt.hash(newPassword, 12);
    try {
      await pool.query(
        `UPDATE users SET password_hash = $1, must_change_password = FALSE
         WHERE id = $2`,
        [passwordHash, user.id]
      );
    } catch (updateError) {
      if (updateError.code !== "42703") throw updateError;
      await pool.query(
        `UPDATE users SET password_hash = $1 WHERE id = $2`,
        [passwordHash, user.id]
      );
    }
    return res.json({
      success: true,
      message: "Password updated. Welcome to CampusCode!",
    });
  } catch (error) {
    console.error("CHANGE PASSWORD ERROR:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to update password. Try again.",
    });
  }
}

/* =========================================================
   GET MY DIGITAL ID / PROFILE
========================================================= */

export async function getMyProfile(req, res) {
  try {
    const result = await pool.query(
      `SELECT
        id,
        campus_code_id,
        name,
        email,
        role,
        bio,
        skills,
        college_name,
        avatar_url,
        is_active,
        created_at
       FROM users
       WHERE id = $1`,
      [req.user.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    return res.json({
      success: true,
      profile: result.rows[0],
    });
  } catch (error) {
    console.error(
      "GET MY PROFILE ERROR:",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "Failed to fetch profile",
    });
  }
}

/* =========================================================
   GET PUBLIC PROFILE BY CAMPUS CODE
========================================================= */

export async function getPublicProfile(req, res) {
  try {
    const { campusCodeId } = req.params;

    if (!campusCodeId) {
      return res.status(400).json({
        success: false,
        message: "CampusCode ID is required",
      });
    }

    const result = await pool.query(
      `SELECT
        campus_code_id,
        name,
        email,
        role,
        bio,
        skills,
        avatar_url,
        is_active,
        created_at
       FROM users
       WHERE campus_code_id = $1`,
      [campusCodeId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "CampusCode ID not found",
      });
    }

    return res.json({
      success: true,
      profile: result.rows[0],
    });
  } catch (error) {
    console.error(
      "GET PUBLIC PROFILE ERROR:",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "Failed to fetch public profile",
    });
  }
}

/* =========================================================
   UPDATE MY PROFILE
========================================================= */

export async function updateMyProfile(req, res) {
  try {
    const {
      name,
      bio,
      skills,
      avatar_url,
      college_name,
    } = req.body;

    if (
      name === undefined &&
      bio === undefined &&
      skills === undefined &&
      avatar_url === undefined &&
      college_name === undefined
    ) {
      return res.status(400).json({
        success: false,
        message: "No profile fields provided",
      });
    }

    // College name: optional string, max 200 chars. Empty
    // string or null clears it (stored as empty string,
    // shown as "Not set" in the profile tab).
    if (college_name !== undefined && college_name !== null) {
      if (typeof college_name !== "string") {
        return res.status(400).json({
          success: false,
          message: "College name must be a string",
        });
      }

      if (college_name.trim().length > 200) {
        return res.status(400).json({
          success: false,
          message: "College name must be 200 characters or less",
        });
      }
    }

    const result = await pool.query(
      `UPDATE users
       SET
        name = COALESCE($1, name),
        bio = COALESCE($2, bio),
        skills = COALESCE($3, skills),
        avatar_url = COALESCE($4, avatar_url),
        college_name = COALESCE($5, college_name),
        updated_at = NOW()
       WHERE id = $6
       RETURNING
        id,
        campus_code_id,
        name,
        email,
        role,
        bio,
        skills,
        college_name,
        avatar_url,
        is_active,
        created_at,
        updated_at`,
      [
        name ?? null,
        bio ?? null,
        skills ?? null,
        avatar_url ?? null,
        college_name === undefined
          ? null
          : college_name === null
            ? ""
            : college_name.trim(),
        req.user.id,
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    return res.json({
      success: true,
      message: "Profile updated successfully",
      profile: result.rows[0],
    });
  } catch (error) {
    console.error(
      "UPDATE PROFILE ERROR:",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "Failed to update profile",
    });
  }
}

/* =========================================================
   ADMIN — GET ALL USERS
========================================================= */

export async function getAllUsers(req, res) {
  try {
    const result = await pool.query(
      `SELECT
        id,
        campus_code_id,
        name,
        email,
        role,
        bio,
        skills,
        avatar_url,
        is_active,
        created_at,
        updated_at
       FROM users
       ORDER BY created_at DESC`
    );

    return res.json({
      success: true,
      users: result.rows,
    });
  } catch (error) {
    console.error(
      "ADMIN GET USERS ERROR:",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "Failed to fetch users",
    });
  }
}
/* CC HYPE — my score + transactions */

export async function getMyHype(req, res) {
  try {
    const hype = await getHype(req.user.id);
    return res.json({ success: true, hype });
  } catch (e) {
    if (e.code === "42P01") {
      return res.json({ success: true, hype: { score: 0, level: "ROOKIE", next_level: "BUILDER", next_level_at: 50, transactions: [] } });
    }
    return res.status(500).json({ success: false, message: "Failed to load hype" });
  }
}

/* Organizer/admin manual award (quiz win, round selected,
   leaderboard places) — dedupeKey keeps it idempotent. */
export async function awardHypeManual(req, res) {
  try {
    const { userId, points, reason, eventId, dedupeKey } = req.body || {};
    if (!userId || !Number.isFinite(Number(points)) || !reason) {
      return res.status(400).json({ success: false, message: "userId, points and reason are required" });
    }
    const awarded = await awardHype(userId, Number(points), String(reason).slice(0, 200), eventId || null, dedupeKey || null);
    return res.json({ success: true, awarded });
  } catch (e) {
    return res.status(500).json({ success: false, message: "Failed to award hype" });
  }
}
