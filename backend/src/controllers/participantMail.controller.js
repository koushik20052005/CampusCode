import pool from "../config/db.js";
import { isZeptoConfigured, sendZeptoMail } from "../services/zeptoMail.service.js";

/*
|--------------------------------------------------------------------------
| PARTICIPANT MAIL (ZeptoMail bulk transactional)
|--------------------------------------------------------------------------
|
| POST /api/hackathons/:id/mail-test        { to }
| POST /api/hackathons/:id/mail-participants
|   { subject, bodyTemplate, audience: all|leaders|members,
|     dryRun, maxCount, offset }
|   Placeholders: {{name}} {{team}} {{ccId}} {{event}}
| POST /api/hackathons/:id/mail-credentials
|   { rows: [{name,email,password,ccId,team,role,account}],
|     dryRun, maxCount, offset }
|   Existing accounts (account="Existing" or no password)
|   get the no-password variant. Passwords are never logged
|   or returned.
|
| Daily cap guard: maxCount defaults to 95 (Zoho review
| limit is 100/day). Raise it in the UI after review lifts.
| offset pages through the audience across days.
*/

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const DEFAULT_MAX = 95;
const HARD_MAX = 2000;

const clampMax = (v) => {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_MAX;
  return Math.min(n, HARD_MAX);
};
const clampOffset = (v) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const esc = (s) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const toHtml = (text) =>
  `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#1f2937;max-width:560px;margin:0 auto;padding:24px">${esc(
    text
  )
    .replace(/\n/g, "<br>")
    .replace(
      /(https?:\/\/[^\s<]+)/g,
      '<a href="$1" style="color:#4f46e5">$1</a>'
    )}<p style="color:#9ca3af;font-size:12px;margin-top:24px">CampusCode · Build. Compete. Ship.</p></div>`;

async function loadOwnedHackathon(req, res) {
  const { rows } = await pool.query(
    `SELECT id, title, organizer_id FROM hackathons WHERE id = $1`,
    [req.params.id]
  );
  const hackathon = rows[0];
  if (!hackathon) {
    res.status(404).json({ success: false, message: "Hackathon not found" });
    return null;
  }
  if (
    req.user.role !== "ADMIN" &&
    String(hackathon.organizer_id) !== String(req.user.id)
  ) {
    res.status(403).json({
      success: false,
      message: "Only this event's organizer can mail its participants.",
    });
    return null;
  }
  return hackathon;
}

async function sendBatch(items, maxCount, offset) {
  const slice = items.slice(offset, offset + maxCount);
  let sent = 0;
  const failures = [];
  for (const item of slice) {
    const result = await sendZeptoMail(item);
    if (result.sent) sent++;
    else failures.push({ email: item.to, reason: result.reason });
    // Gentle pacing for the provider.
    await new Promise((r) => setTimeout(r, 120));
  }
  return {
    total: items.length,
    attempted: slice.length,
    sent,
    failed: failures.length,
    failures: failures.slice(0, 50),
    nextOffset: offset + slice.length,
    remaining: Math.max(0, items.length - offset - slice.length),
  };
}

export async function mailTest(req, res) {
  try {
    const hackathon = await loadOwnedHackathon(req, res);
    if (!hackathon) return;
    const to = String(req.body?.to || "").trim().toLowerCase();
    if (!EMAIL_RE.test(to)) {
      return res.status(400).json({ success: false, message: "Enter a valid test email." });
    }
    if (!isZeptoConfigured()) {
      return res.status(400).json({
        success: false,
        message: "ZeptoMail env vars missing on Render (ZEPTO_SMTP_PASS / ZEPTO_FROM).",
      });
    }
    const text = `Hi,\n\nThis is a test mail from CampusCode for "${hackathon.title}" via ZeptoMail. If this landed in your Primary inbox, bulk participant mail is ready.\n\nTeam CampusCode\nhttps://www.campuscode.co.in`;
    const result = await sendZeptoMail({
      to,
      subject: `CampusCode test mail — ${hackathon.title}`,
      text,
      html: toHtml(text),
    });
    if (!result.sent) {
      return res.status(502).json({ success: false, message: `Test mail failed: ${result.reason}` });
    }
    return res.json({ success: true, message: `Test mail sent to ${to}. Check Primary/Promotions/Spam.` });
  } catch (error) {
    console.error("mailTest error:", error);
    return res.status(500).json({ success: false, message: "Test mail failed." });
  }
}

