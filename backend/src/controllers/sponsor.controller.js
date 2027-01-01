import pool from "../config/db.js";

/*
|--------------------------------------------------------------------------
| HACKATHON SPONSORS (backlink cards)
|--------------------------------------------------------------------------
|
| GET    /api/hackathons/:id/sponsors           (any signed-in user)
| POST   /api/hackathons/:id/sponsors           (event organizer / ADMIN)
| PUT    /api/hackathons/:id/sponsors/:sponsorId (event organizer / ADMIN)
| DELETE /api/hackathons/:id/sponsors/:sponsorId (event organizer / ADMIN)
|
| A sponsor card carries the brand name, logo, the prize/offer
| text and the brand website URL — the backlink sponsors asked
| for. Students see the cards on the event page; clicking one
| opens the brand website.
*/

const cleanUrl = (value, field) => {
  if (value === undefined || value === null) return undefined;
  const url = String(value).trim();
  if (url === "") return null;
  if (url.length > 2048) {
    throw new Error(`${field} is too long (max 2048 characters).`);
  }
  if (!/^https?:\/\//i.test(url)) {
    throw new Error(`${field} must start with http:// or https://.`);
  }
  return url;
};

const cleanSponsorInput = (body, { partial = false } = {}) => {
  const out = {};

  if (!partial || body.name !== undefined) {
    const name = String(body.name || "").trim();
    if (!name) throw new Error("Brand name is required.");
    if (name.length > 160) {
      throw new Error("Brand name is too long (max 160 characters).");
    }
    out.name = name;
  }

  if (!partial || body.website_url !== undefined) {
    const websiteUrl = cleanUrl(body.website_url, "Website URL");
    if (!websiteUrl) throw new Error("Website URL is required.");
    out.website_url = websiteUrl;
  }

  if (body.logo_url !== undefined) {
    out.logo_url = cleanUrl(body.logo_url, "Logo URL");
  } else if (!partial) {
    out.logo_url = null;
  }

  if (body.prize_text !== undefined) {
    const prizeText = String(body.prize_text || "").trim();
    if (prizeText.length > 500) {
      throw new Error("Prize text is too long (max 500 characters).");
    }
    out.prize_text = prizeText || null;
  } else if (!partial) {
    out.prize_text = null;
  }

  if (body.sort_order !== undefined) {
    const sortOrder = Number(body.sort_order);
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 9999) {
      throw new Error("Display order must be a whole number between 0 and 9999.");
    }
    out.sort_order = sortOrder;
  } else if (!partial) {
    out.sort_order = 0;
  }

  return out;
};

const loadHackathon = async (id) => {
  const result = await pool.query(
    `SELECT id, organizer_id FROM hackathons WHERE id = $1`,
    [id]
  );
  return result.rows[0] || null;
};

const canManage = (req, hackathon) =>
  req.user.role === "ADMIN" ||
  String(hackathon.organizer_id) === String(req.user.id);

export async function listHackathonSponsors(req, res) {
  try {
    const { id } = req.params;

    const hackathon = await loadHackathon(id);
    if (!hackathon) {
      return res.status(404).json({
        success: false,
        message: "Hackathon not found",
      });
    }

    const result = await pool.query(
      `
      SELECT id, hackathon_id, name, logo_url, website_url,
             prize_text, prizes, category, sort_order, created_at, updated_at
      FROM hackathon_sponsors
      WHERE hackathon_id = $1
      ORDER BY sort_order ASC, created_at ASC
      `,
      [id]
    );

    return res.json({ success: true, sponsors: result.rows });
  } catch (error) {
    console.error("listHackathonSponsors error:", error);
    return res.status(500).json({
      success: false,
      message: "Could not load sponsors.",
    });
  }
}

export async function createHackathonSponsor(req, res) {
  try {
    const { id } = req.params;

    let input;
    try {
      input = cleanSponsorInput(req.body || {});
    } catch (validationError) {
      return res.status(400).json({
        success: false,
        message: validationError.message,
      });
    }

    const hackathon = await loadHackathon(id);
    if (!hackathon) {
      return res.status(404).json({
        success: false,
        message: "Hackathon not found",
      });
    }
    if (!canManage(req, hackathon)) {
      return res.status(403).json({
        success: false,
        message: "Only this event's organizer can manage its sponsors.",
      });
    }

    const result = await pool.query(
      `
      INSERT INTO hackathon_sponsors
        (hackathon_id, name, logo_url, website_url, prize_text, sort_order)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id, hackathon_id, name, logo_url, website_url,
                prize_text, sort_order, created_at, updated_at
      `,
      [
        id,
        input.name,
        input.logo_url,
        input.website_url,
        input.prize_text,
        input.sort_order,
      ]
    );

    return res.status(201).json({ success: true, sponsor: result.rows[0] });
  } catch (error) {
    console.error("createHackathonSponsor error:", error);
    return res.status(500).json({
      success: false,
      message: "Could not add sponsor.",
    });
  }
}

export async function updateHackathonSponsor(req, res) {
  try {
    const { id, sponsorId } = req.params;

    let input;
    try {
      input = cleanSponsorInput(req.body || {}, { partial: true });
    } catch (validationError) {
      return res.status(400).json({
        success: false,
        message: validationError.message,
      });
    }

    if (Object.keys(input).length === 0) {
      return res.status(400).json({
        success: false,
        message: "Nothing to update.",
      });
    }

    const hackathon = await loadHackathon(id);
    if (!hackathon) {
      return res.status(404).json({
        success: false,
        message: "Hackathon not found",
      });
    }
    if (!canManage(req, hackathon)) {
      return res.status(403).json({
        success: false,
        message: "Only this event's organizer can manage its sponsors.",
      });
    }

    const fields = Object.keys(input);
    const assignments = fields
      .map((field, index) => `${field} = $${index + 1}`)
      .join(", ");

    const result = await pool.query(
      `
      UPDATE hackathon_sponsors
      SET ${assignments}, updated_at = NOW()
      WHERE id = $${fields.length + 1} AND hackathon_id = $${fields.length + 2}
      RETURNING id, hackathon_id, name, logo_url, website_url,
                prize_text, sort_order, created_at, updated_at
      `,
      [...fields.map((field) => input[field]), sponsorId, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Sponsor not found",
      });
    }

    return res.json({ success: true, sponsor: result.rows[0] });
  } catch (error) {
    console.error("updateHackathonSponsor error:", error);
    return res.status(500).json({
      success: false,
      message: "Could not update sponsor.",
    });
  }
}

export async function deleteHackathonSponsor(req, res) {
  try {
    const { id, sponsorId } = req.params;

    const hackathon = await loadHackathon(id);
    if (!hackathon) {
      return res.status(404).json({
        success: false,
        message: "Hackathon not found",
      });
    }
    if (!canManage(req, hackathon)) {
      return res.status(403).json({
        success: false,
        message: "Only this event's organizer can manage its sponsors.",
      });
    }

    const result = await pool.query(
      `DELETE FROM hackathon_sponsors WHERE id = $1 AND hackathon_id = $2`,
      [sponsorId, id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Sponsor not found",
      });
    }

    return res.json({ success: true, message: "Sponsor removed." });
  } catch (error) {
    console.error("deleteHackathonSponsor error:", error);
    return res.status(500).json({
      success: false,
      message: "Could not remove sponsor.",
    });
  }
}
