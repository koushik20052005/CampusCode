import React, { useEffect, useState } from "react";
import { API_BASE_URL } from "./api";
import "./PartnerPanel.css";

async function partnerFetch(path, options = {}) {
  const token = localStorage.getItem("partnerToken");
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(options.headers || {}) },
  });
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (!res.ok) { const e = new Error(data?.message || `Request failed (${res.status})`); e.requiresTotp = !!data?.requiresTotp; throw e; }
  return data;
}

export default function PartnerPanel() {
  const [partner, setPartner] = useState(null);
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState("");
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(!!localStorage.getItem("partnerToken"));

  async function loadDashboard() {
    const me = await partnerFetch("/partners/me");
    setPartner(me.partner);
    const s = await partnerFetch("/partners/me/students");
    setStudents(s.students || []);
  }

  useEffect(() => {
    if (!localStorage.getItem("partnerToken")) return;
    loadDashboard().catch(() => { localStorage.removeItem("partnerToken"); }).finally(() => setChecking(false));
  }, []);

  async function onLogin(e) {
    e.preventDefault();
    setError(""); setLoading(true);
    try {
      const data = await partnerFetch("/partners/login", {
        method: "POST",
        body: JSON.stringify({ login: login.trim(), password, totp: totp.trim() }),
      });
      localStorage.setItem("partnerToken", data.token);
      await loadDashboard();
    } catch (err) {
      setError(err.requiresTotp
        ? "Password accepted, but the 2FA code is invalid. Open Google Authenticator and enter the current 6-digit CampusCode code."
        : err.message);
    } finally { setLoading(false); }
  }

  function logout() { localStorage.removeItem("partnerToken"); setPartner(null); setStudents([]); }

  if (checking) return <div className="partner-wrap"><p className="partner-muted">Loading partner panel…</p></div>;

  if (!partner) {
    return (
      <div className="partner-wrap">
        <form className="partner-card partner-login" onSubmit={onLogin}>
          <div className="partner-brand">CampusCode</div>
          <h1>Partner Login</h1>
          <p className="partner-muted">For official partners only. Use the Partner ID or email given by the CampusCode organizer — this is not the student login.</p>
          <label>Partner ID or Email
            <input value={login} onChange={(e) => setLogin(e.target.value)} placeholder="CC-PARTNER-XXXXXX or you@company.in" autoComplete="username" required />
          </label>
          <label>Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
          </label>
          <label>2FA Code (Google Authenticator)
            <input value={totp} onChange={(e) => setTotp(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="6-digit code" inputMode="numeric" autoComplete="one-time-code" required />
          </label>
          {error && <div className="partner-error">{error}</div>}
          <button className="partner-btn" disabled={loading}>{loading ? "Signing in…" : "Sign in to Partner Panel"}</button>
          <p className="partner-muted small">First time? Add the 2FA key shared by CampusCode in Google Authenticator, then enter the 6-digit code it shows.</p>
        </form>
      </div>
    );
  }

  const q = search.trim().toLowerCase();
  const filtered = q ? students.filter((s) => [s.student_name, s.email, s.cc_id, s.college_name, s.team_name].join(" ").toLowerCase().includes(q)) : students;

  return (
    <div className="partner-wrap wide">
      <header className="partner-hero">
        {partner.logoUrl && <img src={partner.logoUrl} alt={partner.name} className="partner-logo" />}
        <div>
          <div className="partner-brand light">CampusCode · {partner.category} Partner</div>
          <h1>Thank you for partnering, {partner.name}</h1>
          <p>Welcome, {partner.accountName}. One big step changes a student's future.</p>
          <p className="partner-assigned">Assigned event: <b>{partner.assignedEvent?.title || "—"}</b> · Upcoming planning hackathons: {partner.upcomingPlanning ?? 1}</p>
        </div>
        <button className="partner-btn ghost" onClick={logout}>Log out</button>
      </header>

      <section className="partner-card">
        <h2>Your Contribution</h2>
        {partner.contribution && <p>{partner.contribution}</p>}
        <ul className="partner-prizes">{(partner.prizes || []).map((p, i) => <li key={i}>{p}</li>)}</ul>
      </section>

      <section className="partner-card">
        <div className="partner-row">
          <h2>Registered Students ({students.length})</h2>
          <input className="partner-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search team, name, email, CC ID, college…" />
        </div>
        <div className="partner-table-wrap">
          <table className="partner-table">
            <thead><tr><th>Team</th><th>Student</th><th>Email</th><th>CC ID</th><th>College</th><th>Status</th></tr></thead>
            <tbody>
              {filtered.map((s, i) => (
                <tr key={i}><td>{s.team_name || "—"}</td><td>{s.student_name}</td><td>{s.email}</td><td><code>{s.cc_id}</code></td><td>{s.college_name || "—"}</td><td>{s.status}</td></tr>
              ))}
              {!filtered.length && <tr><td colSpan="6">No students found.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
