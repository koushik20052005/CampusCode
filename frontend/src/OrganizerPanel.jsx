import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  ArrowRight,
  Award,
  Bell,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  Code2,
  Edit3,
  FolderGit2,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Save,
  Menu,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings2,
  Sparkles,
  Star,
  Trophy,
  UserCircle,
  Users,
  X,
  Zap,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import "./OrganizerPanel.css";
import { OrganizerPrizes } from "./components/Prizes";
import { OrganizerFeedback } from "./components/Feedback";
import { useLiveNotifications, NotificationToasts } from "./notifications";
import CampusCodeLoader from "./components/ui/CampusCodeLoader";

const API_BASE_URL =
  import.meta.env.VITE_API_URL || "http://localhost:5000/api";

const getToken = () =>
  localStorage.getItem("token") ||
  localStorage.getItem("campuscode_token") ||
  "";

const apiFetch = async (path, options = {}) => {
  const token = getToken();
  const headers = {
    ...(options.body instanceof FormData
      ? {}
      : { "Content-Type": "application/json" }),
    ...(options.headers || {}),
  };

  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => ({}));

  if (response.status === 401) {
    localStorage.removeItem("token");
    localStorage.removeItem("campuscode_token");
    throw new Error("Your session has expired. Please sign in again.");
  }

  if (!response.ok || data.success === false) {
    throw new Error(data.message || `Request failed (${response.status})`);
  }

  return data;
};

const arr = (data, ...keys) => {
  for (const key of keys) {
    if (Array.isArray(data?.[key])) return data[key];
  }
  return Array.isArray(data) ? data : [];
};

const dateText = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? String(value)
    : d.toLocaleDateString(undefined, {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
};

const statusClass = (status = "") =>
  String(status).toUpperCase().replace(/\s+/g, "-");

const COMPLETED_STATUSES = new Set([
  "COMPLETED",
  "COMPLETE",
  "FINISHED",
  "CLOSED",
  "ARCHIVED",
]);

const isCompletedStatus = (status) =>
  COMPLETED_STATUSES.has(String(status || "").trim().toUpperCase());

const dedupeHackathons = (items = []) => {
  const map = new Map();

  for (const item of Array.isArray(items) ? items : []) {
    const id = String(item?.id || item?.hackathon_id || "");
    if (!id) continue;

    const existing = map.get(id);
    map.set(
      id,
      existing
        ? { ...existing, ...item }
        : item
    );
  }

  return [...map.values()];
};

const isHackathonCompleted = (hackathon) =>
  isCompletedStatus(hackathon?.status) ||
  Number(hackathon?.current_round) === 4 ||
  Boolean(hackathon?.completed_at || hackathon?.completedAt);

const NAV = [
  ["dashboard", "Dashboard", LayoutDashboard],
  ["hackathons", "My Hackathons", Trophy],
  ["create", "Create Hackathon", Plus],
  ["quiz", "Quiz Builder", CheckCircle2],
  ["quiz-manager", "Quiz Manager", ClipboardCheck],
  ["rounds", "Rounds & Schedule", Clock3],
  ["invite-codes", "Invite Codes", Code2],
  ["participants", "Participants", Users],
  ["adaption", "Adaption", Award],
  ["mail-dashboard", "Mail Dashboard", Send],
  ["partners", "Partners / Sponsors", Award],
  ["teams", "Teams", Users],
  ["submissions", "Submissions", Send],
  ["rulebot", "RuleBot", Sparkles],
  ["leaderboard", "Leaderboard", Trophy],
  ["certificates", "Certificates", Award],
  ["prizes", "Prizes", Trophy],
  ["feedback", "Feedback", Star],
  ["result-request", "Result Approval", AlertCircle],
  ["notifications", "Notifications", Bell],
  ["profile", "Profile", UserCircle],
];

function OrganizerPanel({
  section = "dashboard",
  navigate,
  sidebarOpen,
  setSidebarOpen,
  user,
  onLogout,
}) {
  // Organizer panel scrolls via the document (its .organizer-main has
  // no internal scroll container, unlike the student panel which
  // scrolls inside .student-main). But StudentPanel.css sets
  // `html, body { overflow: hidden }` globally, and the auth page's
  // identical override is restored on unmount — so after login the
  // organizer panel inherits overflow:hidden and wheel/keyboard
  // cannot scroll it. Same mount-effect pattern as LandingPage.jsx /
  // ArenaAuth.jsx: inline overflow-y:auto while mounted, restore on
  // cleanup.
  useEffect(() => {
    const el = document.documentElement;
    const body = document.body;
    const prevElOverflowY = el.style.overflowY;
    const prevBodyOverflowY = body.style.overflowY;
    el.style.overflowY = 'auto';
    body.style.overflowY = 'auto';
    window.scrollTo(0, 0);
    return () => {
      el.style.overflowY = prevElOverflowY;
      body.style.overflowY = prevBodyOverflowY;
    };
  }, []);

  const [dashboard, setDashboard] = useState(null);
  const [hackathons, setHackathons] = useState([]);
  const [selectedId, setSelectedId] = useState(() => {
    try {
      return localStorage.getItem("campuscode_org_hackathon") || "";
    } catch {
      return "";
    }
  });
  // v6.9.5: persist organizer hackathon selection across reloads
  useEffect(() => {
    try {
      if (selectedId) localStorage.setItem("campuscode_org_hackathon", selectedId);
    } catch {}
  }, [selectedId]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [workspaceId, setWorkspaceId] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const { unread, toasts, clearBadge, dismissToast } = useLiveNotifications();

  const go = (next) => {
    setMessage("");
    setError("");
    navigate?.(next);
    setSidebarOpen?.(false);
  };

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await apiFetch("/dashboard/organizer");
      const list = dedupeHackathons(arr(data, "hackathons", "events", "data"));
      setDashboard(data);
      setHackathons(list);
      setSelectedId((current) => {
        if (current && list.some((h) => String(h.id) === String(current))) {
          return current;
        }
        return String(list[0]?.id || "");
      });
    } catch (e) {
      setDashboard(null);
      setHackathons([]);
      setError(e.message || "Failed to load organizer data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const refreshOrganizer = async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      window.setTimeout(() => setRefreshing(false), 850);
    }
  };

  const selected =
    hackathons.find((h) => String(h.id) === String(selectedId)) ||
    hackathons[0] ||
    null;

  const stats = dashboard?.stats || {};

  // Quiz Manager (v6.22, extended v6.23): a selected quiz has no
  // rounds, round submissions or round results — bounce the
  // organizer to Quiz Manager instead of leaving them on a dead
  // section. Certificates is quiz-aware since v6.26, so it stays.
  useEffect(() => {
    if (selected?.event_type === "quiz" && ["rounds", "submissions", "result-request", "leaderboard"].includes(section)) {
      navigate("quiz-manager");
    }
  }, [selected?.event_type, section]);

  const run = async (fn, success) => {
    setError("");
    setMessage("");
    try {
      await fn();
      if (success) setMessage(success);
      await load();
    } catch (e) {
      setError(e.message || "Something went wrong.");
    }
  };

  return (
    <div className="organizer-page">
      <div className="org-bg">
        <span className="org-orb orb-one" />
        <span className="org-orb orb-two" />
        <span className="org-grid" />
      </div>

      {sidebarOpen && (
        <button
          className="org-mobile-backdrop"
          onClick={() => setSidebarOpen?.(false)}
          aria-label="Close menu"
        />
      )}

      <OrganizerSidebar
        section={section}
        navigate={go}
        open={sidebarOpen}
        onClose={() => setSidebarOpen?.(false)}
        user={user}
        onLogout={onLogout}
        selectedEventType={selected?.event_type}
      />

      <div className="organizer-main">
        <OrganizerTopbar
          user={user}
          onMenu={() => setSidebarOpen?.(true)}
          onLogout={onLogout}
          unread={unread}
          onNotifications={() => { clearBadge(); go("notifications"); }}
          onRefresh={refreshOrganizer}
          refreshing={refreshing}
        />
        <NotificationToasts toasts={toasts} onDismiss={dismissToast} />

        <main className="organizer-content">
          <OrganizerHero
            section={section}
            user={user}
            onCreate={() => go("create")}
          />

          {error && (
            <AlertBox type="error" message={error} onClose={() => setError("")} />
          )}
          {message && (
            <AlertBox
              type="success"
              message={message}
              onClose={() => setMessage("")}
            />
          )}

          <div className="org-view" key={workspaceId ? "workspace" : section}>
          {workspaceId ? (
            <Workspace
              hackathon={hackathons.find(
                (h) => String(h.id) === String(workspaceId)
              )}
              onBack={() => setWorkspaceId("")}
              onNavigate={go}
            />
          ) : (
            <>
              {section === "dashboard" && (
                <Dashboard
                  user={user}
                  stats={stats}
                  current={dashboard?.current_hackathon || selected}
                  hackathons={hackathons}
                  onRefresh={load}
                  onNavigate={go}
                />
              )}

              {section === "hackathons" && (
                <Hackathons
                  hackathons={hackathons}
                  selectedId={selectedId}
                  setSelectedId={setSelectedId}
                  onRefresh={load}
                  onCreate={() => go("create")}
                  onOpenWorkspace={(id) => setWorkspaceId(String(id))}
                  onEdit={() => go("create")}
                  onRun={run}
                />
              )}

              {section === "create" && (
                <CreateHackathon
                  onCancel={() => go("hackathons")}
                  onCreate={async (form) => {
                    await apiFetch("/hackathons", {
                      method: "POST",
                      body: JSON.stringify(form),
                    });
                    await load();
                    go("hackathons");
                    setMessage("Hackathon created as a draft.");
                  }}
                />
              )}

              {section === "quiz" && (
                <QuizBuilder hackathons={hackathons} />
              )}

              {section === "quiz-manager" && (
                <QuizManager hackathons={hackathons} onRefresh={load} />
              )}

              {section === "rounds" && selected?.event_type !== "quiz" && (
                <Rounds
                  hackathon={selected}
                  hackathons={hackathons}
                  selectedId={selectedId}
                  setSelectedId={setSelectedId}
                  onRefresh={load}
                  onGoLive={() => run(() => apiFetch(`/hackathons/${selected?.id}/status`, { method: "PATCH", body: JSON.stringify({ status: "LIVE" }) }), "Hackathon is now LIVE.")}
                />
              )}

              {section === "invite-codes" && (
                <InviteCodes hackathon={selected?.event_type === "quiz" ? null : selected} hackathons={hackathons} selectedId={selectedId} setSelectedId={setSelectedId} onRefresh={load} />
              )}

              {section === "participants" && (
                <Participants
                  hackathon={selected}
                  hackathons={hackathons}
                  selectedId={selectedId}
                  setSelectedId={setSelectedId}
                />
              )}

              {section === "adaption" && (
                <AdaptionOrganizer
                  hackathon={selected}
                  hackathons={hackathons}
                  selectedId={selectedId}
                  setSelectedId={setSelectedId}
                />
              )}

              {section === "mail-dashboard" && (
                <MailDashboard hackathon={selected} hackathons={hackathons} selectedId={selectedId} setSelectedId={setSelectedId} />
              )}

              {section === "teams" && (
                <Teams
                  hackathon={selected}
                  hackathons={hackathons}
                  selectedId={selectedId}
                  setSelectedId={setSelectedId}
                />
              )}

              {section === "submissions" && selected?.event_type !== "quiz" && (
                <OrganizerSubmissions
                  hackathon={selected}
                  hackathons={hackathons}
                  selectedId={selectedId}
                  setSelectedId={setSelectedId}
                />
              )}

              {section === "rulebot" && (
                <RuleBot
                  hackathons={hackathons}
                  selectedId={selectedId}
                  setSelectedId={setSelectedId}
                />
              )}

              {section === "leaderboard" && (
                <Leaderboard
                  hackathons={hackathons}
                  selectedId={selectedId}
                  setSelectedId={setSelectedId}
                />
              )}

              {section === "certificates" && (
                <Certificates
                  hackathon={selected}
                  hackathons={hackathons}
                  selectedId={selectedId}
                  setSelectedId={setSelectedId}
                />
              )}

              {section === "prizes" && (
                <OrganizerPrizes hackathonId={selectedId} />
              )}

              {section === "feedback" && (
                <OrganizerFeedback hackathonId={selectedId} />
              )}

              {section === "result-request" && (
                <ResultRequest
                  hackathons={hackathons}
                  selectedId={selectedId}
                  setSelectedId={setSelectedId}
                />
              )}

              {section === "notifications" && <Notifications />}

              {section === "partners" && <PartnersSponsors hackathons={hackathons} />}
              {section === "profile" && <Profile user={user} />}
            </>
          )}
          </div>
        </main>
      </div>
    </div>
  );
}

function OrganizerSidebar({ section, navigate, open, onClose, user, onLogout, selectedEventType }) {
  return (
    <aside className={`org-sidebar ${open ? "is-open" : ""}`}>
      {/* v6.28 — small arrow on the drawer edge: one tap closes it on mobile */}
      <button className="org-sidebar-close" onClick={onClose} aria-label="Close sidebar">‹</button>
      <div className="org-brand-row">
        <button className="org-brand" onClick={() => navigate("dashboard")}>
          {/* v6.13.1 — logo matches the loading animation: #f4f7fb, #10b981, #10b981 */}
          <svg
            className="org-logo-svg"
            viewBox="0 0 48 48"
            aria-label="CampusCode"
            role="img"
          >
            <g transform="skewX(-14)">
              <rect x="8" y="11" width="9" height="26" fill="#94a3b8" />
              <rect x="20" y="11" width="9" height="26" fill="#10b981" />
              <rect x="32" y="11" width="9" height="26" fill="#10b981" />
            </g>
          </svg>
          <span>
            <strong>
              Campus<span>Code</span>
            </strong>
            <small>Organizer Console</small>
          </span>
        </button>
        <button className="org-close-mobile" onClick={() => navigate(section)}>
          <X size={18} />
        </button>
      </div>

      <div className="org-user-card">
        <div className="org-avatar">
          {(user?.name || "Organizer").slice(0, 1).toUpperCase()}
        </div>
        <div>
          <b>{user?.name || "Organizer"}</b>
          <span>{user?.role || "ORGANIZER"}</span>
        </div>
      </div>

      <div className="org-nav-scroll">
        <p className="org-nav-label">Workspace</p>
        {NAV.filter(([key]) => {
          // A selected quiz has no hackathon flows: hide Rounds,
          // round Submissions, Result Approval and the round
          // Leaderboard; Quiz Manager covers quiz results and
          // Certificates is quiz-aware since v6.26, so it stays.
          if (selectedEventType !== "quiz") return true;
          return !["rounds", "submissions", "result-request", "leaderboard"].includes(key);
        }).map(([key, label, Icon]) => (
          <button
            key={key}
            onClick={() => navigate(key)}
            className={`org-nav-item ${section === key ? "active" : ""}`}
          >
            <span className="org-nav-icon">
              <Icon size={16} />
            </span>
            <span>{label}</span>
            {section === key && <ChevronRight size={13} className="nav-arrow" />}
          </button>
        ))}
      </div>

      <div className="org-sidebar-bottom">
        <button onClick={onLogout} className="org-signout">
          <LogOut size={16} />
          Sign out
        </button>
      </div>
    </aside>
  );
}

function OrganizerTopbar({ user, onMenu, onLogout, onNotifications, onRefresh, refreshing, unread }) {
  const initials = (user?.name || "User")
    .split(" ")
    .map((x) => x[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <header className="org-topbar">
      <button className="org-menu" onClick={onMenu}>
        <Menu size={19} />
      </button>
      <div className="org-breadcrumb">
        <span>ORGANIZER</span>
        <b>/</b>
        <em>Event Operations</em>
      </div>

      <div className="org-top-actions">
        <div className="org-search">
          <Search size={14} />
          <span>Search workspace...</span>
        </div>
        <button className="org-top-icon" onClick={onNotifications} title="Notifications" aria-label="Notifications" style={{ position: "relative" }}>
          <Bell size={17} />
          {unread > 0 && <b className="notif-badge">{unread > 9 ? "9+" : unread}</b>}
        </button>
        <button
          className={`org-refresh-button ${refreshing ? "refreshing" : ""}`}
          onClick={onRefresh}
          disabled={refreshing}
          title={refreshing ? "Refreshing" : "Refresh organizer data"}
          aria-label={refreshing ? "Refreshing organizer data" : "Refresh organizer data"}
        >
          <RefreshCw size={16} />
        </button>
        <div className="org-profile-chip">
          <div className="org-mini-avatar">{initials}</div>
          <div className="org-profile-name">
            <b>{user?.name || "Organizer"}</b>
            <span>{user?.role || "ORGANIZER"}</span>
          </div>
          <button onClick={onLogout} className="org-profile-logout" title="Sign out">
            <LogOut size={13} />
          </button>
        </div>
      </div>
    </header>
  );
}

function OrganizerHero({ section, user, onCreate }) {
  const titles = {
    dashboard: ["Organizer workspace", "Build the next hackathon."],
    hackathons: ["Hackathon operations", "Control every event from one place."],
    create: ["Event operations", "Create a clean hackathon draft."],
    rounds: ["Round control", "Run your competition manually."],
    participants: ["Participants", "See who registered for your events."],
    "mail-dashboard": ["Mail Dashboard", "Send announcements to the right students, safely."],
    adaption: ["Adaption Labs", "Who registered on Adaption — done vs pending, every student."],
    teams: ["Teams", "Track team formation and status."],
    projects: ["Projects", "Explore what teams are building."],
    submissions: ["Submissions", "Review every round from one workspace."],
    rulebot: ["RuleBot", "Ask the hackathon rules before making a decision."],
    leaderboard: ["Leaderboard", "Read the backend-generated ranking."],
    prizes: ["Prizes", "Create prizes and manage claims."],
    feedback: ["Feedback", "Student ratings and suggestions."],
    "result-request": ["Result approval", "Send publication requests to Admin."],
    notifications: ["Notification center", "Keep participants and teams informed."],
    profile: ["Organizer profile", "Keep your CampusCode identity current."],
  };

  const [eyebrow, title] = titles[section] || titles.dashboard;

  return (
    <section className="org-hero">
      <div className="hero-scan" />
      <div className="hero-copy">
        <div className="hero-eyebrow">
          <span className="pulse-dot" />
          {eyebrow}
        </div>
        <h1>{title}</h1>
        <p>
          {user?.name
            ? `Welcome back, ${user.name}.`
            : "Manage your hackathon operations from one workspace."}
        </p>
      </div>
      <button className="hero-create" onClick={onCreate}>
        <Plus size={15} />
        Create hackathon
      </button>
    </section>
  );
}

function Panel({ eyebrow, title, description, action, children }) {
  return (
    <section className="org-panel reveal-up">
      <div className="panel-head">
        <div>
          <span>{eyebrow}</span>
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        {action}
      </div>
      <div className="panel-body">{children}</div>
    </section>
  );
}

function AlertBox({ type, message, onClose }) {
  return (
    <div className={`org-alert ${type}`}>
      {type === "success" ? <CheckCircle2 size={17} /> : <AlertCircle size={17} />}
      <span>{message}</span>
      <button onClick={onClose}><X size={14} /></button>
    </div>
  );
}

function Picker({ hackathons, selectedId, setSelectedId }) {
  const uniqueHackathons = dedupeHackathons(hackathons);

  return (
    <select
      className="org-select compact"
      value={selectedId}
      onChange={(e) => setSelectedId(e.target.value)}
    >
      {!uniqueHackathons.length && <option value="">No hackathons</option>}
      {uniqueHackathons.map((h) => {
        const id = h.id || h.hackathon_id || h.hackathon?.id;
        const title = h.title || h.name || h.hackathon?.title || h.hackathon_name || `Hackathon ${id}`;
        return (
          <option key={id} value={id}>
            {title}
          </option>
        );
      })}
    </select>
  );
}

function Empty({ text }) {
  return (
    <div className="org-empty">
      <div className="empty-orbit">
        <Code2 size={22} />
      </div>
      <b>{text}</b>
    </div>
  );
}

function Loading() {
  return (
    <div className="org-loading campuscode-panel-loader">
      <CampusCodeLoader fullScreen={false} text="Loading" subtext="Syncing live data" />
    </div>
  );
}

const MAIL_AUDIENCES = [
  ["all", "All Students"], ["leaders", "Team Leaders"], ["members", "Members"],
  ["r1_submitted", "R1 Submitted"], ["not_submitted", "Not Submitted"],
  ["selected", "Selected R2"], ["r3_leaders", "R3 Leaders"], ["adaption_pending", "Adaption Pending"], ["custom", "Custom"],
];

function MailDashboard({ hackathon, hackathons, selectedId, setSelectedId }) {
  const [counts, setCounts] = useState({});
  const [history, setHistory] = useState([]);
  const [audience, setAudience] = useState("all");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("Hi {{name}},\n\nYour team {{team}} — update for {{hackathon}}.\n\nSupport: +91 9848078663\nTeam CampusCode");
  const [testTo, setTestTo] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [progress, setProgress] = useState(null);
  const [customEmails, setCustomEmails] = useState("");
  const customList = customEmails.split(/\r?\n/).map((x) => x.trim()).filter((x) => /^[^@\s,]+@[^@\s,]+\.[^@\s,]+/.test(x));
  const recipients = audience === "custom" ? new Set(customList.map((x) => x.split(",")[0].trim().toLowerCase())).size : (counts[audience] ?? 0);

  const loadDashboard = async () => {
    if (!hackathon?.id) return;
    try {
      const data = await apiFetch(`/hackathons/${hackathon.id}/mail-dashboard`);
      setCounts(data.counts || {});
      setHistory(data.history || []);
      if (data.configured === false) setMsg("ZeptoMail env vars missing on Render.");
    } catch (e) { setMsg(e.message || "Mail dashboard failed to load."); }
  };
  useEffect(() => { setProgress(null); setConfirm(false); loadDashboard(); }, [hackathon?.id]);

  const sendTest = async () => {
    if (!testTo.trim()) { setMsg("Enter your test email first."); return; }
    setBusy("test"); setMsg("Sending test mail…");
    try {
      const r = await apiFetch(`/hackathons/${hackathon.id}/mail-test`, { method: "POST", body: JSON.stringify({ to: testTo.trim(), subject, bodyTemplate: body }) });
      setMsg(r.message || "Test mail sent.");
    } catch (e) { setMsg(e.message || "Test mail failed."); }
    setBusy("");
  };

  const sendAll = async () => {
    if (!subject.trim() || !body.trim()) { setMsg("Subject and body are required."); return; }
    if (!confirm) { setConfirm(true); setMsg(`Click Confirm Send to mail ${recipients} students. This sends real email via ZeptoMail.`); return; }
    setConfirm(false); setBusy("send");
    let offset = 0, sent = 0, failed = 0, total = recipients;
    setProgress({ sent, failed, total, done: false });
    try {
      while (offset < total) {
        const r = await apiFetch(`/hackathons/${hackathon.id}/mail-participants`, { method: "POST", body: JSON.stringify({ subject, bodyTemplate: body, audience, customRecipients: audience === "custom" ? customList : undefined, dryRun: false, maxCount: 100, offset }) });
        const s = r.summary || {};
        total = s.total ?? total; sent += s.sent || 0; failed += s.failed || 0;
        offset = s.nextOffset ?? (offset + 100);
        setProgress({ sent, failed, total, done: offset >= total });
        if (!s.attempted) break;
      }
      setMsg(`Mail sent successfully — ${sent} sent, ${failed} failed.`);
      await loadDashboard();
    } catch (e) { setMsg(e.message || "Send failed."); setProgress((p) => p && { ...p, done: true }); }
    setBusy("");
  };

  const pct = progress?.total ? Math.round(((progress.sent + progress.failed) / progress.total) * 100) : 0;
  return (
    <div className="mail-dash">
      <div className="mail-dash-head">
        <div><h2>Mail Dashboard</h2><p>Send announcements to the right students, safely.</p></div>
        <Picker hackathons={hackathons} selectedId={selectedId} setSelectedId={setSelectedId} />
      </div>
      <div className="mail-dash-grid">
        <section className="mail-card">
          <label className="mail-label">1 · Select Audience</label>
          <div className="mail-chips">
            {MAIL_AUDIENCES.map(([key, label]) => (
              <button key={key} type="button" className={audience === key ? "mail-chip active" : "mail-chip"} onClick={() => { setAudience(key); setConfirm(false); }}>
                {label} {key !== "custom" && <b>{counts[key] ?? "…"}</b>}
              </button>
            ))}
          </div>
          {audience === "custom" && (<>
            <label className="mail-label">Custom Recipients</label>
            <textarea className="mail-textarea" rows={6} value={customEmails} onChange={(e) => { setCustomEmails(e.target.value); setConfirm(false); }} placeholder={"Paste emails, one per line\nOptional CSV: email,oldTeamName,newTeamName"} />
            <input type="file" accept=".csv,.txt" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { setCustomEmails(await f.text()); setConfirm(false); } }} />
            <p>{recipients} valid unique recipient(s)</p>
          </>)}
          <label className="mail-label">2 · Subject</label>
          <input className="mail-input" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Urgent: Submit Round 1 on CampusCode" />
          <label className="mail-label">3 · Mail Body</label>
          <div className="mail-placeholders">
            {["{{name}}", "{{team}}", "{{hackathon}}", "{{deadline}}", "{{oldTeamName}}", "{{newTeamName}}"].map((ph) => (
              <button key={ph} type="button" onClick={() => setBody((b) => `${b} ${ph}`)}>{ph}</button>
            ))}
          </div>
          <textarea className="mail-textarea" rows={9} value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="mail-test-row">
            <input className="mail-input" type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="Your test email" />
            <button type="button" className="outline-btn" disabled={busy === "test"} onClick={sendTest}>{busy === "test" ? "Sending…" : "Send Test Mail"}</button>
          </div>
          <div className="mail-send-row">
            <b>Recipients: {recipients}</b>
            {confirm && <button type="button" className="outline-btn" onClick={() => setConfirm(false)}>Cancel</button>}
            <button type="button" className="mail-send-all" disabled={busy === "send" || !recipients} onClick={sendAll}>
              {busy === "send" ? "Sending…" : confirm ? "Confirm Send →" : "Send All →"}
            </button>
          </div>
          {msg && <p className="mail-msg">{msg}</p>}
        </section>
        <aside className="mail-card">
          <label className="mail-label">Send Status</label>
          {progress ? (<>
            <h3>{progress.done ? "Completed" : "Sending…"}</h3>
            <div className="mail-progress"><span style={{ width: `${pct}%` }} /></div>
            <p>{progress.sent + progress.failed} / {progress.total} processed · {pct}%</p>
            <div className="mail-stat"><span>Success</span><b className="ok">{progress.sent}</b></div>
            <div className="mail-stat"><span>Failed</span><b className="bad">{progress.failed}</b></div>
            <div className="mail-stat"><span>Remaining</span><b>{Math.max(0, progress.total - progress.sent - progress.failed)}</b></div>
            {progress.done && <div className="mail-success">✓ Mail sent successfully<br /><small>Delivered via Zoho Mail · support@campuscode.co.in</small></div>}
          </>) : <p>Select audience, send a test mail, then Send All. Mails go in batches of 100 with live progress.</p>}
        </aside>
      </div>
      <section className="mail-card">
        <label className="mail-label">Mail History</label>
        {history.length ? (
          <table className="mail-history"><thead><tr><th>Date</th><th>Subject</th><th>Audience</th><th>Sent</th><th>Failed</th><th>Status</th></tr></thead>
          <tbody>{history.map((h) => (<tr key={h.id}><td>{new Date(h.created_at).toLocaleString()}</td><td>{h.subject}</td><td>{h.audience}</td><td>{h.sent_count}</td><td>{h.failed_count}</td><td><b>{h.status}</b></td></tr>))}</tbody></table>
        ) : <p>No mail history yet for this hackathon.</p>}
      </section>
    </div>
  );
}

