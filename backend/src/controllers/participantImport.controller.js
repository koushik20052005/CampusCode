import crypto from "crypto";
import bcrypt from "bcryptjs";
import pool from "../config/db.js";

/*
|--------------------------------------------------------------------------
| PARTICIPANT IMPORT (Unstop CSV migration)
|--------------------------------------------------------------------------
|
| POST /api/hackathons/:id/import-participants
|   (event organizer / ADMIN only)
|
| Body: {
|   dryRun: boolean,          // validate + count only, no writes
|   batchLabel: string,       // e.g. "openverse-unstop-2026-12-18"
|   teams: [{
|     unstopTeamId: string,
|     name: string,
|     members: [{ name, email, college, role: "LEADER"|"MEMBER" }]
|   }]
| }
|
| Safety properties:
| - Works while the event is still a DRAFT (direct inserts;
|   students see it once published). Normal join/createTeam
|   still require PUBLISHED.
| - Idempotent: existing emails are linked, never duplicated
|   and their password is NEVER reset. Existing team names
|   for this event are reused, missing members added.
|   Re-running the same payload creates nothing new.
| - One transaction per request: a bad batch rolls back whole.
| - Every created row is tagged with the import batch id
|   (migration 041) so the batch can be rolled back.
| - New users get a generated password returned ONCE in the
|   response (for the credential mail). It is never logged.
| - Duplicate team names inside one payload get a
|   deterministic suffix from the Unstop team id, so re-runs
|   map to the same team.
*/

const MAX_TEAMS_PER_REQUEST = 60;
const MAX_MEMBERS_PER_TEAM = 10;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const generateCampusCodeId = () => {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  for (let i = 0; i < 6; i++) {
    suffix += chars[crypto.randomInt(chars.length)];
  }
  return `CC-${suffix}`;
};

const generatePassword = () => {
  // 12 chars, unambiguous alphabet, crypto-random.
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  let out = "";
  for (let i = 0; i < 12; i++) {
    out += chars[crypto.randomInt(chars.length)];
  }
  return out;
};

const cleanPayload = (body) => {
  const batchLabel = String(body.batchLabel || "").trim();
  if (!batchLabel || batchLabel.length > 120) {
    throw new Error("batchLabel is required (max 120 characters).");
  }
  const teams = body.teams;
  if (!Array.isArray(teams) || teams.length === 0) {
    throw new Error("teams must be a non-empty array.");
  }
  if (teams.length > MAX_TEAMS_PER_REQUEST) {
    throw new Error(
      `Too many teams in one request (max ${MAX_TEAMS_PER_REQUEST}). Send smaller batches.`
    );
  }

  const seenEmails = new Map();
  const cleanTeams = teams.map((team, ti) => {
    const name = String(team?.name || "").trim().slice(0, 150);
    if (!name) throw new Error(`Team #${ti + 1}: name is required.`);
    const unstopTeamId = String(team?.unstopTeamId || "").trim();
    if (!Array.isArray(team?.members) || team.members.length === 0) {
      throw new Error(`Team "${name}": members must be a non-empty array.`);
    }
    if (team.members.length > MAX_MEMBERS_PER_TEAM) {
      throw new Error(
        `Team "${name}": too many members (max ${MAX_MEMBERS_PER_TEAM}).`
      );
    }
    const members = team.members.map((m, mi) => {
      const email = String(m?.email || "").trim().toLowerCase();
      const memberName = String(m?.name || "").trim().slice(0, 120);
      if (!memberName) {
        throw new Error(`Team "${name}" member #${mi + 1}: name is required.`);
      }
      if (!EMAIL_RE.test(email) || email.length > 255) {
        throw new Error(`Team "${name}": invalid email "${email}".`);
      }
      if (seenEmails.has(email)) {
        throw new Error(
          `Email ${email} appears twice in this payload (teams "${seenEmails.get(email)}" and "${name}").`
        );
      }
      seenEmails.set(email, name);
      return {
        name: memberName,
        email,
        college: String(m?.college || "").trim().slice(0, 200) || null,
        role: m?.role === "LEADER" ? "LEADER" : "MEMBER",
      };
    });
    // Exactly one leader: promote first member if none marked.
    if (!members.some((m) => m.role === "LEADER")) {
      members[0].role = "LEADER";
    }
    return { unstopTeamId, name, members };
  });

  // Deterministic de-duplication of team names within payload:
  // first team keeps the name, later ones get " (XXXX)" from
  // their Unstop team id so re-runs resolve identically.
  const nameCounts = new Map();
  for (const team of cleanTeams) {
    const key = team.name.toLowerCase();
    const count = (nameCounts.get(key) || 0) + 1;
    nameCounts.set(key, count);
    if (count > 1) {
      const tag = (team.unstopTeamId || String(count)).slice(-4);
      team.name = `${team.name} (${tag})`.slice(0, 150);
    }
  }

  return { batchLabel, teams: cleanTeams };
};

