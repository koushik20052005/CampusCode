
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
  ["submissions", "Submissions", "▦"],
  ["contribution", "Your Contribution", "♥"],
  ["rounds", "Rounds", "◐"],
  ["leaderboard", "Leaderboard", "★"],
  ["mou", "MoU", "▤"],
  ["profile", "Profile", "●"],
];
const PAGE_SIZE = 50;

function SlashLogo({ size = 40 }) {
  return (
    <span className="cc-slashes" style={{ width: size, height: size }} aria-hidden="true">
      <i className="s1" /><i className="s2" /><i className="s3" />
    </span>
  );
}
function PortalBrand({ compact = false }) {
  return (
    <div className={`portal-brand ${compact ? "compact" : ""}`}>
      <SlashLogo size={compact ? 34 : 44} />
      <div><b>CampusCode</b><span>Partner Portal</span></div>
    </div>
  );
}
function CountUp({ value }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let raf; const start = performance.now(); const dur = 900;
    const tick = (t) => { const k = Math.min(1, (t - start) / dur); setN(Math.round(value * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{n.toLocaleString("en-IN")}</>;
}
const MEDALS = [["🥇", "1st Place", "gold"], ["🥈", "2nd Place", "silver"], ["🥉", "3rd Place", "bronze"]];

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
  const [subs, setSubs] = useState([]);
  const [subCounts, setSubCounts] = useState({ 1: 0, 2: 0, 3: 0 });
  const [subRound, setSubRound] = useState(1);
  const [subSearch, setSubSearch] = useState("");
  const [subLoading, setSubLoading] = useState(false);
  const [subError, setSubError] = useState("");
  const [selectedSub, setSelectedSub] = useState(null);
  const [mou, setMou] = useState(null);
  const [mouMsg, setMouMsg] = useState("");
  const [mouBusy, setMouBusy] = useState(false);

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

  useEffect(() => {
    if (!partner || section !== "submissions") return;
    const t = setTimeout(() => {
      setSubLoading(true); setSubError("");
      partnerFetch(`/partners/me/submissions?round=${subRound}&limit=50&search=${encodeURIComponent(subSearch.trim())}`)
        .then((d) => { setSubs(d.submissions || []); if (d.counts) setSubCounts(d.counts); })
        .catch((e) => setSubError(e.message))
        .finally(() => setSubLoading(false));
    }, 300);
    return () => clearTimeout(t);
  }, [partner, section, subRound, subSearch]);

  useEffect(() => {
    if (!partner || section !== "mou") return;
    partnerFetch("/partners/me/mou").then(setMou).catch((e) => setMouMsg(e.message));
  }, [partner, section]);

  async function uploadSignedMou(file) {
    if (!file) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) { setMouMsg("Only PDF files are allowed."); return; }
    if (file.size > 10 * 1024 * 1024) { setMouMsg("PDF must be 10MB or smaller."); return; }
    setMouBusy(true); setMouMsg("");
    try {
      const token = localStorage.getItem("partnerToken");
      const res = await fetch(`${API_BASE_URL}/partners/me/mou/upload`, { method: "POST", headers: { "Content-Type": "application/pdf", "x-file-name": file.name, Authorization: `Bearer ${token}` }, body: file });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.message || "Upload failed.");
      setMou({ status: "SIGNED_UPLOADED", signed: data.signed }); setMouMsg("Signed MoU uploaded ✓");
    } catch (e) { setMouMsg(e.message); } finally { setMouBusy(false); }
  }
  async function downloadSignedMou() {
    const token = localStorage.getItem("partnerToken");
    const res = await fetch(`${API_BASE_URL}/partners/me/mou/signed`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) { setMouMsg("Signed MoU not uploaded yet."); return; }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a"); a.href = url; a.download = mou?.signed?.file_name || "signed-mou.pdf"; a.click(); URL.revokeObjectURL(url);
  }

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
      <div className="partner-wrap partner-login-wrap">
        <div className="partner-login-shell anim-in">
          <div className="partner-login-visual">
            <img src="/arena-students.webp" alt="Students building at a CampusCode hackathon" />
            <div className="partner-login-overlay">
              <PortalBrand />
              <div className="partner-login-quote">
                <h2>One big step changes a student's future.</h2>
                <p>Thank you for partnering with CampusCode — your assigned hackathon, students and impact, all in one portal.</p>
                <span>BUILD. COMPETE. SHIP. — CAMPUSCODE</span>
              </div>
            </div>
          </div>
          <form className="partner-login-form" onSubmit={onLogin}>
            <PortalBrand compact />
            <h1>Partner Login</h1>
            <p className="partner-muted">For official partners only. Use the Partner ID or email given by the CampusCode organizer — this is not the student login.</p>
            <label>Partner ID or Email<input value={login} onChange={(e) => setLogin(e.target.value)} placeholder="CC-PARTNER-XXXXXX or you@company.in" autoComplete="username" required /></label>
            <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></label>
            <label>2FA Code (Google Authenticator)<input value={totp} onChange={(e) => setTotp(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="6-digit code" inputMode="numeric" autoComplete="one-time-code" required /></label>
            {error && <div className="partner-error">{error}</div>}
            <button className="partner-btn partner-login-btn" disabled={loading}>{loading ? "Signing in…" : "Sign in to Partner Portal →"}</button>
            <p className="partner-muted small">First time? Add the 2FA key shared by CampusCode in Google Authenticator, then enter the 6-digit code it shows.</p>
          </form>
        </div>
        <footer className="partner-foot"><SlashLogo size={20} /> CampusCode Partner Portal · Build. Compete. Ship.</footer>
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

  const prizes = partner.prizes || [];
  const contribution = (
    <section className="partner-card anim-in">
      <div className="partner-card-head"><div><span className="partner-eyebrow">Your impact</span><h2>Your Contribution</h2></div><span className="partner-chip">{partner.category} Sponsor</span></div>
      {partner.contribution && <p className="partner-contrib-text">{partner.contribution}</p>}
      <div className="prize-grid">
        {prizes.slice(0, 3).map((p, i) => (
          <article key={i} className={`prize-card ${MEDALS[i][2]}`} style={{ animationDelay: `${i * 0.12}s` }}>
            <div className="prize-medal">{MEDALS[i][0]}</div>
            <span className="prize-place">{MEDALS[i][1]} Team</span>
            <p>{String(p).replace(/^\d+(st|nd|rd|th) Place Team:\s*/i, "")}</p>
          </article>
        ))}
      </div>
      {prizes.length > 3 && <div className="prize-extras">{prizes.slice(3).map((p, i) => <span key={i} className="partner-chip soft">✦ {p}</span>)}</div>}
      <blockquote className="partner-quote">“Thanks for partnering. One big step changes a student's future.”<span>— Team CampusCode</span></blockquote>
    </section>
  );

  const fmtDate = (v) => v ? new Date(v).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "—";
  const subSnippet = (x) => (x.problem_statement || x.project_description || x.pdf_file_name || x.github_url || x.demo_url || "Submission received").replace(/\s+/g, " ").slice(0, 140);
  const breakdown = (x) => [["Theme", x.theme_fit_score, 30], ["Innovation", x.innovation_score, 25], ["Feasibility", x.feasibility_score, 25], ["Clarity", x.clarity_score, 20]].filter(([, v]) => v !== null && v !== undefined);
  const linkRow = (label, url) => url ? <p key={label} className="ps-link"><b>{label}:</b> <a href={url} target="_blank" rel="noreferrer">{url} ↗</a></p> : null;

  const submissionsView = selectedSub ? (
    <section className="partner-card anim-in">
      <button className="partner-btn light" onClick={() => setSelectedSub(null)}>← Back to submissions</button>
      <div className="partner-card-head ps-detail-head">
        <div><span className="partner-eyebrow">Round {subRound} · {partner.assignedEvent?.title}</span><h2>{selectedSub.team_name}</h2>
        <p className="partner-muted">Submitted {fmtDate(selectedSub.submitted_at)} · {(selectedSub.members || []).length} members</p></div>
        <div className="ps-score-box"><b>{selectedSub.ai_score !== null && selectedSub.ai_score !== undefined ? Math.round(Number(selectedSub.ai_score)) : "—"}</b><span>{subRound === 3 ? "SCORE" : "AI SCORE"}</span></div>
      </div>
      {(selectedSub.problem_statement || selectedSub.project_description) && (<><h3 className="ps-h">{subRound === 1 ? "Problem & Solution" : "Project Description"}</h3><p className="ps-body">{selectedSub.problem_statement || selectedSub.project_description}</p></>)}
      {linkRow("GitHub", selectedSub.github_url)}{linkRow("Live Demo", selectedSub.demo_url)}{linkRow(subRound === 2 ? "PPT / PDF" : "PDF", selectedSub.pdf_url)}
      {selectedSub.pdf_file_name && <p className="ps-link"><b>File:</b> {selectedSub.pdf_file_name}</p>}
      <h3 className="ps-h">Team Members</h3>
      <div className="ps-members">{(selectedSub.members || []).map((m, i) => <span key={i} className="partner-chip soft">{m.name}{m.cc_id ? ` · ${m.cc_id}` : ""}{m.role === "LEADER" ? " · Leader" : ""}</span>)}</div>
      {breakdown(selectedSub).length > 0 && (<><h3 className="ps-h">AI Evaluation</h3><div className="ps-breakdown">{breakdown(selectedSub).map(([k, v, max]) => <article key={k}><span>{k}</span><b>{v}/{max}</b></article>)}</div></>)}
      {selectedSub.ai_feedback && (<><h3 className="ps-h">AI Feedback</h3><p className="ps-body">{selectedSub.ai_feedback}</p></>)}
    </section>
  ) : (
    <section className="partner-card anim-in">
      <div className="partner-card-head"><div><span className="partner-eyebrow">{partner.assignedEvent?.title} · Read-only</span><h2>Submissions</h2></div>
      <input className="partner-search" value={subSearch} onChange={(e) => setSubSearch(e.target.value)} placeholder="Search team…" /></div>
      <div className="ps-rounds">{[[1, "Round 1 · Idea"], [2, "Round 2 · PPT / Prototype"], [3, "Round 3 · Demo"]].map(([r, label]) => (
        <button key={r} className={subRound === r ? "active" : ""} onClick={() => setSubRound(r)}>{label}<span>{subCounts[r] ?? 0} teams</span></button>))}</div>
      {subError && <div className="partner-error">{subError}</div>}
      {subLoading ? <p className="partner-muted">Loading submissions…</p> : !subs.length ? (
        <div className="empty-state"><div className="empty-icon">▦</div><p>No Round {subRound} submissions yet{subSearch ? " for this search" : ""}.</p></div>
      ) : (
        <div className="ps-list">{subs.map((x) => (
          <button key={x.id} className="ps-card" onClick={() => setSelectedSub(x)}>
            <div className="ps-card-main"><b>{x.team_name}</b><p>{subSnippet(x)}</p><small>{(x.members || []).length} members · Submitted {fmtDate(x.submitted_at)}</small></div>
            <div className="ps-score-box small"><b>{x.ai_score !== null && x.ai_score !== undefined ? Math.round(Number(x.ai_score)) : "—"}</b><span>{subRound === 3 ? "SCORE" : "AI SCORE"}</span></div>
          </button>))}</div>
      )}
      <p className="partner-muted small">Showing up to 50 teams. Click a team to view the full submission.</p>
    </section>
  );

  return (
    <div className="partner-shell">
      <aside className={`partner-sidebar ${menuOpen ? "open" : ""}`}>
        <PortalBrand compact />
        <div className="partner-side-divider" />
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
          <SlashLogo size={26} /><b>CampusCode Partner Portal</b><span className="topbar-section">{NAV.find(([id]) => id === section)?.[1]}</span>
          <span>{partner.name}</span>
        </div>

        <header className="partner-hero">
          {partner.logoUrl && <img src={partner.logoUrl} alt={partner.name} className="partner-logo" />}
          <div>
            <div className="partner-brand light">CampusCode Partner Portal · {partner.category} Partner</div>
            <h1>Thank you for partnering, {partner.name}</h1>
            <p>Welcome, {partner.accountName}. One big step changes a student's future.</p>
            <p className="partner-assigned">Assigned event: <b>{partner.assignedEvent?.title || "—"}</b> · Upcoming planning hackathons: {partner.upcomingPlanning ?? 1}</p>
          </div>
        </header>

        {section === "overview" && (
          <>
            <div className="partner-stats">
              {[["🎓", students.length, "Registered students"], ["👥", teams, "Teams"], ["🏫", colleges, "Colleges"], ["🚀", partner.upcomingPlanning ?? 1, "Upcoming planning"]].map(([icon, val, label], i) => (
                <div key={label} className="partner-stat anim-in" style={{ animationDelay: `${i * 0.08}s` }}><span className="stat-icon">{icon}</span><b><CountUp value={val} /></b><span>{label}</span></div>
              ))}
            </div>
            {contribution}
            <section className="partner-card"><h2>Students preview</h2><p className="partner-muted">Full list with search is in Students &amp; Teams.</p><button className="partner-btn" onClick={() => go("students")}>Open Students &amp; Teams →</button></section>
          </>
        )}
        {section === "students" && studentsTable}
        {section === "submissions" && submissionsView}
        {section === "contribution" && contribution}
        {section === "rounds" && (
          <section className="partner-card anim-in"><div className="partner-card-head"><div><span className="partner-eyebrow">{partner.assignedEvent?.title}</span><h2>Rounds</h2></div></div>
            <div className="round-grid">{[["1", "Idea", "Problem + solution pitch"], ["2", "PPT / Prototype", "Build the first version"], ["3", "Demo", "Ship it live"]].map(([n, t, d], i) => (
              <article key={n} className="round-card anim-in" style={{ animationDelay: `${i * 0.1}s` }}><span className="round-num">{n}</span><h3>{t}</h3><p>{d}</p></article>))}
            </div>
            <p className="partner-muted">Round dates and submissions are shared by the CampusCode organizer for your assigned event.</p></section>
        )}
        {section === "leaderboard" && (
          <section className="partner-card anim-in"><div className="partner-card-head"><div><span className="partner-eyebrow">{partner.assignedEvent?.title}</span><h2>Leaderboard</h2></div><span className="partner-chip soft">★ Coming soon</span></div>
            <div className="empty-state"><div className="empty-icon">🏆</div><p>Leaderboard appears here after round results are published.</p></div></section>
        )}
        {section === "mou" && (
          <section className="partner-card anim-in">
            <div className="partner-card-head"><div><span className="partner-eyebrow">Agreement</span><h2>MoU &amp; Agreement</h2></div>
            <span className={`partner-chip ${mou?.status === "SIGNED_UPLOADED" ? "" : "warn"}`}>{mou?.status === "SIGNED_UPLOADED" ? "✓ Signed uploaded" : "◐ Pending signature"}</span></div>
            <div className="mou-status"><div className="mou-icon">▤</div><div>
              <b>{mou?.status === "SIGNED_UPLOADED" ? "Signed MoU received" : "Your MoU is ready to sign"}</b>
              <p>{mou?.signed ? `${mou.signed.file_name} · uploaded ${new Date(mou.signed.uploaded_at).toLocaleString("en-IN")}` : `Download the MoU, sign it, and re-upload the signed PDF for ${partner.assignedEvent?.title}.`}</p></div></div>
            <div className="mou-steps">
              {[["1", "Download MoU", "CampusCode × NexusCode MoU PDF"], ["2", "Sign it", "Sign on the signature space"], ["3", "Re-upload signed PDF", "PDF only, max 10MB"]].map(([n, t, d], i) => (
                <article key={n} className={`mou-step ${i === 0 ? "current" : ""} anim-in`} style={{ animationDelay: `${i * 0.1}s` }}><span>{n}</span><h3>{t}</h3><p>{d}</p></article>))}
            </div>
            <div className="mou-actions">
              <a className="partner-btn" href="/campuscode-nexuscode-mou.pdf" download="CampusCode-NexusCode-MoU.pdf">⬇ Download MoU</a>
              <label className="partner-btn light mou-upload">{mouBusy ? "Uploading…" : mou?.status === "SIGNED_UPLOADED" ? "Re-upload signed PDF" : "⬆ Upload signed PDF"}
                <input type="file" accept="application/pdf,.pdf" hidden disabled={mouBusy} onChange={(e) => uploadSignedMou(e.target.files?.[0])} /></label>
              {mou?.status === "SIGNED_UPLOADED" && <button className="partner-btn light" onClick={downloadSignedMou}>Download signed copy</button>}
            </div>
            {mouMsg && <p className="partner-muted">{mouMsg}</p>}
          </section>
        )}
        {section === "profile" && (
          <section className="partner-card anim-in">
            <div className="partner-card-head"><div><span className="partner-eyebrow">CampusCode Partner Portal</span><h2>Profile</h2></div><span className="partner-chip">{partner.category} Partner</span></div>
            <div className="profile-hero">
              {partner.logoUrl && <img src={partner.logoUrl} alt={partner.name} className="partner-logo" />}
              <div><h3>{partner.name}</h3><p>Welcome, {partner.accountName} — thanks for partnering with CampusCode.</p></div>
            </div>
            <div className="profile-grid">
              {[["Partner", partner.name], ["Account", partner.accountName], ["Category", `${partner.category} Partner`], ["Assigned event", partner.assignedEvent?.title || "—"], ["Upcoming planning", partner.upcomingPlanning ?? 1], ...(partner.websiteUrl ? [["Website", partner.websiteUrl]] : [])].map(([label, val], i) => (
                <article key={label} className="profile-field anim-in" style={{ animationDelay: `${i * 0.06}s` }}><span>{label}</span>{label === "Website" ? <a href={val} target="_blank" rel="noreferrer">{val} ↗</a> : <b>{val}</b>}</article>))}
            </div>
            <button className="partner-btn" onClick={logout}>Log out</button></section>
        )}
        <footer className="partner-foot"><SlashLogo size={20} /> CampusCode Partner Portal · Build. Compete. Ship.</footer>
      </div>
    </div>
  );
}
