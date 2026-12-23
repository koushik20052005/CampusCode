import pool from "../config/db.js";

/* =========================================================
   ADAPTION LABS — PER-STUDENT REGISTRATION (OpenVerse)
   Every student (leader + teammates) registers individually.
   Student:  GET/POST /api/hackathons/:id/adaption/me
   Organizer: GET     /api/hackathons/:id/adaption/organizer
========================================================= */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function upsertAdaptionRegistration(db, hackathonId, userId, email, projectUrl) {
  await db.query(
    `
    INSERT INTO adaption_registrations
      (hackathon_id, user_id, adaption_email, adaption_project_url, registered, updated_at)
    VALUES ($1, $2, $3, $4, TRUE, NOW())
    ON CONFLICT (hackathon_id, user_id)
    DO UPDATE SET adaption_email = EXCLUDED.adaption_email,
                  adaption_project_url = COALESCE(EXCLUDED.adaption_project_url, adaption_registrations.adaption_project_url),
                  registered = TRUE,
                  updated_at = NOW()
    `,
    [hackathonId, userId, String(email).trim().toLowerCase(), projectUrl || null]
  );
}

/* Team members (leader seat included via team_members) who have not
   saved an Adaption registration yet. Used to block R1 submit. */
export async function pendingAdaptionMembers(db, hackathonId, teamId) {
  const result = await db.query(
    `
    SELECT u.id, u.name, u.email, tm.role
    FROM team_members tm
    INNER JOIN users u ON u.id = tm.user_id
    LEFT JOIN adaption_registrations ar
      ON ar.hackathon_id = $1 AND ar.user_id = tm.user_id AND ar.registered = TRUE
    WHERE tm.team_id = $2 AND ar.id IS NULL
    ORDER BY tm.joined_at ASC
    `,
    [hackathonId, teamId]
  );
  return result.rows;
}

async function loadParticipantHackathon(hackathonId, userId) {
  const result = await pool.query(
    `
    SELECT h.id, h.title, h.organizer_id
    FROM hackathons h
    INNER JOIN hackathon_participants hp
      ON hp.hackathon_id = h.id AND hp.user_id = $2
    WHERE h.id = $1
    LIMIT 1
    `,
    [hackathonId, userId]
  );
  return result.rows[0] || null;
}

async function myTeamStatus(hackathonId, userId) {
  const teamResult = await pool.query(
    `
    SELECT t.id, t.name
    FROM team_members tm
    INNER JOIN teams t ON t.id = tm.team_id
    WHERE tm.user_id = $1 AND t.hackathon_id = $2
    LIMIT 1
    `,
    [userId, hackathonId]
  );
  const team = teamResult.rows[0] || null;
  if (!team) return null;
  const members = await pool.query(
    `
    SELECT u.id, u.name, tm.role,
           (ar.id IS NOT NULL) AS adaption_done
    FROM team_members tm
    INNER JOIN users u ON u.id = tm.user_id
    LEFT JOIN adaption_registrations ar
      ON ar.hackathon_id = $1 AND ar.user_id = tm.user_id AND ar.registered = TRUE
    WHERE tm.team_id = $2
    ORDER BY tm.joined_at ASC
    `,
    [hackathonId, team.id]
  );
  return {
    id: team.id,
    name: team.name,
    total: members.rows.length,
    done: members.rows.filter((m) => m.adaption_done).length,
    pending: members.rows.filter((m) => !m.adaption_done).map((m) => ({ id: m.id, name: m.name, role: m.role })),
    members: members.rows,
  };
}

export async function getMyAdaption(req, res) {
  try {
    const hackathon = await loadParticipantHackathon(req.params.id, req.user.id);
    if (!hackathon) {
      return res.status(403).json({ success: false, message: "You are not registered for this hackathon" });
    }
    const mine = await pool.query(
      `SELECT adaption_email, adaption_project_url, registered, updated_at
       FROM adaption_registrations WHERE hackathon_id = $1 AND user_id = $2 LIMIT 1`,
      [req.params.id, req.user.id]
    );
    const row = mine.rows[0] || null;
    return res.json({
      success: true,
      is_openverse: /openverse/i.test(hackathon.title || ""),
      done: Boolean(row?.registered),
      adaption_email: row?.adaption_email || null,
      adaption_project_url: row?.adaption_project_url || null,
      team: await myTeamStatus(req.params.id, req.user.id),
    });
  } catch (err) {
    console.error("getMyAdaption", err);
    return res.status(500).json({ success: false, message: "Could not load Adaption status" });
  }
}