export async function importHackathonParticipants(req, res) {
  const { id: hackathonId } = req.params;
  const dryRun = req.body?.dryRun === true;
  // generatePasswords:false -> new users get a random unusable
  // password hash; response carries counts + emails only, no
  // plain passwords. Credential phase regenerates server-side.
  const generatePasswords = req.body?.generatePasswords !== false;

  let payload;
  try {
    payload = cleanPayload(req.body || {});
  } catch (validationError) {
    return res.status(400).json({
      success: false,
      message: validationError.message,
    });
  }

  const client = await pool.connect();
  try {
    const hackathonResult = await client.query(
      `SELECT id, title, organizer_id, publication_status, max_teams
       FROM hackathons WHERE id = $1`,
      [hackathonId]
    );
    const hackathon = hackathonResult.rows[0];
    if (!hackathon) {
      return res.status(404).json({
        success: false,
        message: "Hackathon not found",
      });
    }
    if (
      req.user.role !== "ADMIN" &&
      String(hackathon.organizer_id) !== String(req.user.id)
    ) {
      return res.status(403).json({
        success: false,
        message: "Only this event's organizer can import participants.",
      });
    }

    const allEmails = payload.teams.flatMap((t) =>
      t.members.map((m) => m.email)
    );
    const existingUsers = await client.query(
      `SELECT id, email, role FROM users WHERE email = ANY($1)`,
      [allEmails]
    );
    const existingByEmail = new Map(
      existingUsers.rows.map((u) => [u.email, u])
    );
    const staffEmails = existingUsers.rows
      .filter((u) => u.role !== "STUDENT")
      .map((u) => u.email);
    if (staffEmails.length > 0) {
      return res.status(400).json({
        success: false,
        message: `These emails belong to staff accounts and cannot be imported as students: ${staffEmails.join(", ")}`,
      });
    }

    const existingTeams = await client.query(
      `SELECT id, name FROM teams WHERE hackathon_id = $1`,
      [hackathonId]
    );
    const existingTeamNames = new Set(
      existingTeams.rows.map((t) => t.name.toLowerCase())
    );

    const summary = {
      dryRun,
      generatePasswords,
      hackathon: hackathon.title,
      publicationStatus: hackathon.publication_status,
      teamsInPayload: payload.teams.length,
      participantsInPayload: allEmails.length,
      usersExisting: existingByEmail.size,
      usersNew: allEmails.length - existingByEmail.size,
      teamsExisting: payload.teams.filter((t) =>
        existingTeamNames.has(t.name.toLowerCase())
      ).length,
      teamsNew: payload.teams.filter(
        (t) => !existingTeamNames.has(t.name.toLowerCase())
      ).length,
    };

    if (dryRun) {
      return res.json({ success: true, summary });
    }

    await client.query("BEGIN");

    const batchResult = await client.query(
      `INSERT INTO hackathon_import_batches (hackathon_id, label, created_by)
       VALUES ($1, $2, $3)
       ON CONFLICT (hackathon_id, label) DO UPDATE SET label = EXCLUDED.label
       RETURNING id`,
      [hackathonId, payload.batchLabel, req.user.id]
    );
    const batchId = batchResult.rows[0].id;

    const credentials = [];
    let usersCreated = 0;
    let teamsCreated = 0;
    let participantsAdded = 0;
    let membersAdded = 0;

    for (const team of payload.teams) {
      const memberIds = [];
      for (const member of team.members) {
        let user = existingByEmail.get(member.email);
        if (!user) {
          const password = generatePasswords
            ? generatePassword()
            : crypto.randomBytes(32).toString("hex");
          const passwordHash = await bcrypt.hash(password, 12);
          const inserted = await client.query(
            `INSERT INTO users
               (name, email, password_hash, role, campus_code_id,
                age_confirmed, age_confirmed_at, college_name, import_batch_id)
             VALUES ($1, $2, $3, 'STUDENT', $4, TRUE, NOW(), $5, $6)
             ON CONFLICT (email) DO NOTHING
             RETURNING id, email`,
            [
              member.name,
              member.email,
              passwordHash,
              generateCampusCodeId(),
              member.college,
              batchId,
            ]
          );
          if (inserted.rows.length > 0) {
            user = { id: inserted.rows[0].id, email: member.email };
            usersCreated += 1;
            credentials.push({
              name: member.name,
              email: member.email,
              ...(generatePasswords ? { password } : {}),
              team: team.name,
              role: member.role,
            });
          } else {
            // Created concurrently / earlier batch: link, no reset.
            const found = await client.query(
              `SELECT id, email FROM users WHERE email = $1`,
              [member.email]
            );
            user = found.rows[0];
          }
          existingByEmail.set(member.email, user);
        }
        memberIds.push({ ...member, userId: user.id });
      }

      const leader = memberIds.find((m) => m.role === "LEADER");

      const teamResult = await client.query(
        `INSERT INTO teams (hackathon_id, name, leader_id, import_batch_id)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (hackathon_id, name) DO NOTHING
         RETURNING id`,
        [hackathonId, team.name, leader.userId, batchId]
      );
      let teamId;
      if (teamResult.rows.length > 0) {
        teamId = teamResult.rows[0].id;
        teamsCreated += 1;
      } else {
        const found = await client.query(
          `SELECT id FROM teams WHERE hackathon_id = $1 AND name = $2`,
          [hackathonId, team.name]
        );
        teamId = found.rows[0].id;
      }

      for (const member of memberIds) {
        const participant = await client.query(
          `INSERT INTO hackathon_participants
             (hackathon_id, user_id, status, import_batch_id)
           VALUES ($1, $2, 'REGISTERED', $3)
           ON CONFLICT (hackathon_id, user_id) DO NOTHING
           RETURNING id`,
          [hackathonId, member.userId, batchId]
        );
        if (participant.rows.length > 0) participantsAdded += 1;

        const teamMember = await client.query(
          `INSERT INTO team_members (team_id, user_id, role)
           VALUES ($1, $2, $3)
           ON CONFLICT (team_id, user_id) DO NOTHING
           RETURNING id`,
          [teamId, member.userId, member.role]
        );
        if (teamMember.rows.length > 0) membersAdded += 1;
      }
    }

    await client.query("COMMIT");

    return res.json({
      success: true,
      summary: {
        ...summary,
        batchId,
        batchLabel: payload.batchLabel,
        usersCreated,
        teamsCreated,
        participantsAdded,
        membersAdded,
      },
      // Returned once for the credential mail. Never logged.
      credentials,
    });
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // No transaction was open (dry-run / early validation).
    }
    console.error("importHackathonParticipants error:", error);
    return res.status(500).json({
      success: false,
      message: "Import failed and was rolled back. Nothing was changed.",
    });
  } finally {
    client.release();
  }
}