function Dashboard({ user, stats, current, hackathons, onRefresh, onNavigate }) {
  const cards = [
    ["Hackathons", stats.hackathons ?? hackathons.length ?? 0, Trophy],
    ["Participants", stats.participants ?? 0, Users],
    ["Teams", stats.teams ?? 0, Users],
    ["Submissions", stats.submissions ?? 0, Send],
  ];

  return (
    <div className="org-stack">
      <div className="dashboard-intro reveal-up">
        <div>
          <span>LIVE CONTROL PLANE</span>
          <h2>Everything important, one pulse.</h2>
          <p>
            Create events, manage rounds, inspect teams, review submissions and
            request result publication.
          </p>
        </div>
        <button className="ghost-btn" onClick={onRefresh}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      <div className="metric-grid">
        {cards.map(([label, value, Icon], index) => (
          <div className="metric-card reveal-up" style={{ "--delay": `${index * 70}ms` }} key={label}>
            <div className="metric-icon"><Icon size={17} /></div>
            <span>{label}</span>
            <strong>{value}</strong>
            <i />
          </div>
        ))}
      </div>

      <div className="dashboard-grid">
        <Panel
          eyebrow="Current event"
          title={current?.title || "No active hackathon"}
          description={current ? "Your selected event is ready for operations." : "Create your first hackathon to begin."}
          action={
            current && (
              <button className="outline-btn" onClick={() => onNavigate(current?.event_type === "quiz" ? "quiz-manager" : "rounds")}>
                {current?.event_type === "quiz" ? "Manage quiz" : "Manage rounds"} <ArrowRight size={13} />
              </button>
            )
          }
        >
          {current ? (
            <div className="current-event">
              <div>
                <span className={`status-pill ${statusClass(current.status)}`}>
                  {current.status || "DRAFT"}
                </span>
                <h3>{current.track || "Open innovation"}</h3>
                <p>{current.description || "No description available."}</p>
              </div>
              <div className="event-facts">
                <div><b>{current.max_teams ?? "—"}</b><span>Max teams</span></div>
                <div><b>{current.current_round ?? 1}</b><span>Current round</span></div>
                <div><b>{dateText(current.expected_date || current.start_date)}</b><span>Expected date</span></div>
              </div>
            </div>
          ) : (
            <Empty text="No current hackathon found." />
          )}
        </Panel>

        <Panel eyebrow="Quick actions" title="Move fast" description="Jump directly into the most common organizer workflows.">
          <div className="quick-grid">
            {[
              ["Create", "create", Plus],
              ["Rounds", "rounds", Clock3],
              ["Participants", "participants", Users],
              ["Submissions", "submissions", Send],
              ["Leaderboard", "leaderboard", Trophy],
              ["Notifications", "notifications", Bell],
            ].map(([label, key, Icon]) => (
              <button key={key} onClick={() => onNavigate(key)} className="quick-card">
                <Icon size={17} />
                <span>{label}</span>
                <ArrowRight size={12} />
              </button>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}

function Hackathons({
  hackathons,
  selectedId,
  setSelectedId,
  onRefresh,
  onCreate,
  onOpenWorkspace,
  onEdit,
  onRun,
}) {
  const [busy, setBusy] = useState("");

  /* v6.18 — banner system: per-event banner editor state */
  const [bannerOpenId, setBannerOpenId] = useState(null);
  const [bannerWeb, setBannerWeb] = useState("");
  const [bannerMobile, setBannerMobile] = useState("");
  const [bannerMsg, setBannerMsg] = useState("");
  /* v6.21 — date editor: change start/end on an existing event */
  const [datesOpenId, setDatesOpenId] = useState(null);
  const [dateStart, setDateStart] = useState("");
  const [dateEnd, setDateEnd] = useState("");
  const [datesMsg, setDatesMsg] = useState("");
  /* Prize pool editor: per-event prize_pool / prize_details */
  const [prizesOpenId, setPrizesOpenId] = useState(null);
  const [prizePool, setPrizePool] = useState("");
  const [prizeDetails, setPrizeDetails] = useState("");
  const [prizesMsg, setPrizesMsg] = useState("");
  const [justPublished, setJustPublished] = useState("");
  /* Sponsors with backlinks: per-event sponsor manager state */
  const [sponsorsOpenId, setSponsorsOpenId] = useState(null);
  const [sponsorList, setSponsorList] = useState([]);
  const [sponsorsLoading, setSponsorsLoading] = useState(false);
  const [sponsorForm, setSponsorForm] = useState({ name: "", logo_url: "", website_url: "", prize_text: "", sort_order: 0 });
  const [editingSponsorId, setEditingSponsorId] = useState(null);
  const [confirmRemoveSponsorId, setConfirmRemoveSponsorId] = useState(null);
  const [sponsorsMsg, setSponsorsMsg] = useState("");

  /* Participant CSV import (Unstop migration): upload, dry-run
     preview, then two-step confirm import. With password
     generation on, the import runs in small chunks (bcrypt is
     slow) and the credentials sheet auto-downloads at the end.
     Dry run never generates passwords. */
  const [importOpenId, setImportOpenId] = useState(null);
  const [importFileName, setImportFileName] = useState("");
  const [importCsvText, setImportCsvText] = useState("");
  const [importBatchTag, setImportBatchTag] = useState("openverse-unstop-2026-12-18");
  const [importExcludeNames, setImportExcludeNames] = useState(
    ["Namitha A","Megha Pagare","Mohammad Taha Shaikh","Manikanta Kandimalla","Soudamini Bushipaka","Gopireddy Purna Chandu Reddy","Shanmukha Mahesh Arasavilli","Karra Samanvitha","Kotagiri Rukwitha","Boppidi Manisha","Balamanikanta Tirunagaram"].join("\n")
  );
  const [importGeneratePasswords, setImportGeneratePasswords] = useState(true);
  const [importTempPassword, setImportTempPassword] = useState(false);
  const [confirmTempPasswords, setConfirmTempPasswords] = useState(false);
  const [repairSummary, setRepairSummary] = useState(null);
  const [confirmRepair, setConfirmRepair] = useState(false);
  const [importCredentials, setImportCredentials] = useState([]);
  const [importSummary, setImportSummary] = useState(null);
  const [importErrors, setImportErrors] = useState([]);
  const [importMsg, setImportMsg] = useState("");
  const [confirmImport, setConfirmImport] = useState(false);

  const downloadCredentialsSheet = (rows) => {
    if (!rows?.length) return;
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [
      ["Name", "Username", "CC ID", "Email", "Password", "Team", "Role", "Account"].join(","),
      ...rows.map((r) => [r.name, r.username || r.name, r.ccId || "", r.email, r.password || (r.account === "Existing" ? "existing account" : ""), r.team, r.role, r.account || ""].map(esc).join(",")),
    ];
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `openverse-credentials-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  // Split the CSV into header + per-team record groups so a
  // password-generating import can run in small requests.
  const splitCsvIntoTeamChunks = (text, teamsPerChunk = 25) => {
    const records = [];
    let record = "";
    let inQuotes = false;
    const src = String(text || "").replace(/^\uFEFF/, "");
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      record += ch;
      if (ch === '"') {
        if (inQuotes && src[i + 1] === '"') { record += src[++i]; }
        else inQuotes = !inQuotes;
      } else if (ch === "\n" && !inQuotes) {
        if (record.trim()) records.push(record.trim());
        record = "";
      }
    }
    if (record.trim()) records.push(record.trim());
    if (records.length < 2) return [text];
    const [header, ...rows] = records;
    const headers = header.split(",").map((h) => h.trim().toLowerCase().replace(/^"|"$/g, ""));
    let keyIdx = headers.indexOf("team id");
    if (keyIdx === -1) keyIdx = headers.indexOf("team name");
    const fieldOf = (row, idx) => {
      if (idx === -1) return row;
      const fields = [];
      let field = "";
      let quoted = false;
      for (let i = 0; i < row.length; i++) {
        const ch = row[i];
        if (quoted) {
          if (ch === '"') {
            if (row[i + 1] === '"') { field += '"'; i++; }
            else quoted = false;
          } else field += ch;
        } else if (ch === '"') quoted = true;
        else if (ch === ",") { fields.push(field); field = ""; }
        else field += ch;
      }
      fields.push(field);
      return (fields[idx] || "").trim().toLowerCase();
    };
    const groups = new Map();
    for (const row of rows) {
      const key = fieldOf(row, keyIdx) || row;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    const groupList = [...groups.values()];
    const chunks = [];
    for (let i = 0; i < groupList.length; i += teamsPerChunk) {
      chunks.push([header, ...groupList.slice(i, i + teamsPerChunk).flat()].join("\n"));
    }
    return chunks.length ? chunks : [text];
  };

  const openImportEditor = (h) => {
    setImportOpenId(h.id);
    setImportSummary(null);
    setImportErrors([]);
    setImportMsg("");
    setConfirmImport(false);
    setConfirmTempPasswords(false);
    setRepairSummary(null);
    setConfirmRepair(false);
  };

  /* Temp passwords for an already-imported batch: password =
     student's email, forced change on first login. Only new
     accounts from the batch tag; existing accounts untouched;
     re-running never resets a changed password. */
  const runSetTempPasswords = async (h) => {
    if (!confirmTempPasswords) {
      setConfirmTempPasswords(true);
      setImportMsg(`Click "Confirm set temp passwords" to set password = email for new accounts in batch "${importBatchTag.trim()}". Existing accounts are not touched, and students must change it on first login.`);
      return;
    }
    setConfirmTempPasswords(false);
    await action(`temp-pw-${h.id}`, async () => {
      try {
        setImportMsg("Setting temp passwords…");
        const result = await apiFetch(`/hackathons/${h.id}/import-participants/set-temp-passwords`, {
          method: "POST",
          body: JSON.stringify({ batchLabel: importBatchTag.trim() }),
        });
        setImportMsg(result.message || "Temp passwords set.");
      } catch (err) {
        setImportMsg(err.message || "Setting temp passwords failed. Safe to retry.");
      }
    });
  };

  /* Repair duplicate-name teams merged by chunked import.
     Uses the chosen CSV as the intended grouping. */
  const runRepairTeams = async (h, dryRun) => {
    if (!importCsvText) { setImportMsg("Choose the same CSV file first, then repair."); return; }
    if (!dryRun && !confirmRepair) {
      setConfirmRepair(true);
      setImportMsg("Click \"Confirm repair\" to split merged teams into the CSV's intended teams. Accounts and passwords are not touched.");
      return;
    }
    setConfirmRepair(false);
    const excludeNames = importExcludeNames.split("\n").map((n) => n.trim()).filter(Boolean);
    await action(`repair-${h.id}`, async () => {
      try {
        setImportMsg(dryRun ? "Checking merged teams…" : "Repairing merged teams…");
        const result = await apiFetch(`/hackathons/${h.id}/import-participants/repair-teams`, {
          method: "POST",
          body: JSON.stringify({ csvText: importCsvText, dryRun, excludeNames }),
        });
        setRepairSummary(result.summary || null);
        setImportMsg(dryRun
          ? "Repair dry run complete — nothing was changed. Review counts, then confirm repair."
          : (result.message || "Repair complete."));
        if (!dryRun) await onRefresh();
      } catch (err) {
        setImportMsg(err.message || "Team repair failed. Nothing was changed.");
      }
    });
  };

  const onImportFile = async (e) => {
    const file = e.target.files?.[0];
    setImportSummary(null);
    setConfirmImport(false);
    if (!file) { setImportFileName(""); setImportCsvText(""); return; }
    setImportFileName(file.name);
    setImportCsvText(await file.text());
    setImportMsg("File loaded. Run a dry run to preview counts before importing.");
  };

  const runImport = async (h, dryRun) => {
    if (!importCsvText) { setImportMsg("Choose a CSV file first."); return; }
    if (!dryRun && !confirmImport) {
      setConfirmImport(true);
      setImportMsg(`Click "Confirm import" to import into "${h.title}". Existing accounts are linked, never duplicated or password-reset. Safe to re-run.`);
      return;
    }
    setConfirmImport(false);
    const excludeNames = importExcludeNames.split("\n").map((n) => n.trim()).filter(Boolean);
    const postChunk = (csvText, chunkDryRun, generatePasswords) =>
      apiFetch(`/hackathons/${h.id}/import-participants/csv`, {
        method: "POST",
        body: JSON.stringify({
          csvText,
          dryRun: chunkDryRun,
          generatePasswords,
          tempPasswordEmail: !chunkDryRun && importTempPassword,
          batchTag: importBatchTag.trim(),
          excludeNames,
        }),
      });
    await action(`import-${h.id}`, async () => {
      const collectedCredentials = [];
      try {
        if (dryRun || (!importGeneratePasswords && !importTempPassword)) {
          setImportMsg(dryRun ? "Running dry run…" : "Importing… this can take a minute for large files. Do not close this tab.");
          const result = await postChunk(importCsvText, dryRun, false);
          setImportSummary(result.summary || null);
          setImportErrors(result.errors || []);
          setImportMsg(dryRun
            ? "Dry run complete — nothing was written, no passwords generated. Review counts, then import."
            : "Import complete. Students see the event once it is published; login mails are sent separately.");
        } else {
          // Chunked: password hashing is slow, one big request
          // would time out. Credentials aggregate across chunks.
          const chunks = splitCsvIntoTeamChunks(importCsvText, 25);
          const totals = { participants: 0, teams: 0, leaders: 0, members: 0, excluded: 0, usersCreated: 0, teamsCreated: 0, participantsAdded: 0, usersExisting: 0 };
          const allErrors = [];
          for (let i = 0; i < chunks.length; i++) {
            setImportMsg(`Importing chunk ${i + 1} of ${chunks.length} — generating passwords and teams. Do not close this tab.`);
            const result = await postChunk(chunks[i], false, importGeneratePasswords);
            const s = result.summary || {};
            for (const k of Object.keys(totals)) totals[k] += s[k] || 0;
            allErrors.push(...(result.errors || []));
            collectedCredentials.push(...(result.credentials || []));
            setImportCredentials([...collectedCredentials]);
          }
          setImportSummary({ dryRun: false, generatePasswords: importGeneratePasswords, ...totals, credentialsCount: collectedCredentials.length });
          setImportErrors(allErrors);
          downloadCredentialsSheet(collectedCredentials);
          setImportMsg(`Import complete — ${collectedCredentials.length} rows in the credentials sheet (downloaded). Keep that file safe: it contains generated passwords. Students see the event once it is published.`);
        }
        if (!dryRun) await onRefresh();
      } catch (err) {
        if (collectedCredentials.length) {
          setImportCredentials([...collectedCredentials]);
          downloadCredentialsSheet(collectedCredentials);
          setImportMsg(`${err.message || "Import failed partway."} Partial credentials sheet downloaded (${collectedCredentials.length} rows) — keep it safe. Re-running the same file is safe for teams/registrations, but already-created accounts will show as Existing with no password.`);
        } else {
          setImportMsg(err.message || "Import failed.");
        }
      }
    });
  };

  /* ---------- ZeptoMail participant mail ----------
     Test mail first, dry-run counts, then send in capped
     batches (95/day until Zoho review lifts the limit).
     Credential mode reads the downloaded credentials sheet
     in the browser and posts rows; passwords never stored. */
  const [mailOpenId, setMailOpenId] = useState(null);
  const [mailMsg, setMailMsg] = useState("");
  const [mailTestTo, setMailTestTo] = useState("");
  const [mailSubject, setMailSubject] = useState("OpenVerse '26 — Round 1 is live");
  const [mailBody, setMailBody] = useState(
    "Hi {{name}},\n\nRound 1 (Idea) of {{event}} is now live on CampusCode. Your team {{team}} can submit your idea on the portal.\n\nLog in: https://www.campuscode.co.in/login\nRound 1 closes 26 Dec, 11:59 PM IST.\n\nAll the best,\nTeam CampusCode"
  );
  const [mailAudience, setMailAudience] = useState("all");
  const [mailMaxCount, setMailMaxCount] = useState(95);
  const [mailOffset, setMailOffset] = useState(0);
  const [mailSummary, setMailSummary] = useState(null);
  const [confirmMailSend, setConfirmMailSend] = useState(false);
  const [credRows, setCredRows] = useState([]);
  const [credFileName, setCredFileName] = useState("");
  const [credSummary, setCredSummary] = useState(null);
  const [confirmCredSend, setConfirmCredSend] = useState(false);

  const openMailEditor = (h) => {
    setMailOpenId(h.id);
    setMailMsg("");
    setMailSummary(null);
    setCredSummary(null);
    setConfirmMailSend(false);
    setConfirmCredSend(false);
  };

  const runMailTest = async (h) => {
    await action(`mail-test-${h.id}`, async () => {
      try {
        setMailMsg("Sending test mail…");
        const result = await apiFetch(`/hackathons/${h.id}/mail-test`, {
          method: "POST",
          body: JSON.stringify({ to: mailTestTo.trim() }),
        });
        setMailMsg(result.message || "Test mail sent.");
      } catch (err) {
        setMailMsg(err.message || "Test mail failed.");
      }
    });
  };

  const runMailParticipants = async (h, dryRun) => {
    if (!dryRun && !confirmMailSend) {
      setConfirmMailSend(true);
      setMailMsg(`Click "Confirm send" to mail up to ${mailMaxCount} ${mailAudience} starting at offset ${mailOffset}. This sends real email via ZeptoMail.`);
      return;
    }
    setConfirmMailSend(false);
    await action(`mail-${h.id}`, async () => {
      try {
        setMailMsg(dryRun ? "Counting recipients…" : "Sending mails… do not close this tab.");
        const result = await apiFetch(`/hackathons/${h.id}/mail-participants`, {
          method: "POST",
          body: JSON.stringify({
            subject: mailSubject,
            bodyTemplate: mailBody,
            audience: mailAudience,
            dryRun,
            maxCount: Number(mailMaxCount) || 95,
            offset: Number(mailOffset) || 0,
          }),
        });
        setMailSummary(result.summary || null);
        if (!dryRun && result.summary?.nextOffset !== undefined) {
          setMailOffset(result.summary.nextOffset);
        }
        setMailMsg(dryRun
          ? "Dry run complete — nothing sent. Review counts, then send."
          : (result.message || "Mails sent."));
      } catch (err) {
        setMailMsg(err.message || "Participant mail failed.");
      }
    });
  };

  const parseCredentialsCsv = (text) => {
    const records = [];
    let record = "";
    let inQuotes = false;
    const src = String(text || "").replace(/^\uFEFF/, "");
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      record += ch;
      if (ch === '"') {
        if (inQuotes && src[i + 1] === '"') { record += src[++i]; }
        else inQuotes = !inQuotes;
      } else if (ch === "\n" && !inQuotes) {
        if (record.trim()) records.push(record.trim());
        record = "";
      }
    }
    if (record.trim()) records.push(record.trim());
    if (records.length < 2) return [];
    const splitRow = (row) => {
      const fields = [];
      let field = "";
      let quoted = false;
      for (let i = 0; i < row.length; i++) {
        const ch = row[i];
        if (quoted) {
          if (ch === '"') {
            if (row[i + 1] === '"') { field += '"'; i++; }
            else quoted = false;
          } else field += ch;
        } else if (ch === '"') quoted = true;
        else if (ch === ",") { fields.push(field.trim()); field = ""; }
        else field += ch;
      }
      fields.push(field.trim());
      return fields;
    };
    const headers = splitRow(records[0]).map((x) => x.toLowerCase());
    const col = (...names) => headers.findIndex((x) => names.includes(x));
    const idx = {
      name: col("name"),
      ccId: col("cc id", "ccid", "campuscode id"),
      email: col("email"),
      password: col("password"),
      team: col("team"),
      role: col("role"),
      account: col("account"),
    };
    return records.slice(1).map((row) => {
      const f = splitRow(row);
      const get = (i) => (i >= 0 ? f[i] || "" : "");
      const password = get(idx.password);
      return {
        name: get(idx.name),
        ccId: get(idx.ccId),
        email: get(idx.email),
        password: /existing/i.test(password) ? "" : password,
        team: get(idx.team),
        role: get(idx.role),
        account: get(idx.account),
      };
    }).filter((r) => r.email.includes("@"));
  };

  const onCredFile = async (e) => {
    const file = e.target.files?.[0];
    setCredSummary(null);
    setConfirmCredSend(false);
    if (!file) { setCredFileName(""); setCredRows([]); return; }
    const rows = parseCredentialsCsv(await file.text());
    setCredFileName(file.name);
    setCredRows(rows);
    setMailMsg(rows.length
      ? `Credentials sheet loaded: ${rows.length} rows. Run dry run to preview counts.`
      : "Could not read rows from that file. Use the downloaded credentials sheet CSV.");
  };

  const runMailCredentials = async (h, dryRun) => {
    if (!credRows.length) { setMailMsg("Choose the credentials sheet CSV first."); return; }
    if (!dryRun && !confirmCredSend) {
      setConfirmCredSend(true);
      setMailMsg(`Click "Confirm credential send" to mail login details to up to ${mailMaxCount} students starting at offset ${mailOffset}. Existing accounts get the no-password variant.`);
      return;
    }
    setConfirmCredSend(false);
    await action(`mail-cred-${h.id}`, async () => {
      try {
        setMailMsg(dryRun ? "Counting credential rows…" : "Sending credential mails… do not close this tab.");
        const result = await apiFetch(`/hackathons/${h.id}/mail-credentials`, {
          method: "POST",
          body: JSON.stringify({
            rows: credRows,
            dryRun,
            maxCount: Number(mailMaxCount) || 95,
            offset: Number(mailOffset) || 0,
          }),
        });
        setCredSummary(result.summary || null);
        if (!dryRun && result.summary?.nextOffset !== undefined) {
          setMailOffset(result.summary.nextOffset);
        }
        setMailMsg(dryRun
          ? "Dry run complete — nothing sent. Review counts, then send."
          : (result.message || "Credential mails sent."));
      } catch (err) {
        setMailMsg(err.message || "Credential mail failed.");
      }
    });
  };

  const blankSponsorForm = (list) => ({
    name: "",
    logo_url: "",
    website_url: "",
    prize_text: "",
    sort_order: list.length ? Math.max(...list.map((s) => Number(s.sort_order) || 0)) + 1 : 0,
  });

  const loadSponsors = async (h) => {
    setSponsorsLoading(true);
    try {
      const result = await apiFetch(`/hackathons/${h.id}/sponsors`);
      const list = result.sponsors || result.data || [];
      setSponsorList(list);
      if (!editingSponsorId) setSponsorForm(blankSponsorForm(list));
    } catch (e) {
      setSponsorsMsg(e.message || "Could not load sponsors.");
    } finally {
      setSponsorsLoading(false);
    }
  };

  const openSponsorsEditor = (h) => {
    setSponsorsOpenId(h.id);
    setSponsorList([]);
    setEditingSponsorId(null);
    setSponsorForm(blankSponsorForm([]));
    setSponsorsMsg("");
    loadSponsors(h);
  };

  const editSponsor = (sponsor) => {
    setEditingSponsorId(sponsor.id);
    setSponsorForm({
      name: sponsor.name || "",
      logo_url: sponsor.logo_url || "",
      website_url: sponsor.website_url || "",
      prize_text: sponsor.prize_text || "",
      sort_order: Number(sponsor.sort_order) || 0,
    });
    setSponsorsMsg("");
  };

  const saveSponsor = async (h) => {
    setSponsorsMsg("");
    await action(`sponsor-${h.id}`, async () => {
      try {
        const body = JSON.stringify({
          name: sponsorForm.name.trim(),
          logo_url: sponsorForm.logo_url.trim(),
          website_url: sponsorForm.website_url.trim(),
          prize_text: sponsorForm.prize_text.trim(),
          sort_order: Number(sponsorForm.sort_order) || 0,
        });
        if (editingSponsorId) {
          await apiFetch(`/hackathons/${h.id}/sponsors/${editingSponsorId}`, { method: "PUT", body });
          setSponsorsMsg("Sponsor updated.");
        } else {
          await apiFetch(`/hackathons/${h.id}/sponsors`, { method: "POST", body });
          setSponsorsMsg("Sponsor added. Students now see its card on the event page.");
        }
        setEditingSponsorId(null);
        await loadSponsors(h);
      } catch (e) {
        setSponsorsMsg(e.message || "Could not save sponsor.");
      }
    });
  };

  /* Inline two-step confirm — window.confirm can be suppressed by the
     browser, which made Remove silently do nothing. */
  const removeSponsor = async (h, sponsor) => {
    if (confirmRemoveSponsorId !== sponsor.id) {
      setConfirmRemoveSponsorId(sponsor.id);
      setSponsorsMsg(`Click "Confirm remove" to remove sponsor "${sponsor.name}" from "${h.title}".`);
      return;
    }
    setConfirmRemoveSponsorId(null);
    await action(`sponsor-delete-${sponsor.id}`, async () => {
      try {
        await apiFetch(`/hackathons/${h.id}/sponsors/${sponsor.id}`, { method: "DELETE" });
        setSponsorList((list) => list.filter((s) => s.id !== sponsor.id));
        if (editingSponsorId === sponsor.id) {
          setEditingSponsorId(null);
          setSponsorForm(blankSponsorForm(sponsorList));
        }
        setSponsorsMsg("Sponsor removed.");
        await loadSponsors(h);
      } catch (e) {
        setSponsorsMsg(e.message || "Could not remove sponsor.");
      }
    });
  };

  const openBannerEditor = (h) => {
    setBannerOpenId(h.id);
    setBannerWeb(h.banner_web_url || "");
    setBannerMobile(h.banner_mobile_url || "");
    setBannerMsg("");
  };

  const saveBanner = async (h) => {
    setBannerMsg("");
    await action(`banner-${h.id}`, async () => {
      try {
        await apiFetch(`/hackathons/${h.id}/banner`, {
          method: "PATCH",
          body: JSON.stringify({
            banner_web_url: bannerWeb.trim(),
            banner_mobile_url: bannerMobile.trim(),
          }),
        });
        setBannerMsg("Banners saved.");
        await onRefresh();
      } catch (e) {
        setBannerMsg(e.message || "Could not save banners.");
      }
    });
  };

  /* v6.21 — stored ISO -> input value (IST wall-clock for quizzes). */
  const toDateInput = (value, isQuizEvent) => {
    if (!value) return "";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "";
    if (!isQuizEvent) return d.toISOString().slice(0, 10);
    const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
    return ist.toISOString().slice(0, 16);
  };
  const toISTStamp = (v) => {
    if (!v) return null;
    return v.length === 16 ? `${v}:00+05:30` : `${v}+05:30`;
  };

  const openDatesEditor = (h) => {
    const isQuizEvent = h.event_type === "quiz";
    setDatesOpenId(h.id);
    setDateStart(toDateInput(h.start_date || h.expected_date, isQuizEvent));
    setDateEnd(toDateInput(h.end_date, isQuizEvent));
    setDatesMsg("");
  };

  const saveDates = async (h) => {
    setDatesMsg("");
    await action(`dates-${h.id}`, async () => {
      try {
        const isQuizEvent = h.event_type === "quiz";
        await apiFetch(`/hackathons/${h.id}/dates`, {
          method: "PATCH",
          body: JSON.stringify({
            start_date: isQuizEvent ? toISTStamp(dateStart) : (dateStart || null),
            end_date: isQuizEvent ? toISTStamp(dateEnd) : (dateEnd || null),
          }),
        });
        setDatesMsg("Dates saved.");
        await onRefresh();
      } catch (e) {
        setDatesMsg(e.message || "Could not save dates.");
      }
    });
  };

  const openPrizesEditor = (h) => {
    setPrizesOpenId(h.id);
    setPrizePool(h.prize_pool || "");
    setPrizeDetails(h.prize_details || "");
    setPrizesMsg("");
  };

  const savePrizes = async (h) => {
    setPrizesMsg("");
    await action(`prizes-${h.id}`, async () => {
      try {
        await apiFetch(`/hackathons/${h.id}/prizes`, {
          method: "PATCH",
          body: JSON.stringify({
            prize_pool: prizePool.trim(),
            prize_details: prizeDetails.trim(),
          }),
        });
        setPrizesMsg("Prizes saved.");
        await onRefresh();
      } catch (e) {
        setPrizesMsg(e.message || "Could not save prizes.");
      }
    });
  };

  const action = async (key, fn) => {
    setBusy(key);
    try {
      await fn();
    } finally {
      setBusy("");
    }
  };

  const submitApproval = (id) =>
    onRun(
      () => apiFetch(`/hackathons/${id}/submit-approval`, { method: "POST" }),
      "Hackathon submitted to Admin for approval."
    );

  const publish = (id) => {
    setJustPublished(String(id));
    setTimeout(() => setJustPublished(""), 3000);
    return onRun(
      () => apiFetch(`/hackathons/${id}/publish`, { method: "POST" }),
      "Hackathon published. Registration is now open."
    );
  };

  const status = (id, value) => {
    const target = hackathons.find((h) => String(h.id) === String(id));

    if (isHackathonCompleted(target)) {
      return onRun(
        async () => {
          throw new Error("This hackathon is completed and can no longer be moved to another status.");
        },
        null
      );
    }

    return onRun(
      () =>
        apiFetch(`/hackathons/${id}/status`, {
          method: "PATCH",
          body: JSON.stringify({ status: value }),
        }),
      `Hackathon status changed to ${value}.`
    );
  };

  const closeHackathon = (h) => {
    if (!window.confirm(`Close "${h.title}"?\n\nStudents will no longer see it as live. Certificates and results stay available.`)) return;
    status(h.id, "COMPLETED");
  };

  const remove = async (h) => {
    if (!window.confirm(`Delete "${h.title}"?\n\nThis action cannot be undone.`)) return;
    await action(`delete-${h.id}`, () =>
      onRun(
        () => apiFetch(`/hackathons/${h.id}`, { method: "DELETE" }),
        "Hackathon deleted successfully."
      )
    );
    await onRefresh();
  };

  return (
    <Panel
      eyebrow="Events"
      title="My Hackathons"
      description="Your backend-backed hackathon lifecycle: draft → approval → publish → LIVE."
      action={<button className="primary-btn" onClick={onCreate}><Plus size={14}/> Create</button>}
    >
      {!hackathons.length ? (
        <Empty text="No hackathons yet. Create your first draft." />
      ) : (
        <div className="hackathon-list">
          {hackathons.map((h, index) => {
            const approval = String(h.approval_status || "NOT_SUBMITTED").toUpperCase();
            const publication = String(h.publication_status || "UNPUBLISHED").toUpperCase();
            const state = String(h.status || "DRAFT").toUpperCase();
            return (
              <article className={`hack-card ${String(selectedId) === String(h.id) ? "selected" : ""} ${justPublished === String(h.id) ? "publish-celebrate" : ""}`} key={h.id} style={{ "--delay": `${index * 55}ms` }}>
                {justPublished === String(h.id) && (<><span className="publish-rings"><i /><i /><i /></span><span className="publish-live-chip">● OPEN FOR REGISTRATION</span></>)}
                <div className="hack-accent" />
                <div className="hack-main">
                  <div className="hack-title-row">
                    <h3>{h.title}</h3>
                    {h.event_type === "quiz" && <span className="status-pill">QUIZ</span>}
                    {(h.banner_web_url || h.banner_mobile_url) && <span className="status-pill">BANNER SET</span>}
                    {h.invite_only && <span className="status-pill">INVITE ONLY</span>}
                    {h.prize_pool && <span className="status-pill">PRIZES {h.prize_pool}</span>}
                    <span className={`status-pill ${statusClass(state)}`}>{state}</span>
                  </div>
                  <p className="hack-meta">{h.track || "No track"} · {h.location || "Online"}</p>
                  <p className="hack-description">{h.description || "No description."}</p>

                  <div className="hack-tags">
                    <span>Expected {dateText(h.expected_date || h.start_date)}</span>
                    <span>{h.event_type === "quiz" ? `Max participants ${h.settings?.max_participants ?? h.max_teams ?? "—"}` : `Max teams ${h.max_teams ?? "—"}`}</span>
                    <span>Approval {approval}</span>
                    <span>Publication {publication}</span>
                  </div>

                  <div className="hack-actions">
                    <button className="primary-btn small" onClick={() => onOpenWorkspace?.(h.id)}>
                      <ArrowRight size={13}/> Open workspace
                    </button>

                    {["DRAFT"].includes(state) && (
                      <button className="outline-btn small" onClick={() => onEdit(h)}>
                        <Edit3 size={13}/> Edit
                      </button>
                    )}

                    <button className="outline-btn small" onClick={() => openBannerEditor(h)}>
                      Banners
                    </button>

                    <button className="outline-btn small" onClick={() => openDatesEditor(h)}>
                      Dates
                    </button>

                    <button className="outline-btn small" onClick={() => openPrizesEditor(h)}>
                      Prizes
                    </button>

                    <button className="outline-btn small" onClick={() => openSponsorsEditor(h)}>
                      Sponsors
                    </button>

                    <button className="outline-btn small" onClick={() => openImportEditor(h)}>
                      Import
                    </button>

                    <button className="outline-btn small" onClick={() => openMailEditor(h)}>
                      Mail
                    </button>

                    {approval !== "PENDING" && approval !== "APPROVED" && publication !== "PUBLISHED" && (
                      <button className="green-btn small" disabled={busy === `approval-${h.id}`} onClick={() => action(`approval-${h.id}`, () => submitApproval(h.id))}>
                        {busy === `approval-${h.id}` ? <LoaderCircle size={13} className="spin"/> : <Send size={13}/>} Submit approval
                      </button>
                    )}

                    {approval === "APPROVED" && publication !== "PUBLISHED" && (
                      <button className="primary-btn small" disabled={busy === `publish-${h.id}`} onClick={() => action(`publish-${h.id}`, () => publish(h.id))}>
                        <Zap size={13}/> Publish
                      </button>
                    )}

                    {publication === "PUBLISHED" && state === "OPEN" && (
                      <>
                        <button className="live-btn small" onClick={() => status(h.id, "LIVE")}><Zap size={13}/> Go LIVE</button>
                        <button className="outline-btn small" onClick={() => status(h.id, "PAUSED")}>Pause</button>
                        <button className="danger-btn small" onClick={() => closeHackathon(h)}>Close Hackathon</button>
                      </>
                    )}

                    {publication === "PUBLISHED" && state === "LIVE" && (
                      <button className="danger-btn small" onClick={() => closeHackathon(h)}>Close Hackathon</button>
                    )}

                    {publication === "PUBLISHED" && state === "PAUSED" && (
                      <button className="primary-btn small" onClick={() => status(h.id, "OPEN")}>Re-open</button>
                    )}

                    {["DRAFT", "CANCELLED"].includes(state) && (
                      <button className="danger-btn small" disabled={busy === `delete-${h.id}`} onClick={() => remove(h)}>
                        <X size={13}/> Delete
                      </button>
                    )}
                  </div>

                  {String(bannerOpenId) === String(h.id) && (
                    <div className="hack-banner-editor">
                      <label>WEB BANNER (DESKTOP) — IMAGE URL</label>
                      <input
                        type="url"
                        value={bannerWeb}
                        onChange={(e) => setBannerWeb(e.target.value)}
                        placeholder="https://…/banner-desktop.png"
                      />
                      {bannerWeb.trim() && (
                        <img className="hack-banner-preview" src={bannerWeb.trim()} alt="Web banner preview" loading="lazy" />
                      )}
                      <label>MOBILE BANNER — IMAGE URL</label>
                      <input
                        type="url"
                        value={bannerMobile}
                        onChange={(e) => setBannerMobile(e.target.value)}
                        placeholder="https://…/banner-mobile.png"
                      />
                      {bannerMobile.trim() && (
                        <img className="hack-banner-preview" src={bannerMobile.trim()} alt="Mobile banner preview" loading="lazy" />
                      )}
                      <p className="hack-banner-note">Seen by every role — students, organizers and admins — wherever this event appears. Leave a field empty to clear that banner. Works in any state, even on live events.</p>
                      {bannerMsg && <p className="hack-banner-msg">{bannerMsg}</p>}
                      <div className="hack-banner-actions">
                        <button className="primary-btn small" disabled={busy === `banner-${h.id}`} onClick={() => saveBanner(h)}>
                          {busy === `banner-${h.id}` ? <LoaderCircle size={13} className="spin"/> : null} Save banners
                        </button>
                        <button className="outline-btn small" onClick={() => setBannerOpenId(null)}>Close</button>
                      </div>
                    </div>
                  )}

                  {String(datesOpenId) === String(h.id) && (
                    <div className="hack-banner-editor">
                      <label>{h.event_type === "quiz" ? "QUIZ START (IST)" : "START DATE"}</label>
                      <input
                        type={h.event_type === "quiz" ? "datetime-local" : "date"}
                        value={dateStart}
                        onChange={(e) => setDateStart(e.target.value)}
                      />
                      <label>{h.event_type === "quiz" ? "QUIZ END (IST)" : "END DATE"}</label>
                      <input
                        type={h.event_type === "quiz" ? "datetime-local" : "date"}
                        value={dateEnd}
                        onChange={(e) => setDateEnd(e.target.value)}
                      />
                      <p className="hack-banner-note">Changes the quiz window (or event dates) without recreating the event. Blocked while the event is live. Leave a field empty to clear that date.</p>
                      {datesMsg && <p className="hack-banner-msg">{datesMsg}</p>}
                      <div className="hack-banner-actions">
                        <button className="primary-btn small" disabled={busy === `dates-${h.id}`} onClick={() => saveDates(h)}>
                          {busy === `dates-${h.id}` ? <LoaderCircle size={13} className="spin"/> : null} Save dates
                        </button>
                        <button className="outline-btn small" onClick={() => setDatesOpenId(null)}>Close</button>
                      </div>
                    </div>
                  )}

                  {String(prizesOpenId) === String(h.id) && (
                    <div className="hack-banner-editor">
                      <label>PRIZE POOL</label>
                      <input
                        type="text"
                        value={prizePool}
                        onChange={(e) => setPrizePool(e.target.value)}
                        placeholder="₹25,000"
                      />
                      <label>PRIZE DETAILS — ONE PRIZE PER LINE</label>
                      <textarea
                        rows={5}
                        value={prizeDetails}
                        onChange={(e) => setPrizeDetails(e.target.value)}
                        placeholder={"1st — ₹8,000\n2nd — ₹5,000\n3rd — ₹3,000\n9 winners — ₹1,000 each"}
                      />
                      <p className="hack-banner-note">Shown in the student event overview PRIZES card. Works in any state, even on published/live events. Leave a field empty to clear it.</p>
                      {prizesMsg && <p className="hack-banner-msg">{prizesMsg}</p>}
                      <div className="hack-banner-actions">
                        <button className="primary-btn small" disabled={busy === `prizes-${h.id}`} onClick={() => savePrizes(h)}>
                          {busy === `prizes-${h.id}` ? <LoaderCircle size={13} className="spin"/> : null} Save prizes
                        </button>
                        <button className="outline-btn small" onClick={() => setPrizesOpenId(null)}>Close</button>
                      </div>
                    </div>
                  )}

                  {String(sponsorsOpenId) === String(h.id) && (
                    <div className="hack-banner-editor">
                      <p className="hack-banner-note">Sponsor cards show on the student event page — logo, brand name and prize text. Clicking a card opens the brand website (the backlink). Works in any state, even on live events.</p>
                      {sponsorsMsg && <p className="hack-banner-msg">{sponsorsMsg}</p>}
                      {sponsorsLoading ? (
                        <p className="hack-banner-note">Loading sponsors…</p>
                      ) : sponsorList.length ? (
                        <div className="hack-sponsor-list">
                          {sponsorList.map((sponsor) => (
                            <div className="hack-sponsor-row" key={sponsor.id}>
                              {sponsor.logo_url
                                ? <img className="hack-sponsor-logo" src={sponsor.logo_url} alt={`${sponsor.name} logo`} loading="lazy" />
                                : <span className="hack-sponsor-logo hack-sponsor-logo-fallback">{String(sponsor.name || "?").slice(0, 1).toUpperCase()}</span>}
                              <div className="hack-sponsor-meta">
                                <strong>{sponsor.name}</strong>
                                <span>{sponsor.prize_text || "No prize text"}</span>
                                <a href={sponsor.website_url} target="_blank" rel="noopener noreferrer">{sponsor.website_url}</a>
                              </div>
                              <span className="status-pill">#{sponsor.sort_order}</span>
                              <button type="button" className="outline-btn small" onClick={() => editSponsor(sponsor)}>Edit</button>
                              {confirmRemoveSponsorId === sponsor.id ? (
                                <>
                                  <button type="button" className="danger-btn small" disabled={busy === `sponsor-delete-${sponsor.id}`} onClick={() => removeSponsor(h, sponsor)}>
                                    {busy === `sponsor-delete-${sponsor.id}` ? <LoaderCircle size={13} className="spin"/> : <Check size={13}/>} Confirm remove
                                  </button>
                                  <button type="button" className="outline-btn small" onClick={() => { setConfirmRemoveSponsorId(null); setSponsorsMsg(""); }}>Cancel</button>
                                </>
                              ) : (
                                <button type="button" className="danger-btn small" disabled={busy === `sponsor-delete-${sponsor.id}`} onClick={() => removeSponsor(h, sponsor)}>
                                  {busy === `sponsor-delete-${sponsor.id}` ? <LoaderCircle size={13} className="spin"/> : <X size={13}/>} Remove
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="hack-banner-note">No sponsors yet for this event. Add the first one below.</p>
                      )}
                      <label>BRAND NAME *</label>
                      <input
                        type="text"
                        value={sponsorForm.name}
                        onChange={(e) => setSponsorForm((f) => ({ ...f, name: e.target.value }))}
                        placeholder="n8n"
                      />
                      <label>LOGO — IMAGE URL</label>
                      <input
                        type="url"
                        value={sponsorForm.logo_url}
                        onChange={(e) => setSponsorForm((f) => ({ ...f, logo_url: e.target.value }))}
                        placeholder="https://…/logo.png"
                      />
                      {sponsorForm.logo_url.trim() && (
                        <img className="hack-sponsor-logo-preview" src={sponsorForm.logo_url.trim()} alt="Sponsor logo preview" loading="lazy" />
                      )}
                      <label>WEBSITE URL (BACKLINK) *</label>
                      <input
                        type="url"
                        value={sponsorForm.website_url}
                        onChange={(e) => setSponsorForm((f) => ({ ...f, website_url: e.target.value }))}
                        placeholder="https://n8n.io"
                      />
                      <label>PRIZE / OFFER TEXT</label>
                      <input
                        type="text"
                        value={sponsorForm.prize_text}
                        onChange={(e) => setSponsorForm((f) => ({ ...f, prize_text: e.target.value }))}
                        placeholder="250 Cloud Pro licences for participants"
                      />
                      <label>DISPLAY ORDER (LOWER SHOWS FIRST)</label>
                      <input
                        type="number"
                        min="0"
                        value={sponsorForm.sort_order}
                        onChange={(e) => setSponsorForm((f) => ({ ...f, sort_order: e.target.value }))}
                      />
                      {sponsorsMsg && <p className="hack-banner-msg">{sponsorsMsg}</p>}
                      <div className="hack-banner-actions">
                        <button className="primary-btn small" disabled={busy === `sponsor-${h.id}`} onClick={() => saveSponsor(h)}>
                          {busy === `sponsor-${h.id}` ? <LoaderCircle size={13} className="spin"/> : <Plus size={13}/>} {editingSponsorId ? "Save sponsor" : "Add sponsor"}
                        </button>
                        {editingSponsorId && (
                          <button className="outline-btn small" onClick={() => { setEditingSponsorId(null); setSponsorForm(blankSponsorForm(sponsorList)); }}>Cancel edit</button>
                        )}
                        <button className="outline-btn small" onClick={() => setSponsorsOpenId(null)}>Close</button>
                      </div>
                    </div>
                  )}

                  {String(importOpenId) === String(h.id) && (
                    <div className="hack-banner-editor">
                      <p className="hack-banner-note">Import participants from an Unstop CSV export — creates student accounts, teams and registrations for this event. Works while the event is a draft; students see it after publishing. Existing accounts are linked, never duplicated or password-reset. Re-running the same file is safe.</p>
                      <label>UNSTOP CSV FILE</label>
                      <input type="file" accept=".csv,text/csv" onChange={onImportFile} />
                      {importFileName && <p className="hack-banner-note">Selected: {importFileName}</p>}
                      <label>BATCH TAG (ROLLBACK LABEL)</label>
                      <input type="text" value={importBatchTag} onChange={(e) => setImportBatchTag(e.target.value)} placeholder="openverse-unstop-2026-12-18" />
                      <label>EXCLUDE THESE NAMES — ONE PER LINE (CANCELLED STUDENTS)</label>
                      <textarea rows={5} value={importExcludeNames} onChange={(e) => setImportExcludeNames(e.target.value)} />
                      <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                        <input type="checkbox" checked={importGeneratePasswords} onChange={(e) => setImportGeneratePasswords(e.target.checked)} />
                        Generate passwords + download credentials sheet (Excel CSV: name, username, CC ID, email, password, team, role)
                      </label>
                      <p className="hack-banner-note">New accounts get a generated password in the sheet; existing accounts are linked and marked "existing account" — their password is never reset. Dry run never generates passwords. Keep the downloaded sheet safe.</p>
                      <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                        <input type="checkbox" checked={importTempPassword} onChange={(e) => setImportTempPassword(e.target.checked)} />
                        Temp password = email (forced change on first login) — no credential mail needed
                      </label>
                      <p className="hack-banner-note">New accounts can log in with their email as both email and password, then must set a real password before the dashboard opens. Announce this in the WhatsApp group. Existing accounts are never touched.</p>
                      {importMsg && <p className="hack-banner-msg">{importMsg}</p>}
                      {importSummary && (
                        <div className="hack-tags">
                          <span>{importSummary.dryRun ? "Dry run" : "Imported"}</span>
                          <span>Participants {importSummary.participants}</span>
                          <span>Teams {importSummary.teams}</span>
                          <span>Leaders {importSummary.leaders}</span>
                          <span>Members {importSummary.members}</span>
                          <span>Excluded {importSummary.excluded}</span>
                          {importSummary.usersNew !== undefined && <span>New accounts {importSummary.usersNew}</span>}
                          {importSummary.usersExisting !== undefined && <span>Existing linked {importSummary.usersExisting}</span>}
                          {importSummary.usersCreated !== undefined && <span>Accounts created {importSummary.usersCreated}</span>}
                          {importSummary.teamsCreated !== undefined && <span>Teams created {importSummary.teamsCreated}</span>}
                          {importSummary.participantsAdded !== undefined && <span>Registrations added {importSummary.participantsAdded}</span>}
                        </div>
                      )}
                      {repairSummary && (
                        <div className="hack-tags">
                          <span>{repairSummary.dryRun ? "Repair dry run" : "Repaired"}</span>
                          <span>Intended teams {repairSummary.intendedTeams}</span>
                          <span>Portal teams {repairSummary.portalTeamsBefore}</span>
                          <span>Already correct {repairSummary.alreadyCorrect}</span>
                          <span>Teams to repair {repairSummary.teamsToRepair}</span>
                          <span>Students in them {repairSummary.membersToMove}</span>
                          {repairSummary.teamsCreated !== undefined && <span>Teams created {repairSummary.teamsCreated}</span>}
                          {repairSummary.membersMoved !== undefined && <span>Members moved {repairSummary.membersMoved}</span>}
                          {(repairSummary.details || []).map((d, i) => (
                            <span key={i}>{d.team}: {d.members} students</span>
                          ))}
                        </div>
                      )}
                      {importErrors.length > 0 && (
                        <div>
                          {importErrors.slice(0, 10).map((e, i) => (
                            <p className="hack-banner-note" key={i}>{e}</p>
                          ))}
                        </div>
                      )}
                      <div className="hack-banner-actions">
                        <button type="button" className="outline-btn small" disabled={busy === `import-${h.id}` || !importCsvText} onClick={() => runImport(h, true)}>
                          {busy === `import-${h.id}` ? <LoaderCircle size={13} className="spin"/> : null} Dry run
                        </button>
                        {confirmImport ? (
                          <>
                            <button type="button" className="primary-btn small" disabled={busy === `import-${h.id}`} onClick={() => runImport(h, false)}>
                              {busy === `import-${h.id}` ? <LoaderCircle size={13} className="spin"/> : <Check size={13}/>} Confirm import
                            </button>
                            <button type="button" className="outline-btn small" onClick={() => { setConfirmImport(false); setImportMsg(""); }}>Cancel</button>
                          </>
                        ) : (
                          <button type="button" className="primary-btn small" disabled={busy === `import-${h.id}` || !importCsvText} onClick={() => runImport(h, false)}>
                            Import participants
                          </button>
                        )}
                        {importCredentials.length > 0 && (
                          <button type="button" className="outline-btn small" onClick={() => downloadCredentialsSheet(importCredentials)}>
                            Download credentials sheet again ({importCredentials.length} rows)
                          </button>
                        )}
                        {confirmTempPasswords ? (
                          <>
                            <button type="button" className="primary-btn small" disabled={busy === `temp-pw-${h.id}`} onClick={() => runSetTempPasswords(h)}>
                              {busy === `temp-pw-${h.id}` ? <LoaderCircle size={13} className="spin"/> : <Check size={13}/>} Confirm set temp passwords
                            </button>
                            <button type="button" className="outline-btn small" onClick={() => { setConfirmTempPasswords(false); setImportMsg(""); }}>Cancel</button>
                          </>
                        ) : (
                          <button type="button" className="outline-btn small" disabled={busy === `temp-pw-${h.id}`} onClick={() => runSetTempPasswords(h)}>
                            Set temp passwords (email)
                          </button>
                        )}
                        <button type="button" className="outline-btn small" disabled={busy === `repair-${h.id}` || !importCsvText} onClick={() => runRepairTeams(h, true)}>
                          Repair merged teams (dry run)
                        </button>
                        {confirmRepair ? (
                          <>
                            <button type="button" className="primary-btn small" disabled={busy === `repair-${h.id}`} onClick={() => runRepairTeams(h, false)}>
                              {busy === `repair-${h.id}` ? <LoaderCircle size={13} className="spin"/> : <Check size={13}/>} Confirm repair
                            </button>
                            <button type="button" className="outline-btn small" onClick={() => { setConfirmRepair(false); setImportMsg(""); }}>Cancel</button>
                          </>
                        ) : (
                          <button type="button" className="outline-btn small" disabled={busy === `repair-${h.id}` || !importCsvText} onClick={() => runRepairTeams(h, false)}>
                            Repair merged teams
                          </button>
                        )}
                        <button type="button" className="outline-btn small" onClick={() => setImportOpenId(null)}>Close</button>
                      </div>
                    </div>
                  )}
                  {String(mailOpenId) === String(h.id) && (
                    <div className="hack-banner-editor">
                      <p className="hack-banner-note">Bulk mail via ZeptoMail (10,000 free credits). Send a test mail to yourself first and check Primary inbox. Daily cap is 100 until Zoho review lifts it — keep batch size at 95, then raise it. Offset moves automatically after each batch so nobody gets the same mail twice.</p>
                      <label>TEST MAIL TO (YOUR EMAIL)</label>
                      <input type="email" value={mailTestTo} onChange={(e) => setMailTestTo(e.target.value)} placeholder="mailmeaskoushik@gmail.com" />
                      <div className="hack-banner-actions">
                        <button type="button" className="outline-btn small" disabled={busy === `mail-test-${h.id}` || !mailTestTo.trim()} onClick={() => runMailTest(h)}>
                          {busy === `mail-test-${h.id}` ? <LoaderCircle size={13} className="spin"/> : null} Send test mail
                        </button>
                      </div>
                      <label>BATCH SIZE (MAX PER SEND) / OFFSET (SKIP FIRST N)</label>
                      <div style={{ display: "flex", gap: 8 }}>
                        <input type="number" min="1" max="2000" value={mailMaxCount} onChange={(e) => setMailMaxCount(e.target.value)} />
                        <input type="number" min="0" value={mailOffset} onChange={(e) => setMailOffset(e.target.value)} />
                      </div>
                      <label>ANNOUNCEMENT SUBJECT</label>
                      <input type="text" value={mailSubject} onChange={(e) => setMailSubject(e.target.value)} />
                      <label>ANNOUNCEMENT BODY — {"{{name}} {{team}} {{ccId}} {{event}}"} AUTO-FILL</label>
                      <textarea rows={8} value={mailBody} onChange={(e) => setMailBody(e.target.value)} />
                      <label>AUDIENCE</label>
                      <select value={mailAudience} onChange={(e) => setMailAudience(e.target.value)}>
                        <option value="all">All participants</option>
                        <option value="leaders">Team leaders only</option>
                        <option value="members">Members only</option>
                      </select>
                      {mailSummary && (
                        <div className="hack-tags">
                          <span>{mailSummary.dryRun ? "Dry run" : "Sent"}</span>
                          <span>Audience {mailSummary.audience}</span>
                          <span>Total {mailSummary.total}</span>
                          {mailSummary.willSend !== undefined && <span>Will send {mailSummary.willSend}</span>}
                          {mailSummary.sent !== undefined && <span>Delivered {mailSummary.sent}</span>}
                          {mailSummary.failed !== undefined && <span>Failed {mailSummary.failed}</span>}
                          {mailSummary.remaining !== undefined && <span>Remaining {mailSummary.remaining}</span>}
                          {mailSummary.configured === false && <span>ZeptoMail env vars missing</span>}
                        </div>
                      )}
                      <div className="hack-banner-actions">
                        <button type="button" className="outline-btn small" disabled={busy === `mail-${h.id}`} onClick={() => runMailParticipants(h, true)}>
                          Dry run count
                        </button>
                        {confirmMailSend ? (
                          <>
                            <button type="button" className="primary-btn small" disabled={busy === `mail-${h.id}`} onClick={() => runMailParticipants(h, false)}>
                              {busy === `mail-${h.id}` ? <LoaderCircle size={13} className="spin"/> : <Check size={13}/>} Confirm send
                            </button>
                            <button type="button" className="outline-btn small" onClick={() => { setConfirmMailSend(false); setMailMsg(""); }}>Cancel</button>
                          </>
                        ) : (
                          <button type="button" className="primary-btn small" disabled={busy === `mail-${h.id}`} onClick={() => runMailParticipants(h, false)}>
                            Send announcement
                          </button>
                        )}
                      </div>
                      <label>CREDENTIAL MAILS — UPLOAD DOWNLOADED CREDENTIALS SHEET CSV</label>
                      <input type="file" accept=".csv,text/csv" onChange={onCredFile} />
                      {credFileName && <p className="hack-banner-note">Selected: {credFileName} · {credRows.length} rows</p>}
                      <p className="hack-banner-note">Each student gets their login email + generated password + CC ID + team. Existing accounts get a no-password variant. Passwords are read in your browser and never stored.</p>
                      {credSummary && (
                        <div className="hack-tags">
                          <span>{credSummary.dryRun ? "Dry run" : "Sent"}</span>
                          <span>Total {credSummary.total}</span>
                          {credSummary.newAccounts !== undefined && <span>New {credSummary.newAccounts}</span>}
                          {credSummary.existingAccounts !== undefined && <span>Existing {credSummary.existingAccounts}</span>}
                          {credSummary.willSend !== undefined && <span>Will send {credSummary.willSend}</span>}
                          {credSummary.sent !== undefined && <span>Delivered {credSummary.sent}</span>}
                          {credSummary.failed !== undefined && <span>Failed {credSummary.failed}</span>}
                          {credSummary.remaining !== undefined && <span>Remaining {credSummary.remaining}</span>}
                          {credSummary.configured === false && <span>ZeptoMail env vars missing</span>}
                        </div>
                      )}
                      <div className="hack-banner-actions">
                        <button type="button" className="outline-btn small" disabled={busy === `mail-cred-${h.id}` || !credRows.length} onClick={() => runMailCredentials(h, true)}>
                          Dry run count
                        </button>
                        {confirmCredSend ? (
                          <>
                            <button type="button" className="primary-btn small" disabled={busy === `mail-cred-${h.id}`} onClick={() => runMailCredentials(h, false)}>
                              {busy === `mail-cred-${h.id}` ? <LoaderCircle size={13} className="spin"/> : <Check size={13}/>} Confirm credential send
                            </button>
                            <button type="button" className="outline-btn small" onClick={() => { setConfirmCredSend(false); setMailMsg(""); }}>Cancel</button>
                          </>
                        ) : (
                          <button type="button" className="primary-btn small" disabled={busy === `mail-cred-${h.id}` || !credRows.length} onClick={() => runMailCredentials(h, false)}>
                            Send credential mails
                          </button>
                        )}
                        <button type="button" className="outline-btn small" onClick={() => setMailOpenId(null)}>Close</button>
                      </div>
                      {mailMsg && <p className="hack-banner-msg">{mailMsg}</p>}
                    </div>
                  )}
                </div>

                <div className="hack-stats">
                  <div><b>{h.participant_count ?? 0}</b><span>Participants</span></div>
                  <div><b>{h.team_count ?? 0}</b><span>Teams</span></div>
                  <div><b>{h.submission_count ?? 0}</b><span>Submissions</span></div>
                  <div><b>{h.current_round ?? 1}</b><span>Round</span></div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </Panel>
  );
}

function CreateHackathon({ onCancel, onCreate }) {
  const [form, setForm] = useState({
    title: "",
    description: "",
    track: "AI / ML",
    location: "",
    expected_date: "",
    max_teams: "10",
    prize_pool: "",
    prize_details: "",
    // v6.17 — quiz events
    event_type: "hackathon",
    duration_minutes: "30",
    negative_marks: "0",
    max_participants: "100",
    quiz_start: "",
    quiz_end: "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // v6.38 — rounds chosen at creation: 1-3 rounds, each with a
  // name, a requirement (what students must submit) and an
  // AI-usage flag, plus the banner URLs.
  // v6.44 — each round also carries its own start/end time and
  // its own timer switch (no more one global timer checkbox).
  const [roundCount, setRoundCount] = useState(3);
  const [createRounds, setCreateRounds] = useState([
    { title: "", requirement: "", ai: false, start: "", end: "", timer: false, submissionType: "idea" },
    { title: "", requirement: "", ai: false, start: "", end: "", timer: false, submissionType: "idea" },
    { title: "", requirement: "", ai: false, start: "", end: "", timer: false, submissionType: "idea" },
  ]);
  const [bannerWeb, setBannerWeb] = useState("");
  const [bannerMobile, setBannerMobile] = useState("");

  // v6.39 — participant type: 1 = Individual (solo), 2-4 = team cap.
  const [participantSize, setParticipantSize] = useState("4");
  // v6.39 — invite-only chosen at creation, not only in the panel.
  const [inviteOnly, setInviteOnly] = useState(false);

  const changeRoundCount = (n) => {
    setRoundCount(n);
    setCreateRounds((current) => {
      const next = current.slice(0, n);
      while (next.length < n) next.push({ title: "", requirement: "", ai: false, start: "", end: "", timer: false, submissionType: "idea" });
      return next;
    });
  };

  const update = (key, value) => setForm((x) => ({ ...x, [key]: value }));
  const isQuiz = form.event_type === "quiz";

  // v6.20 — datetime-local values are wall-clock IST: attach the
  // +05:30 offset so Postgres stores the exact IST window.
  const toIST = (v) => {
    if (!v) return null;
    return v.length === 16 ? `${v}:00+05:30` : `${v}+05:30`;
  };

  const submit = async (e) => {
    e.preventDefault();
    setError("");

    if (!form.title.trim() || !form.description.trim() || !form.track.trim()) {
      setError("Title, description and track are required.");
      return;
    }

    if (isQuiz) {
      const duration = Number(form.duration_minutes);
      const cap = Number(form.max_participants);
      const negative = Number(form.negative_marks);
      if (!Number.isInteger(duration) || duration < 1) {
        setError("Quiz duration must be at least 1 minute.");
        return;
      }
      if (!Number.isInteger(cap) || cap < 1) {
        setError("Maximum participants must be at least 1.");
        return;
      }
      if (!Number.isFinite(negative) || negative < 0) {
        setError("Negative marking cannot be below 0.");
        return;
      }
      if (form.quiz_start && form.quiz_end && form.quiz_end <= form.quiz_start) {
        setError("Quiz end time must be after the quiz start time.");
        return;
      }
    } else {
      const maxTeams = Number(form.max_teams);
      if (!Number.isInteger(maxTeams) || maxTeams < 1) {
        setError("Maximum teams must be at least 1.");
        return;
      }
      // v6.44 — per-round schedule is chosen at creation.
      for (let i = 0; i < roundCount; i++) {
        const r = createRounds[i];
        if (r?.start && r?.end && new Date(r.end) <= new Date(r.start)) {
          setError(`Round ${i + 1} end time must be after start time.`);
          return;
        }
      }
    }

    setSaving(true);
    try {
      if (isQuiz) {
        await onCreate({
          title: form.title.trim(),
          description: form.description.trim(),
          track: form.track.trim(),
          location: form.location.trim(),
          expected_date: toIST(form.quiz_start) || form.expected_date || null,
          end_date: toIST(form.quiz_end),
          event_type: "quiz",
          max_teams: Number(form.max_participants),
          settings: {
            duration_minutes: Number(form.duration_minutes),
            negative_marks: Number(form.negative_marks),
            max_participants: Number(form.max_participants),
          },
        });
      } else {
        await onCreate({
          title: form.title.trim(),
          description: form.description.trim(),
          track: form.track.trim(),
          location: form.location.trim(),
          expected_date: form.expected_date || null,
          max_teams: Number(form.max_teams),
          // v6.39 — participant type chosen at creation.
          max_team_size: Number(participantSize),
          // v6.39 — invite-only chosen at creation.
          invite_only: inviteOnly,
          // v6.38 — rounds and banners chosen at creation.
          // v6.44 — each round carries its own schedule + timer.
          rounds: createRounds.slice(0, roundCount).map((r, i) => ({
            round_number: i + 1,
            title: r.title.trim() || `Round ${i + 1}`,
            requirement: r.requirement.trim() || null,
            ai_usage_required: !!r.ai,
            start_at: toIST(r.start),
            end_at: toIST(r.end),
            show_timer: !!r.timer,
            submission_type: i === 0 ? (r.submissionType || "idea") : "idea",
          })),
          prize_pool: form.prize_pool.trim() || null,
          prize_details: form.prize_details.trim() || null,
          banner_web_url: bannerWeb.trim() || null,
          banner_mobile_url: bannerMobile.trim() || null,
        });
      }
    } catch (err) {
      setError(err.message || "Failed to create hackathon.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel
      eyebrow="Event operations"
      title={isQuiz ? "Create quiz" : "Create hackathon"}
      description={
        isQuiz
          ? "Create a quiz draft first, add questions in Quiz Builder, then submit for admin approval. Set the start and end times (IST) for a strict quiz window. Questions lock once the quiz is published."
          : "Create a draft first. The expected date is informational; publication and round activation stay manual."
      }
      action={<button className="outline-btn" onClick={onCancel}>Back</button>}
    >
      <form className="org-form" onSubmit={submit}>
        <Field label="Event type" required>
          <select className="org-input" value={form.event_type} onChange={(e) => update("event_type", e.target.value)}>
            <option value="hackathon">Hackathon</option>
            <option value="quiz">Quiz</option>
          </select>
        </Field>
        <Field label={isQuiz ? "Quiz title" : "Hackathon title"} required>
          <input className="org-input" value={form.title} onChange={(e) => update("title", e.target.value)} placeholder={isQuiz ? "e.g. FirstCommit '26 — Tech Quiz" : "e.g. Campus Innovation Challenge"} />
        </Field>
        <Field label="Location">
          <input className="org-input" value={form.location} onChange={(e) => update("location", e.target.value)} placeholder="Online / Chennai / Campus" />
        </Field>
        <Field label="Track" required>
          <select className="org-input" value={form.track} onChange={(e) => update("track", e.target.value)}>
            <option>AI / ML</option>
            <option>Open Innovation</option>
            <option>Web Development</option>
            <option>FinTech</option>
            <option>Climate Tech</option>
            <option>Cybersecurity</option>
            <option>Mobile App Development</option>
            <option>Data Science</option>
          </select>
        </Field>
        {isQuiz ? (
          <>
            <Field label="Maximum participants" required>
              <input className="org-input" type="number" min="1" step="1" value={form.max_participants} onChange={(e) => update("max_participants", e.target.value)} />
            </Field>
            <Field label="Duration (minutes)" required>
              <input className="org-input" type="number" min="1" step="1" value={form.duration_minutes} onChange={(e) => update("duration_minutes", e.target.value)} />
            </Field>
            <Field label="Negative marks per wrong answer">
              <input className="org-input" type="number" min="0" step="0.25" value={form.negative_marks} onChange={(e) => update("negative_marks", e.target.value)} />
            </Field>
          </>
        ) : (
          <Field label="Maximum teams" required>
            <input className="org-input" type="number" min="1" step="1" value={form.max_teams} onChange={(e) => update("max_teams", e.target.value)} />
          </Field>
        )}
        {!isQuiz && (
          <Field label="Participant type">
            <select className="org-input" value={participantSize} onChange={(e) => setParticipantSize(e.target.value)}>
              <option value="1">Individual — solo</option>
              <option value="2">Team — up to 2</option>
              <option value="3">Team — up to 3</option>
              <option value="4">Team — up to 4</option>
            </select>
          </Field>
        )}
        {isQuiz ? (
          <>
            <Field label="Quiz start (IST)">
              <input className="org-input" type="datetime-local" value={form.quiz_start} onChange={(e) => update("quiz_start", e.target.value)} />
            </Field>
            <Field label="Quiz end (IST)">
              <input className="org-input" type="datetime-local" value={form.quiz_end} onChange={(e) => update("quiz_end", e.target.value)} />
            </Field>
          </>
        ) : (
          <Field label="Expected date">
            <input className="org-input" type="date" value={form.expected_date} onChange={(e) => update("expected_date", e.target.value)} />
          </Field>
        )}
        <Field label="Description" required full>
          <textarea className="org-input textarea" rows={7} value={form.description} onChange={(e) => update("description", e.target.value)} placeholder={isQuiz ? "Explain the quiz, syllabus, eligibility and rules..." : "Explain the hackathon, challenge, eligibility and what participants should build..."} />
        </Field>

        {!isQuiz && (
          <>
            <Field label="Number of rounds" required>
              <select className="org-input" value={roundCount} onChange={(e) => changeRoundCount(Number(e.target.value))}>
                <option value={1}>1 round</option>
                <option value={2}>2 rounds</option>
                <option value={3}>3 rounds</option>
              </select>
            </Field>
            {createRounds.slice(0, roundCount).map((r, i) => (
              <div key={i} style={{ border: "1px solid #222", borderRadius: 10, padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
                <b>Round {i + 1}</b>
                <Field label="Round name">
                  <input className="org-input" value={r.title} onChange={(e) => setCreateRounds((current) => current.map((x, j) => j === i ? { ...x, title: e.target.value } : x))} placeholder={`e.g. Round ${i + 1} — Dashboard Recreation`} />
                </Field>
                <Field label="Requirement — what students must submit" full>
                  <textarea className="org-input textarea" rows={3} value={r.requirement} onChange={(e) => setCreateRounds((current) => current.map((x, j) => j === i ? { ...x, requirement: e.target.value } : x))} placeholder="e.g. Recreate the dashboard + Login + Register pages and submit the demo link." />
                </Field>
                <Field label="AI usage">
                  <select className="org-input" value={r.ai ? "yes" : "no"} onChange={(e) => setCreateRounds((current) => current.map((x, j) => j === i ? { ...x, ai: e.target.value === "yes" } : x))}>
                    <option value="no">AI usage not required</option>
                    <option value="yes">AI usage required</option>
                  </select>
                </Field>
                <Field label="Round start (IST)">
                  <input className="org-input" type="datetime-local" value={r.start} onChange={(e) => setCreateRounds((current) => current.map((x, j) => j === i ? { ...x, start: e.target.value } : x))} />
                </Field>
                <Field label="Round end (IST)">
                  <input className="org-input" type="datetime-local" value={r.end} onChange={(e) => setCreateRounds((current) => current.map((x, j) => j === i ? { ...x, end: e.target.value } : x))} />
                </Field>
                <label style={{ display: "flex", gap: 10, alignItems: "center", cursor: "pointer" }}>
                  <input type="checkbox" checked={!!r.timer} onChange={(e) => setCreateRounds((current) => current.map((x, j) => j === i ? { ...x, timer: e.target.checked } : x))} />
                  <span>Show countdown timer for this round</span>
                </label>
                {i === 0 && (
                  <Field label="Round 1 submission type">
                    <select className="org-input" value={r.submissionType || "idea"} onChange={(e) => setCreateRounds((current) => current.map((x, j) => j === i ? { ...x, submissionType: e.target.value } : x))}>
                      <option value="idea">Idea text — students submit a problem statement</option>
                      <option value="demo">Demo links — GitHub + live demo + note (PDF optional)</option>
                    </select>
                  </Field>
                )}
              </div>
            ))}
            <label style={{ display: "flex", gap: 10, alignItems: "center", cursor: "pointer" }}>
              <input type="checkbox" checked={inviteOnly} onChange={(e) => setInviteOnly(e.target.checked)} />
              <span>Invite-only event — students need an invite code to join</span>
            </label>
            <Field label="Prize Pool">
              <input className="org-input" value={form.prize_pool} onChange={(e) => update("prize_pool", e.target.value)} placeholder="₹25,000" />
            </Field>
            <Field label="Prize Details — one prize per line" full>
              <textarea className="org-input textarea" rows={4} value={form.prize_details} onChange={(e) => update("prize_details", e.target.value)} placeholder={"1st — ₹8,000\n2nd — ₹5,000\n3rd — ₹3,000\n9 winners — ₹1,000 each"} />
            </Field>
            <Field label="Banner — web image URL">
              <input className="org-input" value={bannerWeb} onChange={(e) => setBannerWeb(e.target.value)} placeholder="https://…/banner-web.png" />
            </Field>
            <Field label="Banner — mobile image URL">
              <input className="org-input" value={bannerMobile} onChange={(e) => setBannerMobile(e.target.value)} placeholder="https://…/banner-mobile.png" />
            </Field>
          </>
        )}

        {error && <div className="form-error">{error}</div>}

        <div className="form-footer">
          <div>
            <b>Draft workflow</b>
            <span>{isQuiz ? "Create → Add questions in Quiz Builder → Submit approval → Publish → Go LIVE." : "Create → Submit approval → Publish → Go LIVE → activate R1/R2/R3 manually."}</span>
          </div>
          <button className="primary-btn" disabled={saving}>
            {saving ? <><LoaderCircle size={14} className="spin" /> Creating...</> : <><Plus size={14} /> Create draft</>}
          </button>
        </div>
      </form>
    </Panel>
  );
}

function Field({ label, required, full, children }) {
  return (
    <label className={`org-field ${full ? "full" : ""}`}>
      <span>{label}{required && <em>*</em>}</span>
      {children}
    </label>
  );
}

/* =========================================================
   v6.17 — QUIZ BUILDER (organizer question bank)
   Questions are editable only while the quiz is NOT
   published — the backend enforces the same lock.
========================================================= */
function QuizBuilder({ hackathons, forceQuizId }) {
  const quizzes = (hackathons || []).filter((h) => h.event_type === "quiz");
  const [quizId, setQuizId] = useState("");
  const [questions, setQuestions] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [qForm, setQForm] = useState({
    question_text: "",
    question_type: "MCQ",
    options: ["", "", "", ""],
    correct_index: 0,
    marks: 1,
  });

  const selected = forceQuizId
    ? quizzes.find((q) => String(q.id) === String(forceQuizId)) || quizzes[0] || null
    : quizzes.find((q) => String(q.id) === String(quizId)) || quizzes[0] || null;
  const effectiveId = selected?.id || "";
  const locked = selected?.publication_status === "PUBLISHED";

  const load = async (id) => {
    if (!id) { setQuestions([]); return; }
    setLoading(true); setError("");
    try {
      const data = await apiFetch(`/quizzes/${id}/questions`);
      setQuestions(Array.isArray(data?.questions) ? data.questions : []);
    } catch (err) {
      setError(err.message || "Failed to load questions.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!effectiveId) return;
    let cancelled = false;
    apiFetch(`/quizzes/${effectiveId}/questions`)
      .then((data) => { if (!cancelled) setQuestions(Array.isArray(data?.questions) ? data.questions : []); })
      .catch((err) => { if (!cancelled) setError(err.message || "Failed to load questions."); });
    return () => { cancelled = true; };
  }, [effectiveId]);

  const resetForm = () => {
    setEditingId(null);
    setQForm({ question_text: "", question_type: "MCQ", options: ["", "", "", ""], correct_index: 0, marks: 1 });
  };

  const startEdit = (q) => {
    setEditingId(q.id);
    setQForm({
      question_text: q.question_text || "",
      question_type: q.question_type || "MCQ",
      options: q.question_type === "TRUE_FALSE" ? ["True", "False"] : [...(q.options || []), "", "", "", ""].slice(0, 6),
      correct_index: Number(q.correct_index) || 0,
      marks: Number(q.marks) || 1,
    });
    setMessage("");
  };

  const submitQuestion = async (e) => {
    e.preventDefault();
    setError(""); setMessage("");
    if (!effectiveId) return;
    if (!qForm.question_text.trim()) { setError("Question text is required."); return; }
    const options = qForm.question_type === "TRUE_FALSE"
      ? ["True", "False"]
      : qForm.options.map((o) => o.trim()).filter(Boolean);
    if (qForm.question_type === "MCQ" && options.length < 2) {
      setError("MCQ questions need at least 2 options.");
      return;
    }
    if (qForm.correct_index < 0 || qForm.correct_index >= options.length) {
      setError("Pick the correct option.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        question_text: qForm.question_text.trim(),
        question_type: qForm.question_type,
        options,
        correct_index: Number(qForm.correct_index),
        marks: Number(qForm.marks) || 1,
      };
      if (editingId) {
        await apiFetch(`/quizzes/${effectiveId}/questions/${editingId}`, { method: "PATCH", body: JSON.stringify(payload) });
        setMessage("Question updated.");
      } else {
        await apiFetch(`/quizzes/${effectiveId}/questions`, { method: "POST", body: JSON.stringify(payload) });
        setMessage("Question added.");
      }
      resetForm();
      await load(effectiveId);
    } catch (err) {
      setError(err.message || "Failed to save question.");
    } finally {
      setSaving(false);
    }
  };

  const removeQuestion = async (id) => {
    if (!window.confirm("Delete this question?")) return;
    setError(""); setMessage("");
    try {
      await apiFetch(`/quizzes/${effectiveId}/questions/${id}`, { method: "DELETE" });
      setMessage("Question deleted.");
      await load(effectiveId);
    } catch (err) {
      setError(err.message || "Failed to delete question.");
    }
  };

  const totalMarks = (questions || []).reduce((sum, q) => sum + (Number(q.marks) || 0), 0);

  return (
    <Panel
      eyebrow="Event operations"
      title="Quiz Builder"
      description="Build the question bank for a quiz event. MCQ single-correct and True/False only — both auto-scored."
    >
      {!quizzes.length ? (
        <Empty text="No quiz events yet. Create an event with type Quiz first." />
      ) : (
        <>
          {!forceQuizId && (
            <Field label="Quiz event">
              <select className="org-input" value={effectiveId} onChange={(e) => setQuizId(e.target.value)}>
                {quizzes.map((q) => (
                  <option key={q.id} value={q.id}>{q.title} · {String(q.publication_status || "").toUpperCase()}</option>
                ))}
              </select>
            </Field>
          )}

          {locked && (
            <div className="form-error">Questions are locked — this quiz is already published. Unpublishing is not supported in v1; create a new quiz draft for changes.</div>
          )}
          {selected && (
            <p className="hack-meta">
              {(questions?.length ?? 0)} questions · {totalMarks} total marks · {Number(selected.settings?.duration_minutes) || 30} minutes
              {Number(selected.settings?.negative_marks) ? ` · −${selected.settings.negative_marks} per wrong answer` : " · no negative marking"}
            </p>
          )}

          {!locked && (
            <form className="org-form" onSubmit={submitQuestion}>
              <Field label="Question type" required>
                <select className="org-input" value={qForm.question_type} onChange={(e) => setQForm((x) => ({ ...x, question_type: e.target.value, correct_index: 0, options: e.target.value === "TRUE_FALSE" ? ["True", "False"] : ["", "", "", ""] }))}>
                  <option value="MCQ">MCQ (single correct)</option>
                  <option value="TRUE_FALSE">True / False</option>
                </select>
              </Field>
              <Field label="Question" required full>
                <textarea className="org-input textarea" rows={3} value={qForm.question_text} onChange={(e) => setQForm((x) => ({ ...x, question_text: e.target.value }))} placeholder="Type the question..." />
              </Field>
              {qForm.question_type === "MCQ" && qForm.options.map((opt, i) => (
                <Field key={i} label={`Option ${i + 1}`}>
                  <input className="org-input" value={opt} onChange={(e) => setQForm((x) => ({ ...x, options: x.options.map((o, j) => (j === i ? e.target.value : o)) }))} placeholder={`Option ${i + 1}`} />
                </Field>
              ))}
              {qForm.question_type === "MCQ" && (
                <div className="form-footer">
                  <button type="button" className="outline-btn small" disabled={qForm.options.length >= 6} onClick={() => setQForm((x) => ({ ...x, options: [...x.options, ""] }))}>+ Add option</button>
                  <button type="button" className="outline-btn small" disabled={qForm.options.length <= 2} onClick={() => setQForm((x) => ({ ...x, options: x.options.slice(0, -1), correct_index: Math.min(x.correct_index, x.options.length - 2) }))}>− Remove last</button>
                </div>
              )}
              <Field label="Correct option" required>
                <select className="org-input" value={qForm.correct_index} onChange={(e) => setQForm((x) => ({ ...x, correct_index: Number(e.target.value) }))}>
                  {(qForm.question_type === "TRUE_FALSE" ? ["True", "False"] : qForm.options.map((o, i) => o.trim() || `Option ${i + 1}`)).map((label, i) => (
                    <option key={i} value={i}>{label}</option>
                  ))}
                </select>
              </Field>
              <Field label="Marks" required>
                <input className="org-input" type="number" min="1" step="1" value={qForm.marks} onChange={(e) => setQForm((x) => ({ ...x, marks: e.target.value }))} />
              </Field>
              <div className="form-footer">
                <div><b>{editingId ? "Editing question" : "New question"}</b><span>{editingId ? "Save overwrites the stored question." : "Questions save in order; they appear to students in this order."}</span></div>
                <span style={{ display: "flex", gap: 8 }}>
                  {editingId && <button type="button" className="outline-btn" onClick={resetForm}>Cancel edit</button>}
                  <button className="primary-btn" disabled={saving}>{saving ? "Saving..." : editingId ? "Save question" : "Add question"}</button>
                </span>
              </div>
            </form>
          )}

          {error && <div className="form-error">{error}</div>}
          {message && <div className="form-success">{message}</div>}
          {questions === null && !error && <p className="hack-meta">Loading questions...</p>}
          {loading && <p className="hack-meta">Loading questions...</p>}

          {(questions || []).map((q, i) => (
            <article className="hack-card" key={q.id}>
              <div className="hack-main">
                <div className="hack-title-row">
                  <h3>Q{i + 1}. {q.question_text}</h3>
                  <span className="status-pill">{q.question_type} · {q.marks} mark{q.marks === 1 ? "" : "s"}</span>
                </div>
                <p className="hack-meta">
                  {(q.options || []).map((o, j) => `${j === Number(q.correct_index) ? "✓ " : ""}${o}`).join("  |  ")}
                </p>
                {!locked && (
                  <div className="hack-actions">
                    <button className="outline-btn small" onClick={() => startEdit(q)}><Edit3 size={13} /> Edit</button>
                    <button className="outline-btn small" onClick={() => removeQuestion(q.id)}><X size={13} /> Delete</button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </>
      )}
    </Panel>
  );
}

/* v6.34 — organizer "View in Sheets": spreadsheet-style student sheets.
   Quiz sheet: rank, name, email, CC ID, test time, proctor faults, marks,
   status. Rank: submitted attempts by score desc, earlier submission wins
   ties; in-progress attempts show no rank. Hackathon sheet: same idea over
   participants joined with the backend leaderboard (team score + rank);
   hackathons have no timed test or proctoring, so no time/fault columns. */
function downloadCsvFile(filename, head, rows) {
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = [head, ...rows].map((row) => row.map(esc).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
}

function fmtSheetWhen(d) {
  if (!d) return "—";
  try { return new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }); } catch { return String(d); }
}

function QuizSheetView({ rows, eventTitle, onBack }) {
  const submitted = (rows || [])
    .filter((s) => s.status === "SUBMITTED")
    .slice()
    .sort((a, b) => (Number(b.score ?? -1) - Number(a.score ?? -1)) || (new Date(a.submitted_at || 0) - new Date(b.submitted_at || 0)));
  const rankOf = new Map(submitted.map((s, i) => [s.id, i + 1]));
  const durationMin = (s) => {
    if (!s.started_at || !s.submitted_at) return "—";
    const m = Math.round((new Date(s.submitted_at) - new Date(s.started_at)) / 60000);
    return Number.isFinite(m) ? `${m} min` : "—";
  };
  const faults = (s) => {
    const parts = [];
    if (Number(s.tab_switches) > 0) parts.push(`${s.tab_switches} tab switch${Number(s.tab_switches) === 1 ? "" : "es"}`);
    if (Number(s.fullscreen_exits) > 0) parts.push(`${s.fullscreen_exits} fullscreen exit${Number(s.fullscreen_exits) === 1 ? "" : "s"}`);
    return parts.length ? parts.join(", ") : "Clean";
  };
  const sheetRows = (rows || []).map((s) => ({
    rank: rankOf.get(s.id) ?? "—",
    name: s.user_name || "—",
    email: s.user_email || "—",
    cc: s.user_cc_id || "—",
    time: s.status === "SUBMITTED" ? `${fmtSheetWhen(s.started_at)} · ${durationMin(s)}` : `Started ${fmtSheetWhen(s.started_at)} · In progress`,
    faults: faults(s),
    marks: (s.score === null || s.score === undefined) ? "—" : `${s.score} / ${s.total_marks}`,
    status: s.status === "SUBMITTED" ? (s.result_posted ? "Submitted · Posted" : "Submitted") : "In progress",
  }));
  const head = ["Rank", "Student name", "Email", "CC ID", "Test time", "Faults", "Marks", "Status"];
  return (
    <div>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
        <button className="outline-btn small" onClick={onBack}>← Back to submissions</button>
        <button className="primary-btn small" onClick={() => downloadCsvFile(`${String(eventTitle || "quiz").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-sheets.csv`, head, sheetRows.map((r) => [r.rank, r.name, r.email, r.cc, r.time, r.faults, r.marks, r.status]))}>Download CSV</button>
        <span className="hack-meta">{sheetRows.length} students · Rank by marks, earlier submission wins ties</span>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Rank</th><th>Student</th><th>Email</th><th>CC ID</th><th>Test time</th><th>Faults</th><th>Marks</th><th>Status</th></tr></thead>
          <tbody>{sheetRows.map((r, i) => (
            <tr key={i}>
              <td><b>{r.rank}</b></td>
              <td><b>{r.name}</b></td>
              <td>{r.email}</td>
              <td>{r.cc}</td>
              <td>{r.time}</td>
              <td style={r.faults === "Clean" ? undefined : { color: "#991b1b" }}>{r.faults}</td>
              <td><b>{r.marks}</b></td>
              <td>{r.status}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

function HackathonSheetView({ participants, board, eventTitle, onBack }) {
  const byTeam = new Map((board || []).map((r) => [String(r.team_name || r.team?.name || ""), r]));
  const sheetRows = (participants || []).map((p) => {
    const teamName = p.team_name || p.team?.name || "Not assigned";
    const row = byTeam.get(String(teamName));
    return {
      rank: row?.rank ?? "—",
      name: p.name || p.user_name || "—",
      email: p.email || "—",
      cc: p.campus_code_id || p.campusCodeId || "—",
      team: teamName,
      marks: (row?.score ?? row?.overall_score ?? null) === null ? "—" : String(row.score ?? row.overall_score),
      status: row ? "Ranked" : "No result yet",
    };
  });
  const head = ["Rank", "Student name", "Email", "CC ID", "Team", "Marks", "Status"];
  return (
    <div>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
        <button className="outline-btn small" onClick={onBack}>← Back to participants</button>
        <button className="primary-btn small" onClick={() => downloadCsvFile(`${String(eventTitle || "hackathon").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-sheets.csv`, head, sheetRows.map((r) => [r.rank, r.name, r.email, r.cc, r.team, r.marks, r.status]))}>Download CSV</button>
        <span className="hack-meta">{sheetRows.length} students · Marks and rank from the team leaderboard</span>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Rank</th><th>Student</th><th>Email</th><th>CC ID</th><th>Team</th><th>Marks</th><th>Status</th></tr></thead>
          <tbody>{sheetRows.map((r, i) => (
            <tr key={i}>
              <td><b>{r.rank}</b></td>
              <td><b>{r.name}</b></td>
              <td>{r.email}</td>
              <td>{r.cc}</td>
              <td>{r.team}</td>
              <td><b>{r.marks}</b></td>
              <td>{r.status}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

function QuizManager({ hackathons, onRefresh }) {
  const quizzes = (hackathons || []).filter((h) => h.event_type === "quiz");
  const [quizId, setQuizId] = useState("");
  const [tab, setTab] = useState("controls");
  const [subs, setSubs] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [showCount, setShowCount] = useState(10);
  const [checked, setChecked] = useState({});
  const [showSheets, setShowSheets] = useState(false);

  const selected = quizzes.find((q) => String(q.id) === String(quizId)) || quizzes[0] || null;
  const effectiveId = selected?.id || "";
  const published = selected?.publication_status === "PUBLISHED";
  const approval = selected?.approval_status;
  const status = selected?.status;

  const loadSubs = async (id) => {
    if (!id) { setSubs([]); return; }
    setLoading(true); setError("");
    try {
      const data = await apiFetch(`/quizzes/${id}/submissions`);
      setSubs(Array.isArray(data?.submissions) ? data.submissions : []);
    } catch (err) {
      setError(err.message || "Failed to load submissions.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { setChecked({}); }, [effectiveId]);
  useEffect(() => {
    if (tab === "submissions" && effectiveId) loadSubs(effectiveId);
  }, [tab, effectiveId]);

  const runAction = async (label, fn, confirmText) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true); setError(""); setMessage("");
    try {
      await fn();
      setMessage(`${label} done.`);
      onRefresh?.();
    } catch (err) {
      setError(err.message || `${label} failed.`);
    } finally {
      setBusy(false);
    }
  };

  const submitApproval = () => runAction("Submitted for approval", () =>
    apiFetch(`/hackathons/${effectiveId}/submit-approval`, { method: "POST" }));
  const publish = () => runAction("Published for registration", () =>
    apiFetch(`/hackathons/${effectiveId}/publish`, { method: "POST" }));
  const start = () => runAction("Quiz started", () =>
    apiFetch(`/hackathons/${effectiveId}/status`, { method: "PATCH", body: JSON.stringify({ status: "LIVE" }) }),
    "Start the quiz? Students will be able to begin their attempt.");
  const stop = () => runAction("Quiz stopped", () =>
    apiFetch(`/quizzes/${effectiveId}/stop`, { method: "POST" }),
    "Stop the quiz? All open attempts will be auto-scored and no new attempts can start.");

  const postSelected = async () => {
    const ids = Object.keys(checked).filter((id) => checked[id]);
    if (!ids.length) { setError("Select at least one student first."); return; }
    if (!window.confirm(`Post results for ${ids.length} student(s)? They will see their score right away.`)) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const data = await apiFetch(`/quizzes/${effectiveId}/post-results`, { method: "POST", body: JSON.stringify({ attemptIds: ids }) });
      setMessage(`Results posted for ${data?.posted_count ?? ids.length} student(s).`);
      setChecked({});
      await loadSubs(effectiveId);
    } catch (err) {
      setError(err.message || "Failed to post results.");
    } finally {
      setBusy(false);
    }
  };

  const all = subs || [];
  const shown = showCount === "all" ? all : all.slice(0, Number(showCount));
  const selectedCount = Object.keys(checked).filter((id) => checked[id]).length;
  const allShownChecked = shown.length > 0 && shown.every((s) => checked[s.id]);
  const toggleAllShown = () => {
    const next = { ...checked };
    if (allShownChecked) shown.forEach((s) => delete next[s.id]);
    else shown.forEach((s) => { next[s.id] = true; });
    setChecked(next);
  };
  const fmtWhen = (d) => {
    if (!d) return "—";
    try { return new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }); } catch { return String(d); }
  };
  const phaseText = !published
    ? approval === "PENDING" ? "Waiting for admin approval." : approval === "APPROVED" ? "Approved — ready to publish for registration." : "Draft — submit for approval first."
    : status === "OPEN" ? "Open for registration — students can register but cannot start yet."
    : status === "LIVE" ? "Live — students are attempting now."
    : status === "COMPLETED" ? "Stopped — post results from Submissions & Results."
    : `Status: ${status || "—"}.`;

  return (
    <Panel
      eyebrow="Event operations"
      title="Quiz Manager"
      description="One place for a quiz: questions, lifecycle, submissions and results. No rounds — quizzes are solo, timed attempts."
    >
      {!quizzes.length ? (
        <Empty text="No quiz events yet. Create an event with type Quiz first." />
      ) : (
        <>
          <Field label="Quiz event">
            <select className="org-input" value={effectiveId} onChange={(e) => setQuizId(e.target.value)}>
              {quizzes.map((q) => (
                <option key={q.id} value={q.id}>{q.title} · {String(q.publication_status || "").toUpperCase()} · {String(q.status || "").toUpperCase()}</option>
              ))}
            </select>
          </Field>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
            <button className={tab === "controls" ? "primary-btn small" : "outline-btn small"} onClick={() => setTab("controls")}>Controls</button>
            <button className={tab === "questions" ? "primary-btn small" : "outline-btn small"} onClick={() => setTab("questions")}>Questions</button>
            <button className={tab === "submissions" ? "primary-btn small" : "outline-btn small"} onClick={() => setTab("submissions")}>Submissions & Results</button>
          </div>

          {error && <div className="form-error">{error}</div>}
          {message && <p className="hack-meta" style={{ color: "#3f6212" }}>{message}</p>}

          {tab === "controls" && selected && (
            <div>
              <p className="hack-meta">
                {phaseText}
                {selected.start_date && <> · Window: {fmtWhen(selected.start_date)}{selected.end_date ? ` → ${fmtWhen(selected.end_date)}` : ""}</>}
                {Number(selected.participant_count) > 0 && <> · {selected.participant_count} registered</>}
              </p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
                {!published && approval !== "PENDING" && approval !== "APPROVED" && (
                  <button className="primary-btn" disabled={busy} onClick={submitApproval}>Submit for approval</button>
                )}
                {!published && approval === "APPROVED" && (
                  <button className="primary-btn" disabled={busy} onClick={publish}>Publish for registration</button>
                )}
                {published && status === "OPEN" && (
                  <button className="primary-btn" disabled={busy} onClick={start}>Start quiz</button>
                )}
                {published && status === "LIVE" && (
                  <button className="danger-btn small" disabled={busy} onClick={stop}>Stop quiz</button>
                )}
                {published && status === "COMPLETED" && (
                  <span className="hack-meta">Quiz stopped. Open Submissions & Results to post scores.</span>
                )}
              </div>
              <p className="hack-meta" style={{ marginTop: 12 }}>
                Publish opens registration only — students cannot attempt until you hit Start quiz.
                Results stay hidden until you post them, and a student sees only their score, never
                which answers were right or wrong.
              </p>
            </div>
          )}

          {tab === "questions" && (
            <QuizBuilder hackathons={hackathons} forceQuizId={effectiveId} />
          )}

          {tab === "submissions" && (
            <div>
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
                <Field label="Show">
                  <select className="org-input" value={showCount} onChange={(e) => setShowCount(e.target.value === "all" ? "all" : Number(e.target.value))}>
                    <option value={5}>Top 5</option>
                    <option value={10}>Top 10</option>
                    <option value={50}>Top 50</option>
                    <option value="all">All</option>
                  </select>
                </Field>
                <span className="hack-meta">
                  {all.filter((s) => s.status === "SUBMITTED").length} submitted · {all.filter((s) => s.result_posted).length} results posted
                </span>
                <button className="outline-btn small" disabled={loading} onClick={() => loadSubs(effectiveId)}>Refresh</button>
                <button className="primary-btn small" disabled={loading || !all.length} onClick={() => setShowSheets(true)}>View in Sheets</button>
              </div>
              {showSheets ? (
                <QuizSheetView rows={all} eventTitle={selected?.title || "Quiz"} onBack={() => setShowSheets(false)} />
              ) : loading ? (
                <p className="hack-meta">Loading submissions…</p>
              ) : !all.length ? (
                <Empty text="No attempts yet. Students appear here once they start the quiz." />
              ) : (
                <>
                  <div style={{ display: "flex", gap: 10, alignItems: "center", padding: "8px 0", borderBottom: "1px solid #e5e5e0" }}>
                    <input type="checkbox" checked={allShownChecked} onChange={toggleAllShown} />
                    <strong style={{ fontSize: 13 }}>Select all shown ({shown.length})</strong>
                  </div>
                  {shown.map((s) => (
                    <div key={s.id} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "12px 0", borderBottom: "1px solid #eee" }}>
                      <input type="checkbox" style={{ marginTop: 4 }} checked={Boolean(checked[s.id])} disabled={s.status !== "SUBMITTED" || Boolean(s.result_posted)} onChange={(e) => setChecked((x) => ({ ...x, [s.id]: e.target.checked }))} />
                      <div style={{ flex: 1 }}>
                        <strong style={{ fontSize: 14 }}>{s.user_name}</strong>
                        <span className="hack-meta" style={{ display: "block" }}>{s.user_email} · {s.status === "SUBMITTED" ? `Submitted ${fmtWhen(s.submitted_at)}` : "Attempt in progress"}</span>
                        {(Number(s.fullscreen_exits) > 0 || Number(s.tab_switches) > 0) && (
                          <span className="hack-meta" style={{ display: "block", color: "#991b1b" }}>
                            Flags — fullscreen exits: {s.fullscreen_exits} · tab switches: {s.tab_switches}
                          </span>
                        )}
                      </div>
                      <div style={{ textAlign: "right" }}>
                        <strong style={{ fontSize: 14 }}>{s.score === null || s.score === undefined ? "—" : `${s.score} / ${s.total_marks}`}</strong>
                        <span className="hack-meta" style={{ display: "block" }}>{s.correct_count ?? "—"} / {s.question_count ?? "—"} correct</span>
                        {s.result_posted && <span className="hack-meta" style={{ display: "block", color: "#3f6212" }}>POSTED</span>}
                      </div>
                    </div>
                  ))}
                  <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginTop: 16 }}>
                    <button className="primary-btn" disabled={busy || selectedCount === 0 || status !== "COMPLETED"} onClick={postSelected}>
                      Post results for selected ({selectedCount})
                    </button>
                    {status !== "COMPLETED" && (
                      <span className="hack-meta">Stop the quiz first — results can only be posted after it ends.</span>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}
    </Panel>
  );
}

function Rounds({ hackathon, hackathons, selectedId, setSelectedId, onRefresh, onGoLive }) {
  const [rounds, setRounds] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = async () => {
    if (!hackathon?.id) {
      setRounds([]);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const data = await apiFetch(`/hackathons/${hackathon.id}/rounds`);
      const fetched = arr(data, "rounds", "data")
        .slice()
        .sort((a, b) => Number(a.round_number) - Number(b.round_number));
      // v6.38 — rounds are whatever the event actually has (1-3);
      // only events created before rounds existed fall back to
      // three empty placeholders.
      // v6.44 — a round with no explicit timer flag falls back to
      // the event's flag, so older events keep today's behavior.
      const base = fetched.length ? fetched : [1, 2, 3].map((n) => ({
        round_number: n,
        title: `Round ${n}`,
        status: "SCHEDULED",
      }));
      setRounds(base.map((r) => ({
        ...r,
        show_timer: r.show_timer ?? !!hackathon?.show_timer,
        submission_type: r.submission_type || "idea",
      })));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [hackathon?.id]);

  // v6.9.5: derive from freshly-loaded rounds so the header never goes stale
  const liveRound = rounds.find(
    (r) => String(r.status || "").toUpperCase() === "LIVE"
  );
  const displayCurrentRound = liveRound
    ? liveRound.round_number
    : (hackathon?.current_round ?? 1);

  const save = async () => {
    if (!hackathon) return;
    setBusy("save");
    setError("");
    try {
      await apiFetch(`/hackathons/${hackathon.id}/rounds/schedule`, {
        method: "PUT",
        body: JSON.stringify({
          rounds: rounds.map((r) => {
            const n = Number(r.round_number);
            return {
              round_number: n,
              title: r?.title?.trim() || `Round ${n}`,
              start_at: r?.start_at || null,
              end_at: r?.end_at || null,
              requirement: r?.requirement?.trim() || null,
              ai_usage_required: !!r?.ai_usage_required,
              show_timer: !!r?.show_timer,
              submission_type: r?.submission_type || "idea",
            };
          }),
        }),
      });
      setMessage("Round configuration saved.");
      await load();
      await onRefresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };

  // v6.44 — API timestamps are ISO; datetime-local needs the
  // wall-clock form (the create form's toIST, reversed).
  const toLocalInput = (v) => {
    if (!v) return "";
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return "";
    const off = d.getTimezoneOffset();
    return new Date(d.getTime() - off * 60000).toISOString().slice(0, 16);
  };

  const roundAction = async (number, action) => {
    setBusy(`${action}-${number}`);
    setError("");
    setMessage("");
    try {
      const endpoint = action === "activate"
        ? `/hackathons/${hackathon.id}/rounds/${number}/activate`
        : action === "reopen"
          ? `/hackathons/${hackathon.id}/rounds/${number}/lifecycle/reopen`
          : `/hackathons/${hackathon.id}/rounds/${number}/complete`;
      const data = await apiFetch(endpoint, { method: "POST" });
      setMessage(data?.message || `Round ${number} updated.`);
      await load();
      await onRefresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };

  return (
    <Panel
      eyebrow="Rounds"
      title="Rounds & manual control"
      description="Round activation is manual. Round 2 becomes available after Round 1 is completed, and Round 3 follows Round 2."
      action={<Picker hackathons={hackathons} selectedId={selectedId} setSelectedId={setSelectedId} />}
    >
      {error && <div className="form-error">{error}</div>}
      {message && <div className="form-success">{message}</div>}
      {!hackathon ? <Empty text="Select a hackathon." /> : loading ? <Loading /> : (
        <>
          <div className="round-banner">
            <div>
              <span>MANUAL LIFECYCLE</span>
              <h3>{hackathon.title}</h3>
              <p>Status: {hackathon.status || "—"} · Current round: {displayCurrentRound}</p>
            </div>
            <span className={`status-pill ${statusClass(hackathon.status)}`}>{hackathon.status || "DRAFT"}</span>
          </div>

          <div className="round-grid">
            {hackathon && String(hackathon.status).toUpperCase() !== "LIVE" && (
              <div className="round-blocker">
                <span className="round-blocker-icon"><Zap size={16} /></span>
                <div className="round-blocker-copy">
                  <strong>Rounds are locked.</strong>
                  <p>
                    This hackathon is currently <b>{String(hackathon.status || "DRAFT").toUpperCase()}</b>.
                    It must be <b>LIVE</b> before Round 1 can be activated
                    {String(hackathon.publication_status || "").toUpperCase() !== "PUBLISHED" ? " (publish it first, then go live)" : ""}.
                  </p>
                </div>
                <button
                  type="button"
                  className="live-btn"
                  disabled={!!busy || !onGoLive}
                  onClick={() => onGoLive && onGoLive()}
                >
                  <Zap size={14} /> GO LIVE NOW
                </button>
              </div>
            )}
            {rounds.map((r) => {
              const n = Number(r.round_number);
              const st = String(r.status || "SCHEDULED").toUpperCase();
              const previous = rounds.find((x) => Number(x.round_number) === n - 1);
              const canActivate =
                hackathon.status === "LIVE" &&
                st !== "LIVE" &&
                st !== "COMPLETED" &&
                (n === 1 || String(previous?.status).toUpperCase() === "COMPLETED");
              const canComplete = st === "LIVE";
              const canReopen = st === "COMPLETED" || st === "LIVE";

              return (
                <div className="round-card" key={n}>
                  <div className="round-card-top">
                    <div>
                      <span>ROUND {n}</span>
                      <input
                        value={r.title || ""}
                        disabled={st === "LIVE" || st === "COMPLETED"}
                        onChange={(e) => setRounds((current) => current.map((x) =>
                          Number(x.round_number) === n ? { ...x, title: e.target.value } : x
                        ))}
                      />
                    </div>
                    <span className={`status-pill ${statusClass(st)}`}>{st}</span>
                  </div>
                  <textarea
                    className="org-input textarea"
                    rows={3}
                    placeholder="Requirement — what students must submit for this round"
                    value={r.requirement || ""}
                    disabled={st === "LIVE" || st === "COMPLETED"}
                    onChange={(e) => setRounds((current) => current.map((x) =>
                      Number(x.round_number) === n ? { ...x, requirement: e.target.value } : x
                    ))}
                  />
                  <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <span>AI usage</span>
                    <select
                      className="org-input"
                      value={r.ai_usage_required ? "yes" : "no"}
                      disabled={st === "LIVE" || st === "COMPLETED"}
                      onChange={(e) => setRounds((current) => current.map((x) =>
                        Number(x.round_number) === n ? { ...x, ai_usage_required: e.target.value === "yes" } : x
                      ))}
                    >
                      <option value="no">AI usage not required</option>
                      <option value="yes">AI usage required</option>
                    </select>
                  </label>
                  <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <span>Start (IST)</span>
                    <input
                      className="org-input"
                      type="datetime-local"
                      value={toLocalInput(r.start_at)}
                      disabled={st === "LIVE" || st === "COMPLETED"}
                      onChange={(e) => setRounds((current) => current.map((x) =>
                        Number(x.round_number) === n ? { ...x, start_at: e.target.value ? new Date(e.target.value).toISOString() : null } : x
                      ))}
                    />
                  </label>
                  <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <span>End (IST)</span>
                    <input
                      className="org-input"
                      type="datetime-local"
                      value={toLocalInput(r.end_at)}
                      disabled={st === "LIVE" || st === "COMPLETED"}
                      onChange={(e) => setRounds((current) => current.map((x) =>
                        Number(x.round_number) === n ? { ...x, end_at: e.target.value ? new Date(e.target.value).toISOString() : null } : x
                      ))}
                    />
                  </label>
                  <label style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={!!r.show_timer}
                      disabled={st === "LIVE" || st === "COMPLETED"}
                      onChange={(e) => setRounds((current) => current.map((x) =>
                        Number(x.round_number) === n ? { ...x, show_timer: e.target.checked } : x
                      ))}
                    />
                    <span>Show countdown timer for this round</span>
                  </label>
                  {n === 1 && (
                    <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <span>Submission type</span>
                      <select
                        className="org-input"
                        value={r.submission_type || "idea"}
                        disabled={st === "LIVE" || st === "COMPLETED"}
                        onChange={(e) => setRounds((current) => current.map((x) =>
                          Number(x.round_number) === n ? { ...x, submission_type: e.target.value } : x
                        ))}
                      >
                        <option value="idea">Idea text — problem statement</option>
                        <option value="demo">Demo links — GitHub + live demo + note</option>
                      </select>
                    </label>
                  )}
                  <button className="live-btn wide" disabled={!canActivate || !!busy} onClick={() => roundAction(n, "activate")}>
                    {busy === `activate-${n}` ? <LoaderCircle className="spin" size={14}/> : <Zap size={14}/>}
                    Activate Round {n}
                  </button>
                  <button className="outline-btn wide" disabled={!canComplete || !!busy} onClick={() => roundAction(n, "complete")}>
                    {busy === `complete-${n}` ? <LoaderCircle className="spin" size={14}/> : <CheckCircle2 size={14}/>}
                    Complete Round {n}
                  </button>
                  <button className="outline-btn wide" disabled={!canReopen || !!busy} onClick={() => roundAction(n, "reopen")}>
                    {busy === `reopen-${n}` ? <LoaderCircle className="spin" size={14}/> : <RefreshCw size={14}/>}
                    Reopen Round {n}
                  </button>
                  <p>{n === 1 ? "Available when the hackathon is LIVE." : `Available after Round ${n - 1} is completed.`}</p>
                </div>
              );
            })}
          </div>

          <div className="round-save-row">
            <span>Save round names, times and timer switches before operating the lifecycle.</span>
            <button className="primary-btn" disabled={!!busy || isHackathonCompleted(hackathon)} onClick={save}>
              {busy === "save" ? <LoaderCircle size={14} className="spin"/> : <Settings2 size={14}/>}
              Save configuration
            </button>
          </div>
        </>
      )}
    </Panel>
  );
}

/* =========================================================
   v6.38 — INVITE CODES (organizer panel)
   Paid events: the organizer pastes the paid-student emails
   (from the Unstop paid list) and generates one code per email.
   A code works only for its own email, so sharing a code does
   not let anyone else in. Students already on the portal are
   NOT grandfathered — they need a code too, same as everyone.
========================================================= */
function InviteCodes({ hackathon, hackathons, selectedId, setSelectedId, onRefresh }) {
  const [codes, setCodes] = useState([]);
  const [emails, setEmails] = useState("");
  const [inviteOnly, setInviteOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [copiedId, setCopiedId] = useState("");

  const load = async () => {
    if (!hackathon?.id) { setCodes([]); return; }
    setLoading(true); setError("");
    try {
      const data = await apiFetch(`/hackathons/${hackathon.id}/invite-codes`);
      setCodes(arr(data, "codes", "data"));
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  };

  useEffect(() => {
    setInviteOnly(!!hackathon?.invite_only);
    load();
  }, [hackathon?.id]);

  const toggleInviteOnly = async (value) => {
    if (!hackathon) return;
    setBusy("toggle"); setError(""); setMessage("");
    try {
      await apiFetch(`/hackathons/${hackathon.id}/settings`, {
        method: "PUT",
        body: JSON.stringify({ invite_only: value }),
      });
      setInviteOnly(value);
      setMessage(value
        ? "Invite-code-only is ON — only students with a code can join."
        : "Invite-code-only is OFF — anyone can join.");
      await onRefresh?.();
    } catch (e) { setError(e.message); }
    finally { setBusy(""); }
  };

  const generate = async () => {
    if (!hackathon) return;
    setBusy("generate"); setError(""); setMessage("");
    try {
      const data = await apiFetch(`/hackathons/${hackathon.id}/invite-codes`, {
        method: "POST",
        body: JSON.stringify({ emails }),
      });
      setCodes(arr(data, "codes", "data"));
      setEmails("");
      setMessage("Codes generated. Send each student their own code — a code works only for its email.");
    } catch (e) { setError(e.message); }
    finally { setBusy(""); }
  };

  const revoke = async (codeId) => {
    if (!hackathon) return;
    setBusy(`revoke-${codeId}`); setError("");
    try {
      await apiFetch(`/hackathons/${hackathon.id}/invite-codes/${codeId}`, { method: "DELETE" });
      setCodes((current) => current.filter((c) => c.id !== codeId));
    } catch (e) { setError(e.message); }
    finally { setBusy(""); }
  };

  const copy = async (code) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(code);
      setTimeout(() => setCopiedId(""), 1500);
    } catch {}
  };

  return (
    <Panel
      eyebrow="Event operations"
      title="Invite Codes"
      description="For paid events: issue a code only to students who paid. The student enters it when joining — a code works only for its own email, so a shared code cannot be reused by someone else."
      action={<Picker hackathons={hackathons} selectedId={selectedId} setSelectedId={setSelectedId} />}
    >
      {!hackathon ? (
        <p>Pick a hackathon event from the dropdown above, then the invite-code tools appear here.</p>
      ) : (
        <>
          <label style={{ display: "flex", gap: 10, alignItems: "center", cursor: "pointer", marginBottom: 16 }}>
            <input type="checkbox" checked={inviteOnly} disabled={!!busy} onChange={(e) => toggleInviteOnly(e.target.checked)} />
            <span><b>Invite-code-only event</b> — students without a code cannot join</span>
          </label>
          <Field label="Paid student emails — one per line" full>
            <textarea className="org-input textarea" rows={5} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder={"student1@college.edu\nstudent2@college.edu"} />
          </Field>
          <div style={{ marginBottom: 20 }}>
            <button className="primary-btn" disabled={!!busy || !emails.trim()} onClick={generate}>
              {busy === "generate" ? "GENERATING…" : "Generate codes"}
            </button>
          </div>
          {error && <div className="form-error">{error}</div>}
          {message && <p style={{ color: "#82b91a" }}>{message}</p>}
          {loading ? <p>Loading codes…</p> : codes.length === 0 ? (
            <p>No invite codes yet. Paste the paid list from Unstop and generate.</p>
          ) : (
            <div>
              {codes.map((c) => (
                <div key={c.id} style={{ display: "flex", gap: 12, alignItems: "center", padding: "10px 0", borderBottom: "1px solid #222", flexWrap: "wrap" }}>
                  <span style={{ flex: 1, minWidth: 180 }}>{c.email}</span>
                  <b>{c.code}</b>
                  <span>{c.used_by ? `Used by ${c.used_by_name || "student"}` : "Unused"}</span>
                  <button className="outline-btn" onClick={() => copy(c.code)}>{copiedId === c.code ? "Copied ✓" : "Copy"}</button>
                  {!c.used_by && (
                    <button className="outline-btn" disabled={busy === `revoke-${c.id}`} onClick={() => revoke(c.id)}>Revoke</button>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </Panel>
  );
}

function AdaptionOrganizer({ hackathon, hackathons, selectedId, setSelectedId }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const load = () => {
    if (!hackathon?.id) return;
    setLoading(true); setError("");
    apiFetch(`/hackathons/${hackathon.id}/adaption/organizer`)
      .then(setData)
      .catch((e) => setError(e.message || "Could not load Adaption registrations."))
      .finally(() => setLoading(false));
  };
  useEffect(load, [hackathon?.id]);
  const students = data?.students || [];
  const counts = data?.counts || { total: 0, done: 0, pending: 0 };
  const q = query.trim().toLowerCase();
  const filtered = students.filter((st) =>
    (filter === "all" || (filter === "done") === Boolean(st.adaption_done)) &&
    (!q || [st.name, st.email, st.adaption_email, st.team_name, st.campus_code_id].filter(Boolean).some((v) => String(v).toLowerCase().includes(q)))
  );
  const exportCsv = (rows, name) => {
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["student_name","student_email","cc_id","team_name","team_role","status","adaption_email","adaption_project_url","saved_at"].join(",")];
    rows.forEach((st) => lines.push([st.name, st.email, st.campus_code_id || "", st.team_name || "", st.team_role || "", st.adaption_done ? "DONE" : "PENDING", st.adaption_email || "", st.adaption_project_url || "", st.adaption_saved_at || ""].map(esc).join(",")));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    a.download = name; a.click(); URL.revokeObjectURL(a.href);
  };
  return (
    <Panel eyebrow="Adaption Labs" title="Adaption registrations — every student" description="Leader + all teammates register individually. Round 1 submit is blocked until a full team is done." action={<Picker hackathons={hackathons} selectedId={selectedId} setSelectedId={setSelectedId}/>}>
      {error && <div className="form-error">{error}</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 12, margin: "14px 0" }}>
        {[["Total students", counts.total, "#111"], ["Done ✓", counts.done, "#4a7c00"], ["Pending", counts.pending, "#c0392b"]].map(([label, n, color]) => (
          <div key={label} style={{ background: "#f7f7f4", border: "1px solid #e5e5e0", borderRadius: 14, padding: 16 }}>
            <strong style={{ fontSize: 30, color }}>{n}</strong><div>{label}</div>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
        {["all", "done", "pending"].map((f) => (
          <button key={f} type="button" className="outline-btn small" style={filter === f ? { background: "#111", color: "#fff" } : undefined} onClick={() => setFilter(f)}>{f.toUpperCase()}</button>
        ))}
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, email, team…" style={{ flex: "1 1 220px", padding: "10px 12px", border: "1px solid #ddd", borderRadius: 8 }} />
        <button type="button" className="outline-btn small" onClick={load}>Refresh</button>
        <button type="button" className="outline-btn small" disabled={!counts.done} onClick={() => exportCsv(students.filter((st) => st.adaption_done), "adaption-done.csv")}>Export done CSV ({counts.done})</button>
        <button type="button" className="outline-btn small" disabled={!counts.pending} onClick={() => exportCsv(students.filter((st) => !st.adaption_done), "adaption-pending.csv")}>Export pending CSV ({counts.pending})</button>
      </div>
      {loading ? <Loading /> : (
        <div style={{ overflowX: "auto" }}>
          <p style={{ color: "#666", fontSize: 13 }}>Showing {Math.min(filtered.length, 300)} of {filtered.length} — use search/filter or CSV export for the full list.</p>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead><tr>{["Student", "Team", "Status", "Adaption email"].map((h) => <th key={h} style={{ textAlign: "left", padding: "10px 6px", borderBottom: "2px solid #eee" }}>{h}</th>)}</tr></thead>
            <tbody>
              {filtered.slice(0, 300).map((st) => (
                <tr key={st.user_id}>
                  <td style={{ padding: "10px 6px", borderBottom: "1px solid #eee" }}><b>{st.name}</b><br /><small>{st.email}</small></td>
                  <td style={{ padding: "10px 6px", borderBottom: "1px solid #eee" }}>{st.team_name || "—"}{st.team_role ? <><br /><small>{st.team_role}</small></> : null}</td>
                  <td style={{ padding: "10px 6px", borderBottom: "1px solid #eee" }}><span style={{ fontWeight: 800, color: st.adaption_done ? "#4a7c00" : "#c0392b", background: st.adaption_done ? "#eef7d8" : "#fdecea", padding: "3px 9px", borderRadius: 99 }}>{st.adaption_done ? "DONE" : "PENDING"}</span></td>
                  <td style={{ padding: "10px 6px", borderBottom: "1px solid #eee" }}>{st.adaption_email || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!filtered.length && <p>No students match.</p>}
        </div>
      )}
    </Panel>
  );
}

function Participants({ hackathon, hackathons, selectedId, setSelectedId }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showSheets, setShowSheets] = useState(false);
  const [board, setBoard] = useState(null);
  const [query, setQuery] = useState("");

  const q = query.trim().toLowerCase();
  const filtered = q
    ? items.filter((p) =>
        [
          p.name,
          p.user_name,
          p.email,
          p.campus_code_id,
          p.campusCodeId,
          p.team_name,
          p.team?.name,
        ]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q))
      )
    : items;
  const teamCount = new Set(
    items
      .filter((p) => p.team_name || p.team?.name)
      .map((p) => p.team_name || p.team?.name)
  ).size;
  const withoutTeam = items.filter(
    (p) => !(p.team_name || p.team?.name)
  ).length;

  const openSheets = async () => {
    setShowSheets(true);
    if (board === null && hackathon?.id) {
      try {
        const d = await apiFetch(`/results/hackathon/${hackathon.id}`);
        setBoard(arr(d, "results", "data"));
      } catch { setBoard([]); }
    }
  };

  useEffect(() => {
    if (!hackathon) return setItems([]);
    setLoading(true);
    apiFetch(`/hackathons/${hackathon.id}/participants`)
      .then((d) => setItems(arr(d, "participants", "data")))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [hackathon?.id]);

  return (
    <Panel eyebrow="Participants" title="Registered participants" description="Loaded from the selected hackathon." action={<Picker hackathons={hackathons} selectedId={selectedId} setSelectedId={setSelectedId}/>}>
      {error && <div className="form-error">{error}</div>}
      {loading ? <Loading /> : showSheets ? (
        <HackathonSheetView participants={items} board={board || []} eventTitle={hackathon?.title || "Hackathon"} onBack={() => setShowSheets(false)} />
      ) : items.length ? (
        <>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
          <button className="primary-btn small" onClick={openSheets}>View in Sheets</button>
          <span className="hack-meta">{items.length} students · {teamCount} teams · {withoutTeam} without a team</span>
        </div>
        <div style={{ marginBottom: 12 }}>
          <input
            className="org-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, email, CC ID or team…"
          />
        </div>
        {filtered.length ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Email</th><th>Campus ID</th><th>Team</th></tr></thead>
            <tbody>{filtered.map((p, i) => (
              <tr key={p.id || p.user_id || i}>
                <td><b>{p.name || p.user_name || "—"}</b></td>
                <td>{p.email || "—"}</td>
                <td>{p.campus_code_id || p.campusCodeId || "—"}</td>
                <td>{p.team_name || p.team?.name || "Not assigned"}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        ) : (
          <Empty text="No participants match your search." />
        )}
        </>
      ) : <Empty text="No participants registered for this hackathon." />}
    </Panel>
  );
}

function Teams({ hackathon, hackathons, selectedId, setSelectedId }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selectedTeam, setSelectedTeam] = useState(null);
  const [teamLoading, setTeamLoading] = useState(false);
  const [teamError, setTeamError] = useState("");
  const [query, setQuery] = useState("");
  const [confirmDeleteTeam, setConfirmDeleteTeam] = useState(false);
  const [deletingTeam, setDeletingTeam] = useState(false);
  const [deleteMsg, setDeleteMsg] = useState("");

  const q = query.trim().toLowerCase();
  const filtered = q
    ? items.filter((t) =>
        [
          t.name,
          ...(Array.isArray(t.members)
            ? t.members.flatMap((m) => [m.name, m.user_name, m.email])
            : []),
        ]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q))
      )
    : items;

  useEffect(() => {
    if (!hackathon) {
      setItems([]);
      return;
    }

    setLoading(true);
    setError("");
    apiFetch(`/hackathons/${hackathon.id}/teams`)
      .then((d) => setItems(arr(d, "teams", "data")))
      .catch((e) => setError(e.message || "Unable to load teams."))
      .finally(() => setLoading(false));
  }, [hackathon?.id]);

  const openTeam = async (team) => {
    const teamId = team?.id || team?.team_id;
    if (!teamId) {
      setSelectedTeam(team);
      return;
    }

    setSelectedTeam(team);
    setTeamLoading(true);
    setTeamError("");
    setConfirmDeleteTeam(false);

    try {
      const data = await apiFetch(`/teams/${teamId}`);
      setSelectedTeam(data?.team || data?.data || data);
    } catch (e) {
      setTeamError(e.message || "Unable to load complete team details.");
    } finally {
      setTeamLoading(false);
    }
  };

  const closeTeam = () => {
    if (!teamLoading && !deletingTeam) {
      setSelectedTeam(null);
      setTeamError("");
      setConfirmDeleteTeam(false);
    }
  };

  /* Inline two-step confirm — window.confirm can be suppressed. */
  const deleteSelectedTeam = async () => {
    const teamId = selectedTeam?.id || selectedTeam?.team_id;
    if (!teamId || !hackathon?.id || deletingTeam) return;
    if (!confirmDeleteTeam) {
      setConfirmDeleteTeam(true);
      return;
    }
    setDeletingTeam(true);
    setTeamError("");
    try {
      const data = await apiFetch(
        `/hackathons/${hackathon.id}/teams/${teamId}`,
        { method: "DELETE" }
      );
      setItems((list) =>
        list.filter((t) => String(t.id || t.team_id) !== String(teamId))
      );
      setDeleteMsg(
        data?.message ||
          "Team deleted. Its students stay registered and can create or join a new team."
      );
      setSelectedTeam(null);
      setConfirmDeleteTeam(false);
    } catch (e) {
      setTeamError(e.message || "Unable to delete this team.");
      setConfirmDeleteTeam(false);
    } finally {
      setDeletingTeam(false);
    }
  };

  const members = Array.isArray(selectedTeam?.members)
    ? selectedTeam.members
    : [];

  return (
    <>
      <Panel
        eyebrow="Teams"
        title="Teams"
        description="Click any team to inspect its leader, members and current status."
        action={
          <Picker
            hackathons={hackathons}
            selectedId={selectedId}
            setSelectedId={setSelectedId}
          />
        }
      >
        {error && <div className="form-error">{error}</div>}
        {deleteMsg && <div className="form-success">{deleteMsg}</div>}
        <div style={{ marginBottom: 12 }}>
          <input
            className="org-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by team name or member…"
          />
        </div>
        {loading ? (
          <Loading />
        ) : filtered.length ? (
          <div className="team-grid organizer-team-grid">
            {filtered.map((t, i) => (
              <button
                type="button"
                className="team-card organizer-team-card"
                key={t.id || t.team_id || i}
                onClick={() => openTeam(t)}
              >
                <div className="team-icon"><Users size={17} /></div>
                <div className="team-card-copy">
                  <h3>{t.name || `Team ${i + 1}`}</h3>
                  <p>{t.status || "BUILDING"}</p>
                </div>
                <strong>
                  {t.member_count ?? t.members?.length ?? 0}
                  <small> members</small>
                </strong>
                <ChevronRight size={16} className="team-card-arrow" />
              </button>
            ))}
          </div>
        ) : (
          <Empty text={q ? "No teams match your search." : "No teams found."} />
        )}
      </Panel>

      {selectedTeam && (
        <div className="organizer-team-modal-backdrop" onMouseDown={closeTeam}>
          <div
            className="organizer-team-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="organizer-team-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="organizer-team-modal-head">
              <div>
                <span>TEAM DETAILS</span>
                <h2 id="organizer-team-title">
                  {selectedTeam.name || selectedTeam.team_name || "Team"}
                </h2>
                <p>{hackathon?.title || "Selected hackathon"}</p>
              </div>
              <button className="organizer-modal-close" onClick={closeTeam} aria-label="Close team details">
                <X size={19} />
              </button>
            </div>

            {teamError && <div className="form-error">{teamError}</div>}

            {teamLoading ? (
              <Loading />
            ) : (
              <div className="organizer-team-modal-body">
                <div className="team-detail-stats">
                  <div>
                    <span>STATUS</span>
                    <b>{selectedTeam.status || "BUILDING"}</b>
                  </div>
                  <div>
                    <span>MEMBERS</span>
                    <b>{selectedTeam.member_count ?? members.length}</b>
                  </div>
                  <div>
                    <span>TEAM ID</span>
                    <b>{selectedTeam.id || selectedTeam.team_id || "—"}</b>
                  </div>
                </div>

                <div className="team-leader-card">
                  <span>TEAM LEADER</span>
                  <div className="team-member-avatar">
                    {(selectedTeam.leader?.name || selectedTeam.leader_name || "L").slice(0, 1).toUpperCase()}
                  </div>
                  <div>
                    <b>{selectedTeam.leader?.name || selectedTeam.leader_name || "Leader not available"}</b>
                    <p>{selectedTeam.leader?.email || selectedTeam.leader_email || ""}</p>
                  </div>
                </div>

                <div className="team-members-section">
                  <div className="team-section-heading">
                    <span>TEAM MEMBERS</span>
                    <b>{members.length}</b>
                  </div>

                  {members.length ? (
                    <div className="team-member-list">
                      {members.map((member, index) => (
                        <div className="team-member-row" key={member.id || member.user_id || index}>
                          <div className="team-member-avatar">
                            {(member.name || member.user_name || "M").slice(0, 1).toUpperCase()}
                          </div>
                          <div>
                            <b>{member.name || member.user_name || "Member"}</b>
                            <p>{member.email || member.user_email || "Email not available"}</p>
                            <p>{member.campus_code_id || member.campusCodeId || "—"}</p>
                          </div>
                          <span>
                            {String(member.role || "MEMBER").toUpperCase()}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <Empty text="Member details are not available for this team." />
                  )}
                </div>

                <div className="organizer-team-delete">
                  {confirmDeleteTeam ? (
                    <>
                      <p>
                        Delete “{selectedTeam.name || "this team"}”? Leader and
                        members stay registered and can create or join a new
                        team. Teams with a project or submission cannot be
                        deleted. This cannot be undone.
                      </p>
                      <div className="organizer-team-delete-actions">
                        <button
                          type="button"
                          className="organizer-team-delete-cancel"
                          onClick={() => setConfirmDeleteTeam(false)}
                          disabled={deletingTeam}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="organizer-team-delete-confirm"
                          onClick={deleteSelectedTeam}
                          disabled={deletingTeam}
                        >
                          {deletingTeam ? "Deleting…" : "Confirm delete team"}
                        </button>
                      </div>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="organizer-team-delete-btn"
                      onClick={deleteSelectedTeam}
                    >
                      Delete team
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function Projects({ hackathon, hackathons, selectedId, setSelectedId }) {
  const [teams, setTeams] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!hackathon) return setTeams([]);
    setLoading(true);
    apiFetch(`/hackathons/${hackathon.id}/teams`)
      .then((d) => setTeams(arr(d, "teams", "data")))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [hackathon?.id]);

  return (
    <Panel eyebrow="Projects" title="Projects" description="Project information exposed through the live team records." action={<Picker hackathons={hackathons} selectedId={selectedId} setSelectedId={setSelectedId}/>}>
      {error && <div className="form-error">{error}</div>}
      {loading ? <Loading /> : teams.length ? (
        <div className="project-grid">
          {teams.map((t, i) => {
            const project = t.project || t.projects?.[0] || t;
            return (
              <article className="project-card" key={t.id || i}>
                <div className="project-top"><FolderGit2 size={17}/><span>{t.status || "TEAM"}</span></div>
                <h3>{project.project_title || project.title || t.project_title || "Project workspace"}</h3>
                <p>{project.description || t.project_description || "Project details are available when the team has submitted them."}</p>
                <div><b>{t.name || "Team"}</b><span>{project.repository_url || project.repo_url || "Repository not provided"}</span></div>
              </article>
            );
          })}
        </div>
      ) : <Empty text="No projects found." />}
    </Panel>
  );
}


function OrganizerSubmissions({
  hackathon,
  hackathons,
  selectedId,
  setSelectedId,
}) {
  const [round, setRound] = useState(1);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [selectedSubmission, setSelectedSubmission] = useState(null);
  const [reviewScore, setReviewScore] = useState("");
  const [reviewFeedback, setReviewFeedback] = useState("");
  const [reviewBusy, setReviewBusy] = useState("");
  const [confirmDeleteSubmission, setConfirmDeleteSubmission] = useState(false);
  const [deletingSubmission, setDeletingSubmission] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [bulkProgress, setBulkProgress] = useState(null);
  const loadSeq = useRef(0);

  // Search: filter the current round's submissions by team, submitter or text.
  const searchText = searchQuery.trim().toLowerCase();
  const visibleItems = !searchText
    ? items
    : items.filter((s) =>
        [
          s.team_name,
          s.team?.name,
          s.submitted_by_name,
          s.submitted_by?.name,
          s.team_id,
          s.problem_statement,
          s.adaption_email,
          s.project_description,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(searchText)
      );
  const pendingCount = items.filter(
    (s) => !(s.ai_analyzed_at || s.ai_score != null)
  ).length;

  const adaptionExportItems = (() => {
    const seen = new Set();
    return visibleItems.filter((s) => {
      const status = s.decision?.decision || s.status || "";
      const email = String(s.adaption_email || "").trim().toLowerCase();
      if (!email || !s.adaption_registered) return false;
      if (["DRAFT", "PENDING_APPROVAL"].includes(status)) return false;
      if (seen.has(email)) return false;
      seen.add(email);
      return true;
    });
  })();

  const exportAdaptionCsv = () => {
    const esc = (v) => {
      let text = String(v ?? "");
      if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const rows = [["team_name","leader_name","leader_email","submitted_by_name","submitted_by_email","adaption_email","adaption_project_url","adaption_registered","status","submitted_at"]];
    adaptionExportItems.forEach((s) => rows.push([
      s.team_name || s.team?.name || "", s.team?.leader_name || "", s.team?.leader_email || "",
      s.submitted_by_name || s.submitted_by?.name || "", s.submitted_by_email || s.submitted_by?.email || "",
      s.adaption_email || "", s.adaption_project_url || "", s.adaption_registered ? "YES" : "NO",
      s.decision?.decision || s.status || "", s.submitted_at || s.created_at || "",
    ]));
    const blob = new Blob(["\uFEFF" + rows.map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `adaption-mails-${(hackathon?.title || "hackathon").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const load = async (roundNumber = round) => {
    if (!hackathon?.id) {
      setItems([]);
      return;
    }

    const seq = ++loadSeq.current;
    setLoading(true);
    setError("");

    try {
      const data = await apiFetch(
        `/organizer/round${roundNumber}/hackathons/${hackathon.id}/submissions`
      );
      // v6.9.4: ignore stale responses when tabs are switched mid-flight
      if (seq !== loadSeq.current) return;
      const nextItems = arr(data, "submissions", "data");
      setItems(nextItems);
      return nextItems;
    } catch (e) {
      if (seq !== loadSeq.current) return;
      setItems([]);
      setError(e.message || `Unable to load Round ${roundNumber} submissions.`);
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  };

  useEffect(() => {
    setSelectedSubmission(null);
    setConfirmDeleteSubmission(false);
    setReviewFeedback("");
    setReviewScore("");
    load(round);
  }, [hackathon?.id, round]);

  const openSubmission = (submission) => {
    setError("");
    setReviewBusy("");
    setConfirmDeleteSubmission(false);
    setSelectedSubmission(submission);
    // The saved team score lives at different paths per round —
    // R1: decision.score | R2: organizer_decision.score | R3: score.
    // Reading only submission.score left the box empty on re-open.
    const existingScore =
      submission?.decision?.score ??
      submission?.organizer_decision?.score ??
      submission?.score;
    setReviewScore(
      existingScore !== null && existingScore !== undefined
        ? String(existingScore)
        : ""
    );
    // v6.3: feedback lives at different paths per round —
    // R1: decision.feedback | R2: organizer_decision.feedback | R3: organizer_feedback
    // v6.9: feedback_draft is the saved-but-undecided note
    setReviewFeedback(
      submission?.feedback_draft ||
        submission?.organizer_feedback ||
        submission?.decision?.feedback ||
        submission?.organizer_decision?.feedback ||
        ""
    );
  };

  const closeSubmission = () => {
    if (reviewBusy || deletingSubmission) return;
    setConfirmDeleteSubmission(false);
    // v6.9: keep reviewFeedback so a typed-but-unsaved note is never silently lost
    setSelectedSubmission(null);
    setReviewScore("");
  };

  const analyzeSubmission = async (submissionId, roundNumber) => {
    if (!submissionId) return;

    const key = `ai-${roundNumber}-${submissionId}`;
    setBusy(key);
    setError("");
    setMessage("");

    try {
      const endpoint =
        roundNumber === 1
          ? `/organizer/round1/submissions/${submissionId}/analyze`
          : `/organizer/round2/submissions/${submissionId}/analyze`;

      await apiFetch(endpoint, { method: "POST" });
      setMessage(`Round ${roundNumber} AI analysis completed.`);
      const refreshedItems = await load(roundNumber);
      const updatedSubmission = refreshedItems?.find(
        (item) => String(item.id || item.submission_id) === String(submissionId)
      );
      if (updatedSubmission) setSelectedSubmission(updatedSubmission);
    } catch (e) {
      setError(e.message || `Round ${roundNumber} AI analysis failed.`);
    } finally {
      setBusy("");
    }
  };

  // Bulk AI analysis: run the per-submission analyze endpoint for every
  // not-yet-analyzed submission in the current round, with live progress.
  // R3 is manual-only, so this runs for Round 1 and Round 2 only.
  const analyzeAll = async () => {
    if (round === 3 || bulkProgress || busy) return;
    const roundNumber = round;
    const targets = visibleItems.filter(
      (s) => !(s.ai_analyzed_at || s.ai_score != null)
    );
    if (!targets.length) {
      setMessage("All visible submissions are already analyzed.");
      return;
    }
    setError("");
    setMessage("");
    setBusy("ai-all");
    setBulkProgress({ done: 0, total: targets.length, failed: 0 });
    let failed = 0;
    for (let i = 0; i < targets.length; i++) {
      const s = targets[i];
      const id = s.id || s.submission_id;
      try {
        const endpoint =
          roundNumber === 1
            ? `/organizer/round1/submissions/${id}/analyze`
            : `/organizer/round2/submissions/${id}/analyze`;
        await apiFetch(endpoint, { method: "POST" });
      } catch (e) {
        failed += 1;
      }
      setBulkProgress({ done: i + 1, total: targets.length, failed });
    }
    await load(roundNumber);
    setBulkProgress(null);
    setBusy("");
    setMessage(
      `AI analysis finished: ${targets.length - failed} analyzed, ${failed} failed.`
    );
  };

  // v6.9: save feedback note without finalizing a decision
  const saveFeedbackDraft = async () => {
    const submissionId = selectedSubmission?.id || selectedSubmission?.submission_id;
    if (!submissionId) {
      setError("Submission ID is missing.");
      return;
    }
    if (!reviewFeedback.trim()) {
      setError("Write some feedback before saving the draft.");
      return;
    }
    setReviewBusy("DRAFT");
    setError("");
    setMessage("");
    try {
      const endpoint =
        round === 3
          ? `/organizer/round3/submissions/${submissionId}/feedback`
          : `/organizer/round${round}/submissions/${submissionId}/feedback`;
      await apiFetch(endpoint, {
        method: "PATCH",
        body: JSON.stringify({ feedback_draft: reviewFeedback.trim() }),
      });
      setMessage("Feedback draft saved. You can finalize the decision later.");
      const refreshedItems = await load(round);
      const updated = refreshedItems?.find(
        (item) => String(item.id || item.submission_id) === String(submissionId)
      );
      if (updated) setSelectedSubmission(updated);
    } catch (e) {
      setError(e.message || "Unable to save feedback draft.");
    } finally {
      setReviewBusy("");
    }
  };

  const saveDecision = async (roundNumber, decision) => {
    const submissionId = selectedSubmission?.id || selectedSubmission?.submission_id;

    if (!submissionId) {
      setError(`Round ${roundNumber} submission ID is missing.`);
      return;
    }

    if (!reviewFeedback.trim()) {
      setError("Organizer feedback is required before saving the decision.");
      return;
    }

    const score = Number(reviewScore);

    if (!Number.isFinite(score) || score < 0 || score > 100) {
      setError("Please enter a score between 0 and 100.");
      return;
    }

    setReviewBusy(decision);
    setError("");
    setMessage("");

    try {
      const endpoint =
        roundNumber === 1
          ? `/organizer/round1/submissions/${submissionId}/decision`
          : `/organizer/round2/submissions/${submissionId}/decision`;

      const body =
        roundNumber === 1
          ? {
              decision,
              organizer_feedback: reviewFeedback.trim(),
              score,
            }
          : {
              decision,
              feedback: reviewFeedback.trim(),
              score,
            };

      await apiFetch(endpoint, {
        method: "PATCH",
        body: JSON.stringify(body),
      });

      setMessage(
        `Round ${roundNumber} submission ${decision === "SELECTED" ? "selected" : "rejected"} successfully.`
      );
      setSelectedSubmission(null);
      setReviewFeedback("");
      setReviewScore("");
      await load(roundNumber);
    } catch (e) {
      setError(e.message || `Unable to save Round ${roundNumber} decision.`);
    } finally {
      setReviewBusy("");
    }
  };

  const reviewRound3 = async (decision) => {
    const submissionId = selectedSubmission?.id || selectedSubmission?.submission_id;

    if (!submissionId) {
      setError("Round 3 submission ID is missing.");
      return;
    }

    const score = Number(reviewScore);

    if (!Number.isFinite(score) || score < 0 || score > 100) {
      setError("Please enter a score between 0 and 100.");
      return;
    }

    if (!reviewFeedback.trim()) {
      setError("Organizer feedback is required before saving the review.");
      return;
    }

    setReviewBusy(decision);
    setError("");
    setMessage("");

    try {
      await apiFetch(`/organizer/round3/submissions/${submissionId}/review`, {
        method: "PATCH",
        body: JSON.stringify({
          decision,
          score,
          organizer_feedback: reviewFeedback.trim(),
        }),
      });

      setMessage(
        decision === "SELECTED"
          ? "Round 3 submission accepted successfully."
          : "Round 3 submission rejected successfully."
      );
      setSelectedSubmission(null);
      setReviewScore("");
      setReviewFeedback("");
      await load(3);
    } catch (e) {
      setError(e.message || "Unable to save Round 3 review.");
    } finally {
      setReviewBusy("");
    }
  };

  // Delete this round's submission (and its decision/score) so the
  // student team can submit again. Team and other rounds stay.
  const deleteSubmission = async () => {
    const submissionId = selectedSubmission?.id || selectedSubmission?.submission_id;
    if (!submissionId) {
      setError("Submission ID is missing.");
      return;
    }
    if (!confirmDeleteSubmission) {
      setConfirmDeleteSubmission(true);
      return;
    }
    setDeletingSubmission(true);
    setError("");
    setMessage("");
    try {
      await apiFetch(`/organizer/round${round}/submissions/${submissionId}`, {
        method: "DELETE",
      });
      setMessage(
        `Round ${round} submission deleted. The team can submit again.`
      );
      setConfirmDeleteSubmission(false);
      setSelectedSubmission(null);
      setReviewFeedback("");
      setReviewScore("");
      await load(round);
    } catch (e) {
      setError(e.message || `Unable to delete Round ${round} submission.`);
    } finally {
      setDeletingSubmission(false);
    }
  };

  const renderRound1 = (s, i) => {
    const id = s.id || s.submission_id;
    const decision = s.decision?.decision || s.decision || s.status;
    const aiScore = s.ai_score ?? s.ai?.score ?? s.overall_score ?? null;
    const aiBusy = busy === `ai-1-${id}`;

    return (
      <article
        className="submission-card organizer-round-submission-card organizer-clickable-submission"
        key={id || i}
        onClick={() => openSubmission(s)}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openSubmission(s);
          }
        }}
      >
        <div className="submission-index">#{i + 1}</div>
        <div className="submission-main">
          <div className="submission-title">
            <div>
              <h3>{s.team_name || s.team?.name || `Team ${s.team_id || "—"}`}</h3>
              <p>Submitted by {s.submitted_by_name || s.submitted_by?.name || "Team member"}</p>
            </div>
            <span>{decision || "SUBMITTED"}</span>
          </div>
          <div className="submission-meta organizer-submission-meta">
            <span>AI score: <b>{aiScore ?? "Not analyzed"}</b></span>
            <span>Submitted: {dateText(s.submitted_at || s.created_at)}</span>
          </div>
          <div className="submission-meta organizer-submission-meta">
            <span>Adaption: <b>{s.adaption_registered ? "Registered" : "Not registered"}</b></span>
            <span>{s.adaption_email || "No Adaption email"}</span>
            {s.adaption_project_url && <span>Project link added</span>}
          </div>
          {(s.ai?.novelty_score != null || s.ai?.impact_score != null) && (
            <div className="organizer-ai-metrics organizer-ai-metrics-compact">
              <div><b>{s.ai?.novelty_score ?? "—"}</b><span>Novelty</span></div>
              <div><b>{s.ai?.relevance_score ?? "—"}</b><span>Relevance</span></div>
              <div><b>{s.ai?.innovation_score ?? "—"}</b><span>Innovation</span></div>
              <div><b>{s.ai?.technical_score ?? "—"}</b><span>Technical</span></div>
              <div><b>{s.ai?.impact_score ?? "—"}</b><span>Impact</span></div>
            </div>
          )}
          <div className="submission-actions organizer-submission-actions">
            <span className="submission-open-hint">Open submission ↗</span>
            <button
              type="button"
              className="ai-analyze-btn small"
              disabled={!id || !!busy}
              onClick={(event) => {
                event.stopPropagation();
                analyzeSubmission(id, 1);
              }}
            >
              {aiBusy ? <LoaderCircle size={13} className="spin" /> : <Sparkles size={13} />}
              {aiBusy ? "Analyzing..." : "AI Analyze"}
            </button>
          </div>
        </div>
      </article>
    );
  };

  const renderRound2 = (s, i) => {
    const id = s.id || s.submission_id;
    const decision = s.decision?.decision || s.decision || s.status;
    const aiBusy = busy === `ai-2-${id}`;

    return (
      <article
        className="submission-card organizer-round-submission-card organizer-clickable-submission"
        key={id || i}
        onClick={() => openSubmission(s)}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openSubmission(s);
          }
        }}
      >
        <div className="submission-index">#{i + 1}</div>
        <div className="submission-main">
          <div className="submission-title">
            <div>
              <h3>{s.project_title || s.project?.title || "Project submission"}</h3>
              <p>{s.team_name || s.team?.name || `Team ${s.team_id || "—"}`}</p>
            </div>
            <span>{decision || "SUBMITTED"}</span>
          </div>
          <div className="submission-meta organizer-submission-meta">
            <span>AI score: <b>{s.ai_analysis?.overall_score ?? "Not analyzed"}</b></span>
            <span>Submitted: {dateText(s.submitted_at || s.created_at)}</span>
          </div>
          {s.ai_analysis && (
            <div className="organizer-ai-metrics organizer-ai-metrics-compact">
              <div><b>{s.ai_analysis.overall_score ?? "—"}</b><span>Overall</span></div>
              <div><b>{s.ai_analysis.novelty_score ?? "—"}</b><span>Novelty</span></div>
              <div><b>{s.ai_analysis.relevance_score ?? "—"}</b><span>Relevance</span></div>
              <div><b>{s.ai_analysis.innovation_score ?? "—"}</b><span>Innovation</span></div>
              <div><b>{s.ai_analysis.technical_score ?? "—"}</b><span>Technical</span></div>
              <div><b>{s.ai_analysis.impact_score ?? "—"}</b><span>Impact</span></div>
            </div>
          )}
          <div className="submission-actions organizer-submission-actions">
            <span className="submission-open-hint">Open submission ↗</span>
            <button
              type="button"
              className="ai-analyze-btn small"
              disabled={!id || !!busy}
              onClick={(event) => {
                event.stopPropagation();
                analyzeSubmission(id, 2);
              }}
            >
              {aiBusy ? <LoaderCircle size={13} className="spin" /> : <Sparkles size={13} />}
              {aiBusy ? "Analyzing..." : "AI Analyze"}
            </button>
          </div>
        </div>
      </article>
    );
  };

  const renderRound3 = (s, i) => {
    const id = s.id || s.submission_id;
    const decision = s.decision || s.status || "SUBMITTED";

    return (
      <article
        className="submission-card organizer-round-submission-card organizer-round3-card organizer-clickable-submission"
        key={id || i}
        onClick={() => openSubmission(s)}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openSubmission(s);
          }
        }}
      >
        <div className="submission-index">#{i + 1}</div>
        <div className="submission-main">
          <div className="submission-title">
            <div>
              <h3>{s.team_name || `Team ${s.team_id || "—"}`}</h3>
              <p>Submitted by {s.submitted_by_name || "Team member"}</p>
            </div>
            <span>{decision}</span>
          </div>
          <div className="submission-meta organizer-submission-meta">
            <span>Score: <b>{s.score ?? "Not scored"}</b></span>
            <span>Submitted: {dateText(s.submitted_at || s.created_at)}</span>
          </div>
          <div className="submission-actions organizer-submission-actions">
            <span className="submission-open-hint">Manual review ↗</span>
          </div>
        </div>
      </article>
    );
  };

  return (
    <>
      <Panel
        eyebrow={`Round ${round} submissions`}
        title={`Submission review · Round ${round}`}
        description={
          round === 3
            ? "R3 is completely manual. Open a submission, inspect GitHub/demo, then enter the score, decision and organizer feedback."
            : "Open a submission for the full project view. Gemini AI is advisory; the organizer makes the final decision."
        }
        action={
          <div className="organizer-submission-toolbar">
            <Picker hackathons={hackathons} selectedId={selectedId} setSelectedId={setSelectedId} />
            <button className={`round-tab ${round === 1 ? "active" : ""}`} onClick={() => setRound(1)}>Round 1</button>
            <button className={`round-tab ${round === 2 ? "active" : ""}`} onClick={() => setRound(2)}>Round 2</button>
            <button className={`round-tab ${round === 3 ? "active" : ""}`} onClick={() => setRound(3)}>Round 3</button>
          </div>
        }
      >
        {error && <div className="form-error">{error}</div>}
        {message && <div className="form-success">{message}</div>}

        {round < 3 && (
          <div className="organizer-round-ai-banner">
            <div>
              <span>GEMINI / ADVISORY AI</span>
              <strong>AI assists the organizer — it does not make the final decision.</strong>
              <p>Open a submission to inspect the AI analysis, then enter your own feedback and decision.</p>
            </div>
          </div>
        )}

        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
          <input
            className="org-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by team, submitter or problem statement…"
            style={{ flex: "1 1 260px" }}
          />
          {round < 3 && (
            <button
              type="button"
              className="ai-analyze-btn"
              disabled={!items.length || !!busy}
              onClick={analyzeAll}
            >
              {bulkProgress ? <LoaderCircle size={13} className="spin" /> : <Sparkles size={13} />}
              {bulkProgress
                ? `Analyzing ${bulkProgress.done}/${bulkProgress.total}…`
                : `Analyze All (${pendingCount} pending)`}
            </button>
          )}
          {round === 1 && (
            <button type="button" className="outline-btn small" disabled={!items.length} onClick={exportAdaptionCsv}>
              Export Adaption mails CSV ({adaptionExportItems.length})
            </button>
          )}
          {searchText && (
            <span className="hack-meta">{visibleItems.length} of {items.length} submissions</span>
          )}
        </div>

        {loading ? (
          <Loading />
        ) : visibleItems.length ? (
          <OrganizerListErrorBoundary key={`round-${round}`}>
            <div className="submission-list organizer-submission-list">
              {visibleItems.map((s, i) =>
                round === 1
                  ? renderRound1(s, i)
                  : round === 2
                    ? renderRound2(s, i)
                    : renderRound3(s, i)
              )}
            </div>
          </OrganizerListErrorBoundary>
        ) : (
          <Empty text={searchText ? "No submissions match your search." : `No Round ${round} submissions found for this hackathon.`} />
        )}
      </Panel>

      {selectedSubmission && (
        <OrganizerSubmissionModal
          round={round}
          submission={selectedSubmission}
          reviewScore={reviewScore}
          setReviewScore={setReviewScore}
          reviewFeedback={reviewFeedback}
          setReviewFeedback={setReviewFeedback}
          reviewBusy={reviewBusy}
          busy={busy}
          error={error}
          onClose={closeSubmission}
          onAnalyze={analyzeSubmission}
          onDecision={saveDecision}
          onRound3Decision={reviewRound3}
          onSaveDraft={saveFeedbackDraft}
          confirmDeleteSubmission={confirmDeleteSubmission}
          setConfirmDeleteSubmission={setConfirmDeleteSubmission}
          deletingSubmission={deletingSubmission}
          onDeleteSubmission={deleteSubmission}
        />
      )}
    </>
  );
}

