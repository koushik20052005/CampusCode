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

const cleanPayload = (body, maxTeams = MAX_TEAMS_PER_REQUEST) => {
  const batchLabel = String(body.batchLabel || "").trim();
  if (!batchLabel || batchLabel.length > 120) {
    throw new Error("batchLabel is required (max 120 characters).");
  }
  const teams = body.teams;
  if (!Array.isArray(teams) || teams.length === 0) {
    throw new Error("teams must be a non-empty array.");
  }
  if (teams.length > maxTeams) {
    throw new Error(
      `Too many teams in one request (max ${maxTeams}). Send smaller batches.`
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


/*
| Core import for one payload (<=60 teams). Caller owns the
| client + hackathon ownership check. Throws err.status=400
| for staff-account emails. One transaction per call.
*/
async function runImportBatch(client, hackathon, user, payload, dryRun, generatePasswords) {
  const hackathonId = hackathon.id;
  const allEmails = payload.teams.flatMap((t) =>
    t.members.map((m) => m.email)
  );
  const existingUsers = await client.query(
    `SELECT id, email, role, name, campus_code_id FROM users WHERE email = ANY($1)`,
    [allEmails]
  );
  const existingByEmail = new Map(
    existingUsers.rows.map((u) => [u.email, u])
  );
  const staffEmails = existingUsers.rows
    .filter((u) => u.role !== "STUDENT")
    .map((u) => u.email);
  if (staffEmails.length > 0) {
    const err = new Error(
      `These emails belong to staff accounts and cannot be imported as students: ${staffEmails.join(", ")}`
    );
    err.status = 400;
    throw err;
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
    return { summary, credentials: [] };
  }

  await client.query("BEGIN");

  const batchResult = await client.query(
    `INSERT INTO hackathon_import_batches (hackathon_id, label, created_by)
     VALUES ($1, $2, $3)
     ON CONFLICT (hackathon_id, label) DO UPDATE SET label = EXCLUDED.label
     RETURNING id`,
    [hackathonId, payload.batchLabel, user.id]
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
        const passwordHash = await bcrypt.hash(password, generatePasswords ? 12 : 4); // cost 4 only for random unusable passwords
        const campusCodeId = generateCampusCodeId();
        const inserted = await client.query(
          `INSERT INTO users
             (name, email, password_hash, role, campus_code_id,
              age_confirmed, age_confirmed_at, college_name, import_batch_id)
           VALUES ($1, $2, $3, 'STUDENT', $4, TRUE, NOW(), $5, $6)
           ON CONFLICT (email) DO NOTHING
           RETURNING id, email, name, campus_code_id`,
          [
            member.name,
            member.email,
            passwordHash,
            campusCodeId,
            member.college,
            batchId,
          ]
        );
        if (inserted.rows.length > 0) {
          user = inserted.rows[0];
          usersCreated += 1;
          credentials.push({
            name: member.name,
            username: member.name,
            ccId: user.campus_code_id,
            email: member.email,
            ...(generatePasswords ? { password } : {}),
            team: team.name,
            role: member.role,
            account: "New",
          });
        } else {
          // Created concurrently / earlier batch: link, no reset.
          const found = await client.query(
            `SELECT id, email, name, campus_code_id FROM users WHERE email = $1`,
            [member.email]
          );
          user = found.rows[0];
          credentials.push({
            name: user.name || member.name,
            username: user.name || member.name,
            ccId: user.campus_code_id || "",
            email: member.email,
            team: team.name,
            role: member.role,
            account: "Existing",
            note: "existing account",
          });
        }
        existingByEmail.set(member.email, user);
      } else {
        // Existing account: linked, password never reset/returned.
        credentials.push({
          name: user.name || member.name,
          username: user.name || member.name,
          ccId: user.campus_code_id || "",
          email: member.email,
          team: team.name,
          role: member.role,
          account: "Existing",
          note: "existing account",
        });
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

  return {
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
  };
}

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

    const { summary, credentials } = await runImportBatch(
      client, hackathon, req.user, payload, dryRun, generatePasswords
    );
    return res.json({ success: true, summary, credentials });
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // No transaction was open (dry-run / early validation).
    }
    if (error.status === 400) {
      return res.status(400).json({ success: false, message: error.message });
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

/*
|--------------------------------------------------------------------------
| CSV IMPORT (organizer UI upload)
|--------------------------------------------------------------------------
|
| POST /api/hackathons/:id/import-participants/csv
|   (event organizer / ADMIN only)
|
| Body: {
|   csvText: string,        // raw Unstop CSV file contents
|   dryRun: boolean,        // counts only, no writes
|   batchTag: string,       // rollback tag, e.g. openverse-unstop-2026-12-18
|   excludeNames: string[], // cancelled students, matched on CSV name
|   excludeEmails: string[]
| }
|
| generatePasswords (default false): when true, new users get a
| generated password returned ONCE in `credentials` (with name,
| username, CC ID, email, team, role, account New/Existing;
| existing users get blank password + "existing account" note)
| for the organizer's credentials sheet. Never logged. Dry run
| never generates or returns passwords. bcrypt cost 12 makes
| large files slow — the UI sends small chunks when this is on.
| Import runs in 50-team chunks (one transaction each) and is
| idempotent, so a partial failure is safe to re-run.
*/

const MAX_CSV_CHARS = 5 * 1024 * 1024;
const CSV_CHUNK_TEAMS = 50;

// Minimal RFC 4180 parser: quoted fields, embedded commas/newlines.
export function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  const src = String(text || "").replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field); field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

export function parseUnstopCsv(text, { excludeNames = [], excludeEmails = [] } = {}) {
  const rows = parseCsvRows(text);
  if (rows.length < 2) throw new Error("CSV has no data rows.");
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names) => {
    for (const n of names) {
      const idx = headers.indexOf(n);
      if (idx !== -1) return idx;
    }
    return -1;
  };
  const idx = {
    teamId: col("team id"),
    teamName: col("team name"),
    role: col("candidate role", "role"),
    name: col("candidate's name", "candidate name", "name"),
    email: col("candidate's email", "candidate email", "email"),
    college: col("candidate's organisation", "candidate's organization", "organisation", "college"),
  };
  if (idx.name === -1 || idx.email === -1 || idx.teamName === -1) {
    throw new Error("CSV headers not recognised. Expected Unstop export with Team Name, Candidate's Name, Candidate's Email.");
  }
  const get = (row, i) => (i === -1 ? "" : String(row[i] || "").trim());
  const excludedNameSet = new Set(excludeNames.map((n) => String(n).trim().toLowerCase()).filter(Boolean));
  const excludedEmailSet = new Set(excludeEmails.map((e) => String(e).trim().toLowerCase()).filter(Boolean));

  const errors = [];
  const seenEmails = new Set();
  const teamsByKey = new Map();
  let excluded = 0;
  let rowsTotal = 0;

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    rowsTotal++;
    const name = get(row, idx.name);
    const email = get(row, idx.email).toLowerCase();
    if (excludedNameSet.has(name.toLowerCase()) || excludedEmailSet.has(email)) {
      excluded++;
      continue;
    }
    if (!name || !EMAIL_RE.test(email)) {
      if (errors.length < 50) errors.push(`Row ${r + 1}: skipped (missing name or invalid email).`);
      continue;
    }
    if (seenEmails.has(email)) {
      if (errors.length < 50) errors.push(`Row ${r + 1}: duplicate email skipped (${name}).`);
      continue;
    }
    seenEmails.add(email);
    const teamName = get(row, idx.teamName) || `${name}'s team`;
    const teamId = get(row, idx.teamId);
    const key = teamId || teamName.toLowerCase();
    if (!teamsByKey.has(key)) {
      teamsByKey.set(key, { unstopTeamId: teamId, name: teamName, members: [] });
    }
    teamsByKey.get(key).members.push({
      name,
      email,
      college: get(row, idx.college) || null,
      role: /leader/i.test(get(row, idx.role)) ? "LEADER" : "MEMBER",
    });
  }

  const teams = [...teamsByKey.values()].filter((t) => t.members.length > 0);
  return { teams, excluded, errors, rowsTotal };
}

export async function importHackathonParticipantsCsv(req, res) {
  const { id: hackathonId } = req.params;
  const dryRun = req.body?.dryRun === true;
  // Passwords only on a real import when explicitly requested.
  const generatePasswords = !dryRun && req.body?.generatePasswords === true;
  const csvText = typeof req.body?.csvText === "string" ? req.body.csvText : "";
  const batchLabel = String(req.body?.batchTag || req.body?.batchLabel || "").trim()
    || `csv-import-${new Date().toISOString().slice(0, 10)}`;
  if (!csvText) {
    return res.status(400).json({ success: false, message: "csvText is required (upload a CSV file)." });
  }
  if (csvText.length > MAX_CSV_CHARS) {
    return res.status(400).json({ success: false, message: "CSV file too large (max 5 MB)." });
  }
  if (batchLabel.length > 120) {
    return res.status(400).json({ success: false, message: "batchTag too long (max 120 characters)." });
  }

  let parsed;
  try {
    parsed = parseUnstopCsv(csvText, {
      excludeNames: Array.isArray(req.body?.excludeNames) ? req.body.excludeNames : [],
      excludeEmails: Array.isArray(req.body?.excludeEmails) ? req.body.excludeEmails : [],
    });
  } catch (e) {
    return res.status(400).json({ success: false, message: e.message });
  }
  if (parsed.teams.length === 0) {
    return res.status(400).json({ success: false, message: "No importable teams found in CSV.", errors: parsed.errors });
  }

  // Validate + global team-name de-duplication across the whole file.
  let allTeams;
  try {
    allTeams = cleanPayload({ batchLabel, teams: parsed.teams }, Number.MAX_SAFE_INTEGER).teams;
  } catch (e) {
    return res.status(400).json({ success: false, message: e.message });
  }
  const leaders = allTeams.reduce((n, t) => n + t.members.filter((m) => m.role === "LEADER").length, 0);
  const participants = allTeams.reduce((n, t) => n + t.members.length, 0);
  const baseSummary = {
    dryRun,
    generatePasswords,
    batchLabel,
    rowsInCsv: parsed.rowsTotal,
    excluded: parsed.excluded,
    teams: allTeams.length,
    participants,
    leaders,
    members: participants - leaders,
  };

  const client = await pool.connect();
  try {
    const hackathonResult = await client.query(
      `SELECT id, title, organizer_id, publication_status, max_teams
       FROM hackathons WHERE id = $1`,
      [hackathonId]
    );
    const hackathon = hackathonResult.rows[0];
    if (!hackathon) {
      return res.status(404).json({ success: false, message: "Hackathon not found" });
    }
    if (req.user.role !== "ADMIN" && String(hackathon.organizer_id) !== String(req.user.id)) {
      return res.status(403).json({ success: false, message: "Only this event's organizer can import participants." });
    }

    if (dryRun) {
      const { summary } = await runImportBatch(
        client, hackathon, req.user,
        { batchLabel, teams: allTeams }, true, false
      );
      return res.json({
        success: true,
        summary: {
          ...baseSummary,
          hackathon: hackathon.title,
          publicationStatus: hackathon.publication_status,
          usersExisting: summary.usersExisting,
          usersNew: summary.usersNew,
          teamsExisting: summary.teamsExisting,
          teamsNew: summary.teamsNew,
        },
        errors: parsed.errors,
      });
    }

    const totals = { usersCreated: 0, teamsCreated: 0, participantsAdded: 0, membersAdded: 0, usersExisting: 0, teamsExisting: 0 };
    const credentials = [];
    for (let i = 0; i < allTeams.length; i += CSV_CHUNK_TEAMS) {
      const chunk = allTeams.slice(i, i + CSV_CHUNK_TEAMS);
      const { summary, credentials: chunkCredentials } = await runImportBatch(
        client, hackathon, req.user,
        { batchLabel, teams: chunk }, false, generatePasswords
      );
      totals.usersCreated += summary.usersCreated || 0;
      totals.teamsCreated += summary.teamsCreated || 0;
      totals.participantsAdded += summary.participantsAdded || 0;
      totals.membersAdded += summary.membersAdded || 0;
      totals.usersExisting += summary.usersExisting || 0;
      totals.teamsExisting += summary.teamsExisting || 0;
      if (generatePasswords) credentials.push(...chunkCredentials);
    }
    return res.json({
      success: true,
      summary: { ...baseSummary, hackathon: hackathon.title, ...totals, credentialsCount: credentials.length },
      // Returned once for the credentials sheet. Never logged.
      credentials,
      errors: parsed.errors,
    });
  } catch (error) {
    if (error.status === 400) {
      return res.status(400).json({ success: false, message: error.message, errors: parsed.errors });
    }
    console.error("importHackathonParticipantsCsv error:", error);
    return res.status(500).json({
      success: false,
      message: "Import failed partway. It is idempotent — fix the cause and re-run the same file; already-imported rows will be skipped.",
      errors: parsed.errors,
    });
  } finally {
    client.release();
  }
}
