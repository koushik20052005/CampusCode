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
    // This happens when the CSV leader was excluded (cancelled)
    // — flag it: a promoted leader must match the team's
    // existing portal team by member overlap, not create a
    // second split team (the Shubodayam bug, 23 Dec 2026).
    const leaderPromoted = !members.some((m) => m.role === "LEADER");
    if (leaderPromoted) {
      members[0].role = "LEADER";
    }
    // Unstop defaults Team Name to the leader's name (or email
    // prefix) when a student registers before naming the team.
    // Flag it so dry-run can warn instead of silently importing.
    const leaderMember = members.find((m) => m.role === "LEADER");
    const nameKey = name.toLowerCase();
    const nameIsDefault =
      nameKey === leaderMember.name.toLowerCase() ||
      nameKey === leaderMember.email.split("@")[0].toLowerCase();
    return { unstopTeamId, name, members, nameIsDefault, leaderPromoted };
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
let unstopTeamIdColumnCache = null;
async function hasUnstopTeamIdColumn(client) {
  if (unstopTeamIdColumnCache !== null) return unstopTeamIdColumnCache;
  const r = await client.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_name = 'teams' AND column_name = 'unstop_team_id'`
  );
  unstopTeamIdColumnCache = r.rows.length > 0;
  return unstopTeamIdColumnCache;
}

let tempColumnsCache = null;
async function hasTempPasswordColumns(client) {
  if (tempColumnsCache !== null) return tempColumnsCache;
  const r = await client.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_name = 'users' AND column_name = 'must_change_password'`
  );
  tempColumnsCache = r.rows.length > 0;
  return tempColumnsCache;
}