/* v6.4 — never let one bad submission black-screen the organizer panel */
const safeText = (v, fallback = "—") =>
  typeof v === "string" ? v : v === null || v === undefined ? fallback : String(v);

class OrganizerListErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { crashed: false };
  }
  static getDerivedStateFromError() {
    return { crashed: true };
  }
  componentDidCatch() {
    // Swallow the render error so a single bad row never whitescreens the panel
  }
  render() {
    if (this.state.crashed) {
      return (
        <div className="form-error" style={{ margin: "12px 0" }}>
          Something went wrong showing these submissions.{" "}
          <button
            type="button"
            className="ai-analyze-btn small"
            onClick={() => this.setState({ crashed: false })}
          >
            Retry
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

class OrganizerModalErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { crashed: false };
  }
  static getDerivedStateFromError() {
    return { crashed: true };
  }
  render() {
    if (this.state.crashed) {
      return (
        <div
          className="organizer-review-modal-backdrop"
          onMouseDown={this.props.onClose}
        >
          <div
            className="organizer-review-modal organizer-submission-modal"
            onMouseDown={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            style={{ padding: 32 }}
          >
            <h2 style={{ margin: "0 0 12px" }}>Couldn't open this submission</h2>
            <p style={{ opacity: 0.7, margin: "0 0 20px" }}>
              The submission data couldn't be displayed. The rest of the panel
              is unaffected — you can close this and continue.
            </p>
            <button className="outline-btn" onClick={this.props.onClose}>
              Close
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function OrganizerSubmissionModal({
  round,
  submission,
  reviewScore,
  setReviewScore,
  reviewFeedback,
  setReviewFeedback,
  reviewBusy,
  busy,
  error,
  onClose,
  onAnalyze,
  onDecision,
  onRound3Decision,
  onSaveDraft,
  confirmDeleteSubmission,
  setConfirmDeleteSubmission,
  deletingSubmission,
  onDeleteSubmission,
}) {
  const id =
    submission?.id ||
    submission?.submission_id;

  const isRound3 =
    round === 3;

  const aiBusy =
    busy === `ai-${round}-${id}`;

  const decision = safeText(
    submission?.decision?.decision ||
      submission?.decision ||
      submission?.status ||
      "PENDING",
    "PENDING"
  );

  const ai =
    submission?.ai_analysis ||
    submission?.ai ||
    {};

  const title = safeText(
    round === 1
      ? submission?.team_name ||
        submission?.team?.name ||
        `Team ${submission?.team_id || "—"}`
      : round === 2
        ? submission?.project_title ||
          submission?.project?.title ||
          submission?.team_name ||
          "Project submission"
        : submission?.team_name ||
          `Team ${submission?.team_id || "—"}`,
    "Submission"
  );

  const aiScore =
    round === 1
      ? submission?.ai_score ??
        ai?.score ??
        ai?.overall_score
      : ai?.overall_score ??
        submission?.overall_score;

  const aiRecommendation =
    submission?.ai_recommendation ||
    ai?.recommendation ||
    "—";

  const rawFeedback =
    submission?.ai_feedback ??
    ai?.feedback ??
    ai?.summary ??
    ai?.response;

  const aiFeedback =
    typeof rawFeedback === "string"
      ? rawFeedback
      : rawFeedback?.feedback ||
        "No AI feedback yet.";

  const strengths =
    Array.isArray(ai?.strengths)
      ? ai.strengths
      : [];

  const weaknesses =
    Array.isArray(ai?.weaknesses)
      ? ai.weaknesses
      : [];

  const suggestions =
    Array.isArray(ai?.suggestions)
      ? ai.suggestions
      : [];

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousPaddingRight = document.body.style.paddingRight;

    const scrollbarWidth =
      window.innerWidth - document.documentElement.clientWidth;

    document.body.style.overflow = "hidden";
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }

    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.paddingRight = previousPaddingRight;
    };
  }, []);

  const modal = (
    <div
      className="organizer-review-modal-backdrop"
      onMouseDown={onClose}
    >
      <div
        className="organizer-review-modal organizer-submission-modal"
        onMouseDown={(event) =>
          event.stopPropagation()
        }
        role="dialog"
        aria-modal="true"
        aria-labelledby="organizer-submission-title"
      >
        {/* HEADER */}
        <div className="organizer-review-modal-head">
          <div>
            <span>
              ROUND 0{round} /{" "}
              {isRound3
                ? "MANUAL REVIEW"
                : "AI + ORGANIZER REVIEW"}
            </span>

            <h2 id="organizer-submission-title">
              {title}
            </h2>

            <p>
              {submission?.submitted_by_name ||
                submission?.submitted_by?.name ||
                "Team member"}

              {submission?.submitted_by_email
                ? ` · ${submission.submitted_by_email}`
                : ""}
            </p>
          </div>

          <button
            className="organizer-review-close"
            onClick={onClose}
            aria-label="Close submission"
          >
            <X size={19} />
          </button>
        </div>

        {/* STATUS */}
        <div className="organizer-review-status-row">
          <span
            className={`status-pill ${statusClass(
              decision
            )}`}
          >
            {decision}
          </span>

          {!isRound3 &&
            aiScore !== null &&
            aiScore !== undefined && (
              <span>
                AI Score: <b>{aiScore}</b>
              </span>
            )}

          {isRound3 && (
            <span>
              Score:{" "}
              <b>
                {submission?.score ??
                  "Not scored"}
              </b>
            </span>
          )}

          <span>
            Submitted:{" "}
            <b>
              {dateText(
                submission?.submitted_at ||
                  submission?.created_at
              )}
            </b>
          </span>
        </div>

        {round === 1 && (
          <section className="organizer-ai-panel" style={{ marginTop: 14 }}>
            <div className="organizer-ai-panel-head"><div><span>ADAPTION LABS</span><strong>{submission?.adaption_registered ? "Registered" : "Not registered"}</strong></div></div>
            <p style={{ margin: "8px 0 4px" }}>Adaption email: <b>{submission?.adaption_email || "—"}</b></p>
            <p style={{ margin: "4px 0" }}>Project: {submission?.adaption_project_url ? <a href={submission.adaption_project_url} target="_blank" rel="noreferrer">{submission.adaption_project_url}</a> : "—"}</p>
          </section>
        )}

        {/* GEMINI AI */}
        {!isRound3 && (
          <section className="organizer-ai-panel organizer-ai-showcase">
            <div className="organizer-ai-panel-head">
              <div>
                <span>
                  GEMINI AI ANALYSIS
                </span>

                <strong>
                  Decision support · organizer remains final reviewer
                </strong>
              </div>

              <button
                className="ai-analyze-btn small"
                disabled={
                  !id || !!busy
                }
                onClick={() =>
                  onAnalyze(id, round)
                }
              >
                {aiBusy ? (
                  <LoaderCircle
                    size={13}
                    className="spin"
                  />
                ) : (
                  <Sparkles size={13} />
                )}

                {aiBusy
                  ? "Analyzing..."
                  : "Analyze / Re-analyze"}
              </button>
            </div>

            {/* BIG SCORE */}
            <div className="organizer-ai-score-hero">
              <div>
                <span>
                  AI OVERALL SCORE
                </span>

                <strong>
                  {aiScore ?? "—"}
                </strong>

                <small>
                  out of 100
                </small>
              </div>

              <div className="organizer-ai-recommendation">
                <span>
                  RECOMMENDATION
                </span>

                <b>
                  {aiRecommendation}
                </b>
              </div>
            </div>

            {/* R1 + R2 METRICS */}
            {(round === 1 || round === 2) && (
              <div className="organizer-ai-metrics">
                <div>
                  <span>Novelty</span>
                  <b>
                    {ai?.novelty_score ??
                      "—"}
                  </b>
                </div>

                <div>
                  <span>Relevance</span>
                  <b>
                    {ai?.relevance_score ??
                      "—"}
                  </b>
                </div>

                <div>
                  <span>Innovation</span>
                  <b>
                    {ai?.innovation_score ??
                      "—"}
                  </b>
                </div>

                <div>
                  <span>Technical</span>
                  <b>
                    {ai?.technical_score ??
                      "—"}
                  </b>
                </div>

                <div>
                  <span>Impact</span>
                  <b>
                    {ai?.impact_score ??
                      "—"}
                  </b>
                </div>
              </div>
            )}

            {/* AI RESPONSE */}
            <div className="organizer-ai-response-box">
              <div className="organizer-ai-response-title">
                <span>
                  AI RESPONSE
                </span>

                <span className="organizer-ai-live-dot">
                  ANALYSIS
                </span>
              </div>

              <p>
                {aiFeedback}
              </p>
            </div>

            {/* INSIGHTS */}
            {(strengths.length > 0 ||
              weaknesses.length > 0 ||
              suggestions.length > 0) && (
              <div className="organizer-ai-insight-grid">
                {strengths.length >
                  0 && (
                  <div className="organizer-ai-insight strengths">
                    <span>
                      STRENGTHS
                    </span>

                    <ul>
                      {strengths.map(
                        (
                          item,
                          index
                        ) => (
                          <li
                            key={`strength-${index}`}
                          >
                            {item}
                          </li>
                        )
                      )}
                    </ul>
                  </div>
                )}

                {weaknesses.length >
                  0 && (
                  <div className="organizer-ai-insight weaknesses">
                    <span>
                      WEAKNESSES
                    </span>

                    <ul>
                      {weaknesses.map(
                        (
                          item,
                          index
                        ) => (
                          <li
                            key={`weakness-${index}`}
                          >
                            {item}
                          </li>
                        )
                      )}
                    </ul>
                  </div>
                )}

                {suggestions.length >
                  0 && (
                  <div className="organizer-ai-insight suggestions">
                    <span>
                      SUGGESTIONS
                    </span>

                    <ul>
                      {suggestions.map(
                        (
                          item,
                          index
                        ) => (
                          <li
                            key={`suggestion-${index}`}
                          >
                            {item}
                          </li>
                        )
                      )}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>
        )}


        {/* SUBMISSION DETAILS */}
        {/* v6.53 — Round 1 demo submissions carry GitHub /
            demo / PDF / note, not a problem statement. The
            link cards used to render only for rounds 2–3, so
            a demo Round 1 submission showed "No problem
            statement provided." and no links at all. They now
            render for every round whenever the data exists;
            the statement / description cards only render when
            there is text to show. */}
        <div className="organizer-review-details">
          {round === 1 && submission?.problem_statement && (
            <div className="organizer-review-detail-card organizer-review-detail-wide">
              <span>
                PROBLEM STATEMENT
              </span>

              <p>
                {submission.problem_statement}
              </p>
            </div>
          )}

          {(submission?.project_description ||
            submission?.description ||
            submission?.problem_statement) && (
            <div className="organizer-review-detail-card organizer-review-detail-wide">
              <span>
                PROJECT DESCRIPTION
              </span>

              <p>
                {submission?.project_description ||
                  submission?.description ||
                  submission?.problem_statement}
              </p>
            </div>
          )}

          {submission?.github_url && (
            <div className="organizer-review-detail-card">
              <span>
                GITHUB REPOSITORY
              </span>

              <a
                href={
                  submission.github_url
                }
                target="_blank"
                rel="noreferrer"
              >
                <FolderGit2 size={15} />
                Open GitHub repository ↗
              </a>
            </div>
          )}

          {(submission?.demo_url ||
            submission?.demo) && (
            <div className="organizer-review-detail-card">
              <span>
                LIVE DEMO
              </span>

              <a
                href={
                  submission.demo_url ||
                  submission.demo
                }
                target="_blank"
                rel="noreferrer"
              >
                <ArrowRight size={15} />
                Open live demo ↗
              </a>
            </div>
          )}

          {(submission?.pdf_url ||
            submission?.pdf_file_url ||
            submission?.pdf) && (
            <div className="organizer-review-detail-card organizer-review-detail-wide">
              <span>
                {round === 3 ? "GOOGLE DRIVE FOLDER" : "PDF / DOCUMENT"}
              </span>

              <a
                href={
                  submission.pdf_url ||
                  submission.pdf_file_url ||
                  (typeof submission.pdf === "string"
                    ? submission.pdf
                    : submission.pdf?.url)
                }
                target="_blank"
                rel="noreferrer"
              >
                <Send size={15} />
                {round === 3 ? "Open Drive folder ↗" : "Open submitted PDF ↗"}
              </a>
            </div>
          )}

          {submission?.organizer_note && (
            <div className="organizer-review-detail-card organizer-review-detail-wide">
              <span>
                NOTE FOR ORGANIZER
              </span>

              <p>
                {safeText(submission.organizer_note)}
              </p>
            </div>
          )}
        </div>

        {/* EXISTING ORGANIZER FEEDBACK */}
        {(submission?.organizer_feedback ||
          submission?.decision?.feedback ||
          submission?.organizer_decision?.feedback) && (
          <div className="organizer-existing-feedback">
            <span>
              EXISTING ORGANIZER FEEDBACK
            </span>

            <p>
              {safeText(
                submission.organizer_feedback ||
                  (typeof submission.decision === "object"
                    ? submission.decision?.feedback
                    : null) ||
                  submission.organizer_decision?.feedback,
                ""
              )}
            </p>
          </div>
        )}

        {/* R3 */}
        {isRound3 && (
          <div className="organizer-manual-review-panel">
            <span>
              ROUND 3 MANUAL REVIEW
            </span>

            <p>
              Round 3 uses the organizer's
              recorded score, decision, and
              feedback. No AI score is shown
              for this round.
            </p>
          </div>
        )}

        {/* REVIEW FORM */}
        <div className="organizer-review-form">
          <div className="organizer-review-form-grid">
            <Field
              label="Team score (0–100)"
              required
            >
              <input
                className="org-input"
                type="number"
                min="0"
                max="100"
                step="1"
                value={reviewScore}
                onChange={(event) =>
                  setReviewScore(
                    event.target.value
                  )
                }
                placeholder="Enter score"
                disabled={!!reviewBusy}
              />
            </Field>

            <Field
              label="Organizer feedback"
              required
              full
            >
              <textarea
                className="org-input textarea"
                rows={5}
                value={reviewFeedback}
                onChange={(event) =>
                  setReviewFeedback(
                    event.target.value
                  )
                }
                placeholder={
                  isRound3
                    ? "Explain the manual final review..."
                    : "Explain why this submission is selected or rejected..."
                }
                disabled={!!reviewBusy}
              />
            </Field>
          </div>

          {error && (
            <div className="form-error">
              {error}
            </div>
          )}

          <div className="organizer-review-actions">
            <button
              className="outline-btn"
              disabled={!!reviewBusy}
              onClick={onClose}
            >
              Cancel
            </button>

            <button
              className="ai-analyze-btn"
              disabled={!!reviewBusy || !reviewFeedback.trim()}
              onClick={onSaveDraft}
              title="Save this feedback note without finalizing a decision"
            >
              {reviewBusy === "DRAFT" ? (
                <LoaderCircle size={14} className="spin" />
              ) : (
                <Save size={14} />
              )}
              Save draft
            </button>

            <button
              className="danger-btn"
              disabled={!!reviewBusy}
              onClick={() =>
                isRound3
                  ? onRound3Decision(
                      "REJECTED"
                    )
                  : onDecision(
                      round,
                      "REJECTED"
                    )
              }
            >
              {reviewBusy ===
              "REJECTED" ? (
                <LoaderCircle
                  size={14}
                  className="spin"
                />
              ) : (
                <X size={14} />
              )}

              Reject
            </button>

            <button
              className="approve-btn"
              disabled={!!reviewBusy}
              onClick={() =>
                isRound3
                  ? onRound3Decision(
                      "SELECTED"
                    )
                  : onDecision(
                      round,
                      "SELECTED"
                    )
              }
            >
              {reviewBusy ===
              "SELECTED" ? (
                <LoaderCircle
                  size={14}
                  className="spin"
                />
              ) : (
                <Check size={14} />
              )}

              Accept / Select
            </button>
          </div>
        </div>

        {/* DELETE SUBMISSION — student can resubmit */}
        <div className="organizer-submission-delete">
          {confirmDeleteSubmission ? (
            <>
              <p>
                Delete this Round {round} submission? Student can submit
                again. The team, its members and other rounds stay. This
                cannot be undone.
              </p>
              <div className="organizer-submission-delete-actions">
                <button
                  type="button"
                  className="organizer-submission-delete-cancel"
                  onClick={() => setConfirmDeleteSubmission(false)}
                  disabled={deletingSubmission}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="organizer-submission-delete-confirm"
                  onClick={onDeleteSubmission}
                  disabled={deletingSubmission}
                >
                  {deletingSubmission ? "Deleting…" : "Confirm delete submission"}
                </button>
              </div>
            </>
          ) : (
            <button
              type="button"
              className="organizer-submission-delete-btn"
              onClick={onDeleteSubmission}
              disabled={!!reviewBusy || deletingSubmission}
            >
              Delete submission
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return createPortal(
    <OrganizerModalErrorBoundary onClose={onClose}>
      {modal}
    </OrganizerModalErrorBoundary>,
    document.body
  );
}
function RoundTwo({ title, description, hackathon, hackathons, selectedId, setSelectedId, reviewMode }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const load = async () => {
    if (!hackathon) return setItems([]);
    setLoading(true);
    setError("");
    try {
      const d = await apiFetch(`/organizer/round2/hackathons/${hackathon.id}/submissions`);
      setItems(arr(d, "submissions", "data"));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [hackathon?.id]);

  const analyze = async (id) => {
    setBusy(`analyze-${id}`);
    try {
      await apiFetch(`/organizer/round2/submissions/${id}/analyze`, { method: "POST" });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };

  const decide = async (id, decision) => {
    setBusy(`decision-${id}`);
    try {
      await apiFetch(`/organizer/round2/submissions/${id}/decision`, {
        method: "PATCH",
        body: JSON.stringify({
          decision,
          feedback: `Organizer marked this submission ${decision.toLowerCase()}.`,
        }),
      });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };

  return (
    <Panel eyebrow={reviewMode ? "Review desk" : "Round 2"} title={title} description={description} action={<Picker hackathons={hackathons} selectedId={selectedId} setSelectedId={setSelectedId}/>}>
      {error && <div className="form-error">{error}</div>}
      {loading ? <Loading /> : items.length ? (
        <div className="submission-list">
          {items.map((s, i) => {
            const id = s.id || s.submission_id;
            return (
              <article className="submission-card" key={id || i}>
                <div className="submission-index">#{i + 1}</div>
                <div className="submission-main">
                  <div className="submission-title">
                    <div><h3>{s.project_title || s.project?.title || "Project submission"}</h3><p>{s.team_name || s.team?.name || "Team"}</p></div>
                    <span>{s.status || s.decision || "SUBMITTED"}</span>
                  </div>
                  <p>{s.description || s.project_description || "No project description provided."}</p>
                  <div className="submission-meta">
                    <span>Score: <b>{s.score ?? s.overall_score ?? "—"}</b></span>
                    <span>Submitted: {dateText(s.submitted_at || s.created_at)}</span>
                  </div>
                  <div className="submission-actions">
                    <button className="outline-btn small" disabled={!id || !!busy} onClick={() => analyze(id)}>
                      {busy === `analyze-${id}` ? <LoaderCircle size={13} className="spin"/> : <Sparkles size={13}/>}
                      AI analyze
                    </button>
                    {reviewMode && (
                      <>
                        <button className="approve-btn small" disabled={!id || !!busy} onClick={() => decide(id, "APPROVED")}><Check size={13}/> Approve</button>
                        <button className="danger-btn small" disabled={!id || !!busy} onClick={() => decide(id, "REJECTED")}><X size={13}/> Reject</button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : <Empty text="No Round 2 submissions found." />}
    </Panel>
  );
}

function RuleBot({ hackathons, selectedId, setSelectedId }) {
  const [rules, setRules] = useState(null);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [loading, setLoading] = useState(false);
  const [asking, setAsking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadRules = async () => {
    if (!selectedId) {
      setRules(null);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const data = await apiFetch(`/rulebot/${selectedId}/rules`);
      setRules(data?.rules || data?.data || data);
    } catch (e) {
      setError(e.message || "Unable to load hackathon rules.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setAnswer("");
    setMessage("");
    loadRules();
  }, [selectedId]);

  const useDefault = async () => {
    if (!selectedId) return;
    setUploading(true);
    setError("");
    setMessage("");
    try {
      const data = await apiFetch(`/rulebot/${selectedId}/rules/default`, { method: "POST" });
      setRules(data?.rules || data?.data || data);
      setMessage("CampusCode default rules are now active.");
    } catch (e) {
      setError(e.message || "Unable to use default rules.");
    } finally {
      setUploading(false);
    }
  };

  const uploadRules = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !selectedId) return;

    const formData = new FormData();
    formData.append("rules", file);

    setUploading(true);
    setError("");
    setMessage("");
    try {
      const data = await apiFetch(`/rulebot/${selectedId}/rules`, {
        method: "POST",
        body: formData,
      });
      setRules(data?.rules || data?.data || data);
      setMessage("Custom hackathon rules uploaded successfully.");
    } catch (e) {
      setError(e.message || "Unable to upload the rules PDF.");
    } finally {
      setUploading(false);
    }
  };

  const ask = async (event) => {
    event.preventDefault();
    if (!selectedId || !question.trim()) return;

    setAsking(true);
    setError("");
    setMessage("");
    try {
      const data = await apiFetch(`/rulebot/${selectedId}/ask`, {
        method: "POST",
        body: JSON.stringify({ question: question.trim() }),
      });
      setAnswer(data?.answer || data?.response || data?.message || "No answer returned.");
    } catch (e) {
      setError(e.message || "RuleBot could not answer the question.");
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="rulebot-grid">
      <Panel
        eyebrow="Rules source"
        title="Hackathon rules"
        description="Choose the event, inspect the active rules and upload a custom rules PDF when needed."
        action={<Picker hackathons={hackathons} selectedId={selectedId} setSelectedId={setSelectedId} />}
      >
        {error && <div className="form-error">{error}</div>}
        {message && <div className="form-success">{message}</div>}
        {loading ? <Loading /> : (
          <div className="rulebot-rules-card">
            <div className="rulebot-rules-head">
              <div>
                <span>ACTIVE SOURCE</span>
                <strong>{rules?.is_default || rules?.isDefault ? "CampusCode Default Rules" : rules?.file_name || rules?.filename || "No custom rules uploaded"}</strong>
              </div>
              <span className="rulebot-source-pill">{rules?.is_default || rules?.isDefault ? "DEFAULT" : "CUSTOM"}</span>
            </div>
            <p>{rules?.text || rules?.extracted_text || rules?.content || "RuleBot will use the selected hackathon rules when answering organizer questions."}</p>
            <div className="rulebot-actions">
              <label className="primary-btn rulebot-upload-label">
                <input type="file" accept="application/pdf" onChange={uploadRules} disabled={uploading || !selectedId} />
                {uploading ? <LoaderCircle size={14} className="spin" /> : <Send size={14} />}
                Upload Rules PDF
              </label>
              <button className="outline-btn" onClick={useDefault} disabled={uploading || !selectedId}>
                <Sparkles size={14} /> Use Default Rules
              </button>
            </div>
          </div>
        )}
      </Panel>

      <Panel eyebrow="Ask RuleBot" title="Rules assistant" description="Ask a question about the selected hackathon rules.">
        <form className="rulebot-chat-form" onSubmit={ask}>
          <textarea
            className="org-input textarea rulebot-question"
            rows={5}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Example: Can a team submit after the deadline?"
          />
          <button className="primary-btn" disabled={asking || !selectedId || !question.trim()}>
            {asking ? <LoaderCircle size={14} className="spin" /> : <Sparkles size={14} />}
            {asking ? "Thinking..." : "Ask RuleBot"}
          </button>
        </form>

        {answer && (
          <div className="rulebot-answer">
            <span>RULEBOT ANSWER</span>
            <p>{answer}</p>
          </div>
        )}
      </Panel>
    </div>
  );
}

/* =========================================================
   v6 — CERTIFICATES (Module 8, organizer issue section)
   Theme picker offers the 3 quiz designs picked 2026-10-30, plus
   "Mint ReBuild" (2026-11-09) — Koushik's picked ReBuild '26
   participation design, plus "FirstCommit Participation"
   (2026-11-15) — his picked FirstCommit '26 sample 1, rebuilt as
   a real theme (purple bands, ribbon seal, QR). The v2 launch themes (sidebar,
   constellation, blueprint) are NOT listed here anymore — but they
   stay renderable in the backend, so certificates already issued
   with them still download unchanged.
   Issuing is idempotent — re-running never duplicates a certificate.
========================================================= */

const CERT_DESIGNS = [
  { key: "participation", theme: "light-clean", name: "Participation" },
  { key: "firstcommit-participation", theme: "firstcommit-partitipation", name: "FirstCommit Participation" },
  { key: "ov-participation", theme: "ov-participation", name: "ov-participation certificate" },
  { key: "ov-winner", theme: "ov-winner", name: "Winner (OpenVerse v4)" },
  { key: "winner", theme: "classic-ivory", name: "Winner · 1st Place" },
  { key: "runnerup", theme: "minimal", name: "Runner-up · 2nd Place" },
  { key: "third", theme: "minimal", name: "3rd Place" },
  { key: "mint-rebuild", theme: "mint-rebuild", name: "Mint ReBuild" },
];
const themeForDesign = (key) => CERT_DESIGNS.find((d) => d.key === key)?.theme || "light-clean";

function Certificates({ hackathon, hackathons, selectedId, setSelectedId }) {
  const [issued, setIssued] = useState([]);
  const [teams, setTeams] = useState([]);
  const [students, setStudents] = useState([]);
  const [recipients, setRecipients] = useState([]);
  const [partDesign, setPartDesign] = useState("participation");
  const [placeDesigns, setPlaceDesigns] = useState({ 1: "ov-winner", 2: "ov-winner", 3: "ov-winner" });
  const [partnerLogo, setPartnerLogo] = useState(false);
  const [winnerPicks, setWinnerPicks] = useState({ 1: "", 2: "", 3: "" });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");
  const [manualEmail, setManualEmail] = useState("");
  const [manualCode, setManualCode] = useState("");

  /* v6.26 — quiz mode: no teams, no Round 1. Participation comes
     from submitted quiz attempts; winners are picked students. */
  const isQuiz = hackathon?.event_type === "quiz";
  const submittedStudents = students.filter((s) => s.status === "SUBMITTED");

  const load = async () => {
    if (!hackathon) {
      setIssued([]);
      setTeams([]);
      setStudents([]);
      setRecipients([]);
      return;
    }
    setLoading(true);
    setError("");
    setWinnerPicks({ 1: "", 2: "", 3: "" });
    try {
      const [certData, otherData, recipData] = await Promise.all([
        apiFetch(`/certificates/hackathons/${hackathon.id}`),
        isQuiz
          ? apiFetch(`/quizzes/${hackathon.id}/submissions`)
          : apiFetch(`/hackathons/${hackathon.id}/teams`),
        apiFetch(`/certificates/hackathons/${hackathon.id}/participation-recipients`),
      ]);
      setIssued(Array.isArray(certData?.certificates) ? certData.certificates : []);
      setRecipients(Array.isArray(recipData?.recipients) ? recipData.recipients : []);
      if (isQuiz) {
        setTeams([]);
        setStudents(Array.isArray(otherData?.submissions) ? otherData.submissions : []);
      } else {
        setStudents([]);
        setTeams(arr(otherData, "teams", "data"));
      }
    } catch (e) {
      setError(e.message || "Unable to load certificates.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hackathon?.id]);

  const issueParticipation = async () => {
    if (!hackathon) return;
    setBusy("participation");
    setError("");
    setMessage("");
    try {
      const data = await apiFetch(`/certificates/hackathons/${hackathon.id}/issue-participation`, {
        method: "POST",
        body: JSON.stringify({ theme: themeForDesign(partDesign), partnerLogo }),
      });
      setMessage(`Issued ${data?.issued ?? 0} participation certificates (${data?.already_had ?? 0} already had one). Saved in database: ${data?.persisted ?? "?"}.`);
      load();
    } catch (e) {
      setError(e.message || "Failed to issue participation certificates.");
    } finally {
      setBusy("");
    }
  };

  const issueOne = async () => {
    if (!hackathon) return;
    if (!manualEmail.trim()) {
      setError("Enter the student's email to issue one certificate.");
      return;
    }
    setBusy("manual-one");
    setError("");
    setMessage("");
    try {
      const data = await apiFetch(`/certificates/hackathons/${hackathon.id}/issue-one`, {
        method: "POST",
        body: JSON.stringify({
          email: manualEmail.trim(),
          code: manualCode.trim() || undefined,
          theme: themeForDesign(partDesign),
          partnerLogo,
        }),
      });
      setMessage(
        data?.already_had
          ? `${data?.user?.name || manualEmail} already had a participation certificate — code ${data?.code || "?"}.`
          : `Issued one participation certificate for ${data?.user?.name || manualEmail} — code ${data?.code || "?"}.`
      );
      setManualEmail("");
      setManualCode("");
      load();
    } catch (e) {
      setError(e.message || "Failed to issue the certificate.");
    } finally {
      setBusy("");
    }
  };

  const issueWinners = async () => {
    if (!hackathon) return;
    const winners = [1, 2, 3]
      .filter((place) => winnerPicks[place])
      .map((place) =>
        isQuiz
          ? { user_id: winnerPicks[place], place, theme: themeForDesign(placeDesigns[place]) }
          : { team_id: winnerPicks[place], place, theme: themeForDesign(placeDesigns[place]) }
      );
    if (winners.length === 0) {
      setError(isQuiz ? "Pick at least one winning student first." : "Pick at least one winning team first.");
      return;
    }
    setBusy("winners");
    setError("");
    setMessage("");
    try {
      const data = await apiFetch(`/certificates/hackathons/${hackathon.id}/issue-winners`, {
        method: "POST",
        body: JSON.stringify({ theme: themeForDesign(placeDesigns[1]), winners, partnerLogo }),
      });
      setMessage(`Issued ${data?.issued ?? 0} winner certificates. Saved in database: ${data?.persisted ?? "?"}.`);
      load();
    } catch (e) {
      setError(e.message || "Failed to issue winner certificates.");
    } finally {
      setBusy("");
    }
  };

  /* v6.58 — delete a wrong-theme issue and re-issue. Deleting
     frees the slot, so issuing again no longer says "already
     had one". The old verify code and PDF stop working. */
  const participationIssued = issued.filter((c) => c.type === "PARTICIPATION").length;

  const deleteCertificate = async (cert) => {
    if (!cert?.id) return;
    if (!window.confirm(`Delete the ${cert.type || "certificate"} for ${cert.holder_name || "this student"} (${cert.code || ""})?\n\nThey will no longer be able to download or verify it. You can re-issue it afterwards.`)) return;
    setBusy("delete");
    setError("");
    setMessage("");
    try {
      await apiFetch(`/certificates/${cert.id}`, { method: "DELETE" });
      setMessage("Certificate deleted. You can re-issue it with the right theme.");
      load();
    } catch (e) {
      setError(e.message || "Failed to delete certificate.");
    } finally {
      setBusy("");
    }
  };

  const deleteAllParticipation = async () => {
    if (!hackathon || participationIssued === 0) return;
    if (!window.confirm(`Delete all ${participationIssued} participation certificates for ${hackathon.title}?\n\nStudents will no longer be able to download or verify them. Winner certificates are not touched. You can re-issue participation with the right theme after.`)) return;
    setBusy("delete-all");
    setError("");
    setMessage("");
    try {
      const data = await apiFetch(`/certificates/hackathons/${hackathon.id}/participation`, { method: "DELETE" });
      setMessage(`Deleted ${data?.deleted ?? 0} participation certificates. Pick the right theme and issue again.`);
      load();
    } catch (e) {
      setError(e.message || "Failed to delete participation certificates.");
    } finally {
      setBusy("");
    }
  };

  const formatDate = (value) => {
    if (!value) return "—";
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return String(value);
    return new Intl.DateTimeFormat("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(parsed);
  };

  return (
    <Panel eyebrow="Certificates" title="Issue certificates" description={isQuiz ? "Participation goes to every student who submitted the quiz. Winners go to the students you pick below. Re-issuing is safe — nobody gets a duplicate." : "Pick a design for each level, then issue. Participation goes to every member of a team that submitted Round 1 \u2014 including teams already judged SELECTED or REJECTED. Winners go to the teams you pick below. Re-issuing is safe — nobody gets a duplicate."} action={<Picker hackathons={hackathons} selectedId={selectedId} setSelectedId={setSelectedId} />}>
      {error && <div className="form-error">{error}</div>}
      {message && <AlertBox type="success" message={message} onClose={() => setMessage("")} />}

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 8 }}>
        {[
          { key: "part", level: "Participation", design: partDesign, set: setPartDesign },
          { key: 1, level: "1st place", design: placeDesigns[1], set: (k) => setPlaceDesigns((p) => ({ ...p, 1: k })) },
          { key: 2, level: "2nd place", design: placeDesigns[2], set: (k) => setPlaceDesigns((p) => ({ ...p, 2: k })) },
          { key: 3, level: "3rd place", design: placeDesigns[3], set: (k) => setPlaceDesigns((p) => ({ ...p, 3: k })) },
        ].map((card) => (
          <div key={card.key} style={{ flex: "1 1 220px", border: "1px solid #d8d8d1", borderRadius: 12, padding: 12 }}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>{card.level}</div>
            <select className="org-select compact" value={card.design} onChange={(e) => card.set(e.target.value)} style={{ width: "100%" }}>
              {CERT_DESIGNS.map((d) => (
                <option key={d.key} value={d.key}>{d.name}</option>
              ))}
            </select>
          </div>
        ))}
      </div>
      <p style={{ marginBottom: 20 }}>
        Pick a design for each level by name. The design is saved on each certificate at issue time.
      </p>

      {isQuiz && (
        <p style={{ marginBottom: 20 }}>
          {submittedStudents.length} student{submittedStudents.length === 1 ? "" : "s"} submitted this quiz — participation goes to all of them.
        </p>
      )}

      <label style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 20, fontSize: 14 }}>
        <input type="checkbox" checked={partnerLogo} onChange={(e) => setPartnerLogo(e.target.checked)} />
        Include Adaption partner logo on issued certificates
      </label>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 20 }}>
        <button className="primary-btn" disabled={busy !== "" || !hackathon} onClick={issueParticipation}>
          {busy === "participation" ? "ISSUING…" : "ISSUE PARTICIPATION CERTIFICATES"}
        </button>
        <button className="outline-btn" disabled={busy !== "" || !hackathon || participationIssued === 0} onClick={deleteAllParticipation}>
          {busy === "delete-all" ? "DELETING…" : "DELETE ALL PARTICIPATION CERTIFICATES"}
        </button>
      </div>

      <div style={{ border: "1px solid #d8d8d1", borderRadius: 12, padding: 12, marginBottom: 20 }}>
        <div style={{ fontWeight: 700, marginBottom: 4 }}>Issue one participation certificate (manual)</div>
        <p style={{ margin: "0 0 12px", fontSize: 14 }}>
          For a student the bulk issue cannot reach — for example, no Round 1 submission on record. Uses the Participation design picked above. If the student already has one, this returns their existing code instead of duplicating.
        </p>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end" }}>
          <label style={{ flex: "2 1 260px", fontSize: 14 }}>
            Student email
            <input className="org-input" value={manualEmail} onChange={(e) => setManualEmail(e.target.value)} placeholder="student@example.com" style={{ width: "100%", marginTop: 4 }} />
          </label>
          <label style={{ flex: "1 1 200px", fontSize: 14 }}>
            Certificate code (optional)
            <input className="org-input" value={manualCode} onChange={(e) => setManualCode(e.target.value)} placeholder="CC-CERT-XXXXXXXX" style={{ width: "100%", marginTop: 4 }} />
          </label>
          <button className="primary-btn" disabled={busy !== "" || !hackathon || !manualEmail.trim()} onClick={issueOne}>
            {busy === "manual-one" ? "ISSUING…" : "ISSUE ONE CERTIFICATE"}
          </button>
        </div>
        <p style={{ margin: "8px 0 0", fontSize: 13 }}>
          Leave the code blank to generate one. To register a code from a manually rendered PDF, paste it here — the QR on that PDF will then verify.
        </p>
      </div>

      {hackathon && !loading && (
        <div style={{ marginBottom: 24 }}>
          <div style={{ fontWeight: 700, marginBottom: 8 }}>
            Who gets a participation certificate — {recipients.length} {recipients.length === 1 ? "person" : "people"}
          </div>
          {recipients.length ? (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Name</th><th>Email</th><th>Team</th><th>Status</th></tr></thead>
                <tbody>{recipients.map((r, i) => (
                  <tr key={r.user_id || i}>
                    <td><b>{r.user_name || "—"}</b></td>
                    <td>{r.user_email || "—"}</td>
                    <td>{r.team_name || "—"}</td>
                    <td>{r.already_has ? "Already has certificate" : "Will receive"}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : (
            <p style={{ margin: 0 }}>No one is eligible yet — no team has a submitted Round 1 entry for this event.</p>
          )}
        </div>
      )}

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end", marginBottom: 24 }}>
        {[1, 2, 3].map((place) => (
          <label key={place} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span>{place === 1 ? "1st place" : place === 2 ? "2nd place" : "3rd place"}</span>
            <select
              className="org-select compact"
              value={winnerPicks[place]}
              onChange={(e) => setWinnerPicks((prev) => ({ ...prev, [place]: e.target.value }))}
            >
              <option value="">{isQuiz ? "— No student —" : "— No team —"}</option>
              {isQuiz
                ? submittedStudents.map((s) => (
                    <option key={s.user_id} value={s.user_id}>
                      {s.user_name || "Student"}{s.score != null && s.total_marks != null ? ` (${s.score}/${s.total_marks})` : ""}
                    </option>
                  ))
                : teams.map((team) => (
                    <option key={team.id || team.team_id} value={team.id || team.team_id}>
                      {team.name || team.team_name || "Team"}
                    </option>
                  ))}
            </select>
          </label>
        ))}
        <button className="outline-btn" disabled={busy !== "" || !hackathon} onClick={issueWinners}>
          {busy === "winners" ? "ISSUING…" : "ISSUE WINNER CERTIFICATES"}
        </button>
      </div>

      {loading ? <Loading /> : issued.length ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Holder</th><th>Team</th><th>Type</th><th>Place</th><th>Code</th><th>Issued</th><th></th></tr></thead>
            <tbody>{issued.map((c, i) => (
              <tr key={c.id || i}>
                <td><b>{c.holder_name || "—"}</b></td>
                <td>{c.team_name || "—"}</td>
                <td>{c.type}</td>
                <td>{c.place || "—"}</td>
                <td>{c.code}</td>
                <td>{formatDate(c.issued_at)}</td>
                <td><button className="outline-btn" style={{ padding: "4px 10px", fontSize: 12 }} disabled={busy !== ""} onClick={() => deleteCertificate(c)}>Delete</button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <Empty text="No certificates issued for this hackathon yet." />}
    </Panel>
  );
}

function Leaderboard({ hackathons, selectedId, setSelectedId }) {
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!selectedId) return setResults([]);
    setLoading(true);
    apiFetch(`/leaderboard/hackathons/${selectedId}`)
      .then((d) => setResults(arr(d, "leaderboard", "results", "data")))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [selectedId]);

  return (
    <Panel eyebrow="Round 3" title="Leaderboard (Round 3)" description="Round 3 score only. Combined R1+R2+R3 total is on the Results preview." action={<Picker hackathons={hackathons} selectedId={selectedId} setSelectedId={setSelectedId}/>}>
      {error && <div className="form-error">{error}</div>}
      {loading ? <Loading /> : results.length ? (
        <div className="leaderboard">
          {results.map((r, i) => (
            <div className={`leader-row rank-${i + 1}`} key={r.submission_id || r.team_id || i}>
              <div className="rank">{r.rank ?? i + 1}</div>
              <div className="rank-team"><b>{r.team_name || r.team?.name || "Team"}</b><span>{r.team?.leader?.name || r.leader_name || "Team leader"}</span></div>
              <strong>R3: {r.score ?? "—"}</strong>
            </div>
          ))}
        </div>
      ) : <Empty text="No published/backend results for this hackathon." />}
    </Panel>
  );
}

function ResultRequest({ hackathons: initialHackathons, selectedId, setSelectedId }) {
  const [hackathons, setHackathons] = useState(initialHackathons || []);
  const [loadingHackathons, setLoadingHackathons] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState([]);
  const [previewLoading, setPreviewLoading] = useState(false);

  useEffect(() => {
    if (!selectedId) { setPreview([]); return; }
    setPreviewLoading(true);
    apiFetch(`/results/hackathon/${selectedId}`)
      .then((d) => setPreview(arr(d, "results", "data")))
      .catch(() => setPreview([]))
      .finally(() => setPreviewLoading(false));
  }, [selectedId]);

  const loadHackathons = async () => {
    setLoadingHackathons(true);
    setError("");
    try {
      const result = await apiFetch("/hackathons/organizer/my-hackathons");
      const list = dedupeHackathons(arr(result, "hackathons", "events", "items", "data"));
      setHackathons(list);
      setSelectedId((current) => {
        if (current && list.some((h) => String(h.id || h.hackathon_id || h.hackathon?.id) === String(current))) {
          return current;
        }
        return String(list[0]?.id || list[0]?.hackathon_id || list[0]?.hackathon?.id || "");
      });
    } catch (e) {
      setHackathons((current) => current.length ? current : (initialHackathons || []));
      setError(e.message || "Unable to fetch organizer hackathons.");
    } finally {
      setLoadingHackathons(false);
    }
  };

  useEffect(() => { loadHackathons(); }, []);

  const selected = hackathons.find(
    (h) => String(h.id || h.hackathon_id || h.hackathon?.id) === String(selectedId)
  );

  const request = async () => {
    if (!selected) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const id = selected.id || selected.hackathon_id || selected.hackathon?.id;
      await apiFetch(`/result-requests/hackathons/${id}`, { method: "POST" });
      setMessage("Result publication request sent to Admin.");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      eyebrow="Results"
      title="Request result approval"
      description="Send the real result publication request to the Admin approval queue."
      action={<Picker hackathons={hackathons} selectedId={selectedId} setSelectedId={setSelectedId} />}
    >
      {loadingHackathons && <div className="form-success">Loading your hackathons...</div>}
      {error && <div className="form-error">{error}</div>}
      {message && <div className="form-success">{message}</div>}
      <div className="approval-card">
        <div><span>Hackathon</span><b>{selected?.title || selected?.name || selected?.hackathon?.title || "Select a hackathon"}</b></div>
        <div><span>Current round</span><b>{selected?.current_round ?? selected?.hackathon?.current_round ?? "—"}</b></div>
        <div><span>Status</span><b>{selected?.status || selected?.hackathon_status || selected?.hackathon?.status || "—"}</b></div>
        <button className="primary-btn" disabled={!selected || busy || loadingHackathons} onClick={request}>
          {busy ? <LoaderCircle size={14} className="spin"/> : <Send size={14}/>} 
          {busy ? "Sending..." : "Request Admin approval"}
        </button>
      </div>
      <h3>Results Preview (R1 + R2 + R3)</h3>
      <p>Exactly what students see after approval: rank, team, members, R1, R2, R3 and total. No feedback, GitHub, demo or decision is shown.</p>
      {previewLoading ? <Loading /> : preview.length ? (
        <div className="table-wrap"><table>
          <thead><tr><th>Rank</th><th>Team</th><th>Members</th><th>R1</th><th>R2</th><th>R3</th><th>Total</th></tr></thead>
          <tbody>{preview.map((r, i) => (
            <tr key={r.submission_id || r.team_id || i}>
              <td>{r.rank ?? i + 1}</td><td>{r.team_name || "Team"}</td>
              <td>{Array.isArray(r.members) ? r.members.join(", ") : (r.members || "—")}</td>
              <td>{r.round1_score ?? "—"}</td><td>{r.round2_score ?? "—"}</td><td>{r.round3_score ?? "—"}</td>
              <td><b>{r.total_score ?? r.score ?? "—"}</b></td>
            </tr>))}</tbody>
        </table></div>
      ) : <Empty text="No results to preview for this hackathon yet." />}
    </Panel>
  );
}

function Notifications() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState("HACKATHON_PARTICIPANTS");
  const [hackathonId, setHackathonId] = useState("");
  const [hackathons, setHackathons] = useState([]);
  const [sending, setSending] = useState(false);

  const load = async () => {
    try {
      const [notifications, events] = await Promise.all([
        apiFetch("/notifications"),
        apiFetch("/hackathons/organizer/my-hackathons"),
      ]);
      setItems(arr(notifications, "notifications", "data"));
      setHackathons(dedupeHackathons(arr(events, "hackathons", "events", "data")));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const send = async (e) => {
    e.preventDefault();
    if (!title.trim() || !body.trim() || !hackathonId) {
      setError("Title, message and hackathon are required.");
      return;
    }
    setSending(true);
    setError("");
    try {
      await apiFetch("/notifications", {
        method: "POST",
        body: JSON.stringify({
          title: title.trim(),
          message: body.trim(),
          type: "INFO",
          audience,
          hackathon_id: hackathonId,
        }),
      });
      setTitle("");
      setBody("");
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="notification-grid">
      <Panel eyebrow="Compose" title="Send notification" description="Organizer notifications can target participants of a selected hackathon.">
        {error && <div className="form-error">{error}</div>}
        <form className="notify-form" onSubmit={send}>
          <Field label="Hackathon" required>
            <select className="org-input" value={hackathonId} onChange={(e) => setHackathonId(e.target.value)}>
              <option value="">Select hackathon</option>
              {hackathons.map((h) => <option key={h.id} value={h.id}>{h.title}</option>)}
            </select>
          </Field>
          <Field label="Audience">
            <select className="org-input" value={audience} onChange={(e) => setAudience(e.target.value)}>
              <option value="HACKATHON_PARTICIPANTS">Hackathon participants</option>
            </select>
          </Field>
          <Field label="Title" required><input className="org-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Important update"/></Field>
          <Field label="Message" required full><textarea className="org-input textarea" rows={5} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write the update..."/></Field>
          <button className="primary-btn" disabled={sending}>{sending ? <LoaderCircle size={14} className="spin"/> : <Send size={14}/>} Send notification</button>
        </form>
      </Panel>

      <Panel eyebrow="Inbox" title="Notifications" description="Your live notification feed.">
        {loading ? <Loading /> : items.length ? (
          <div className="notification-list">
            {items.map((n, i) => (
              <article className="notification-card" key={n.id || i}>
                <div className="notification-icon"><Bell size={15}/></div>
                <div><b>{n.title || "Notification"}</b><p>{n.message || "—"}</p><span>{dateText(n.created_at)}</span></div>
              </article>
            ))}
          </div>
        ) : <Empty text="No notifications yet." />}
      </Panel>
    </div>
  );
}

function Profile({ user }) {
  const [data, setData] = useState(user || {});
  const [name, setName] = useState(user?.name || "");
  const [bio, setBio] = useState(user?.bio || "");
  const [skills, setSkills] = useState(
    Array.isArray(user?.skills) ? user.skills.join(", ") : user?.skills || ""
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    apiFetch("/users/me")
      .then((d) => {
        const u = d.user || d.data || d;
        setData(u);
        setName(u.name || "");
        setBio(u.bio || "");
        setSkills(Array.isArray(u.skills) ? u.skills.join(", ") : u.skills || "");
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const save = async () => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const d = await apiFetch("/users/me", {
        method: "PUT",
        body: JSON.stringify({
          name,
          bio,
          skills: skills.split(",").map((x) => x.trim()).filter(Boolean),
        }),
      });
      const u = d.user || d.data || d;
      setData(u);
      setMessage("Profile saved to the backend.");
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Loading />;

  return (
    <Panel eyebrow="Account" title="My Profile" description="Profile information is loaded and saved through the CampusCode API.">
      {error && <div className="form-error">{error}</div>}
      {message && <div className="form-success">{message}</div>}
      <div className="profile-card">
        <div className="profile-avatar">{(name || "O").slice(0, 1).toUpperCase()}</div>
        <div className="profile-fields">
          <Field label="Full name"><input className="org-input" value={name} onChange={(e) => setName(e.target.value)}/></Field>
          <Field label="Email"><input className="org-input" value={data?.email || user?.email || ""} disabled/></Field>
          <Field label="Bio" full><textarea className="org-input textarea" rows={5} value={bio} onChange={(e) => setBio(e.target.value)}/></Field>
          <Field label="Skills" full><input className="org-input" value={skills} onChange={(e) => setSkills(e.target.value)} placeholder="React, Node.js, PostgreSQL"/></Field>
          <div className="profile-footer"><span>Role: {data?.role || user?.role || "ORGANIZER"}</span><button className="primary-btn" disabled={saving} onClick={save}>{saving ? "Saving..." : "Save Profile"}</button></div>
        </div>
      </div>
    </Panel>
  );
}

function Workspace({ hackathon, onBack, onNavigate }) {
  const [tab, setTab] = useState("rounds");
  const [rounds, setRounds] = useState([]);
  const [teams, setTeams] = useState([]);
  const [submissions, setSubmissions] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!hackathon?.id) return;
    setLoading(true);
    Promise.all([
      apiFetch(`/hackathons/${hackathon.id}/rounds`).catch(() => ({})),
      apiFetch(`/hackathons/${hackathon.id}/teams`).catch(() => ({})),
      apiFetch(`/organizer/round2/hackathons/${hackathon.id}/submissions`).catch(() => ({})),
    ]).then(([r, t, s]) => {
      setRounds(arr(r, "rounds", "data"));
      setTeams(arr(t, "teams", "data"));
      setSubmissions(arr(s, "submissions", "data"));
    }).finally(() => setLoading(false));
  }, [hackathon?.id]);

  if (!hackathon) return <Panel eyebrow="Workspace" title="Hackathon not found"><Empty text="Select a valid hackathon." /></Panel>;

  return (
    <Panel
      eyebrow="Hackathon workspace"
      title={hackathon.title}
      description="Manage the selected event without losing your place in the organizer console."
      action={<button className="outline-btn" onClick={onBack}><X size={14}/> Close workspace</button>}
    >
      <div className="workspace-head">
        <div><span>{hackathon.status || "DRAFT"}</span><b>{hackathon.track || "Open innovation"}</b></div>
        <div className="workspace-tabs">
          {["rounds", "teams", "submissions"].map((x) => <button key={x} className={tab === x ? "active" : ""} onClick={() => setTab(x)}>{x}</button>)}
        </div>
      </div>

      {loading ? <Loading /> : tab === "rounds" ? (
        rounds.length ? <div className="workspace-list">{rounds.map((r) => <div key={r.id || r.round_number}><b>Round {r.round_number}</b><span>{r.title || `Round ${r.round_number}`}</span><em>{r.status || "SCHEDULED"}</em></div>)}</div> : <Empty text="No rounds configured yet."/>
      ) : tab === "teams" ? (
        teams.length ? <div className="workspace-list">{teams.map((t) => <div key={t.id}><b>{t.name || "Team"}</b><span>{t.member_count ?? t.members?.length ?? 0} members</span><em>{t.status || "—"}</em></div>)}</div> : <Empty text="No teams found."/>
      ) : (
        submissions.length ? <div className="workspace-list">{submissions.map((s, i) => <div key={s.id || i}><b>{s.project_title || s.project?.title || "Submission"}</b><span>{s.team_name || s.team?.name || "Team"}</span><em>{s.status || "SUBMITTED"}</em></div>)}</div> : <Empty text="No submissions found."/>
      )}

      <div className="workspace-footer">
        <button className="outline-btn" onClick={() => { onBack(); onNavigate("rounds"); }}>Open Rounds</button>
        <button className="outline-btn" onClick={() => { onBack(); onNavigate("teams"); }}>Open Teams</button>
        <button className="primary-btn" onClick={() => { onBack(); onNavigate("submissions"); }}>Open Submissions</button>
      </div>
    </Panel>
  );
}

function PartnersSponsors({ hackathons }) {
  const CATS = ["IDE","Official","Track","Media","Supportive","Prize","Community"];
  const empty = { name:"", category:"IDE", logo_url:"", website_url:"", contact_name:"", contact_email:"", assigned_event_id:"", prizes:"", contribution:"" };
  const [partners,setPartners]=useState([]); const [sponsors,setSponsors]=useState([]); const [events,setEvents]=useState([]);
  const [form,setForm]=useState(empty); const [editing,setEditing]=useState(null);
  const [msg,setMsg]=useState(""); const [err,setErr]=useState(""); const [creds,setCreds]=useState(null); const [loading,setLoading]=useState(true); const [copied,setCopied]=useState("");
  const copyVal=async(label,value)=>{try{await navigator.clipboard.writeText(value||"");setCopied(label);setTimeout(()=>setCopied(""),2000);}catch{setErr("Copy failed — select the text and copy manually.");}};
  const CredRow=({label,value})=>(<p className="partner-cred-row"><span>{label}: <code>{value}</code></span><button type="button" className="outline-btn partner-copy-btn" onClick={()=>copyVal(label,value)}>{copied===label?"Copied ✓":`Copy ${label}`}</button></p>);
  const load=async()=>{setLoading(true);try{const d=await apiFetch("/partners");setPartners(d.partners||[]);setSponsors(d.sponsors||[]);setEvents(d.events?.length?d.events:hackathons);}catch(e){setErr(e.message);}finally{setLoading(false);}};
  useEffect(()=>{load();},[]);
  const submit=async(e)=>{e.preventDefault();setErr("");setMsg("");const body={...form,assigned_event_id:form.assigned_event_id||null,prizes:form.prizes.split("\n").map(x=>x.trim()).filter(Boolean)};
    try{if(editing){await apiFetch(`/partners/${editing}`,{method:"PUT",body:JSON.stringify(body)});setMsg("Partner updated.");}else{await apiFetch("/partners",{method:"POST",body:JSON.stringify(body)});setMsg("Partner added — created from backend.");}setForm(empty);setEditing(null);await load();}catch(ex){setErr(ex.message);}};
  const edit=(p)=>{setEditing(p.id);setForm({name:p.name||"",category:p.category||"Supportive",logo_url:p.logo_url||"",website_url:p.website_url||"",contact_name:p.contact_name||"",contact_email:p.contact_email||"",assigned_event_id:p.assigned_event_id||"",prizes:(p.prizes||[]).join("\n"),contribution:p.contribution||""});window.scrollTo({top:0,behavior:"smooth"});};
  const remove=async(p)=>{if(!window.confirm(`Remove ${p.name}?`))return;try{await apiFetch(`/partners/${p.id}`,{method:"DELETE"});await load();}catch(e){setErr(e.message);}};
  const createAccount=async(p)=>{setErr("");setCreds(null);try{const d=await apiFetch(`/partners/${p.id}/accounts`,{method:"POST",body:JSON.stringify({name:p.contact_name||p.name,email:p.contact_email||""})});setCreds({...d.credentials,partner:p.name});await load();}catch(e){setErr(e.message+" — add contact email first, then create ID/pass.");}};
  const resetAccount=async(p,a)=>{try{const d=await apiFetch(`/partners/${p.id}/accounts/${a.id}/reset`,{method:"POST",body:"{}"});setCreds({...d.credentials,partner:p.name});}catch(e){setErr(e.message);}};
  const downloadSignedMou=async(p)=>{try{const token=localStorage.getItem("token")||localStorage.getItem("campuscode_token")||"";const res=await fetch(`${API_BASE_URL}/partners/${p.id}/mou/signed`,{headers:token?{Authorization:`Bearer ${token}`}:{}});if(!res.ok)throw new Error("Signed MoU not uploaded yet.");const url=URL.createObjectURL(await res.blob());const a=document.createElement("a");a.href=url;a.download=p.mou_file_name||"signed-mou.pdf";a.click();URL.revokeObjectURL(url);}catch(e){setErr(e.message);}};
  const F=(k,label,ph,type="text")=>(<label className="partner-field"><span>{label}</span><input className="org-input" type={type} value={form[k]} placeholder={ph} onChange={e=>setForm({...form,[k]:e.target.value})} /></label>);
  return (<div className="org-stack">
    <Panel eyebrow="Partners / Sponsors" title="Partners & Sponsors" description="Add partners/sponsors, prizes list, assigned event only access, and create partner ID + password + 2FA key from backend.">
      {err&&<AlertBox type="error" message={err} onClose={()=>setErr("")}/>} {msg&&<AlertBox type="success" message={msg} onClose={()=>setMsg("")}/>}
      {creds&&<div className="partner-creds"><b>{creds.partner} login — save now, shown only once</b>
        <CredRow label="Partner ID" value={creds.partnerLoginId}/><CredRow label="Email" value={creds.email}/>
        <CredRow label="Password" value={creds.password}/><CredRow label="2FA key" value={creds.totpSecret}/>
        <div className="partner-qr-wrap">
          {creds.otpauthUrl&&<QRCodeSVG value={creds.otpauthUrl} size={200} level="M" bgColor="#ffffff" fgColor="#0a0a0a" />}
          <div>
            <b>Scan with Google Authenticator</b>
            <p className="partner-note">Partner opens Google Authenticator → + → Scan a QR code → scans this. No link copying needed — copied otpauth links often break in chat apps and show “invalid link”.</p>
            <p className="partner-note">No camera? Authenticator → + → Enter a setup key → paste the 2FA key above (Copy 2FA key button).</p>
            <CredRow label="otpauth link" value={creds.otpauthUrl}/>
          </div>
        </div>
        <button className="outline-btn" onClick={()=>setCreds(null)}>Done, saved</button></div>}
      <form className="org-form partner-form" onSubmit={submit}>
        {F("name","Partner / Sponsor name","e.g. NexusCode")}
        <label className="partner-field"><span>Category</span><select className="org-input" value={form.category} onChange={e=>setForm({...form,category:e.target.value})}>{CATS.map(c=><option key={c}>{c}</option>)}</select></label>
        {F("contact_name","Contact person","e.g. Raviteja")} {F("contact_email","Contact email (for ID/pass)","partner@company.com","email")}
        {F("logo_url","Logo URL","https://…/logo.png")} {F("website_url","Website URL","https://…")}
        <label className="partner-field"><span>Assigned event (only access)</span><select className="org-input" value={form.assigned_event_id} onChange={e=>setForm({...form,assigned_event_id:e.target.value})}><option value="">Select event</option>{events.map(h=><option key={h.id} value={h.id}>{h.title}</option>)}</select></label>
        {F("contribution","Contribution","e.g. IDE Sponsor")}
        <label className="partner-field partner-wide"><span>Prizes list (one per line)</span><textarea className="org-input textarea" rows={4} value={form.prizes} placeholder={"1st Place Team: …\n2nd Place Team: …\n3rd Place Team: …"} onChange={e=>setForm({...form,prizes:e.target.value})} /></label>
        <div className="partner-actions"><button className="primary-btn" type="submit">{editing?"Save partner":"Add partner / sponsor"}</button>
        {editing&&<button className="outline-btn" type="button" onClick={()=>{setEditing(null);setForm(empty);}}>Cancel</button>}</div>
      </form>
    </Panel>
    <Panel eyebrow="Created from backend" title="Partner accounts" description="Partner sees only assigned event students: team, name, email, CC ID, college.">
      {loading?<Loading/>:partners.length?partners.map(p=>(<div key={p.id} className="partner-card">
        {p.logo_url?<img src={p.logo_url} alt="" className="partner-logo"/>:<div className="partner-logo partner-initial">{(p.name||"?")[0]}</div>}
        <div className="partner-main"><b>{p.name}</b> <span className="partner-chip">{p.category} Sponsor</span> <span className="partner-chip alt">{p.source||"Created from backend"}</span>
          <p>{p.contact_name||"—"}{p.contact_email?` · ${p.contact_email}`:""} · Assigned: {p.assigned_event_title||"No event"} · Upcoming planning: 1</p>
          {(p.prizes||[]).length>0&&<ul>{p.prizes.map((x,i)=><li key={i}>{x}</li>)}</ul>}
          <p className="partner-note">MoU: <b>{p.mou_uploaded_at?"✓ Signed uploaded":"◐ Pending signature"}</b>{p.mou_uploaded_at?` · ${p.mou_file_name} · ${new Date(p.mou_uploaded_at).toLocaleString("en-IN")}`:""} {p.mou_uploaded_at&&<button className="outline-btn" onClick={()=>downloadSignedMou(p)}>Download signed MoU</button>}</p>
          {(p.accounts||[]).map(a=><p key={a.id} className="partner-note">ID: <code>{a.partner_login_id}</code> · {a.email} · 2FA {a.totp_enabled?"on":"off"} <button className="outline-btn" onClick={()=>resetAccount(p,a)}>Reset pass + 2FA</button></p>)}
        </div>
        <div className="partner-btns"><button className="primary-btn" onClick={()=>createAccount(p)}>Create ID / Pass / 2FA</button>
        <button className="outline-btn" onClick={()=>edit(p)}>Edit</button><button className="outline-btn" onClick={()=>remove(p)}>Remove</button></div>
      </div>)):<Empty text="No partners yet. Add NexusCode above."/>}
    </Panel>
    <Panel eyebrow="Existing sponsors list" title="Event sponsor cards" description="Sponsors already shown to students. Adding a partner with website + assigned event syncs here automatically.">
      {sponsors.length?sponsors.map(s=>(<div key={s.id} className="partner-card"><div className="partner-main"><b>{s.name}</b> <span className="partner-chip">{s.category||"Supportive"}</span><p>{s.event_title} · {s.prize_text||""}</p>{(s.prizes||[]).length>0&&<ul>{s.prizes.map((x,i)=><li key={i}>{x}</li>)}</ul>}</div></div>)):<Empty text="No sponsor cards yet."/>}
    </Panel>
  </div>);
}

export default OrganizerPanel;
