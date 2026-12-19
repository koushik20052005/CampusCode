/* =========================================================
   zeptoMail.service.js — bulk transactional mail via
   ZeptoMail (Zoho) for participant announcements and
   credential mails. Brevo stays for OTP/outreach.

   Why HTTPS API instead of SMTP: Render blocks outbound
   SMTP ports (587/465 timeout) — same reason Brevo uses
   its HTTP API. The ZeptoMail "Send Mail Token" (the
   SMTP password) is also the API key.

   Env vars (Render → Environment):
     ZEPTO_SMTP_PASS  Send Mail Token from Zoho console
                      (Agents → agent → SMTP/API)
     ZEPTO_FROM       verified sender, e.g.
                      hello@campuscode.co.in
     ZEPTO_SMTP_HOST  smtp.zeptomail.in (kept for record;
                      API host derived: .in → api.zeptomail.in)
   ========================================================= */

const TOKEN = process.env.ZEPTO_SMTP_PASS || "";
const FROM = process.env.ZEPTO_FROM || "";
const HOST = process.env.ZEPTO_SMTP_HOST || "smtp.zeptomail.in";
const API_BASE = HOST.includes("zeptomail.in")
  ? "https://api.zeptomail.in"
  : "https://api.zeptomail.com";

export function isZeptoConfigured() {
  return Boolean(TOKEN && FROM);
}

export async function sendZeptoMail({ to, toName, subject, text, html }) {
  if (!isZeptoConfigured()) {
    return { sent: false, reason: "zepto_not_configured" };
  }
  try {
    const res = await fetch(`${API_BASE}/v1.1/email`, {
      method: "POST",
      headers: {
        Authorization: `Zoho-enczapikey ${TOKEN}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        from: { address: FROM, name: "CampusCode" },
        to: [{ email_address: { address: to, name: toName || to } }],
        subject,
        textbody: text || undefined,
        htmlbody: html || undefined,
      }),
      signal: AbortSignal.timeout(20000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg =
        data?.error?.message ||
        data?.message ||
        `ZeptoMail API error ${res.status}`;
      return { sent: false, reason: String(msg).slice(0, 300) };
    }
    return { sent: true, id: data?.data?.[0]?.message_id || null };
  } catch (err) {
    return { sent: false, reason: err.message };
  }
}
