
import React, { useEffect, useMemo, useState } from "react";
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

const NAV = [
  ["overview", "Overview", "◈"],
  ["students", "Students & Teams", "◎"],
  ["contribution", "Your Contribution", "♥"],
  ["rounds", "Rounds", "◐"],
  ["leaderboard", "Leaderboard", "★"],
  ["mou", "MoU", "▤"],
  ["profile", "Profile", "●"],
];
const PAGE_SIZE = 50;

export default function PartnerPanel() {
  const [partner, setPartner] = useState(null);
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [section, setSection] = useState("overview");
  const [menuOpen, setMenuOpen] = useState(false);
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
    e.preventDefault(); setError(""); setLoading(true);
    try {
      const data = await partnerFetch("/partners/login", { method: "POST", body: JSON.stringify({ login: login.trim(), password, totp: totp.trim() }) });
      localStorage.setItem("partnerToken", data.token);
      await loadDashboard();
    } catch (err) {
      setError(err.requiresTotp ? "Password accepted, but the 2FA code is invalid. Open Google Authenticator and enter the current 6-digit CampusCode code." : err.message);
    } finally { setLoading(false); }
  }
  function logout() { localStorage.removeItem("partnerToken"); setPartner(null); setStudents([]); }
  function go(id) { setSection(id); setMenuOpen(false); document.querySelector(".partner-main")?.scrollTo({ top: 0 }); }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? students.filter((s) => [s.student_name, s.email, s.cc_id, s.college_name, s.team_name].join(" ").toLowerCase().includes(q)) : students;
  }, [students, search]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const teams = useMemo(() => new Set(students.map((s) => (s.team_name || "").trim().toLowerCase()).filter(Boolean)).size, [students]);
  const colleges = useMemo(() => new Set(students.map((s) => (s.college_name || "").trim().toLowerCase()).filter(Boolean)).size, [students]);

  if (checking) return <div className="partner-wrap"><p className="partner-muted">Loading partner panel…</p></div>;

  if (!partner) {
    return (
      <div className="partner-wrap">
        <form className="partner-card partner-login" onSubmit={onLogin}>
          <div className="partner-brand">CampusCode</div>
          <h1>Partner Login</h1>
          <p className="partner-muted">For official partners only. Use the Partner ID or email given by the CampusCode organizer — this is not the student login.</p>
          <label>Partner ID or Email<input value={login} onChange={(e) => setLogin(e.target.value)} placeholder="CC-PARTNER-XXXXXX or you@company.in" autoComplete="username" required /></label>
          <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></label>
          <label>2FA Code (Google Authenticator)<input value={totp} onChange={(e) => setTotp(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="6-digit code" inputMode="numeric" autoComplete="one-time-code" required /></label>
          {error && <div className="partner-error">{error}</div>}
          <button className="partner-btn" disabled={loading}>{loading ? "Signing in…" : "Sign in to Partner Panel"}</button>
          <p className="partner-muted small">First time? Add the 2FA key shared by CampusCode in Google Authenticator, then enter the 6-digit code it shows.</p>
        </form>
      </div>
    );
  }

  const studentsTable = (
    <section className="partner-card">
      <div className="partner-row">
        <h2>Registered Students ({students.length})</h2>
        <input className="partner-search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search team, name, email, CC ID, college…" />
      </div>
      <div className="partner-table-wrap">
        <table className="partner-table">
          <thead><tr><th>Team</th><th>Student</th><th>Email</th><th>CC ID</th><th>College</th><th>Status</th></tr></thead>
          <tbody>
            {pageRows.map((s, i) => (
              <tr key={i}><td>{s.team_name || "—"}</td><td>{s.student_name}</td><td>{s.email}</td><td><code>{s.cc_id}</code></td><td>{s.college_name || "—"}</td><td>{s.status}</td></tr>
            ))}
            {!pageRows.length && <tr><td colSpan="6">No students found.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="partner-pager">
        <button className="partner-btn light" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Prev</button>
        <span>Page {page} of {pages} · showing {pageRows.length} of {filtered.length}</span>
        <button className="partner-btn light" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next →</button>
      </div>
    </section>
  );

  const contribution = (
    <section className="partner-card">
      <h2>Your Contribution</h2>
      {partner.contribution && <p>{partner.contribution}</p>}
      <ul className="partner-prizes">{(partner.prizes || []).map((p, i) => <li key={i}>{p}</li>)}</ul>
      <p className="partner-quote">“Thanks for partnering. One big step changes a student's future.”</p>
    </section>
  );

  return (
    <div className="partner-shell">
      <aside className={`partner-sidebar ${menuOpen ? "open" : ""}`}>
        <div className="partner-side-brand">
          {partner.logoUrl && <img src={partner.logoUrl} alt={partner.name} className="partner-logo small" />}
          <div><b>{partner.name}</b><span>{partner.category} Partner</span></div>
        </div>
        <div className="partner-assigned-box">
          <span>Assigned event</span>
          <b>{partner.assignedEvent?.title || "—"}</b>
          <small>Access limited to this hackathon only.</small>
        </div>
        <nav className="partner-nav">
          {NAV.map(([id, label, icon]) => (
            <button key={id} className={section === id ? "active" : ""} onClick={() => go(id)}><i>{icon}</i>{label}</button>
          ))}
        </nav>
        <button className="partner-nav-logout" onClick={logout}>⎋ Log out</button>
      </aside>
      {menuOpen && <div className="partner-scrim" onClick={() => setMenuOpen(false)} />}

      <div className="partner-main">
        <div className="partner-topbar">
          <button className="partner-burger" onClick={() => setMenuOpen(true)} aria-label="Open menu">☰</button>
          <b>{NAV.find(([id]) => id === section)?.[1]}</b>
          <span>{partner.name}</span>
        </div>

        <header className="partner-hero">
          {partner.logoUrl && <img src={partner.logoUrl} alt={partner.name} className="partner-logo" />}
          <div>
            <div className="partner-brand light">CampusCode · {partner.category} Partner</div>
            <h1>Thank you for partnering, {partner.name}</h1>
            <p>Welcome, {partner.accountName}. One big step changes a student's future.</p>
            <p className="partner-assigned">Assigned event: <b>{partner.assignedEvent?.title || "—"}</b> · Upcoming planning hackathons: {partner.upcomingPlanning ?? 1}</p>
          </div>
        </header>

        {section === "overview" && (
          <>
            <div className="partner-stats">
              <div className="partner-stat"><b>{students.length}</b><span>Registered students</span></div>
              <div className="partner-stat"><b>{teams}</b><span>Teams</span></div>
              <div className="partner-stat"><b>{colleges}</b><span>Colleges</span></div>
              <div className="partner-stat"><b>{partner.upcomingPlanning ?? 1}</b><span>Upcoming planning</span></div>
            </div>
            {contribution}
            <section className="partner-card"><h2>Students preview</h2><p className="partner-muted">Full list with search is in Students &amp; Teams.</p><button className="partner-btn" onClick={() => go("students")}>Open Students &amp; Teams →</button></section>
          </>
        )}
        {section === "students" && studentsTable}
        {section === "contribution" && contribution}
        {section === "rounds" && (
          <section className="partner-card"><h2>Rounds — {partner.assignedEvent?.title}</h2>
            <p>Round 1 · Idea</p><p>Round 2 · PPT / Prototype</p><p>Round 3 · Demo</p>
            <p className="partner-muted">Round dates and submissions are shared by the CampusCode organizer for your assigned event.</p></section>
        )}
        {section === "leaderboard" && (
          <section className="partner-card"><h2>Leaderboard</h2><p className="partner-muted">Leaderboard appears here after round results are published for {partner.assignedEvent?.title}.</p></section>
        )}
        {section === "mou" && (
          <section className="partner-card"><h2>MoU &amp; Agreement</h2><p>Status: <b>Awaiting signature</b></p>
            <p className="partner-muted">Organizer uploads the MoU draft, you sign and re-upload, organizer verifies. Contact CampusCode to complete your MoU.</p></section>
        )}
        {section === "profile" && (
          <section className="partner-card"><h2>Profile</h2>
            <p><b>Partner:</b> {partner.name}</p><p><b>Account:</b> {partner.accountName}</p>
            <p><b>Category:</b> {partner.category} Partner</p><p><b>Assigned event:</b> {partner.assignedEvent?.title}</p>
            {partner.websiteUrl && <p><b>Website:</b> {partner.websiteUrl}</p>}
            <button className="partner-btn" onClick={logout}>Log out</button></section>
        )}
        <footer className="partner-foot">CampusCode · Build. Compete. Ship.</footer>
      </div>
    </div>
  );
}