export async function mailParticipants(req, res) {
  try {
    const hackathon = await loadOwnedHackathon(req, res);
    if (!hackathon) return;
    const subject = String(req.body?.subject || "").trim().slice(0, 200);
    const bodyTemplate = String(req.body?.bodyTemplate || "").trim().slice(0, 8000);
    const audience = ["all", "leaders", "members"].includes(req.body?.audience)
      ? req.body.audience
      : "all";
    const dryRun = Boolean(req.body?.dryRun);
    const maxCount = clampMax(req.body?.maxCount);
    const offset = clampOffset(req.body?.offset);
    if (!subject || !bodyTemplate) {
      return res.status(400).json({ success: false, message: "Subject and body are required." });
    }

    const { rows } = await pool.query(
      `SELECT u.name, u.email, u.campus_code_id AS "ccId",
              t.name AS team,
              CASE WHEN tm.role = 'LEADER' OR t.leader_id = u.id
                   THEN 'LEADER' ELSE 'MEMBER' END AS role
         FROM hackathon_participants hp
         JOIN users u ON u.id = hp.user_id
         LEFT JOIN teams t ON t.hackathon_id = hp.hackathon_id
           AND EXISTS (SELECT 1 FROM team_members x
                        WHERE x.team_id = t.id AND x.user_id = u.id)
         LEFT JOIN team_members tm ON tm.team_id = t.id AND tm.user_id = u.id
        WHERE hp.hackathon_id = $1
        ORDER BY (CASE WHEN tm.role = 'LEADER' OR t.leader_id = u.id THEN 0 ELSE 1 END), u.name`,
      [hackathon.id]
    );
    const seen = new Set();
    const people = rows.filter((r) => {
      if (!r.email || seen.has(r.email)) return false;
      seen.add(r.email);
      if (audience === "leaders") return r.role === "LEADER";
      if (audience === "members") return r.role !== "LEADER";
      return true;
    });

    if (dryRun) {
      return res.json({
        success: true,
        summary: {
          dryRun: true,
          audience,
          total: people.length,
          leaders: people.filter((p) => p.role === "LEADER").length,
          willSend: Math.min(maxCount, Math.max(0, people.length - offset)),
          offset,
          configured: isZeptoConfigured(),
        },
      });
    }
    if (!isZeptoConfigured()) {
      return res.status(400).json({
        success: false,
        message: "ZeptoMail env vars missing on Render (ZEPTO_SMTP_PASS / ZEPTO_FROM).",
      });
    }

    const items = people.map((p) => {
      const fill = (s) =>
        s
          .replaceAll("{{name}}", p.name || "there")
          .replaceAll("{{team}}", p.team || "your team")
          .replaceAll("{{ccId}}", p.ccId || "")
          .replaceAll("{{event}}", hackathon.title);
      const text = fill(bodyTemplate);
      return { to: p.email, toName: p.name, subject: fill(subject), text, html: toHtml(text) };
    });
    const summary = await sendBatch(items, maxCount, offset);
    return res.json({
      success: true,
      summary: { dryRun: false, audience, ...summary },
      message: `Sent ${summary.sent}, failed ${summary.failed}, remaining ${summary.remaining}.`,
    });
  } catch (error) {
    console.error("mailParticipants error:", error);
    return res.status(500).json({ success: false, message: "Participant mail failed." });
  }
}

export async function mailCredentials(req, res) {
  try {
    const hackathon = await loadOwnedHackathon(req, res);
    if (!hackathon) return;
    const dryRun = Boolean(req.body?.dryRun);
    const maxCount = clampMax(req.body?.maxCount);
    const offset = clampOffset(req.body?.offset);
    const rawRows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (!rawRows.length || rawRows.length > 5000) {
      return res.status(400).json({
        success: false,
        message: "Upload the credentials sheet first (max 5000 rows).",
      });
    }
    const seen = new Set();
    const rows = [];
    for (const r of rawRows) {
      const email = String(r?.email || "").trim().toLowerCase();
      if (!EMAIL_RE.test(email) || seen.has(email)) continue;
      seen.add(email);
      const existing =
        /existing/i.test(String(r?.account || "")) || !String(r?.password || "").trim();
      rows.push({
        name: String(r?.name || "").trim().slice(0, 120) || "there",
        email,
        password: existing ? "" : String(r.password).slice(0, 100),
        ccId: String(r?.ccId || "").trim().slice(0, 30),
        team: String(r?.team || "").trim().slice(0, 150),
        existing,
      });
    }
    if (dryRun) {
      return res.json({
        success: true,
        summary: {
          dryRun: true,
          total: rows.length,
          newAccounts: rows.filter((r) => !r.existing).length,
          existingAccounts: rows.filter((r) => r.existing).length,
          willSend: Math.min(maxCount, Math.max(0, rows.length - offset)),
          offset,
          configured: isZeptoConfigured(),
        },
      });
    }
    if (!isZeptoConfigured()) {
      return res.status(400).json({
        success: false,
        message: "ZeptoMail env vars missing on Render (ZEPTO_SMTP_PASS / ZEPTO_FROM).",
      });
    }

    const items = rows.map((r) => {
      const loginLines = r.existing
        ? `You already have a CampusCode account — log in with this email and your existing password. Forgot it? Use "Forgot password" on the login page.`
        : `Login email: ${r.email}\nPassword: ${r.password}\nPlease change your password after first login (Account → Settings).`;
      const text = `Hi ${r.name},

You're registered for ${hackathon.title} on CampusCode — no need to register again.
${r.team ? `Team: ${r.team}\n` : ""}${r.ccId ? `CampusCode ID: ${r.ccId}\n` : ""}
Log in here: https://www.campuscode.co.in/login
${loginLines}

Rounds: Round 1 (Idea) 24–26 Dec · Round 2 (PPT/Prototype) 27–29 Dec · Round 3 (Demo) 30 Dec–1 Jan. Winners announced 2 Jan.
Join the official WhatsApp group for updates: https://chat.whatsapp.com/KEm7HeMna8W7JZTOBzHUPm

All the best,
Team CampusCode`;
      return {
        to: r.email,
        toName: r.name,
        subject: `${hackathon.title} — your CampusCode portal login`,
        text,
        html: toHtml(text),
      };
    });
    const summary = await sendBatch(items, maxCount, offset);
    return res.json({
      success: true,
      summary: { dryRun: false, ...summary },
      message: `Credential mails sent ${summary.sent}, failed ${summary.failed}, remaining ${summary.remaining}. Next offset: ${summary.nextOffset}.`,
    });
  } catch (error) {
    console.error("mailCredentials error:", error);
    return res.status(500).json({ success: false, message: "Credential mail failed." });
  }
}