async function runImportBatch(client, hackathon, user, payload, dryRun, generatePasswords, tempPasswordEmail = false) {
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

  const hasUnstopId = await hasUnstopTeamIdColumn(client);
  const existingTeams = await client.query(
    hasUnstopId
      ? `SELECT id, name, leader_id, unstop_team_id FROM teams WHERE hackathon_id = $1`
      : `SELECT id, name, leader_id, NULL AS unstop_team_id FROM teams WHERE hackathon_id = $1`,
    [hackathonId]
  );
  const teamByUnstopId = new Map(
    existingTeams.rows
      .filter((t) => t.unstop_team_id)
      .map((t) => [String(t.unstop_team_id), t])
  );
  const teamByLeaderId = new Map(
    existingTeams.rows.map((t) => [String(t.leader_id), t])
  );
  const teamByName = new Map(
    existingTeams.rows.map((t) => [t.name.toLowerCase(), t])
  );
  // Member-overlap index: which portal team(s) each incoming
  // student already sits in for this event. A team whose
  // leader was excluded/cancelled re-imports under a promoted
  // member with a new name — name/leader matching misses it
  // and creates a split duplicate (Shubodayam, 23 Dec 2026).
  // Overlap matching catches it: same students = same team.
  const existingUserIds = existingUsers.rows.map((u) => u.id);
  const membershipRows = existingUserIds.length
    ? (await client.query(
        `SELECT tm.team_id, tm.user_id FROM team_members tm
         JOIN teams t ON t.id = tm.team_id
         WHERE t.hackathon_id = $1 AND tm.user_id = ANY($2)`,
        [hackathonId, existingUserIds]
      )).rows
    : [];
  const teamsOfUser = new Map();
  for (const row of membershipRows) {
    const key = String(row.user_id);
    if (!teamsOfUser.has(key)) teamsOfUser.set(key, new Set());
    teamsOfUser.get(key).add(String(row.team_id));
  }
  const teamById = new Map(existingTeams.rows.map((t) => [String(t.id), t]));
  const matchByMemberOverlap = (team) => {
    const overlap = new Map(); // teamId -> shared member count
    for (const member of team.members) {
      const user = existingByEmail.get(member.email);
      if (!user) continue;
      for (const teamId of teamsOfUser.get(String(user.id)) || []) {
        overlap.set(teamId, (overlap.get(teamId) || 0) + 1);
      }
    }
    if (overlap.size === 0) return null;
    const [bestId, bestCount] = [...overlap.entries()].sort(
      (a, b) => b[1] - a[1]
    )[0];
    const leaderMember = team.members.find((m) => m.role === "LEADER");
    const leaderUser = leaderMember
      ? existingByEmail.get(leaderMember.email)
      : null;
    const leaderInBest =
      leaderUser &&
      (teamsOfUser.get(String(leaderUser.id)) || new Set()).has(bestId);
    // Trust overlap when it is unambiguous: 2+ shared members,
    // or the (possibly promoted) leader already sits in that
    // team. A single shared member who switched teams must not
    // drag the whole incoming team into their old team.
    if (bestCount >= 2 || leaderInBest) return teamById.get(bestId) || null;
    return null;
  };
  // Match an incoming team to a portal team: stable Unstop id
  // first, then the leader (catches pre-047 imports whose name
  // was the leader default), then exact name.
  const matchExistingTeam = (team) => {
    if (team.unstopTeamId && teamByUnstopId.has(String(team.unstopTeamId))) {
      return teamByUnstopId.get(String(team.unstopTeamId));
    }
    const leaderMember = team.members.find((m) => m.role === "LEADER");
    const leaderUser = leaderMember
      ? existingByEmail.get(leaderMember.email)
      : null;
    if (leaderUser && teamByLeaderId.has(String(leaderUser.id))) {
      const byLeader = teamByLeaderId.get(String(leaderUser.id));
      // Only trust leader-match when the portal name looks like
      // an Unstop default or the incoming name is a rename of
      // it — a leader with a differently-named real team plus a
      // second intended team must not merge. Default-name check:
      const portalKey = byLeader.name.toLowerCase();
      const leaderKey = (leaderMember?.name || "").toLowerCase();
      const prefixKey = (leaderMember?.email || "").split("@")[0].toLowerCase();
      if (portalKey === leaderKey || portalKey === prefixKey) return byLeader;
      if (byLeader.unstop_team_id && team.unstopTeamId &&
          String(byLeader.unstop_team_id) !== String(team.unstopTeamId)) {
        return null;
      }
      return byLeader;
    }
    // Split-team guard: same students already in a portal team
    // (leader excluded/promoted, team renamed) = same team.
    const byOverlap = matchByMemberOverlap(team);
    if (byOverlap) return byOverlap;
    return teamByName.get(team.name.toLowerCase()) || null;
  };
  const matchedTeams = payload.teams.map((t) => matchExistingTeam(t));
  const teamsRenamed = payload.teams
    .map((t, i) => ({ team: t, existing: matchedTeams[i] }))
    .filter(({ team, existing }) => existing && existing.name !== team.name)
    .map(({ team, existing }) => ({ from: existing.name, to: team.name }));
  const defaultNameTeams = payload.teams
    .filter((t) => t.nameIsDefault)
    .map((t) => t.name);

  const summary = {
    dryRun,
    generatePasswords,
    tempPasswordEmail,
    hackathon: hackathon.title,
    publicationStatus: hackathon.publication_status,
    teamsInPayload: payload.teams.length,
    participantsInPayload: allEmails.length,
    usersExisting: existingByEmail.size,
    usersNew: allEmails.length - existingByEmail.size,
    teamsExisting: matchedTeams.filter(Boolean).length,
    teamsNew: matchedTeams.filter((t) => !t).length,
    // Rename sync plan (applied on real import): portal teams
    // whose Unstop name changed since the last import.
    teamsRenamed,
    // Unstop default names (leader name / email prefix): ask
    // these teams to rename; import still proceeds.
    defaultNameTeams,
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
  let teamsRenamedApplied = 0;
  let participantsAdded = 0;
  let membersAdded = 0;
  let splitMembershipsRemoved = 0;

  for (const team of payload.teams) {
    const memberIds = [];
    for (const member of team.members) {
      let user = existingByEmail.get(member.email);
      if (!user) {
        // Temp-password mode: password = the student's own email
        // (announced in the group, forced change on first login).
        // Low bcrypt cost is fine here — the temp password is
        // known by design and replaced at first login (cost 12).
        const password = tempPasswordEmail
          ? member.email
          : generatePasswords
            ? generatePassword()
            : crypto.randomBytes(32).toString("hex");
        const passwordHash = await bcrypt.hash(
          password,
          tempPasswordEmail ? 8 : generatePasswords ? 12 : 4
        ); // cost 4 only for random unusable passwords
        const campusCodeId = generateCampusCodeId();
        const tempCols = tempPasswordEmail && (await hasTempPasswordColumns(client));
        const inserted = await client.query(
          tempCols
            ? `INSERT INTO users
                 (name, email, password_hash, role, campus_code_id,
                  age_confirmed, age_confirmed_at, college_name, import_batch_id,
                  must_change_password, temp_password_set_at)
               VALUES ($1, $2, $3, 'STUDENT', $4, TRUE, NOW(), $5, $6, TRUE, NOW())
               ON CONFLICT (email) DO NOTHING
               RETURNING id, email, name, campus_code_id`
            : `INSERT INTO users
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
            ...(generatePasswords || tempPasswordEmail ? { password } : {}),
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

    // Rename sync: match by Unstop team id, then leader, then
    // name. A matched team whose CSV name changed is RENAMED
    // in place (same team id, members/submissions untouched)
    // instead of creating a duplicate shell — this is what
    // fixes leader-name teams for all 800+ teams at once on
    // the next delta import, no per-team manual rename.
    const matched = matchExistingTeam(team);
    let finalTeamName = team.name;
    let teamId = matched?.id || null;

    if (matched && matched.name !== team.name) {
      // Name clash with a DIFFERENT team: suffix, don't steal.
      const clash = await client.query(
        `SELECT id FROM teams
         WHERE hackathon_id = $1 AND lower(name) = lower($2) AND id <> $3`,
        [hackathonId, team.name, matched.id]
      );
      if (clash.rows.length > 0) {
        const tag = (team.unstopTeamId || "team").slice(-4);
        finalTeamName = `${team.name} (${tag})`.slice(0, 150);
      }
      await client.query(
        hasUnstopId
          ? `UPDATE teams SET name = $1, leader_id = $2,
               unstop_team_id = COALESCE(NULLIF(unstop_team_id, ''), $3),
               updated_at = NOW()
             WHERE id = $4`
          : `UPDATE teams SET name = $1, leader_id = $2, updated_at = NOW()
             WHERE id = $4`,
        hasUnstopId
          ? [finalTeamName, leader.userId, team.unstopTeamId || null, matched.id]
          : [finalTeamName, leader.userId, null, matched.id]
      );
      teamsRenamedApplied += 1;
      matched.name = finalTeamName;
    } else if (matched && hasUnstopId && team.unstopTeamId && !matched.unstop_team_id) {
      // Backfill stable identity for pre-047 teams.
      await client.query(
        `UPDATE teams SET unstop_team_id = $1 WHERE id = $2`,
        [team.unstopTeamId, matched.id]
      );
      matched.unstop_team_id = team.unstopTeamId;
    }

    if (!teamId) {
      // Global duplicate-name guard (across UI chunks / delta
      // imports): an existing team with this name but a
      // DIFFERENT leader is a different intended team that
      // happens to share the name — suffix it instead of
      // merging members into it.
      for (let attempt = 0; attempt < 10; attempt++) {
        const clash = await client.query(
          `SELECT id, leader_id FROM teams WHERE hackathon_id = $1 AND name = $2`,
          [hackathonId, finalTeamName]
        );
        if (clash.rows.length === 0) break;
        if (String(clash.rows[0].leader_id) === String(leader.userId)) break;
        const tag = (team.unstopTeamId || String(attempt + 2)).slice(-4);
        finalTeamName = attempt === 0
          ? `${team.name} (${tag})`.slice(0, 150)
          : `${team.name} (${tag}-${attempt + 1})`.slice(0, 150);
      }
      const teamResult = await client.query(
        hasUnstopId
          ? `INSERT INTO teams (hackathon_id, name, leader_id, import_batch_id, unstop_team_id)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (hackathon_id, name) DO NOTHING
             RETURNING id`
          : `INSERT INTO teams (hackathon_id, name, leader_id, import_batch_id)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (hackathon_id, name) DO NOTHING
             RETURNING id`,
        hasUnstopId
          ? [hackathonId, finalTeamName, leader.userId, batchId, team.unstopTeamId || null]
          : [hackathonId, finalTeamName, leader.userId, batchId]
      );
      if (teamResult.rows.length > 0) {
        teamId = teamResult.rows[0].id;
        teamsCreated += 1;
      } else {
        const found = await client.query(
          `SELECT id FROM teams WHERE hackathon_id = $1 AND name = $2`,
          [hackathonId, finalTeamName]
        );
        teamId = found.rows[0].id;
      }
      // Keep in-memory indexes current for later chunks/teams.
      const created = { id: teamId, name: finalTeamName, leader_id: leader.userId, unstop_team_id: team.unstopTeamId || null };
      if (team.unstopTeamId) teamByUnstopId.set(String(team.unstopTeamId), created);
      teamByLeaderId.set(String(leader.userId), created);
      teamByName.set(finalTeamName.toLowerCase(), created);
    }
    if (finalTeamName !== team.name) {
      for (const cred of credentials) {
        if (cred.team === team.name && memberIds.some((m) => m.email === cred.email)) {
          cred.team = finalTeamName;
        }
      }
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

    // One team per student per event: importing a student into
    // this team removes their seat in any other team of the
    // same hackathon (split-team leftovers). Without this a
    // student sits in two teams and each view shows half the
    // team — the exact Shubodayam complaint.
    const memberUserIds = memberIds.map((m) => m.userId);
    const removed = await client.query(
      `DELETE FROM team_members tm
       USING teams t
       WHERE tm.team_id = t.id
         AND t.hackathon_id = $1
         AND tm.team_id <> $2
         AND tm.user_id = ANY($3)
       RETURNING tm.id`,
      [hackathonId, teamId, memberUserIds]
    );
    splitMembershipsRemoved += removed.rows.length;
    // Shells emptied by the move are deleted (never a team
    // holding submissions/projects — those stay for review).
    await client.query(
      `DELETE FROM teams t
       WHERE t.hackathon_id = $1
         AND t.id <> $2
         AND NOT EXISTS (SELECT 1 FROM team_members tm WHERE tm.team_id = t.id)
         AND NOT EXISTS (SELECT 1 FROM round1_submissions s WHERE s.team_id = t.id)
         AND NOT EXISTS (SELECT 1 FROM round2_submissions s WHERE s.team_id = t.id)
         AND NOT EXISTS (SELECT 1 FROM round3_submissions s WHERE s.team_id = t.id)
         AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.team_id = t.id)`,
      [hackathonId, teamId]
    );
  }

  await client.query("COMMIT");

  return {
    summary: {
      ...summary,
      batchId,
      batchLabel: payload.batchLabel,
      usersCreated,
      teamsCreated,
      teamsRenamedApplied,
      participantsAdded,
      membersAdded,
      splitMembershipsRemoved,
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
    const rawTeamName = get(row, idx.teamName);
    const teamName = rawTeamName || `${name}'s team`;
    const teamId = get(row, idx.teamId);
    const key = teamId || teamName.toLowerCase();
    if (!teamsByKey.has(key)) {
      teamsByKey.set(key, {
        unstopTeamId: teamId,
        name: teamName,
        nameIsFallback: !rawTeamName,
        members: [],
      });
    } else if (rawTeamName && teamsByKey.get(key).nameIsFallback) {
      // Later row carries the real name; the blank-fallback
      // from the first row must not stick.
      teamsByKey.get(key).name = rawTeamName;
      teamsByKey.get(key).nameIsFallback = false;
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
  const tempPasswordEmail = !dryRun && req.body?.tempPasswordEmail === true;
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
    tempPasswordEmail,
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
          teamsRenamed: summary.teamsRenamed,
          defaultNameTeams: summary.defaultNameTeams,
        },
        errors: parsed.errors,
      });
    }

    const totals = { usersCreated: 0, teamsCreated: 0, teamsRenamedApplied: 0, participantsAdded: 0, membersAdded: 0, usersExisting: 0, teamsExisting: 0 };
    const credentials = [];
    for (let i = 0; i < allTeams.length; i += CSV_CHUNK_TEAMS) {
      const chunk = allTeams.slice(i, i + CSV_CHUNK_TEAMS);
      const { summary, credentials: chunkCredentials } = await runImportBatch(
        client, hackathon, req.user,
        { batchLabel, teams: chunk }, false, generatePasswords, tempPasswordEmail
      );
      totals.usersCreated += summary.usersCreated || 0;
      totals.teamsCreated += summary.teamsCreated || 0;
      totals.teamsRenamedApplied += summary.teamsRenamedApplied || 0;
      totals.participantsAdded += summary.participantsAdded || 0;
      totals.membersAdded += summary.membersAdded || 0;
      totals.usersExisting += summary.usersExisting || 0;
      totals.teamsExisting += summary.teamsExisting || 0;
      if (generatePasswords || tempPasswordEmail) credentials.push(...chunkCredentials);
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

/*
|--------------------------------------------------------------------------
| SET TEMP PASSWORDS (password = student's own email)
|--------------------------------------------------------------------------
|
| POST /api/hackathons/:id/import-participants/set-temp-passwords
|   Body: { batchLabel }
|
| For NEW accounts created by that import batch only
| (users.import_batch_id tag; pre-existing linked accounts are
| never tagged, so they are never touched). Sets
| password_hash = bcrypt(lowercase email), must_change_password
| = true. Guarded by temp_password_set_at IS NULL, so re-running
| can never reset a password a student already changed.
*/

async function loadOwnedHackathon(client, req, res) {
  const result = await client.query(
    `SELECT id, title, organizer_id, publication_status, max_teams
     FROM hackathons WHERE id = $1`,
    [req.params.id]
  );
  const hackathon = result.rows[0];
  if (!hackathon) {
    res.status(404).json({ success: false, message: "Hackathon not found" });
    return null;
  }
  if (req.user.role !== "ADMIN" && String(hackathon.organizer_id) !== String(req.user.id)) {
    res.status(403).json({ success: false, message: "Only this event's organizer can do this." });
    return null;
  }
  return hackathon;
}

export async function setImportTempPasswords(req, res) {
  const batchLabel = String(req.body?.batchLabel || req.body?.batchTag || "").trim();
  if (!batchLabel) {
    return res.status(400).json({ success: false, message: "batchLabel is required." });
  }
  const client = await pool.connect();
  try {
    const hackathon = await loadOwnedHackathon(client, req, res);
    if (!hackathon) return;
    if (!(await hasTempPasswordColumns(client))) {
      return res.status(503).json({
        success: false,
        message: "Migration 042 has not applied yet. Wait a minute after deploy and retry.",
      });
    }
    const batch = await client.query(
      `SELECT id FROM hackathon_import_batches WHERE hackathon_id = $1 AND label = $2`,
      [hackathon.id, batchLabel]
    );
    if (batch.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: `No import batch "${batchLabel}" found for this event.`,
      });
    }
    const targets = await client.query(
      `SELECT id, email FROM users
       WHERE import_batch_id = $1 AND role = 'STUDENT'
         AND temp_password_set_at IS NULL`,
      [batch.rows[0].id]
    );
    const already = await client.query(
      `SELECT COUNT(*)::int AS n FROM users
       WHERE import_batch_id = $1 AND role = 'STUDENT'
         AND temp_password_set_at IS NOT NULL`,
      [batch.rows[0].id]
    );

    // Hash in parallel batches; cost 8 is fine for a known temp
    // password that is force-changed at first login (cost 12).
    let updated = 0;
    const rows = targets.rows;
    for (let i = 0; i < rows.length; i += 25) {
      const slice = rows.slice(i, i + 25);
      const hashes = await Promise.all(
        slice.map((u) => bcrypt.hash(u.email.toLowerCase(), 8))
      );
      await client.query("BEGIN");
      try {
        for (let j = 0; j < slice.length; j++) {
          const r = await client.query(
            `UPDATE users
             SET password_hash = $1, must_change_password = TRUE,
                 temp_password_set_at = NOW()
             WHERE id = $2 AND temp_password_set_at IS NULL`,
            [hashes[j], slice[j].id]
          );
          updated += r.rowCount;
        }
        await client.query("COMMIT");
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      }
    }

    return res.json({
      success: true,
      summary: {
        hackathon: hackathon.title,
        batchLabel,
        tempPasswordsSet: updated,
        alreadySetSkipped: already.rows[0].n,
      },
      message: `Temp passwords set for ${updated} imported students. They log in with their email as password and must change it on first login. Existing accounts were not touched.`,
    });
  } catch (error) {
    console.error("setImportTempPasswords error:", error);
    return res.status(500).json({
      success: false,
      message: "Setting temp passwords failed partway. It is safe to re-run — already-set students are skipped.",
    });
  } finally {
    client.release();
  }
}

/*
|--------------------------------------------------------------------------
| REPAIR MERGED TEAMS
|--------------------------------------------------------------------------
|
| POST /api/hackathons/:id/import-participants/repair-teams
|   Body: { csvText, dryRun, excludeNames, excludeEmails }
|
| The first import chunked the CSV in the UI, so duplicate team
| names across chunks merged into one portal team. This re-reads
| the same CSV (intended grouping), matches students by email,
| and splits merged portal teams back into the intended teams:
| creates the suffixed team, moves leader+members, fixes
| leader_id. Accounts, passwords and registrations untouched.
| Dry run reports exactly what would move. Idempotent.
*/

export async function repairMergedTeams(req, res) {
  const dryRun = req.body?.dryRun === true;
  const csvText = typeof req.body?.csvText === "string" ? req.body.csvText : "";
  if (!csvText) {
    return res.status(400).json({ success: false, message: "csvText is required (choose the same CSV file)." });
  }
  if (csvText.length > MAX_CSV_CHARS) {
    return res.status(400).json({ success: false, message: "CSV file too large (max 5 MB)." });
  }
  let intended;
  try {
    const parsed = parseUnstopCsv(csvText, {
      excludeNames: Array.isArray(req.body?.excludeNames) ? req.body.excludeNames : [],
      excludeEmails: Array.isArray(req.body?.excludeEmails) ? req.body.excludeEmails : [],
    });
    intended = cleanPayload(
      { batchLabel: "repair", teams: parsed.teams },
      Number.MAX_SAFE_INTEGER
    ).teams;
  } catch (e) {
    return res.status(400).json({ success: false, message: e.message });
  }

  const client = await pool.connect();
  try {
    const hackathon = await loadOwnedHackathon(client, req, res);
    if (!hackathon) return;

    const portalTeams = await client.query(
      `SELECT id, name, leader_id FROM teams WHERE hackathon_id = $1`,
      [hackathon.id]
    );
    const portalMembers = await client.query(
      `SELECT tm.team_id, tm.user_id, tm.role, u.email
       FROM team_members tm JOIN users u ON u.id = tm.user_id
       JOIN teams t ON t.id = tm.team_id
       WHERE t.hackathon_id = $1`,
      [hackathon.id]
    );
    const teamById = new Map(portalTeams.rows.map((t) => [t.id, t]));
    const teamByName = new Map(portalTeams.rows.map((t) => [t.name.toLowerCase(), t]));
    const membersOfTeam = new Map();
    const teamOfEmail = new Map();
    for (const m of portalMembers.rows) {
      if (!membersOfTeam.has(m.team_id)) membersOfTeam.set(m.team_id, []);
      membersOfTeam.get(m.team_id).push(m);
      teamOfEmail.set(m.email.toLowerCase(), m);
    }

    // Plan: an intended team is correct when all its members sit
    // in one portal team whose member set equals the intended set.
    const plan = [];
    let alreadyCorrect = 0;
    let missingStudents = 0;
    for (const team of intended) {
      const present = team.members.filter((m) => teamOfEmail.has(m.email));
      missingStudents += team.members.length - present.length;
      if (present.length === 0) continue;
      const portalTeamIds = new Set(present.map((m) => teamOfEmail.get(m.email).team_id));
      const onlyTeamId = portalTeamIds.size === 1 ? [...portalTeamIds][0] : null;
      const portalSet = onlyTeamId
        ? new Set((membersOfTeam.get(onlyTeamId) || []).map((m) => m.email.toLowerCase()))
        : new Set();
      const intendedSet = new Set(present.map((m) => m.email));
      const exact =
        onlyTeamId &&
        portalSet.size === intendedSet.size &&
        [...intendedSet].every((e) => portalSet.has(e));
      if (exact) {
        alreadyCorrect += 1;
        continue;
      }
      plan.push({
        intendedName: team.name,
        unstopTeamId: team.unstopTeamId,
        members: present,
        fromTeamNames: [...portalTeamIds].map((id) => teamById.get(id)?.name || "?"),
      });
    }

    const summary = {
      dryRun,
      hackathon: hackathon.title,
      intendedTeams: intended.length,
      portalTeamsBefore: portalTeams.rows.length,
      alreadyCorrect,
      teamsToRepair: plan.length,
      membersToMove: plan.reduce((n, p) => n + p.members.length, 0),
      missingStudents,
      details: plan.map((p) => ({
        team: p.intendedName,
        members: p.members.length,
        currentlyIn: p.fromTeamNames,
      })),
    };
    if (dryRun) return res.json({ success: true, summary });

    await client.query("BEGIN");
    let teamsCreated = 0;
    let membersMoved = 0;
    for (const step of plan) {
      const leaderMember = step.members.find((m) => m.role === "LEADER") || step.members[0];
      const leaderRow = teamOfEmail.get(leaderMember.email);
      // Resolve target team: intended name, unless taken by a
      // different leader (then suffix like the import does).
      let targetName = step.intendedName;
      let target = teamByName.get(targetName.toLowerCase());
      if (target && String(target.leader_id) !== String(leaderRow.user_id)) {
        const tag = (step.unstopTeamId || "team").slice(-4);
        targetName = `${step.intendedName} (${tag})`.slice(0, 150);
        target = teamByName.get(targetName.toLowerCase());
        if (target && String(target.leader_id) !== String(leaderRow.user_id)) {
          targetName = `${step.intendedName} (${tag}-2)`.slice(0, 150);
          target = teamByName.get(targetName.toLowerCase());
        }
      }
      let targetId;
      if (target) {
        targetId = target.id;
        await client.query(`UPDATE teams SET leader_id = $1 WHERE id = $2`, [
          leaderRow.user_id,
          targetId,
        ]);
      } else {
        const created = await client.query(
          `INSERT INTO teams (hackathon_id, name, leader_id)
           VALUES ($1, $2, $3) RETURNING id, name, leader_id`,
          [hackathon.id, targetName, leaderRow.user_id]
        );
        targetId = created.rows[0].id;
        teamByName.set(targetName.toLowerCase(), created.rows[0]);
        teamsCreated += 1;
      }
      for (const member of step.members) {
        const row = teamOfEmail.get(member.email);
        if (String(row.team_id) === String(targetId)) {
          await client.query(
            `UPDATE team_members SET role = $1 WHERE team_id = $2 AND user_id = $3`,
            [member.role, targetId, row.user_id]
          );
          continue;
        }
        await client.query(
          `DELETE FROM team_members WHERE team_id = $1 AND user_id = $2`,
          [row.team_id, row.user_id]
        );
        await client.query(
          `INSERT INTO team_members (team_id, user_id, role)
           VALUES ($1, $2, $3)
           ON CONFLICT (team_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
          [targetId, row.user_id, member.role]
        );
        membersMoved += 1;
      }
    }
    // Remove portal teams left empty by the split (merged shells).
    const emptied = await client.query(
      `DELETE FROM teams t
       WHERE t.hackathon_id = $1
         AND NOT EXISTS (SELECT 1 FROM team_members tm WHERE tm.team_id = t.id)
       RETURNING t.name`,
      [hackathon.id]
    );
    await client.query("COMMIT");

    return res.json({
      success: true,
      summary: {
        ...summary,
        teamsCreated,
        membersMoved,
        emptyTeamsRemoved: emptied.rows.map((r) => r.name),
      },
      message: `Repair complete: ${teamsCreated} teams created, ${membersMoved} members moved into their correct teams.`,
    });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* no txn */ }
    console.error("repairMergedTeams error:", error);
    return res.status(500).json({
      success: false,
      message: "Team repair failed and was rolled back. Nothing was changed.",
    });
  } finally {
    client.release();
  }
}

/*
|--------------------------------------------------------------------------
| CLEANUP DUPLICATE LEADER TEAMS (rename-sync shells)
|--------------------------------------------------------------------------
|
| POST /api/hackathons/:id/import-participants/cleanup-duplicate-teams
|   Body: { dryRun: boolean (DEFAULT TRUE), csvText?: string }
|
| Before rename sync, a team renamed on Unstop could exist
| twice in the portal: the old leader-named shell and the
| correctly-named team. Split teams can have DIFFERENT
| leaders (cancelled leader excluded in a delta import, a
| member promoted — Shubodayam, 23 Dec 2026), so duplicates
| are found by union-find over shared members OR same leader,
| not leader alone. Dry run (default) only
| reports the plan. A real run (dryRun:false, organizer word)
| moves members into the keeper team and deletes shells —
| but NEVER a shell holding submissions/projects/decisions;
| those are reported as blocked for manual handling.
| Keeper = CSV intended name > non-default name > has
| submissions > most members > oldest.
*/

export async function cleanupDuplicateLeaderTeams(req, res) {
  const dryRun = req.body?.dryRun !== false;
  const csvText = typeof req.body?.csvText === "string" ? req.body.csvText : "";
  if (csvText.length > MAX_CSV_CHARS) {
    return res.status(400).json({ success: false, message: "CSV file too large (max 5 MB)." });
  }
  // Intended team name per member email, from the latest CSV
  // (any member, not just leader — the CSV leader may be the
  // cancelled/excluded student who caused the split).
  const intendedByMemberEmail = new Map();
  if (csvText) {
    try {
      const parsed = parseUnstopCsv(csvText, {});
      for (const team of parsed.teams) {
        for (const member of team.members) {
          intendedByMemberEmail.set(member.email, team.name);
        }
      }
    } catch (e) {
      return res.status(400).json({ success: false, message: e.message });
    }
  }

  const client = await pool.connect();
  try {
    const hackathon = await loadOwnedHackathon(client, req, res);
    if (!hackathon) return;

    const teamsResult = await client.query(
      `SELECT t.id, t.name, t.leader_id, t.created_at,
              u.name AS leader_name, u.email AS leader_email,
              (SELECT COUNT(*)::int FROM team_members tm WHERE tm.team_id = t.id) AS member_count,
              (SELECT COUNT(*)::int FROM round1_submissions s WHERE s.team_id = t.id)
              + (SELECT COUNT(*)::int FROM round2_submissions s WHERE s.team_id = t.id)
              + (SELECT COUNT(*)::int FROM round3_submissions s WHERE s.team_id = t.id)
              + (SELECT COUNT(*)::int FROM projects p WHERE p.team_id = t.id)
              + (SELECT COUNT(*)::int FROM round1_decisions d WHERE d.team_id = t.id)
                AS work_count
       FROM teams t JOIN users u ON u.id = t.leader_id
       WHERE t.hackathon_id = $1
       ORDER BY t.created_at ASC`,
      [hackathon.id]
    );

    // Union-find: two portal teams are the same intended team
    // when they share a member or a leader.
    const memberRows = (await client.query(
      `SELECT tm.team_id, tm.user_id, tm.role, u.name, u.email
       FROM team_members tm
       JOIN teams t ON t.id = tm.team_id
       JOIN users u ON u.id = tm.user_id
       WHERE t.hackathon_id = $1`,
      [hackathon.id]
    )).rows;
    const membersByTeam = new Map();
    for (const row of memberRows) {
      const key = String(row.team_id);
      if (!membersByTeam.has(key)) membersByTeam.set(key, []);
      membersByTeam.get(key).push(row);
    }
    const parent = new Map(teamsResult.rows.map((t) => [String(t.id), String(t.id)]));
    const find = (x) => {
      while (parent.get(x) !== x) {
        parent.set(x, parent.get(parent.get(x)));
        x = parent.get(x);
      }
      return x;
    };
    const union = (a, b) => {
      const ra = find(String(a));
      const rb = find(String(b));
      if (ra !== rb) parent.set(ra, rb);
    };
    const firstTeamOfUser = new Map();
    for (const row of memberRows) {
      const userKey = String(row.user_id);
      if (firstTeamOfUser.has(userKey)) union(firstTeamOfUser.get(userKey), row.team_id);
      else firstTeamOfUser.set(userKey, String(row.team_id));
    }
    const firstTeamOfLeader = new Map();
    for (const team of teamsResult.rows) {
      const leaderKey = String(team.leader_id);
      if (firstTeamOfLeader.has(leaderKey)) union(firstTeamOfLeader.get(leaderKey), team.id);
      else firstTeamOfLeader.set(leaderKey, String(team.id));
    }
    const groups = new Map();
    for (const team of teamsResult.rows) {
      const root = find(String(team.id));
      if (!groups.has(root)) groups.set(root, []);
      groups.get(root).push(team);
    }

    const isDefaultName = (team) => {
      const key = team.name.toLowerCase();
      return (
        key === (team.leader_name || "").toLowerCase() ||
        key === (team.leader_email || "").split("@")[0].toLowerCase()
      );
    };

    const plan = [];
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const groupMembers = group.flatMap(
        (t) => membersByTeam.get(String(t.id)) || []
      );
      const intended = groupMembers
        .map((m) => intendedByMemberEmail.get((m.email || "").toLowerCase()))
        .find(Boolean);
      const keeper = [...group].sort((a, b) => {
        const score = (t) =>
          (intended && t.name.toLowerCase() === intended.toLowerCase() ? 8 : 0) +
          (!isDefaultName(t) ? 4 : 0) +
          (t.work_count > 0 ? 2 : 0) +
          Math.min(t.member_count, 1);
        return score(b) - score(a) || new Date(a.created_at) - new Date(b.created_at);
      })[0];
      for (const shell of group) {
        if (shell.id === keeper.id) continue;
        plan.push({
          leader: keeper.leader_name,
          leaderEmail: keeper.leader_email,
          keepTeam: keeper.name,
          keepTeamId: keeper.id,
          removeTeam: shell.name,
          removeTeamId: shell.id,
          sharedMembers: [...new Set(
            groupMembers
              .filter((m) =>
                groupMembers.filter((o) => String(o.user_id) === String(m.user_id)).length > 1
              )
              .map((m) => m.name)
          )],
          membersToMove: shell.member_count,
          blocked: shell.work_count > 0,
          blockedReason: shell.work_count > 0
            ? "shell holds submissions/projects/decisions — manual handling"
            : null,
        });
      }
    }

    const summary = {
      dryRun,
      hackathon: hackathon.title,
      duplicateGroups: new Set(plan.map((p) => p.leaderEmail)).size,
      shellsFound: plan.length,
      shellsRemovable: plan.filter((p) => !p.blocked).length,
      shellsBlocked: plan.filter((p) => p.blocked).length,
      plan: plan.map(({ keepTeamId, removeTeamId, ...rest }) => rest),
    };
    if (dryRun) return res.json({ success: true, summary });

    await client.query("BEGIN");
    let membersMoved = 0;
    let shellsRemoved = 0;
    for (const step of plan) {
      if (step.blocked) continue;
      // Moved members join as MEMBER — the keeper's leader
      // stays the single leader (split shells each had one).
      const moved = await client.query(
        `INSERT INTO team_members (team_id, user_id, role)
         SELECT $1, user_id, 'MEMBER' FROM team_members WHERE team_id = $2
         ON CONFLICT (team_id, user_id) DO NOTHING
         RETURNING id`,
        [step.keepTeamId, step.removeTeamId]
      );
      membersMoved += moved.rows.length;
      await client.query(`DELETE FROM team_members WHERE team_id = $1`, [step.removeTeamId]);
      const removed = await client.query(
        `DELETE FROM teams WHERE id = $1 AND hackathon_id = $2 RETURNING id`,
        [step.removeTeamId, hackathon.id]
      );
      shellsRemoved += removed.rows.length;
    }
    await client.query("COMMIT");

    return res.json({
      success: true,
      summary: { ...summary, membersMoved, shellsRemoved },
      message: `Cleanup complete: ${shellsRemoved} duplicate shell teams removed, ${membersMoved} members moved into keeper teams. Blocked shells untouched.`,
    });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* no txn */ }
    console.error("cleanupDuplicateLeaderTeams error:", error);
    return res.status(500).json({
      success: false,
      message: "Duplicate-team cleanup failed and was rolled back. Nothing was changed.",
    });
  } finally {
    client.release();
  }
}