export async function saveMyAdaption(req, res) {
  try {
    const hackathon = await loadParticipantHackathon(req.params.id, req.user.id);
    if (!hackathon) {
      return res.status(403).json({ success: false, message: "You are not registered for this hackathon" });
    }
    const { adaption_email, adaption_project_url, adaption_registered } = req.body || {};
    if (typeof adaption_email !== "string" || !EMAIL_RE.test(adaption_email.trim())) {
      return res.status(400).json({ success: false, message: "Enter the email you used on Adaption Labs" });
    }
    if (adaption_registered !== true) {
      return res.status(400).json({ success: false, message: "Tick the box confirming you registered through the link above" });
    }
    let project = null;
    if (adaption_project_url !== undefined && adaption_project_url !== null && adaption_project_url !== "") {
      if (typeof adaption_project_url !== "string" || adaption_project_url.trim().length > 500 || !/^https?:\/\//i.test(adaption_project_url.trim())) {
        return res.status(400).json({ success: false, message: "Adaption project link must be a valid http(s) URL" });
      }
      project = adaption_project_url.trim();
    }
    await upsertAdaptionRegistration(pool, req.params.id, req.user.id, adaption_email, project);
    return res.json({
      success: true,
      done: true,
      adaption_email: adaption_email.trim().toLowerCase(),
      team: await myTeamStatus(req.params.id, req.user.id),
    });
  } catch (err) {
    console.error("saveMyAdaption", err);
    return res.status(500).json({ success: false, message: "Could not save Adaption registration" });
  }
}

export async function getOrganizerAdaption(req, res) {
  try {
    const hackathonResult = await pool.query(
      `SELECT id, title, organizer_id FROM hackathons WHERE id = $1 LIMIT 1`,
      [req.params.id]
    );
    const hackathon = hackathonResult.rows[0];
    if (!hackathon) {
      return res.status(404).json({ success: false, message: "Hackathon not found" });
    }
    if (req.user.role !== "ADMIN" && String(hackathon.organizer_id) !== String(req.user.id)) {
      return res.status(403).json({ success: false, message: "Only this hackathon's organizer can view Adaption registrations" });
    }
    const result = await pool.query(
      `
      SELECT
        u.id AS user_id,
        u.name,
        u.email,
        u.campus_code_id,
        team.name AS team_name,
        team.role AS team_role,
        ar.adaption_email,
        ar.adaption_project_url,
        (ar.id IS NOT NULL AND ar.registered = TRUE) AS adaption_done,
        ar.updated_at AS adaption_saved_at
      FROM hackathon_participants hp
      INNER JOIN users u ON u.id = hp.user_id
      LEFT JOIN LATERAL (
        SELECT t.name, tm.role
        FROM team_members tm
        INNER JOIN teams t ON t.id = tm.team_id
        WHERE tm.user_id = hp.user_id AND t.hackathon_id = hp.hackathon_id
        ORDER BY tm.joined_at ASC
        LIMIT 1
      ) team ON TRUE
      LEFT JOIN adaption_registrations ar
        ON ar.hackathon_id = hp.hackathon_id AND ar.user_id = hp.user_id
      WHERE hp.hackathon_id = $1
      ORDER BY (ar.id IS NOT NULL AND ar.registered = TRUE) ASC, team.name ASC NULLS LAST, u.name ASC
      `,
      [req.params.id]
    );
    const students = result.rows;
    const done = students.filter((s) => s.adaption_done).length;
    return res.json({
      success: true,
      hackathon: { id: hackathon.id, title: hackathon.title },
      counts: { total: students.length, done, pending: students.length - done },
      students,
    });
  } catch (err) {
    console.error("getOrganizerAdaption", err);
    return res.status(500).json({ success: false, message: "Could not load Adaption registrations" });
  }
}
