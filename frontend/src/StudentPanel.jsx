import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import {
  LayoutDashboard, Trophy, Clock3, Users, FolderGit2, Send, Code2,
  Sparkles, Bell, IdCard, UserCircle, Bot, ExternalLink, Link as LinkIcon,
  LoaderCircle, CheckCircle2, Terminal, Award, Zap, Settings, FileText,
  HelpCircle, BookOpen, ChevronRight, Sun, Moon, LogOut, Flame
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import "./StudentPanel.css";
import { StudentPrizes } from "./components/Prizes";
import { StudentFeedback } from "./components/Feedback";
import CampusCodeLoader from "./components/ui/CampusCodeLoader";
import CampusCodeRefresh from "./components/ui/CampusCodeRefresh";
import StudentNavigation, { useStudentNavigation } from "./components/StudentNavigation";
import { useLiveNotifications, NotificationToasts } from "./notifications";
import StartingSplash from "./components/StartingSplash";
import "./styles/starting-splash.css";
// Theme overrides last so they win the cascade over StudentPanel.css
// and the Dock's own CSS.
import "./styles/student-theme.css";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

function getToken() {
  return localStorage.getItem("token") || "";
}

async function apiFetch(path, options = {}) {
  const token = getToken();
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(options.headers || {}),
      Authorization: token ? `Bearer ${token}` : "",
    },
  });

  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    const message = typeof data === "object" ? data?.message : data;
    throw new Error(message || `Request failed (${response.status})`);
  }

  return data;
}

function unwrapList(data, keys = []) {
  if (Array.isArray(data)) return data;
  for (const key of keys) {
    if (Array.isArray(data?.[key])) return data[key];
  }
  if (Array.isArray(data?.data)) return data.data;
  return [];
}

function dedupeHackathons(items = []) {
  const map = new Map();
  for (const item of Array.isArray(items) ? items : []) {
    const id = String(item?.hackathon_id || item?.hackathon?.id || item?.id || item?.slug || item?.code || "");
    if (!id) continue;
    const existing = map.get(id);
    map.set(id, existing ? { ...existing, ...item, hackathon: item.hackathon || existing.hackathon } : item);
  }
  return [...map.values()];
}

const COMPLETED_STATUSES = new Set(["COMPLETED", "COMPLETE", "FINISHED", "CLOSED", "ARCHIVED"]);

function isCompletedStatus(status) {
  return COMPLETED_STATUSES.has(String(status || "").trim().toUpperCase());
}

function isCompletedRecord(record) {
  if (!record) return false;
  return isCompletedStatus(record.status) || isCompletedStatus(record.round_status) ||
    Boolean(record.completed_at || record.completedAt);
}

function getRoundRecord(payload, roundNumber) {
  const key = `round${roundNumber}`;
  return payload?.round || payload?.[key] || payload?.data?.round || payload?.data?.[key] || {};
}

function isRoundCompleted(payload, roundNumber) {
  const round = getRoundRecord(payload, roundNumber);
  if (isCompletedRecord(round)) return true;
  if (roundNumber === 3) {
    const hackathon = payload?.hackathon || payload?.data?.hackathon || {};
    return isCompletedRecord(hackathon) || Number(hackathon?.current_round) === 4;
  }
  return false;
}

function CompletionStamp({ round, compact = false }) {
  const label = round ? `ROUND ${round}` : "HACKATHON";
  return (
    <div className={`student-completed-stamp ${compact ? "compact" : ""}`} aria-label={`${label} Completed`}>
      <span>CAMPUSCODE</span>
      <strong>{label}</strong>
      <b>COMPLETED ✓</b>
    </div>
  );
}

function value(...values) {
  return values.find((item) => item !== undefined && item !== null && item !== "") ?? "—";
}

function formatDate(date) {
  if (!date) return "—";
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function CCMark({ small = false }) {
  return (
    <span className={`cc-mark ${small ? "cc-mark-small" : ""}`} aria-label="CampusCode logo">
      <span />
      <span />
      <span />
    </span>
  );
}

/* v6.1 — deterministic brand mark for hackathons: gradient tile
   with initials, derived from the title so every hackathon gets
   its own stable "logo". */
const MARK_GRADIENTS = [
  ["#a7f37a", "#4c7a12"],
  ["#7c5cff", "#2e1a8f"],
  ["#141414", "#4a4a4a"],
  ["#9ed41f", "#1d6f5f"],
  ["#b8e62e", "#7c5cff"],
  ["#ffcf5c", "#e07b39"],
];
function initialsOf(text) {
  const words = String(text || "?").trim().split(/\s+/).filter((w) => /^[A-Za-z]/.test(w));
  if (!words.length) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}
function gradientFor(text) {
  let h = 0;
  for (const ch of String(text || "?")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return MARK_GRADIENTS[h % MARK_GRADIENTS.length];
}
function HackathonMark({ title, size = 54 }) {
  const [from, to] = gradientFor(title);
  return (
    <span
      className="hack-mark"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(13, Math.round(size * 0.34)),
        background: `linear-gradient(135deg, ${from}, ${to})`,
      }}
    >
      {initialsOf(title)}
    </span>
  );
}
/* v6.18 — event banner (banner system): the organizer's web banner
   on desktop and mobile banner on phones. When only one is set it
   is used on both. When neither is set nothing renders, so old
   events keep their existing look. */
function EventBanner({ web, mobile, title }) {
  const webUrl = String(web || "").trim();
  const mobileUrl = String(mobile || "").trim();
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [webUrl, mobileUrl]);
  if (!webUrl && !mobileUrl) return null;
  if (failed) {
    return (
      <div className="event-banner event-banner-fallback" aria-hidden="true">
        <HackathonMark title={title} size={54} />
      </div>
    );
  }
  const alt = title ? `${title} banner` : "Event banner";
  return (
    <div className="event-banner">
      <picture>
        {mobileUrl && webUrl ? <source media="(max-width: 780px)" srcSet={mobileUrl} /> : null}
        <img src={webUrl || mobileUrl} alt={alt} loading="lazy" onError={() => setFailed(true)} />
      </picture>
    </div>
  );
}


function roundDateRange(round) {
  const fmt = (d) => new Date(d).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
  if (round?.start_at && round?.end_at) return `${fmt(round.start_at)} – ${fmt(round.end_at)}`;
  if (round?.end_at) return `Ends ${fmt(round.end_at)}`;
  if (round?.start_at) return `Starts ${fmt(round.start_at)}`;
  return null;
}
function RoundCountdown({ round, eventCompleted }) {
  const start = round?.start_at ? new Date(round.start_at).getTime() : NaN;
  const end = round?.end_at ? new Date(round.end_at).getTime() : NaN;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);
  if (!Number.isFinite(start) && !Number.isFinite(end)) return null;
  let label, target;
  if (eventCompleted || (Number.isFinite(end) && now >= end)) { label = "COMPLETED"; target = null; }
  else if (Number.isFinite(start) && now < start) { label = "STARTS IN"; target = start; }
  else { label = "ENDS IN"; target = end; }
  let clock = "—";
  if (target) {
    const diff = Math.max(0, target - now);
    const d = Math.floor(diff / 86400000);
    const h = Math.floor((diff % 86400000) / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const pad = (n) => String(n).padStart(2, "0");
    clock = d > 0 ? `${d}d ${pad(h)}h ${pad(m)}m` : `${pad(h)}h ${pad(m)}m`;
  }
  const range = roundDateRange(round);
  return (
    <div className="round-countdown">
      <strong>{label === "COMPLETED" ? "DONE" : clock}</strong>
      <span>{label}{range ? ` · ${range.toUpperCase()}` : ""}</span>
    </div>
  );
}
function roundSubmissionLabel(round) {
  const t = String(round?.submission_type || "").toLowerCase();
  if (t === "demo") return "GITHUB + DEMO";
  if (t === "pdf" || round?.pdf_required) return "PDF";
  if (t === "idea" || t === "text") return "IDEA TEXT";
  const title = String(round?.title || round?.name || "").toLowerCase();
  if (title.includes("demo")) return "GITHUB + DEMO";
  if (title.includes("ppt") || title.includes("prototype")) return "PDF";
  if (title.includes("idea")) return "IDEA TEXT";
  return "SUBMISSION";
}

/* v6.38 — big round countdown, in the student panel's own
   language: white panel card, DM Mono labels, Inter black
   numbers, lime submit button. Ticks every second; at zero it
   reads TIME UP. Only rendered when the organizer switched the
   event timer on. */
function RoundTimer({ endAt, startAt }) {
  const startTarget = startAt ? new Date(startAt).getTime() : NaN;
  const endTarget = endAt ? new Date(endAt).getTime() : NaN;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!Number.isFinite(endTarget) && !Number.isFinite(startTarget)) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [endAt, startAt]);
  if (!Number.isFinite(endTarget) && !Number.isFinite(startTarget)) return null;
  const notStarted = Number.isFinite(startTarget) && now < startTarget;
  const target = notStarted ? startTarget : endTarget;
  const diff = Math.max(0, target - now);
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n) => String(n).padStart(2, "0");
  const clock = days > 0
    ? `${days}d ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  return (
    <div className="student-panel-card" style={{ marginBottom: 16 }}>
      <div className="student-panel-title">
        <span>{notStarted ? "STARTS IN" : "TIME LEFT"}</span>
        <span>{diff <= 0 ? "ROUND ENDED" : `${notStarted ? "STARTS" : "ENDS"} ${new Date(target).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).toUpperCase()}`}</span>
      </div>
      <div style={{ fontSize: 56, fontWeight: 900, letterSpacing: "-0.05em", lineHeight: 1, color: diff <= 0 ? "#991b1b" : "#111" }}>
        {diff <= 0 ? "TIME UP" : clock}
      </div>
      {diff > 0 && (
        <div style={{ marginTop: 12, fontFamily: "'DM Mono', monospace", fontSize: 11, letterSpacing: "0.15em", color: "#888" }}>
          {days > 0 ? "DAYS  HOURS  MINUTES  SECONDS" : "HOURS  MINUTES  SECONDS"}
        </div>
      )}
    </div>
  );
}

/* v6.38 — what a round asks for: shown when the student clicks
   a round row. Requirement is the organizer's own text; the AI
   line states the round's AI rule plainly. */
function RoundDetailCard({ round, showTimer }) {
  if (!round) return null;
  const n = Number(round.round_number);
  const aiRequired = round.ai_usage_required === true || round.ai_usage_required === "true";
  return (
    <div className="student-panel-card" style={{ marginBottom: 16 }}>
      <div className="student-panel-title">
        <span>ROUND {Number.isFinite(n) ? n : ""} DETAILS</span>
        <span>{String(round.status || "SCHEDULED").toUpperCase()}</span>
      </div>
      <h3 style={{ fontSize: 26, letterSpacing: "-0.045em", margin: "0 0 12px" }}>{round.title || `Round ${n}`}</h3>
      {showTimer && (round.end_at || round.start_at) && <RoundTimer endAt={round.end_at} startAt={round.start_at} />}
      <div style={{ marginBottom: 12 }}>
        <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, letterSpacing: "0.15em", color: "#888", marginBottom: 6 }}>WHAT YOU NEED TO SUBMIT</div>
        <p style={{ margin: 0, lineHeight: 1.7, color: "#444" }}>{round.requirement || "No requirement set for this round yet — check back after the organizer publishes it."}</p>
      </div>
      {round.end_at && (
        <p style={{ margin: "0 0 8px", fontSize: 13, color: "#666" }}>
          Deadline: {new Date(round.end_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}
        </p>
      )}
      <p style={{ margin: 0, fontSize: 13, color: "#666" }}>
        AI usage: {aiRequired ? "Required for this round" : "Not required for this round"}
      </p>
    </div>
  );
}

/* v6.1 — member avatar: initials circle with stable gradient */
function MemberAvatar({ name, size = 34 }) {
  const [from, to] = gradientFor(name);
  return (
    <span
      className="member-avatar"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(10, Math.round(size * 0.32)),
        background: `linear-gradient(135deg, ${from}, ${to})`,
      }}
    >
      {initialsOf(name)}
    </span>
  );
}

/* v6.3 — Snapchat-style character avatar (Style A).
   Deterministic from the name: skin, hair, background are stable
   per student, no uploads needed. */
const AVATAR_SKINS = ["#ffd9b3", "#f1c27d", "#e0ac69", "#c68642", "#8d5524"];
const AVATAR_HAIRS = ["#1c1c1c", "#4a3221", "#8a5a2b", "#d9a441", "#9a9a9a", "#7c5cff"];
const AVATAR_BGS = ["#e8f5d6", "#e3e0ff", "#ffe8d6", "#d6f0ff", "#f3e8ff", "#dff5e1"];
function avatarHash(str) {
  let h = 0;
  for (const ch of String(str || "?")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}
function StudentAvatar({ name, size = 40 }) {
  const h = avatarHash(name);
  const skin = AVATAR_SKINS[h % AVATAR_SKINS.length];
  const hair = AVATAR_HAIRS[(h >> 3) % AVATAR_HAIRS.length];
  const bg = AVATAR_BGS[(h >> 6) % AVATAR_BGS.length];
  const hairStyle = h % 3;
  const smile = h % 2 === 0;
  const gid = `av${h % 9973}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className="student-avatar"
      aria-hidden="true"
    >
      <circle cx="50" cy="50" r="50" fill={bg} />
      <circle cx="50" cy="46" r="26" fill={skin} />
      {hairStyle === 0 && (
        <path d="M20 38 Q20 14 50 14 Q80 14 80 38 Q72 26 60 28 Q52 18 40 26 Q28 24 20 38Z" fill={hair} />
      )}
      {hairStyle === 1 && (
        <g fill={hair}>
          <path d="M20 40 Q18 12 50 12 Q82 12 80 40 L74 34 Q70 22 50 22 Q30 22 26 34Z" />
          <rect x="20" y="30" width="8" height="18" rx="4" />
          <rect x="72" y="30" width="8" height="18" rx="4" />
        </g>
      )}
      {hairStyle === 2 && (
        <g fill={hair}>
          <path d="M22 36 Q24 10 50 10 Q76 10 78 36 Q60 24 50 30 Q40 24 22 36Z" />
          <circle cx="50" cy="12" r="7" />
        </g>
      )}
      <circle cx="41" cy="46" r="3.4" fill="#1c1c1c" />
      <circle cx="59" cy="46" r="3.4" fill="#1c1c1c" />
      <circle cx="42" cy="45" r="1.1" fill="#fff" />
      <circle cx="60" cy="45" r="1.1" fill="#fff" />
      <path
        d={smile ? "M44 56 Q50 61 56 56" : "M44 56 Q50 58 56 56"}
        stroke="#1c1c1c"
        strokeWidth="2.4"
        fill="none"
        strokeLinecap="round"
      />
      <ellipse cx="35" cy="53" rx="4" ry="2.6" fill="#ff9d9d" opacity=".55" />
      <ellipse cx="65" cy="53" rx="4" ry="2.6" fill="#ff9d9d" opacity=".55" />
      <path d="M34 78 Q50 70 66 78 L64 100 L36 100Z" fill="#7c5cff" />
    </svg>
  );
}

function Brand({ mobile = false }) {
  return (
    <div className={mobile ? "student-mobile-brand" : "student-brand"}>
      <CCMark small={mobile} />
      <div>
        <strong>CAMPUSCODE</strong>
        <span>HACKATHON ARENA</span>
      </div>
    </div>
  );
}

function LoadingState({ label = "" }) {
  return (
    <div className="student-loading-shell">
      <CampusCodeLoader fullScreen={false} text={label} />
    </div>
  );
}

function ErrorState({ message, retry }) {
  return (
    <div className="student-state student-state-error">
      <strong>BACKEND REQUEST FAILED</strong>
      <span>{message}</span>
      {retry && <button onClick={retry}>RETRY</button>}
    </div>
  );
}

function EmptyState({ title, text, image, imageAlt }) {
  return (
    <div className="student-empty">
      {image ? <img className="student-empty-image" src={image} alt={imageAlt || ""} /> : <CCMark small />}
      <strong>{title}</strong>
      <span>{text}</span>
    </div>
  );
}

function PageHeading({ eyebrow, title, text, count }) {
  return (
    <div className="student-page-heading">
      <div>
        <span>{eyebrow}</span>
        <h1>{title}</h1>
        {text && <p>{text}</p>}
      </div>
      {count !== undefined && <div className="student-counter"><strong>{String(count).padStart(2, "0")}</strong><span>LIVE DATA</span></div>}
    </div>
  );
}

function StatCard({ label, number, detail }) {
  return (
    <div className="student-stat-card">
      <span>{label}</span>
      <strong>{number}</strong>
      <small>{detail}</small>
    </div>
  );
}

function OverviewPage({ navigate, studentName }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const result = await apiFetch("/student/dashboard");
      setData(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} retry={load} />;

  const stats = data?.stats || {};
  const current = data?.current_event || data?.current_hackathon || null;
  const notifications = Array.isArray(data?.notifications) ? data.notifications : [];
  const dashboardUser = data?.user || {};

  return (
    <section>
      <PageHeading
        eyebrow="STUDENT WORKSPACE / LIVE"
        title={<>{`WELCOME BACK, `}<span className="name-highlight">{String(dashboardUser.name || studentName || "STUDENT").split(" ")[0].toUpperCase()}</span>{`.`}</>}
        text="Your CampusCode activity is loaded directly from the backend."
      />

      <div className="student-hero">
        <div className="student-hero-copy">
          <span>BUILD · LEARN · COLLABORATE</span>
          <h2>{value(current?.title, current?.name, current?.hackathon_name)}</h2>
          <p>{current ? value(current.description, current.short_description) : "No current hackathon is assigned to your account."}</p>
          {current && (
            <button onClick={() => navigate("Events")} className="student-primary-btn">OPEN EVENT <b>↗</b></button>
          )}
        </div>
        <div className="student-hero-avatars">
          <StudentAvatar name={String(dashboardUser?.name || studentName || "STUDENT")} size={88} />
          {current && <HackathonMark title={value(current.title, current.name, current.hackathon_name)} size={64} />}
        </div>
      </div>

      <div className="student-stats-grid">
        <StatCard label="REGISTERED" number={value(stats.registered, stats.registered_count)} detail="FROM BACKEND" />
        <StatCard label="ONGOING" number={value(stats.ongoing, stats.ongoing_count)} detail="FROM BACKEND" />
        <StatCard label="COMPLETED" number={value(stats.completed, stats.completed_count)} detail="FROM BACKEND" />
        <StatCard label="CERTIFICATES" number={value(stats.certificates, stats.certificate_count)} detail="FROM BACKEND" />
      </div>

      <DashboardDiscover navigate={navigate} />

      <StudentEnrich stats={stats} navigate={navigate} />

      <div className="student-two-col">
        <div className="student-panel-card">
          <div className="student-panel-title"><span>01 / CURRENT ACTIVITY</span><button onClick={() => navigate("Events")}>VIEW EVENTS ↗</button></div>
          {current ? (
            <div className="current-event">
              <div className="current-event-code">{value(current.code, current.slug, current.id)}</div>
              <h3>{value(current.title, current.name, current.hackathon_name)}</h3>
              <div className="current-event-meta">
                <span>{value(current.status)}</span>
                <span>{value(current.mode, current.event_mode)}</span>
                <span>{formatDate(current.start_date || current.startDate)}</span>
              </div>
            </div>
          ) : <EmptyState title="NO CURRENT ACTIVITY" text="The backend has not returned a current hackathon for this student." />}
        </div>

        <div className="student-panel-card">
          <div className="student-panel-title"><span>02 / NOTIFICATIONS</span><button onClick={() => navigate("Notifications")}>OPEN ALL ↗</button></div>
          {(() => { const _unread = (notifications || []).filter((n) => !n.is_read && n.is_read !== 1 && n.read_at == null && n.readAt == null); return _unread.length ? (
            <div className="notification-mini-list">
              {_unread.slice(0, 4).map((item, index) => (
                <div className="notification-mini" key={item.id || index}>
                  <span className="live-dot" />
                  <div><strong>{value(item.title, item.subject, item.message)}</strong><small>{value(item.body, item.message, item.description)}</small></div>
                  <time>{formatDate(item.created_at || item.createdAt)}</time>
                </div>
              ))}
            </div>
          ) : <EmptyState title="ALL CAUGHT UP" text="No unread notifications." />})()}
        </div>
      </div>
    </section>
  );
}

/* =========================================================
   v6 — dashboard enrichment: deadlines, AI spotlight, journey
========================================================= */
function StudentEnrich({ stats, navigate }) {
  const [deadlines, setDeadlines] = useState([]);
  const [dlLoading, setDlLoading] = useState(true);

  useEffect(() => {
    apiFetch("/student/hackathons/my-hackathons")
      .then((r) => {
        const list = unwrapList(r, ["hackathons", "registrations", "items", "data"]);
        const upcoming = list
          .map((h) => ({
            title: value(h.title, h.name, h.hackathon_name, h.hackathon?.title, "Hackathon"),
            date: h.start_date || h.startDate || h.registration_deadline || h.deadline,
          }))
          .filter((x) => x.date)
          .sort((a, b) => new Date(a.date) - new Date(b.date))
          .slice(0, 3);
        setDeadlines(upcoming);
      })
      .catch(() => {})
      .finally(() => setDlLoading(false));
  }, []);

  const journey = [
    { label: "HACKATHONS", n: Number(stats.registered ?? stats.registered_count ?? 0), icon: <Trophy size={16} strokeWidth={1.8} /> },
    { label: "ONGOING", n: Number(stats.ongoing ?? stats.ongoing_count ?? 0), icon: <Zap size={16} strokeWidth={1.8} /> },
    { label: "COMPLETED", n: Number(stats.completed ?? stats.completed_count ?? 0), icon: <CheckCircle2 size={16} strokeWidth={1.8} /> },
    { label: "CERTIFICATES", n: Number(stats.certificates ?? stats.certificate_count ?? 0), icon: <Award size={16} strokeWidth={1.8} /> },
  ];
  const maxJourney = Math.max(1, ...journey.map((j) => j.n));

  return (
    <div className="student-enrich">
      <div className="student-panel-card enrich-card">
        <div className="student-panel-title"><span>UPCOMING DEADLINES</span><button onClick={() => navigate("My Events")}>VIEW ALL ↗</button></div>
        {dlLoading ? <div className="enrich-loading"><span /></div> : deadlines.length ? (
          <div className="enrich-deadlines">
            {deadlines.map((d, i) => (
              <div className="enrich-deadline" key={i}>
                <div className="enrich-date"><strong>{formatDate(d.date).split(" ").slice(0, 2).join(" ")}</strong><small>{formatDate(d.date)}</small></div>
                <div className="enrich-deadline-info"><strong>{d.title}</strong><span>STARTS SOON</span></div>
              </div>
            ))}
          </div>
        ) : <div className="enrich-empty"><strong>No deadlines yet.</strong><p>Join an event and your upcoming dates will appear here.</p><button onClick={() => navigate("Events")}>BROWSE EVENTS ↗</button></div>}
      </div>

      <div className="student-panel-card enrich-card enrich-ai">
        <div className="student-panel-title"><span>AI SPOTLIGHT</span></div>
        <h3>Your AI teammates are ready.</h3>
        <p>Check your idea, find teammates, or ask the rules — right from here.</p>
        <div className="enrich-ai-actions">
          <button onClick={() => navigate("IdeaCheck AI")}><Sparkles size={14} /> IDEACHECK</button>
          <button onClick={() => navigate("HackMate AI")}><Users size={14} /> HACKMATE</button>
          <button onClick={() => navigate("RuleBot AI")}><Bot size={14} /> RULEBOT</button>
        </div>
      </div>

      <div className="student-panel-card enrich-card">
        <div className="student-panel-title"><span>YOUR JOURNEY</span><button onClick={() => navigate("Certificates")}>CERTIFICATES ↗</button></div>
        <div className="enrich-journey">
          {journey.map((j) => (
            <div className="enrich-journey-row" key={j.label}>
              <span className="enrich-journey-icon">{j.icon}</span>
              <div className="enrich-journey-bar"><i style={{ width: `${Math.round((j.n / maxJourney) * 100)}%` }} /></div>
              <strong>{j.n}</strong>
              <small>{j.label}</small>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function DashboardDiscover({ navigate }) {
  const [items, setItems] = useState([]);
  const [joined, setJoined] = useState(new Set());
  const [joining, setJoining] = useState("");
  const [justJoined, setJustJoined] = useState("");
  const [loading, setLoading] = useState(true);
  // v6.38 — invite-code-only events ask for the code on the card.
  const [codeInputs, setCodeInputs] = useState({});
  const [joinError, setJoinError] = useState("");
  useEffect(() => {
    Promise.allSettled([apiFetch("/hackathons"), apiFetch("/student/hackathons/my-hackathons")]).then(([all, mine]) => {
      if (all.status === "fulfilled") setItems(dedupeHackathons(unwrapList(all.value, ["hackathons", "events", "items"])).slice(0, 3));
      if (mine.status === "fulfilled") setJoined(new Set(unwrapList(mine.value, ["hackathons", "registrations", "items", "data"]).map((x) => String(x.hackathon_id || x.hackathon?.id || x.id || ""))));
    }).finally(() => setLoading(false));
  }, []);
  const join = async (item) => {
    const id = String(item.id || "");
    if (!id || joined.has(id)) return;
    setJoining(id); setJoinError("");
    try {
      const opts = { method: "POST" };
      if (item.invite_only) opts.body = JSON.stringify({ invite_code: (codeInputs[id] || "").trim() });
      await apiFetch(`/hackathons/${encodeURIComponent(id)}/join`, opts);
      setJoined((current) => new Set([...current, id])); setJustJoined(id); setTimeout(() => setJustJoined(""), 3000);
    }
    catch (e) { setJoinError(e.message || "Could not join this event."); } finally { setJoining(""); }
  };
  return <div className="student-dashboard-discover">
    <div className="student-panel-title"><span>03 / DISCOVER EVENTS</span><button onClick={() => navigate("Events")}>VIEW ALL ↗</button></div>
    {loading ? <div className="student-discover-loading">Loading available hackathons...</div> : items.length ? <div className="student-discover-grid">{items.map((item) => { const id=String(item.id||""); const isJoined=joined.has(id); return <div className={`student-discover-card ${justJoined === id ? "join-celebrate" : ""}`} key={id}>{justJoined === id && (<><span className="join-confetti"><i /><i /><i /><i /><i /><i /><i /><i /></span><span className="join-stamp">YOU'RE IN ✓</span></>)}<div className="student-discover-head"><HackathonMark title={value(item.title, item.name, item.hackathon_name)} size={40} /><div><span>{value(item.track, item.category, "HACKATHON")}</span><strong>{value(item.title, item.name, item.hackathon_name)}</strong><small>{formatDate(item.start_date || item.startDate)}</small>{item.event_type !== "quiz" && (Number(item.max_team_size) === 1 ? <small>Individual participation</small> : item.max_team_size ? <small>Team · up to {item.max_team_size}</small> : null)}</div></div>{item.invite_only && !isJoined && (<input style={{ width: "100%", padding: "10px 12px", marginBottom: 8, border: "1px solid #deded8", borderRadius: 7, fontSize: 13 }} value={codeInputs[id] || ""} onChange={(e) => setCodeInputs((current) => ({ ...current, [id]: e.target.value }))} placeholder="Invite code (from your payment)" />)}<button disabled={isJoined || joining===id || (item.invite_only && !(codeInputs[id] || "").trim())} onClick={() => join(item)}>{isJoined ? "JOINED" : joining===id ? "JOINING" : item.invite_only ? "JOIN WITH CODE ↗" : "JOIN NOW ↗"}</button></div>; })}</div> : <EmptyState title="NO OPEN HACKATHONS" text="Explore the Hackathons section when organizers publish new events." />}
    {joinError && <p style={{ color: "#991b1b", fontSize: 13, marginTop: 8 }}>{joinError}</p>}
  </div>;
}

function HackathonsPage({ onOpen, onJoined }) {
  const [items, setItems] = useState([]);
  const [joinedIds, setJoinedIds] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [justJoinedId, setJustJoinedId] = useState("");
  // v6.17 — event-type filter (works once the backend returns event_type).
  const [typeFilter, setTypeFilter] = useState("all");
  // v6.38 — invite-code-only events ask for the code on the card.
  const [codeInputs, setCodeInputs] = useState({});
  const load = async () => {
    setLoading(true); setError("");
    try {
      const [allResult, mineResult] = await Promise.allSettled([
        apiFetch("/hackathons"),
        apiFetch("/student/hackathons/my-hackathons"),
      ]);
      if (allResult.status === "rejected") throw allResult.reason;
      const all = dedupeHackathons(unwrapList(allResult.value, ["hackathons", "events", "items"]));
      const mine = mineResult.status === "fulfilled"
        ? unwrapList(mineResult.value, ["hackathons", "registrations", "items", "data"])
        : [];
      const ids = new Set(mine.map((x) => String(x.hackathon_id || x.hackathon?.id || x.id || "")).filter(Boolean));
      setItems(all);
      setJoinedIds(ids);
    } catch (err) {
      setError(err.message);
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const join = async (item) => {
    const id = item?.id;
    if (!id || joining || joinedIds.has(String(id))) return;
    setJoining(String(id)); setError(""); setMessage("");
    try {
      const opts = { method: "POST" };
      if (item.invite_only) opts.body = JSON.stringify({ invite_code: (codeInputs[String(id)] || "").trim() });
      const result = await apiFetch(`/hackathons/${encodeURIComponent(id)}/join`, opts);
      setJoinedIds((current) => new Set([...current, String(id)]));
      setMessage(result?.message || "Hackathon joined successfully.");
      setJustJoinedId(String(id)); setTimeout(() => setJustJoinedId(""), 3000);
      onJoined?.({ hackathon: value(item.title, item.name, item.hackathon_name) });
    } catch (err) {
      setError(err.message);
    } finally { setJoining(""); }
  };

  return (
    <section>
      <PageHeading eyebrow="DISCOVER / BACKEND DATA" title="EVENTS." text="Explore CampusCode events — hackathons, quizzes, workshops — and join the ones you want." count={items.length} />
      {message && <div className="student-inline-success">{message}</div>}
      {loading && <LoadingState />}
      {!loading && error && <ErrorState message={error} retry={load} />}
      {!loading && !error && !items.length && <EmptyState title="NO HACKATHONS AVAILABLE" text="The backend returned no hackathons for this account right now." />}
      {!loading && !error && items.length > 0 && (
        <div className="event-hub-tabs" role="tablist" aria-label="Filter events by type">
          {[
            ["all", "All events"],
            ["hackathon", "Hackathons"],
            ["quiz", "Quizzes"],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`event-hub-tab ${typeFilter === key ? "active" : ""}`}
              onClick={() => setTypeFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {!loading && !error && items.length > 0 && (
        <div className="hackathon-grid">
          {items
            .filter((item) => typeFilter === "all" || (item.event_type || "hackathon") === typeFilter)
            .map((item) => {
            const id = String(item.id || "");
            const joined = joinedIds.has(id);
            const isQuiz = item.event_type === "quiz";
            return (
              <article className={`hackathon-card event-card-a ${justJoinedId === id ? "join-celebrate" : ""}`} key={item.id}>
                {justJoinedId === id && (<><span className="join-confetti"><i /><i /><i /><i /><i /><i /><i /><i /></span><span className="join-stamp">YOU'RE IN ✓</span></>)}
                <div className="event-card-media">
                  {(item.banner_web_url || item.banner_mobile_url)
                    ? <EventBanner web={item.banner_web_url} mobile={item.banner_mobile_url} title={value(item.title, item.name, item.hackathon_name)} />
                    : <div className="event-card-media-fallback"><HackathonMark title={value(item.title, item.name, item.hackathon_name)} size={54} /></div>}
                  <span className={`event-card-pill ${joined ? "dark" : ""}`}>{joined ? "✓ JOINED" : `● ${String(value(item.status, "OPEN")).toUpperCase()}`}</span>
                </div>
                <div className="event-card-body">
                  <h2>{value(item.title, item.name, item.hackathon_name)}</h2>
                  <div className="event-card-meta">
                    {[value(item.mode, item.event_mode), isQuiz ? "QUIZ · SOLO · TIMED" : value(item.track, item.category), isQuiz ? null : Number(item.max_team_size) === 1 ? "INDIVIDUAL" : item.max_team_size ? `TEAM UP TO ${item.max_team_size}` : value(item.team_size, item.teamSize), (item.start_date || item.startDate) ? `STARTS ${formatDate(item.start_date || item.startDate)}` : null].filter(Boolean).join(" · ").toUpperCase()}
                  </div>
                  <div className="hackathon-actions event-card-actions">
                    <button
                      onClick={() => join(item)}
                      disabled={joined || joining === id || (item.invite_only && !(codeInputs[id] || "").trim())}
                      className={`student-join-btn ${joined ? "joined" : ""}`}
                    >
                      {joined ? "✓ JOINED" : joining === id ? "JOINING..." : isQuiz ? "REGISTER FOR QUIZ ↗" : item.invite_only ? "JOIN WITH CODE ↗" : "JOIN EVENT ↗"}
                    </button>
                    <button onClick={() => onOpen(item)} className="student-outline-btn">VIEW DETAILS</button>
                  </div>
                  {item.invite_only && !joined && (
                    <input
                      className="event-card-invite-input"
                      value={codeInputs[id] || ""}
                      onChange={(e) => setCodeInputs((current) => ({ ...current, [id]: e.target.value }))}
                      placeholder="Invite code (from your payment)"
                    />
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

function RegistrationsPage({ onOpen }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true); setError("");
    try {
      const result = await apiFetch("/student/hackathons/my-hackathons");
      const registrations = dedupeHackathons(
        Array.isArray(result?.hackathons)
          ? result.hackathons
          : unwrapList(result, ["hackathons", "registrations", "events", "items"])
      );
      setItems(registrations);
    } catch (err) {
      setError(err.message);
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  return (
    <section>
      <PageHeading eyebrow="MY ACTIVITY / BACKEND DATA" title="MY EVENTS." text="Every event you joined, in one place. Open one to see its rounds, team, results and certificates." count={items.length} />
      {loading && <LoadingState />}
      {!loading && error && <ErrorState message={error} retry={load} />}
      {!loading && !error && !items.length && <EmptyState title="NO EVENTS JOINED" text="No joined events were returned for your student account." />}
      {!loading && !error && items.length > 0 && (
        <div className="registration-grid">
          {items.map((item, index) => (
            <article className="registration-card event-card-a" key={item.participant_id || item.registration_id || item.hackathon_id || index}>
              <div className="event-card-media">
                {(item.hackathon?.banner_web_url || item.banner_web_url || item.hackathon?.banner_mobile_url || item.banner_mobile_url)
                  ? <EventBanner web={item.hackathon?.banner_web_url || item.banner_web_url} mobile={item.hackathon?.banner_mobile_url || item.banner_mobile_url} title={value(item.hackathon?.title, item.title, item.name, item.hackathon_name)} />
                  : <div className="event-card-media-fallback"><HackathonMark title={value(item.hackathon?.title, item.title, item.name, item.hackathon_name)} size={54} /></div>}
                {["COMPLETED", "COMPLETE", "FINISHED", "CLOSED", "ARCHIVED"].includes(String(item.hackathon?.status || item.hackathon_status || "").toUpperCase())
                  ? <span className="event-card-pill dark">CLOSED</span>
                  : <span className="event-card-pill dark">{String(value(item.hackathon?.status, item.hackathon_status, "REGISTERED")).toUpperCase()}</span>}
              </div>
              <div className="event-card-body">
                <h2>{value(item.hackathon?.title, item.title, item.name, item.hackathon_name)}</h2>
                <div className="event-card-meta">
                  {[(item.hackathon?.start_date || item.start_date) ? formatDate(item.hackathon?.start_date || item.start_date) : null, (item.hackathon?.end_date || item.end_date) ? `– ${formatDate(item.hackathon?.end_date || item.end_date)}` : null, value(item.hackathon?.mode, item.mode, item.event_mode)].filter(Boolean).join(" · ").toUpperCase()}
                </div>
                <div className="event-card-team">
                  <div><small>YOUR TEAM</small><b>{value(item.team?.name, item.team_name, "NOT ASSIGNED")}</b></div>
                  <div className="event-card-team-status"><small>STATUS</small><b>{value(item.registration_status, item.status, "REGISTERED")}</b></div>
                </div>
                <div className="hackathon-actions event-card-actions">
                  <button onClick={() => onOpen(item)} className="student-primary-btn">OPEN JOURNEY ↗</button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

/* ============================================================
   v6.56 — ROUND FLOW TRACKER (student EventHub Overview)
   Students open an event and see round details, but miss the
   top tab bar. This flowchart sits at the top of the Overview
   so the live round — and its submit jump — is unmissable.
   Data: the rounds list RegistrationDetail already fetches,
   plus the exact per-round status calls the round pages use
   (/student/roundN/hackathons/:id) for the submission state.
============================================================ */
function formatDateTime(date) {
  if (!date) return "—";
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return String(date);
  return parsed.toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function StudentRoundFlow({ rounds, roundStates, onGoToRound, eventCompleted }) {
  if (!Array.isArray(rounds) || rounds.length === 0) return null;
  const sorted = rounds.slice().sort((a, b) => Number(a.round_number) - Number(b.round_number));
  return (
    <div className="student-panel-card student-round-flow-card">
      <div className="student-panel-title"><span>ROUND FLOW — LIVE STATUS</span></div>
      <p className="student-round-flow-hint">Follow the flow. The live round is where you submit — tap it to jump straight there.</p>
      <div className="student-round-flow">
        {sorted.map((round, index) => {
          const n = Number(round.round_number) || index + 1;
          const status = String(round.status || "SCHEDULED").toUpperCase();
          // v6.57 — a closed event never shows a live round: its
          // rounds render completed and the submit jump is gone.
          const isLive = status === "LIVE" && !eventCompleted;
          const isCompleted = status === "COMPLETED" || eventCompleted;
          const title = String(round.title || `ROUND ${n}`).toUpperCase();
          const state = roundStates?.[n] || null;
          const sub = state?.submission || null;
          const decision = state?.decision || null;
          const isSelected = decision === "SELECTED" || decision === "SELECT";
          const subLabel = !state
            ? null
            : isSelected
              ? "SELECTED"
              : sub === "SUBMITTED"
                ? "SUBMITTED"
                : sub === "PENDING_APPROVAL"
                  ? "AWAITING LEADER APPROVAL"
                  : sub === "DRAFT"
                    ? "DRAFT"
                    : "NOT SUBMITTED";
          const startLabel = round.start_at ? formatDateTime(round.start_at) : null;
          const endLabel = round.end_at ? formatDateTime(round.end_at) : null;
          return (
            <div key={round.id || n} className="student-round-flow-wrap">
              <div className={`student-round-flow-node ${isLive ? "live" : isCompleted ? "completed" : "locked"}`}>
                <div className="student-round-flow-top">
                  <span className="student-round-flow-num">ROUND {n}</span>
                  <span className={`student-round-status ${isLive ? "live" : ""}`}>{isLive ? "LIVE" : isCompleted ? "COMPLETED" : "LOCKED"}</span>
                </div>
                <strong className="student-round-flow-title" title={title}>{title}</strong>
                {(startLabel || endLabel) && (
                  <span className="student-round-flow-dates">{startLabel || "—"} → {endLabel || "—"}</span>
                )}
                {subLabel && (
                  <span className={`student-round-flow-sub ${isSelected ? "selected" : ""}`}>SUBMISSION: {subLabel}</span>
                )}
                {isLive && onGoToRound && (
                  <button type="button" className="student-primary-btn student-round-flow-cta" onClick={() => onGoToRound(n)}>
                    SUBMIT ROUND {n} ↗
                  </button>
                )}
                {isCompleted && sub === "SUBMITTED" && onGoToRound && (
                  <button type="button" className="student-outline-btn student-round-flow-cta" onClick={() => onGoToRound(n)}>
                    VIEW SUBMISSION ↗
                  </button>
                )}
                {!isLive && !isCompleted && (
                  <span className="student-round-flow-lock">
                    {startLabel ? `Opens ${startLabel}` : "Not opened by the organizer yet"}
                  </span>
                )}
              </div>
              {index < sorted.length - 1 && (
                <div className="student-round-flow-arrow" aria-hidden="true">→</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* Sponsors with backlinks — sponsor cards on the student event
   page. Clicking a card opens the brand website (the backlink
   sponsors asked for). Hidden entirely when no sponsors. */
function EventSponsors({ hackathonId, prizePool, prizeDetails }) {
  const [sponsors, setSponsors] = useState([]);

  useEffect(() => {
    if (!hackathonId) return;
    let alive = true;
    apiFetch(`/hackathons/${encodeURIComponent(hackathonId)}/sponsors`)
      .then((result) => {
        if (alive) setSponsors(unwrapList(result, ["sponsors", "data", "items"]));
      })
      .catch(() => { if (alive) setSponsors([]); });
    return () => { alive = false; };
  }, [hackathonId]);

  const poolText = String(prizePool || "").trim();
  const detailLines = String(prizeDetails || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const hasHackathonPrizes = Boolean(poolText || detailLines.length);

  const prizeEntries = sponsors
    .map((sponsor) => {
      const lines = (Array.isArray(sponsor.prizes) ? sponsor.prizes : [])
        .map((line) => String(line || "").trim())
        .filter(Boolean);
      if (!lines.length && sponsor.prize_text) {
        lines.push(String(sponsor.prize_text).trim());
      }
      return { sponsor, lines: lines.filter(Boolean) };
    })
    .filter((entry) => entry.lines.length);

  return (
    <>
    {(hasHackathonPrizes || prizeEntries.length > 0) && (
      <div className="student-panel-card event-prizes">
        <div className="student-panel-title"><span>PRIZES</span></div>
        {hasHackathonPrizes && (
          <div className="event-prize-main">
            {poolText && <strong className="event-prize-pool">{poolText}</strong>}
            {poolText && <span className="event-prize-pool-label">PRIZE POOL</span>}
            {detailLines.length > 0 && (
              <div className="event-prize-boxes">
                {detailLines.map((line, i) => {
                  const parts = line.split(/\s*[—–:-]\s*/).filter(Boolean);
                  const place = parts.length > 1 ? parts[0] : `Prize ${i + 1}`;
                  const amount = parts.length > 1 ? parts.slice(1).join(" — ") : line;
                  const medal = ["🥇", "🥈", "🥉"][i] || "🏆";
                  return (
                    <div key={i} className={`event-prize-box place-${i + 1}`}>
                      <span className="event-prize-medal">{medal}</span>
                      <small>{place} Prize</small>
                      <strong>{amount}</strong>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
        <div className="event-prizes-grid">
          {prizeEntries.map(({ sponsor, lines }) => (
            <div key={sponsor.id} className="event-prize-group">
              <strong>{sponsor.name}</strong>
              <ul>
                {lines.map((line, i) => <li key={i}>{line}</li>)}
              </ul>
            </div>
          ))}
        </div>
      </div>
    )}
    {sponsors.length > 0 && (
    <div className="student-panel-card event-sponsors">
      <div className="student-panel-title"><span>OUR SPONSORS</span></div>
      <div className="event-sponsors-grid">
        {sponsors.map((sponsor) => (
          <a
            key={sponsor.id}
            className="event-sponsor-card"
            href={sponsor.website_url}
            target="_blank"
            rel="noopener noreferrer"
            title={`Visit ${sponsor.name}`}
          >
            {sponsor.logo_url
              ? <img className="event-sponsor-logo" src={sponsor.logo_url} alt={`${sponsor.name} logo`} loading="lazy" />
              : <span className="event-sponsor-logo event-sponsor-logo-fallback">{initialsOf(sponsor.name)}</span>}
            <strong>{sponsor.name}</strong>
            {sponsor.prize_text && <p>{sponsor.prize_text}</p>}
            <span className="event-sponsor-visit">Visit website ↗</span>
          </a>
        ))}
      </div>
    </div>
    )}
    </>
  );
}

function RegistrationDetail({ registration, onBack, bare, onGoToRounds, onGoToTeam, onGoToHackMate }) {
  const id = registration?.hackathon_id || registration?.hackathonId || registration?.id;
  // v6.57 — a closed event never shows a live round: the flow
  // tracker and pipeline render its rounds completed.
  const eventStatus = String(registration?.hackathon?.status || registration?.hackathon_status || "").toUpperCase();
  const eventCompleted = ["COMPLETED", "COMPLETE", "FINISHED", "CLOSED", "ARCHIVED"].includes(eventStatus) ||
    Number(registration?.hackathon?.current_round ?? registration?.current_round) >= 4 ||
    registration?.hackathon?.completed === true ||
    Boolean((registration?.hackathon?.end_date || registration?.end_date) &&
      new Date() > new Date(registration?.hackathon?.end_date || registration?.end_date));
  const isSoloEvent = Number(registration?.max_team_size ?? registration?.hackathon?.max_team_size) === 1;
  const [rounds, setRounds] = useState([]);
  const [team, setTeam] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // v6.38 — the student clicks a round row to see its detail.
  const [selectedRound, setSelectedRound] = useState(null);
  // v6.56 — per-round submission state for the flow tracker, from
  // the exact status calls the round pages already use.
  const [roundStates, setRoundStates] = useState({});

  const load = async () => {
    if (!id) { setLoading(false); return; }
    setLoading(true); setError("");
    try {
      const [roundResult, teamResult] = await Promise.allSettled([
        apiFetch(`/hackathons/${encodeURIComponent(id)}/rounds`),
        apiFetch(`/hackathons/${encodeURIComponent(id)}/teams`),
      ]);
      if (roundResult.status === "fulfilled") {
        const list = unwrapList(roundResult.value, ["rounds", "data", "items"]);
        setRounds(list);
        // v6.56 — submission state per round, same endpoints the
        // round pages load. Failures are swallowed per round so a
        // locked later round never breaks the flowchart.
        const nums = list.map((r) => Number(r.round_number)).filter((n) => [1, 2, 3].includes(n));
        const settled = await Promise.allSettled(
          nums.map((n) => apiFetch(`/student/round${n}/hackathons/${encodeURIComponent(id)}`))
        );
        const states = {};
        settled.forEach((entry, i) => {
          if (entry.status !== "fulfilled" || entry.value?.success === false) return;
          const n = nums[i];
          const payload = n === 3 ? (entry.value?.round3 || entry.value?.data || entry.value) : entry.value;
          if (!payload || typeof payload !== "object") return;
          const hasShape = payload.submission !== undefined || payload.round || payload.round1 || payload.round3 || payload.hackathon || payload.accessible !== undefined;
          if (!hasShape) return;
          const submission = payload.submission || null;
          const decision = submission?.decision || payload.decision?.decision || payload.decision || null;
          states[n] = {
            submission: submission?.status ? String(submission.status).toUpperCase() : null,
            decision: decision ? String(decision).toUpperCase() : null,
          };
        });
        setRoundStates(states);
      }
      if (teamResult.status === "fulfilled") {
        const teams = unwrapList(teamResult.value, ["teams", "data", "items"]);
        // Only ever show the logged-in student's own team. The teams
        // endpoint is role-scoped server-side now, but filter here too
        // (same match as the My Team page) so a stranger's team can
        // never render in TEAM RECORD again.
        const currentUserId = (() => { try { const u = JSON.parse(localStorage.getItem("user") || "{}"); return String(u.id || u.user_id || ""); } catch { return ""; } })();
        const ownTeam = teams.find((candidate) => {
          if (!currentUserId) return false;
          if (String(candidate?.leader_id || "") === currentUserId) return true;
          const members = Array.isArray(candidate?.members) ? candidate.members : [];
          return members.some((member) => String(member?.user_id || member?.id || "") === currentUserId);
        }) || null;
        setTeam(ownTeam);
      }
      if (roundResult.status === "rejected" && teamResult.status === "rejected") throw roundResult.reason;
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [id]);

  return (
    <section>
      <EventBanner
        web={registration.banner_web_url || registration.hackathon?.banner_web_url}
        mobile={registration.banner_mobile_url || registration.hackathon?.banner_mobile_url}
        title={value(registration.hackathon?.title, registration.title, registration.name, registration.hackathon_name)}
      />
      {!bare && (
        <>
          <button className="back-btn" onClick={onBack}>← BACK TO REGISTRATIONS</button>
          <PageHeading eyebrow="REGISTRATION / LIVE RECORD" title={value(registration.hackathon?.title, registration.title, registration.name, registration.hackathon_name)} text="Round and team information is fetched from CampusCode APIs." />
        </>
      )}
      <div className="registration-detail-head">
        <div><span>REGISTRATION ID</span><strong>{value(registration.participant_id, registration.registration_id, registration.registration_code, "CONFIRMED")}</strong></div>
        <div><span>STATUS</span><strong>{value(registration.registration_status, registration.status, "REGISTERED")}</strong></div>
        <div><span>TEAM</span><strong>{value(registration.team?.name, registration.team_name, "NOT ASSIGNED")}</strong></div>
      </div>
      {loading && <LoadingState />}
      {!loading && error && <ErrorState message={error} retry={load} />}
      {!loading && !error && (
        <>
        <StudentRoundFlow rounds={rounds} roundStates={roundStates} onGoToRound={onGoToRounds} eventCompleted={eventCompleted} />
        <div className="student-two-col">
          <div className="student-panel-card">
            <div className="student-panel-title"><span>ROUND PIPELINE</span></div>
            <p style={{ fontSize: 12, color: "#888", margin: "0 0 8px" }}>Click a round to see what you need to submit.</p>
            {rounds.length ? rounds.map((round, index) => (
              <div className="round-row" key={round.id || round.round_number || index} onClick={() => setSelectedRound(round)} style={{ cursor: "pointer" }} title="View round details">
                <div className="round-number">{value(round.round_number, round.roundNumber, index + 1)}</div>
                <div><strong>{value(round.name, round.title, `ROUND ${index + 1}`)}</strong><span>{eventCompleted ? "COMPLETED" : value(round.status, round.round_status)}</span></div>
                <div className="round-pipeline-meta">
                  <RoundCountdown round={round} eventCompleted={eventCompleted} />
                  <div className="round-chip-row">
                    <span className="round-chip">{roundSubmissionLabel(round)}</span>
                    <span className="round-chip round-chip-hype">+20 HYPE IF SELECTED</span>
                    {value(round.result, round.selection_status) !== "—" && <b>{value(round.result, round.selection_status)}</b>}
                  </div>
                </div>
              </div>
            )) : <EmptyState title="NO ROUND DATA" text="No round records were returned for this hackathon." />}
          </div>
          <div className="student-panel-card">
            <div className="student-panel-title"><span>TEAM RECORD</span></div>
            {team ? (
              <>
                <div className="team-detail"><span>TEAM</span><h3>{value(team.name, team.team_name)}</h3><p>ID: {value(team.id, team.team_id)}</p><p>STATUS: {value(team.status)}</p></div>
                {!eventCompleted && !isSoloEvent && onGoToHackMate && (
                  <button type="button" className="student-primary-btn" style={{ marginTop: 12 }} onClick={onGoToHackMate}>ADD TEAMMATES ON HACKMATE ↗</button>
                )}
              </>
            ) : (
              <>
                <EmptyState title="NO TEAM YET" text="You have not created a team for this event yet." />
                {!eventCompleted && onGoToTeam && (
                  <button type="button" className="student-primary-btn" style={{ marginTop: 12 }} onClick={onGoToTeam}>{isSoloEvent ? "CREATE MY ENTRY ↗" : "CREATE TEAM ↗"}</button>
                )}
              </>
            )}
          </div>
        </div>
        {selectedRound && (
          <RoundDetailCard
            round={selectedRound}
            showTimer={selectedRound?.show_timer ?? (registration?.show_timer === true || registration?.hackathon?.show_timer === true)}
          />
        )}
        <EventSponsors
          hackathonId={id}
          prizePool={registration?.prize_pool ?? registration?.hackathon?.prize_pool}
          prizeDetails={registration?.prize_details ?? registration?.hackathon?.prize_details}
        />
        </>
      )}
    </section>
  );
}

function DigitalCard() {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true); setError("");
    try {
      const result = await apiFetch("/users/me");
      setProfile(result?.profile || result?.user || result?.data || null);
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  if (loading) return <LoadingState label="Loading Digital ID from backend..." />;
  if (error) return <ErrorState message={error} retry={load} />;
  if (!profile) return <EmptyState title="DIGITAL ID NOT FOUND" text="The backend did not return a profile for this account." />;

  const campusId = profile.campus_code_id;
  const publicUrl = campusId
    ? `${import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin}/u/${encodeURIComponent(campusId)}`
    : "";

  return (
    <section>
      <PageHeading eyebrow="IDENTITY / VERIFIED ACCOUNT" title="DIGITAL ID." text="Your identity card uses the real CampusCode profile and CampusCode ID returned by the backend." />
      <div className="digital-id-layout">
        <div className="digital-id-card">
          <div className="digital-id-top"><Brand /><span>VERIFIED</span></div>
          <div className="digital-id-main">
            <StudentAvatar name={value(profile.name, "Student")} size={76} />
            <div><span>STUDENT</span><h2>{value(profile.name)}</h2><p>{value(profile.email)}</p></div>
          </div>
          <div className="digital-id-data">
            <div><span>CAMPUSCODE ID</span><strong>{value(campusId)}</strong></div>
            <div><span>ROLE</span><strong>{value(profile.role)}</strong></div>
            <div><span>ACCOUNT</span><strong>{profile.is_active === undefined ? "—" : profile.is_active ? "ACTIVE" : "INACTIVE"}</strong></div>
          </div>
          <div className="digital-id-qr-wrap">
            {publicUrl ? <QRCodeSVG value={publicUrl} size={210} level="H" bgColor="#ffffff" fgColor="#0a0a0a" /> : <EmptyState title="QR UNAVAILABLE" text="CampusCode ID was not returned by the backend." />}
            {publicUrl && <span>SCAN TO OPEN PUBLIC CAMPUSCODE PROFILE</span>}
          </div>
          <div className="digital-id-footer"><span>LEARN · BUILD · BELONG</span><span>{value(campusId)}</span></div>
        </div>
        <div className="digital-id-info">
          <span>IDENTITY / 01</span>
          <h2>ONE ID.<br />YOUR CAMPUSCODE.</h2>
          <p>The QR code is generated from the real public profile URL using the CampusCode ID returned by your backend. No placeholder QR pattern is used.</p>
          <div className="identity-check"><i /> BACKEND PROFILE LOADED</div>
          <div className="identity-actions">
            <button onClick={() => window.print()}>PRINT / SAVE</button>
            {publicUrl && <button onClick={() => navigator.clipboard?.writeText(publicUrl)}>COPY PROFILE LINK</button>}
          </div>
        </div>
      </div>
    </section>
  );
}

/* =========================================================
   v6 — ACCOUNT MENU (Dec 7: Account is its own menu, not the
   Digital ID / QR view — Profile, Certificates, Settings,
   Terms and Conditions, Help and Support, Guide)
========================================================= */
function AccountMenu({ navigate, onLogout }) {
  const [profile, setProfile] = useState(null);

  useEffect(() => {
    let alive = true;
    apiFetch("/users/me")
      .then((result) => { if (alive) setProfile(result?.profile || result?.user || result?.data || null); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  const items = [
    ["Profile", <UserCircle size={18} strokeWidth={1.8} />, "Profile"],
    ["Certificates", <Award size={18} strokeWidth={1.8} />, "Certificates"],
    ["Settings", <Settings size={18} strokeWidth={1.8} />, "Settings"],
    ["Terms and Conditions", <FileText size={18} strokeWidth={1.8} />, "Terms"],
    ["Help and Support", <HelpCircle size={18} strokeWidth={1.8} />, "Help & Support"],
    ["Guide", <BookOpen size={18} strokeWidth={1.8} />, "Student Guide"],
    ["CC Hype Score", <Flame size={18} strokeWidth={1.8} />, "CC Hype"],
  ];

  return (
    <section>
      <PageHeading eyebrow="ACCOUNT / MENU" title="ACCOUNT." text="Your profile, certificates, settings and help — everything about your account in one place." />
      <div className="account-layout">
      <div className="account-menu">
        <div className="account-menu-head">
          <StudentAvatar name={value(profile?.name, "Student")} size={56} />
          <div>
            <strong>{value(profile?.name, "Student")}</strong>
            <span>{value(profile?.email, "")}{profile?.campus_code_id ? ` • CampusCode ID ${profile.campus_code_id}` : ""}</span>
          </div>
        </div>
        {items.map(([label, icon, target]) => (
          <button key={label} type="button" className="account-menu-row" onClick={() => navigate(target)}>
            <span className="account-menu-icon">{icon}</span>
            <strong>{label}</strong>
            <ChevronRight size={18} strokeWidth={1.8} />
          </button>
        ))}
        {onLogout ? (
          <button type="button" className="account-menu-row account-menu-logout" onClick={onLogout}>
            <span className="account-menu-icon"><LogOut size={18} strokeWidth={1.8} /></span>
            <strong>Log Out</strong>
          </button>
        ) : null}
      </div>
        <aside className="account-quote-card">
          <img src="/account-campus-sleeps.webp" alt="The campus sleeps. Your idea doesn't." />
        </aside>
      </div>
    </section>
  );
}

/* =========================================================
   v6 — SETTINGS (Dec 7: change password via the existing
   forgot-password OTP flow — no dedicated endpoint exists)
========================================================= */
function SettingsPage() {
  const [profile, setProfile] = useState(null);
  const [captchaId, setCaptchaId] = useState("");
  const [captchaSvg, setCaptchaSvg] = useState("");
  const [captchaText, setCaptchaText] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadCaptcha = async () => {
    try {
      const data = await apiFetch("/auth/captcha");
      setCaptchaId(data?.captchaId || "");
      setCaptchaSvg(data?.svg || "");
    } catch { /* captcha retries on send */ }
  };

  useEffect(() => { loadCaptcha(); }, []);
  useEffect(() => {
    apiFetch("/users/me")
      .then((result) => setProfile(result?.profile || result?.user || result?.data || null))
      .catch(() => {});
  }, []);

  const sendCode = async () => {
    if (!profile?.email) return;
    if (captchaText.trim().length !== 5) { setError("Enter the 5-digit code shown above."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      const data = await apiFetch("/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email: profile.email, captchaId, captchaText: captchaText.trim() }),
      });
      setMessage(data?.message || "If this email is registered, a reset code was sent.");
      setCodeSent(true);
    } catch (e) {
      setError(e.message || "Could not send the reset code.");
      loadCaptcha();
    } finally { setBusy(false); }
  };

  const resetPassword = async () => {
    if (otp.trim().length !== 6) { setError("Enter the 6-digit code sent to your email."); return; }
    if (newPassword.length < 8) { setError("New password must be at least 8 characters."); return; }
    if (newPassword !== confirmPassword) { setError("New passwords do not match."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      const data = await apiFetch("/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ email: profile.email, otp: otp.trim(), newPassword }),
      });
      setMessage(data?.message || "Password changed successfully.");
      setCodeSent(false); setOtp(""); setNewPassword(""); setConfirmPassword(""); setCaptchaText(""); loadCaptcha();
    } catch (e) {
      setError(e.message || "Password reset failed.");
    } finally { setBusy(false); }
  };

  return (
    <section>
      <PageHeading eyebrow="ACCOUNT / SETTINGS" title="SETTINGS." text="Manage your account security. Password changes use the same email code flow as the login page." />
      <div className="settings-card">
        <h3>CHANGE PASSWORD</h3>
        <p>We send a 6-digit code to your account email{profile?.email ? ` (${profile.email})` : ""}. Enter the code plus your new password below.</p>
        {!codeSent ? (
          <>
            <div className="settings-field">
              <label>SECURITY CODE · 5 DIGITS</label>
              <div className="account-captcha">
                {captchaSvg ? <span className="captcha-img" dangerouslySetInnerHTML={{ __html: captchaSvg }} /> : <span>Loading code…</span>}
                <input value={captchaText} onChange={(e) => setCaptchaText(e.target.value.replace(/\D/g, "").slice(0, 5))} placeholder="12345" inputMode="numeric" />
                <button type="button" className="student-outline-btn" onClick={loadCaptcha}>REFRESH</button>
              </div>
            </div>
            <button type="button" className="student-primary-btn" onClick={sendCode} disabled={busy}>{busy ? "SENDING…" : "SEND RESET CODE ↗"}</button>
          </>
        ) : (
          <>
            <div className="settings-field">
              <label>CODE FROM EMAIL · 6 DIGITS</label>
              <input value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="123456" inputMode="numeric" />
            </div>
            <div className="settings-field">
              <label>NEW PASSWORD · MIN 8 CHARACTERS</label>
              <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="New password" autoComplete="new-password" />
            </div>
            <div className="settings-field">
              <label>CONFIRM NEW PASSWORD</label>
              <input type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Repeat new password" autoComplete="new-password" />
            </div>
            <button type="button" className="student-primary-btn" onClick={resetPassword} disabled={busy}>{busy ? "CHANGING…" : "CHANGE PASSWORD ↗"}</button>
            <button type="button" className="student-outline-btn" onClick={() => { setCodeSent(false); setOtp(""); setCaptchaText(""); loadCaptcha(); }}>BACK</button>
          </>
        )}
        {error ? <p className="settings-msg error">{error}</p> : null}
        {message ? <p className="settings-msg ok">{message}</p> : null}
      </div>
      <div className="settings-card">
        <h3>YOUR ACCOUNT</h3>
        <p>Email is the login identity and cannot be changed from here. For anything else, write to the CampusCode team.</p>
        <div className="settings-field">
          <label>EMAIL · READ ONLY</label>
          <input value={profile?.email || ""} disabled />
        </div>
        <div className="settings-field">
          <label>CAMPUSCODE ID</label>
          <input value={profile?.campus_code_id || ""} disabled />
        </div>
        <a className="student-outline-btn" href="mailto:support@campuscode.co.in">CONTACT SUPPORT →</a>
      </div>
    </section>
  );
}

/* =========================================================
   v6 — TERMS AND CONDITIONS (Dec 7: same legal text as the
   landing page modal, frontend/src/landing/SiteModals.jsx)
========================================================= */
function TermsPage() {
  return (
    <section>
      <PageHeading eyebrow="CAMPUSCODE / LEGAL" title="TERMS AND CONDITIONS." text="The rules that apply when you use CampusCode." />
      <div className="terms-body">
        <p className="terms-updated">Last updated: December 2026</p>
        <h3>1. Who can join</h3>
        <p>CampusCode is free for students. You must be a currently enrolled college student (or a recent graduate) to join a hackathon. We may ask for a valid college email or student ID to verify you.</p>
        <h3>2. Your account</h3>
        <p>You are responsible for everything that happens under your account. Keep your password private and do not share your account. One account per person.</p>
        <h3>3. Fair play</h3>
        <p>Build your own work. Do not copy another team&apos;s project or pass off someone else&apos;s work as your own. Teams that break this can be disqualified, and their certificates revoked.</p>
        <h3>4. Code of conduct</h3>
        <p>Be respectful to other participants, organisers, and judges. No harassment, hate speech, or cheating. Organisers may remove anyone who breaks this, without a refund of any fee paid.</p>
        <h3>5. Your submissions</h3>
        <p>You keep full ownership of your project. By submitting, you allow CampusCode to show it on leaderboards, results pages, and social media posts for that event.</p>
        <h3>6. Certificates</h3>
        <p>Certificates are issued for participation and results, as shown on your profile. CampusCode may revoke a certificate if a submission is later found to break these terms.</p>
        <h3>7. Your data</h3>
        <p>We collect your name, email, college, and submissions to run the platform. We never sell your data. See our Privacy Policy for the full detail.</p>
        <h3>8. Prizes and liability</h3>
        <p>CampusCode is a student-run platform provided as-is. Prizes and goodies are as announced for each event. We may change an event&apos;s dates or rounds with notice. We are not liable for any loss from participating.</p>
        <h3>9. Changes to these terms</h3>
        <p>We may update these terms from time to time. The version on this page is the one that applies.</p>
      </div>
    </section>
  );
}

/* =========================================================
   v6 — CERTIFICATES (Module 8: real issued certificates)
========================================================= */
function CertificatesPage({ hackathonId }) {
  const [certificates, setCertificates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [downloadingId, setDownloadingId] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await apiFetch("/certificates/mine");
      const all = Array.isArray(data?.certificates) ? data.certificates : [];
      // Hub use: show only this event's certificates.
      setCertificates(hackathonId
        ? all.filter((c) => String(c.hackathon_id) === String(hackathonId))
        : all);
    } catch (e) {
      setError(e.message || "Unable to load certificates.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const download = async (cert) => {
    setDownloadingId(cert.id);
    setMessage("");
    try {
      const response = await fetch(`${API_URL}/certificates/${cert.id}/download`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!response.ok) {
        throw new Error(`Download failed (${response.status})`);
      }
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `CampusCode-Certificate-${cert.code}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      setMessage(e.message || "Download failed.");
    } finally {
      setDownloadingId("");
    }
  };

  const copyVerifyLink = async (cert) => {
    const link = `https://campuscode.co.in/verify/${cert.code}`;
    try {
      await navigator.clipboard.writeText(link);
      setMessage("Verify link copied.");
    } catch {
      setMessage(link);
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
    <section>
      <PageHeading eyebrow="REWARDS / CERTIFICATES" title="CERTIFICATES." text={hackathonId ? "Certificates issued for this event — download the PDF or share the verify link." : "Every certificate carries a unique code anyone can verify — share the verify link with recruiters."} />
      {error && <p className="student-inline-error">{error}</p>}
      {message && <p className="student-inline-success">{message}</p>}
      {loading ? (
        <div className="student-panel-card"><p>Loading your certificates…</p></div>
      ) : certificates.length === 0 ? (
        <div className="student-panel-card">
          <h3>No certificates yet</h3>
          <p>Participation certificates appear here once an organizer issues them for a hackathon you submitted in. Winner certificates appear for Round 3 top 3 teams.</p>
        </div>
      ) : (
        <div className="student-two-col">
          {certificates.map((cert, index) => (
            <div className="student-feature-card cert-reveal" style={{ "--delay": `${index * 90}ms` }} key={cert.id}>
              <div className="student-feature-card-head">
                <span className="student-feature-label">
                  {cert.type === "WINNER" ? "WINNER CERTIFICATE" : "PARTICIPATION CERTIFICATE"}
                </span>
                <Award size={16} />
                <span className="cert-seal">✓</span>
              </div>
              <h3>{cert.hackathon_title}</h3>
              <p>
                {cert.team_name ? `Team ${cert.team_name} · ` : ""}
                {cert.type === "WINNER" && cert.place ? `Place ${cert.place} · ` : ""}
                Issued {formatDate(cert.issued_at)}
              </p>
              <p className="student-feature-label">{cert.code}</p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
                <button
                  className="student-primary-btn"
                  disabled={downloadingId === cert.id}
                  onClick={() => download(cert)}
                >
                  {downloadingId === cert.id ? "DOWNLOADING…" : "DOWNLOAD PDF ↗"}
                </button>
                <button
                  className="student-outline-btn"
                  onClick={() => copyVerifyLink(cert)}
                >
                  COPY VERIFY LINK
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}


/* CC HYPE — Slash Meter: the 3 logo slashes fill with score.
   Slash 1 white to Builder (50), slash 2 purple to Pro (200),
   slash 3 lime to Legend (500). Lives on its own Account page
   (Dec 19: moved out of Profile into the Account menu). */
function SlashMeterCard({ hype }) {
  const score = hype.score || 0;
  const fill = (from, to) => Math.max(0, Math.min(100, ((score - from) / (to - from)) * 100));
  return (
    <div className="slash-card">
      <div className="sc-label">CC HYPE</div>
      <div className="sc-score">{score}</div>
      <div className="sc-brand">CampusCode</div>
      <div className="sc-slashes">
        <div className="sc-slash sc-s1"><i style={{ height: `${fill(0, 50)}%` }} /></div>
        <div className="sc-slash sc-s2"><i style={{ height: `${fill(50, 200)}%` }} /></div>
        <div className="sc-slash sc-s3"><i style={{ height: `${fill(200, 500)}%` }} /></div>
      </div>
      <div className="sc-bottom">
        <span className="sc-pill"><i />{hype.level}</span>
        <button
          className="sc-btn"
          onClick={() => document.getElementById("hype-recent")?.scrollIntoView({ behavior: "smooth", block: "start" })}
        >
          VIEW DETAILS &#8599;
        </button>
      </div>
    </div>
  );
}

function HypePage() {
  const [hype, setHype] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    apiFetch("/users/me/hype")
      .then((d) => { if (alive) setHype(d?.hype || { score: 0, level: "ROOKIE", transactions: [] }); })
      .catch((err) => { if (alive) setError(err.message || "Could not load your hype score."); });
    return () => { alive = false; };
  }, []);
  const score = hype?.score || 0;
  const pct = hype?.next_level_at ? Math.min(100, (score / hype.next_level_at) * 100) : 100;
  return (
    <section>
      <PageHeading
        eyebrow="ACCOUNT / CC HYPE"
        title="CC HYPE SCORE."
        text="Your public CampusCode reputation — earned across every hackathon you join, from FirstCommit to OpenVerse."
      />
      {error ? <p className="settings-msg error">{error}</p> : null}
      {!hype && !error ? <p style={{ color: "#888", fontSize: 14 }}>Loading your hype…</p> : null}
      {hype ? (
        <>
          <SlashMeterCard hype={hype} />
          <div className="hype-page-card" id="hype-recent">
            <div className="hype-bar"><i style={{ width: `${pct}%` }} /></div>
            <div style={{ color: "#777", fontSize: 13 }}>
              {hype.next_level
                ? `${score} / ${hype.next_level_at} hype to ${hype.next_level}`
                : "Top level reached"} · Rookie 0+ · Builder 50+ · Pro 200+ · Legend 500+
            </div>
            <div className="hype-tx">
              <h4>RECENT SCORE</h4>
              {(hype.transactions || []).length === 0 && (
                <p style={{ color: "#999", fontSize: 14 }}>No hype yet — join a hackathon to earn your first points.</p>
              )}
              {(hype.transactions || []).map((t) => (
                <div className="hype-trow" key={t.id}>
                  <div className="dot">+</div>
                  <div className="why">
                    <b>{t.reason}</b>
                    <span>{new Date(t.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }).toUpperCase()}</span>
                  </div>
                  <div>
                    <div className="pts">+{t.points}</div>
                    <div className="run">{t.running_total}</div>
                  </div>
                </div>
              ))}
            </div>
            <p style={{ color: "#999", fontSize: 13, marginTop: 18 }}>
              Hype is your public CampusCode reputation — visible on your Digital ID.
            </p>
          </div>
        </>
      ) : null}
    </section>
  );
}

function ProfilePage({ navigate }) {
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState({ name: "", bio: "", skills: "", college_name: "" });
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [stats, setStats] = useState(null);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const result = await apiFetch("/users/me");
      const next = result?.profile || result?.user || result?.data || null;
      setProfile(next);
      if (next) {
        setForm({
          name: next.name || "",
          bio: next.bio || "",
          skills: Array.isArray(next.skills) ? next.skills.join(", ") : (next.skills || ""),
          college_name: next.college_name || "",
        });
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);
  // Real stats for the profile cards — same /student/dashboard source
  // as the Overview page. No streak exists in the backend, so no
  // streak card is shown.
  useEffect(() => {
    apiFetch("/student/dashboard")
      .then((data) => setStats(data?.stats || {}))
      .catch(() => {});
  }, []);

  const skillSuggestions = [
    "HTML", "CSS", "JavaScript", "React", "Next.js", "Node.js",
    "Express.js", "Python", "FastAPI", "Java", "C", "C++", "Kotlin",
    "Flutter", "SQL", "PostgreSQL", "MongoDB", "Git", "GitHub",
    "Tailwind CSS", "AWS", "Docker", "Machine Learning", "Data Analysis"
  ];

  const filteredSkillSuggestions = skillSuggestions.filter((skill) => {
    const current = form.skills.split(",").pop().trim().toLowerCase();
    return (
      current &&
      skill.toLowerCase().startsWith(current) &&
      !form.skills.toLowerCase().includes(skill.toLowerCase())
    );
  }).slice(0, 6);

  const addSkillSuggestion = (skill) => {
    const parts = form.skills
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

    const current = parts[parts.length - 1];

    if (current && current.toLowerCase() !== skill.toLowerCase()) {
      parts[parts.length - 1] = skill;
    } else if (!parts.some((item) => item.toLowerCase() === skill.toLowerCase())) {
      parts.push(skill);
    }

    setForm((currentForm) => ({
      ...currentForm,
      skills: `${parts.join(", ")}, `,
    }));
  };

  const save = async () => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const skills = form.skills
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);

      const result = await apiFetch("/users/me", {
        method: "PUT",
        body: JSON.stringify({
          name: form.name.trim(),
          bio: form.bio.trim(),
          skills,
          college_name: form.college_name.trim(),
        }),
      });

      const updated = result?.profile || result?.user || result?.data || null;
      if (updated) {
        setProfile(updated);
        setForm({
          name: updated.name || "",
          bio: updated.bio || "",
          skills: Array.isArray(updated.skills) ? updated.skills.join(", ") : (updated.skills || ""),
          college_name: updated.college_name || "",
        });
        localStorage.setItem("user", JSON.stringify({
          ...JSON.parse(localStorage.getItem("user") || "{}"),
          name: updated.name,
        }));
      }

      setEditing(false);
      setMessage(result?.message || "Profile updated successfully");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingState />;
  if (error && !profile) return <ErrorState message={error} retry={load} />;
  if (!profile) return <EmptyState title="PROFILE NOT FOUND" text="The backend returned no profile for this account." />;

  const skillsText = Array.isArray(profile.skills) ? profile.skills.join(", ") : (profile.skills || "");

  return (
    <section>
      <PageHeading
        eyebrow="ACCOUNT / YOUR DETAILS"
        title="MY PROFILE."
        text="Your CampusCode profile, pulled live from the backend. Edit your details or change your password from here."
      />

      {!editing ? (
        <>
          <div className="profile-head">
            <StudentAvatar name={value(profile.name, "Student")} size={76} />
            <div>
              <span>STUDENT</span>
              <h2>{value(profile.name)}</h2>
              <p>{value(profile.email)}</p>
            </div>
          </div>
          <div className="profile-grid">
            <div className="profile-field"><span>CAMPUSCODE ID</span><strong>{value(profile.campus_code_id)}</strong></div>
            <div className="profile-field"><span>ROLE</span><strong>{value(profile.role)}</strong></div>
            <div className="profile-field"><span>COLLEGE</span><strong>{value(profile.college_name, "Not set")}</strong></div>
            <div className="profile-field"><span>ACCOUNT</span><strong>{profile.is_active === undefined ? "—" : profile.is_active ? "ACTIVE" : "INACTIVE"}</strong></div>
            {profile.bio ? (<div className="profile-field"><span>BIO</span><strong>{value(profile.bio)}</strong></div>) : null}
            {skillsText ? (<div className="profile-field"><span>SKILLS</span><strong>{skillsText}</strong></div>) : null}
          </div>
          <div className="student-stats-grid profile-stats">
            <div className="student-stat-card"><span>EVENTS JOINED</span><strong>{value(stats?.registered ?? stats?.registered_count, 0)}</strong><small>FROM BACKEND</small></div>
            <div className="student-stat-card"><span>CERTIFICATES</span><strong>{value(stats?.certificates ?? stats?.certificate_count, 0)}</strong><small>FROM BACKEND</small></div>
          </div>
          <div className="profile-edit-actions">
            <button className="student-primary-btn" onClick={() => { setEditing(true); setMessage(""); }}>
              EDIT PROFILE ↗
            </button>
            <button className="student-outline-btn" onClick={() => navigate?.("Settings")}>
              CHANGE PASSWORD
            </button>
          </div>
        </>
      ) : (
        <div className="profile-edit-shell">
          <div className="profile-edit-grid">
            <div className="profile-edit-field">
              <label>NAME</label>
              <input
                value={form.name}
                onChange={(e) => setForm((current) => ({ ...current, name: e.target.value }))}
                placeholder="Your name"
              />
            </div>

            <div className="profile-edit-field">
              <label>EMAIL · READ ONLY</label>
              <input value={profile.email || ""} disabled />
            </div>

            <div className="profile-edit-field">
              <label>COLLEGE</label>
              <input
                value={form.college_name}
                onChange={(e) => setForm((current) => ({ ...current, college_name: e.target.value }))}
                placeholder="Enter your college name"
              />
            </div>

            <div className="profile-edit-field full">
              <label>BIO</label>
              <textarea
                value={form.bio}
                onChange={(e) => setForm((current) => ({ ...current, bio: e.target.value }))}
                placeholder="Tell the CampusCode community about yourself"
              />
            </div>

            <div className="profile-edit-field full profile-skills-field">
              <label>SKILLS · COMMA SEPARATED</label>
              <input
                value={form.skills}
                onChange={(e) => setForm((current) => ({ ...current, skills: e.target.value }))}
                placeholder="React, Node.js, Python"
                autoComplete="off"
              />
              {filteredSkillSuggestions.length > 0 && (
                <div className="profile-skill-suggestions">
                  {filteredSkillSuggestions.map((skill) => (
                    <button type="button" key={skill} onClick={() => addSkillSuggestion(skill)}>
                      {skill}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {error && <div className="profile-message error">{error}</div>}
          {message && <div className="profile-message">{message}</div>}

          <div className="profile-edit-actions">
            <button className="profile-save-btn" onClick={save} disabled={saving}>
              {saving ? "SAVING..." : "SAVE CHANGES ↗"}
            </button>
            <button
              className="profile-cancel-btn"
              onClick={() => {
                setEditing(false);
                setError("");
                setForm({
                  name: profile.name || "",
                  bio: profile.bio || "",
                  skills: Array.isArray(profile.skills) ? profile.skills.join(", ") : (profile.skills || ""),
                  college_name: profile.college_name || "",
                });
              }}
            >
              CANCEL
            </button>
          </div>
        </div>
      )}

      {message && !editing && <div className="profile-message">{message}</div>}
    </section>
  );
}

/* v6.5 — notifications with read/unread: unread-only by default, mark as read */
function NotificationsPage() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("unread");
  const [marking, setMarking] = useState("");

  const load = async () => {
    setLoading(true); setError("");
    try {
      const result = await apiFetch("/student/notifications");
      setItems(unwrapList(result, ["notifications", "items", "data"]));
    } catch (err) { setError(err.message); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const isUnread = (n) => !n.is_read && n.is_read !== 1 && n.read_at == null && n.readAt == null;
  const unreadItems = items.filter(isUnread);
  const shown = filter === "unread" ? unreadItems : items;

  const markRead = async (id) => {
    if (!id) return;
    setMarking(String(id));
    try {
      await apiFetch(`/student/notifications/${encodeURIComponent(id)}/read`, { method: "PATCH" });
      setItems((prev) => prev.map((n) => (String(n.id) === String(id) ? { ...n, is_read: true } : n)));
    } catch (err) { setError(err.message); } finally { setMarking(""); }
  };

  const markAllRead = async () => {
    setMarking("all");
    try {
      await apiFetch("/student/notifications/read-all", { method: "PATCH" });
      setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
    } catch (err) { setError(err.message); } finally { setMarking(""); }
  };

  return (
    <section>
      <PageHeading
        eyebrow="ALERTS / BACKEND DATA"
        title="NOTIFICATIONS."
        text="Only unread notifications are shown by default. Mark them read as you go."
        count={unreadItems.length}
      />
      <div className="notif-toolbar">
        <div className="notif-filter" role="tablist" aria-label="Notification filter">
          <button type="button" role="tab" aria-selected={filter === "unread"}
            className={filter === "unread" ? "active" : ""} onClick={() => setFilter("unread")}>
            UNREAD <b>{unreadItems.length}</b>
          </button>
          <button type="button" role="tab" aria-selected={filter === "all"}
            className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>
            ALL <b>{items.length}</b>
          </button>
        </div>
        {unreadItems.length > 0 && (
          <button type="button" className="notif-mark-all" onClick={markAllRead} disabled={marking === "all"}>
            {marking === "all" ? "MARKING..." : "MARK ALL AS READ ✓"}
          </button>
        )}
      </div>
      {loading && <LoadingState />}
      {!loading && error && <ErrorState message={error} retry={load} />}
      {!loading && !error && !shown.length && (
        <EmptyState
          title={filter === "unread" ? "ALL CAUGHT UP" : "NO NOTIFICATIONS"}
          text={filter === "unread" ? "You have no unread notifications." : "No notification records were returned."}
        />
      )}
      {!loading && !error && shown.map((item, i) => {
        const unread = isUnread(item);
        const busy = marking === String(item.id);
        return (
          <div className={`notification-full ${unread ? "is-unread" : "is-read"}`} key={item.id || i}>
            <span className="live-dot" />
            <div>
              <strong>{value(item.title, item.subject, item.message)}</strong>
              <p>{value(item.body, item.message, item.description)}</p>
            </div>
            <time>{formatDate(item.created_at || item.createdAt)}</time>
            {unread ? (
              <button type="button" className="notif-mark-one" onClick={() => markRead(item.id)} disabled={busy}>
                {busy ? "..." : "MARK AS READ"}
              </button>
            ) : (
              <span className="notif-read-tick">READ ✓</span>
            )}
          </div>
        );
      })}
    </section>
  );
}

function HackMatePage({ onGoToMyTeam }) {
  const [hackathons, setHackathons] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [data, setData] = useState(null);
  const [loadingHackathons, setLoadingHackathons] = useState(true);
  const [loadingMatches, setLoadingMatches] = useState(false);
  const [addingMember, setAddingMember] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [selectedUser, setSelectedUser] = useState(null);

  /* v6.16 — HackMate-by-ID: find a friend by search or QR scan. */
  const [findTab, setFindTab] = useState("search");
  const [searchQuery, setSearchQuery] = useState("");
  const [foundStudent, setFoundStudent] = useState(null);
  const [finding, setFinding] = useState(false);
  const [findMessage, setFindMessage] = useState("");
  const [myCampusId, setMyCampusId] = useState("");
  const [scanMessage, setScanMessage] = useState("");
  const [isMobileView, setIsMobileView] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 780px)").matches
  );
  const scannerRef = useRef(null);
  const [teamInvites, setTeamInvites] = useState([]);
  const [invitesLoading, setInvitesLoading] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 780px)");
    const onChange = () => setIsMobileView(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  /* Own CampusCode ID for the "My card" QR (same source as Digital ID). */
  useEffect(() => {
    let cancelled = false;
    apiFetch("/users/me")
      .then((result) => {
        const profile = result?.profile || result?.user || result?.data || null;
        if (!cancelled && profile?.campus_code_id) {
          setMyCampusId(profile.campus_code_id);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const loadHackathons = async () => {
    setLoadingHackathons(true);
    setError("");

    try {
      // Only registered hackathons are used by HackMate.
      // my-hackathons (registered list), not available/OPEN list:
      // a LIVE event disappears from the available list.
      const result = await apiFetch("/student/hackathons/my-hackathons");
      const items = dedupeHackathons(unwrapList(result, ["hackathons", "registrations", "events", "items"]));
      setHackathons(items);

      if (!selectedId && items.length) {
        setSelectedId(String(items[0].id || items[0].hackathon_id || ""));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingHackathons(false);
    }
  };

  const loadMatches = async (hackathonId = selectedId) => {
    if (!hackathonId) {
      setData(null);
      return;
    }

    setLoadingMatches(true);
    setError("");
    setSuccess("");

    try {
      const result = await apiFetch(`/student/hackmate/${encodeURIComponent(hackathonId)}`);
      setData(result);
    } catch (err) {
      setData(null);
      setError(err.message);
    } finally {
      setLoadingMatches(false);
    }
  };

  useEffect(() => {
    loadHackathons();
  }, []);

  useEffect(() => {
    if (selectedId) loadMatches(selectedId);
  }, [selectedId]);

  /* v6.56 — invite-by-CC-ID: the leader invites, the invitee must
     accept before joining. Like Unstop uses email, we use the CC-ID. */
  const inviteMemberToTeam = async (candidate) => {
    const teamId = data?.my_team?.id;

    if (!teamId) {
      setError("Create your team first from My Team.");
      return;
    }

    if (Number(data?.my_team?.available_slots ?? 0) <= 0) {
      setError("Your team is already full.");
      return;
    }

    setAddingMember(String(candidate.user_id));
    setError("");
    setSuccess("");

    try {
      /* Found-by-ID / QR carry a CC-ID; recommendations carry only
         a user id, so they invite by user id instead. */
      const body = candidate.campus_code_id
        ? { campus_code_id: candidate.campus_code_id }
        : { user_id: candidate.user_id };

      await apiFetch(`/teams/${encodeURIComponent(teamId)}/invite`, {
        method: "POST",
        body: JSON.stringify(body),
      });

      setSuccess(`Invite sent to ${candidate.name || "the student"}. They need to accept before joining your team.`);
      await loadMatches(selectedId);
      await loadTeamInvites(teamId);
    } catch (err) {
      setError(err.message);
    } finally {
      setAddingMember("");
    }
  };

  const loadTeamInvites = async (teamId = data?.my_team?.id) => {
    if (!teamId || !isTeamLeaderForFind) {
      setTeamInvites([]);
      return;
    }
    setInvitesLoading(true);
    try {
      const result = await apiFetch(`/teams/${encodeURIComponent(teamId)}/invites`);
      setTeamInvites(Array.isArray(result?.invites) ? result.invites : []);
    } catch {
      setTeamInvites([]);
    } finally {
      setInvitesLoading(false);
    }
  };

  const cancelInvite = async (inviteId) => {
    setError("");
    setSuccess("");
    try {
      await apiFetch(`/teams/invites/${encodeURIComponent(inviteId)}/cancel`, {
        method: "POST",
      });
      setSuccess("Invite cancelled.");
      await loadTeamInvites();
    } catch (err) {
      setError(err.message);
    }
  };

  const recommendations = Array.isArray(data?.recommendations)
    ? data.recommendations
    : [];

  /* ---- v6.16: HackMate-by-ID helpers (search + QR scan) ---- */

  const currentUserId = (() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "{}").id || "";
    } catch {
      return "";
    }
  })();

  const currentTeamForFind = data?.my_team || null;
  const isTeamLeaderForFind = Boolean(
    currentTeamForFind &&
      String(currentTeamForFind.leader_id || "") === String(currentUserId)
  );
  const canAddMemberForFind = Boolean(
    currentTeamForFind &&
      Number(currentTeamForFind.available_slots ?? 0) > 0 &&
      isTeamLeaderForFind
  );

  useEffect(() => {
    loadTeamInvites();
  }, [data?.my_team?.id, isTeamLeaderForFind]);

  const myPublicUrl = myCampusId
    ? `${import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin}/u/${encodeURIComponent(myCampusId)}`
    : "";

  const lookupByCampusId = async (campusId) => {
    if (!selectedId) {
      setFindMessage("Select a registered hackathon first.");
      return;
    }
    setFinding(true);
    setFindMessage("");
    setFoundStudent(null);
    try {
      const result = await apiFetch(
        `/student/hackmate/${encodeURIComponent(selectedId)}/find/${encodeURIComponent(campusId)}`
      );
      setFoundStudent(result?.student || null);
      if (result?.student && !result.registered_for_hackathon) {
        setFindMessage(
          "Found, but this student is not registered for the selected hackathon — they must register before you can add them."
        );
      } else if (result?.student && result.already_in_team) {
        setFindMessage(
          "Found, but this student is already in a team for this hackathon."
        );
      }
    } catch (err) {
      setFindMessage(err.message);
    } finally {
      setFinding(false);
    }
  };

  const extractCampusId = (text) => {
    const match = String(text || "").match(/CC-[A-Z0-9]+/i);
    return match ? match[0].toUpperCase() : "";
  };

  const stopScanner = async () => {
    const scanner = scannerRef.current;
    scannerRef.current = null;
    if (!scanner) return;
    try {
      await scanner.stop();
    } catch {
      /* Scanner may already be stopped; safe to ignore. */
    }
    try {
      scanner.clear();
    } catch {
      /* Clearing an unstarted scanner is safe to ignore. */
    }
  };

  const startScanner = async () => {
    if (scannerRef.current) return;
    setScanMessage("");
    try {
      /* Scanner code loads only when the Scan tab opens on mobile,
         so desktop bundles stay light. */
      const { Html5Qrcode } = await import("html5-qrcode");
      const scanner = new Html5Qrcode("hackmate-qr-reader");
      scannerRef.current = scanner;
      await scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (decodedText) => {
          const campusId = extractCampusId(decodedText);
          if (!campusId) {
            setScanMessage("This QR code is not a CampusCode profile.");
            return;
          }
          stopScanner();
          setScanMessage(`QR detected: ${campusId}`);
          lookupByCampusId(campusId);
        },
        () => {}
      );
    } catch {
      setScanMessage(
        "Camera could not be started. Allow camera permission in your browser and try again."
      );
    }
  };

  useEffect(
    () => () => {
      stopScanner();
    },
    []
  );

  const switchFindTab = (tab) => {
    setFindTab(tab);
    setFindMessage("");
    setScanMessage("");
  };

  /* Start the camera only after the Scan tab has rendered,
     and stop it whenever the tab closes or the view changes. */
  useEffect(() => {
    if (findTab === "scan" && isMobileView) {
      /* Scanner start is async (camera permission + dynamic
         import), so this cannot loop renders. */
      // eslint-disable-next-line react-hooks/set-state-in-effect
      startScanner();
    } else {
      stopScanner();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findTab, isMobileView]);

  const searchNorm = searchQuery.trim().toLowerCase();
  const isIdQuery = /^cc-[a-z0-9]+$/i.test(searchQuery.trim());
  const searchResults = !searchNorm
    ? []
    : recommendations.filter(
        (candidate) =>
          String(candidate.name || "")
            .toLowerCase()
            .includes(searchNorm) ||
          (Array.isArray(candidate.skills) &&
            candidate.skills.some((skill) =>
              String(skill).toLowerCase().includes(searchNorm)
            ))
      );

  const currentTeam = data?.my_team || null;
  const selectedHackathon = hackathons.find(
    (item) => String(item.id || item.hackathon_id) === String(selectedId)
  );

  if (loadingHackathons) return <LoadingState label="Loading your registered hackathons..." />;

  return (
    <section className="rulebot-page">
      <PageHeading
        eyebrow="INTELLIGENCE / HACKMATE"
        title="FIND YOUR TEAM."
        text="Find registered students from the same hackathon using HackMate match scores. Search by name or CampusCode ID, or scan a teammate's QR on mobile."
        count={recommendations.length}
      />

      {error && <ErrorState message={error} retry={() => loadMatches(selectedId)} />}
      {success && <div className="student-inline-success">{success}</div>}

      <div className="hackmate-toolbar">
        <label>SELECT REGISTERED HACKATHON</label>
        <select value={selectedId} onChange={(e) => setSelectedId(e.target.value)}>
          <option value="">Choose a registered hackathon</option>
          {hackathons.map((item) => {
            const id = item.id || item.hackathon_id;
            return (
              <option key={id} value={id}>
                {value(item.title, item.name, item.hackathon_name, item.hackathon_title, item.hackathon?.title)}
              </option>
            );
          })}
        </select>
      </div>

      {!hackathons.length && !error && (
        <EmptyState
          title="NO REGISTERED HACKATHONS"
          text="Register for a hackathon first. HackMate only works with your registered hackathons."
        />
      )}

      {selectedId && loadingMatches && (
        <LoadingState label="Finding registered teammates..." />
      )}

      {selectedId && !loadingMatches && !error && data && (
        <>
          <section className="hackmate-team-layout">
            <div className="hackmate-team-panel">
              <div className="hackmate-panel-head">
                <div>
                  <span>YOUR TEAM</span>
                  <h2>{currentTeam ? value(currentTeam.name) : "NO TEAM YET"}</h2>
                  <p>
                    {currentTeam
                      ? `${value(currentTeam.member_count, 0)} / ${value(currentTeam.max_size, "—")} members`
                      : "Go to My Team and create your team before adding teammates."}
                  </p>
                </div>

                {currentTeam && (
                  <b className="hackmate-status-badge">
                    {value(currentTeam.status, "BUILDING")}
                  </b>
                )}
              </div>

              {currentTeam ? (
                <>
                  <div className="hackmate-team-meta">
                    <div>
                      <span>AVAILABLE SLOTS</span>
                      <strong>{value(currentTeam.available_slots, 0)}</strong>
                    </div>
                    <div>
                      <span>MISSING SKILLS</span>
                      <strong>
                        {Array.isArray(currentTeam.missing_skills) && currentTeam.missing_skills.length
                          ? currentTeam.missing_skills.join(", ")
                          : "No major skill gap"}
                      </strong>
                    </div>
                  </div>

                  <div className="hackmate-member-list">
                    {(currentTeam.members || []).map((member) => (
                      <div className="hackmate-member-chip" key={member.id || member.user_id || member.name}>
                        <span>{String(member.name || "U").charAt(0).toUpperCase()}</span>
                        <div>
                          <strong>{value(member.name)}</strong>
                          <small>{value(member.role, "MEMBER")}</small>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="hackmate-no-team">
                  <strong>CREATE YOUR TEAM FIRST</strong>
                  <p>
                    Your matching candidates are ready, but only a team leader can add students.
                  </p>
                  <p className="hackmate-no-team-note">
                    Open <b>My Team</b>, create your team for this hackathon, then return here.
                  </p>
                  {onGoToMyTeam && (
                    <button
                      type="button"
                      className="student-outline-btn"
                      onClick={onGoToMyTeam}
                    >
                      OPEN MY TEAM ↗
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="hackmate-intelligence-card">
              <span>HACKMATE INTELLIGENCE</span>
              <strong>{recommendations.length}</strong>
              <p>registered students matched for this hackathon</p>

              <div>
                <small>HACKATHON</small>
                <b>{value(selectedHackathon?.title, selectedHackathon?.name)}</b>
              </div>
              <div>
                <small>CANDIDATES</small>
                <b>{value(data?.meta?.total_candidates, recommendations.length)}</b>
              </div>
            </div>
          </section>

          {/* v6.16 — HackMate-by-ID: my card + find a friend (search / scan). */}
          <section className="hackmate-find-section">
            <div className="hackmate-find-card">
              <span>YOUR HACKMATE CARD</span>
              <h2>SHOW THIS QR.</h2>
              <p>
                Friends scan this on their phone, or search your CampusCode ID,
                to find you. Only public info is shared — no phone, no email.
              </p>
              {myPublicUrl ? (
                <div className="hackmate-my-qr">
                  <QRCodeSVG
                    value={myPublicUrl}
                    size={132}
                    level="H"
                    bgColor="#ffffff"
                    fgColor="#0a0a0a"
                  />
                  <div>
                    <small>CAMPUSCODE ID</small>
                    <strong>{myCampusId}</strong>
                    <button
                      type="button"
                      className="student-outline-btn"
                      onClick={() => {
                        navigator.clipboard?.writeText(myCampusId);
                        setSuccess(`CampusCode ID ${myCampusId} copied.`);
                      }}
                    >
                      COPY ID
                    </button>
                  </div>
                </div>
              ) : (
                <p className="hackmate-find-note">
                  Your CampusCode ID was not returned by the backend.
                </p>
              )}
            </div>

            <div className="hackmate-find-card">
              <span>FIND A FRIEND</span>
              <h2>ADD TO YOUR TEAM.</h2>
              <p>
                Your team needs a leader seat first — create it in My Team,
                then invite friends here. Invited students must accept
                before they join. Team size is capped at 4.
              </p>

              <div className="hackmate-find-tabs">
                <button
                  type="button"
                  className={`hackmate-find-tab${findTab === "search" ? " on" : ""}`}
                  onClick={() => switchFindTab("search")}
                >
                  🔍 SEARCH
                </button>
                <button
                  type="button"
                  className={`hackmate-find-tab${findTab === "scan" ? " on" : ""}`}
                  onClick={() => switchFindTab("scan")}
                >
                  📷 SCAN QR
                  {!isMobileView && <small>mobile only</small>}
                </button>
              </div>

              {findTab === "search" && (
                <>
                  <input
                    type="text"
                    className="hackmate-find-input"
                    placeholder="Name, skill — or CampusCode ID like CC-8K2N4P"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setFoundStudent(null);
                      setFindMessage("");
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && isIdQuery) {
                        lookupByCampusId(searchQuery.trim().toUpperCase());
                      }
                    }}
                  />

                  {isIdQuery && (
                    <button
                      type="button"
                      className="hackmate-add-btn hackmate-find-id-btn"
                      disabled={finding}
                      onClick={() =>
                        lookupByCampusId(searchQuery.trim().toUpperCase())
                      }
                    >
                      {finding ? "FINDING..." : "FIND BY ID"}
                    </button>
                  )}

                  {findMessage && (
                    <p className="hackmate-find-note">{findMessage}</p>
                  )}

                  {foundStudent && (
                    <div className="hackmate-found-card">
                      <div className="hackmate-candidate-person">
                        <div className="hackmate-candidate-avatar">
                          {String(foundStudent.name || "U")
                            .split(" ")
                            .map((part) => part[0])
                            .join("")
                            .slice(0, 2)
                            .toUpperCase()}
                        </div>
                        <div>
                          <h3>{value(foundStudent.name)}</h3>
                          <span>{value(foundStudent.campus_code_id)}</span>
                        </div>
                      </div>
                      <div className="hackmate-skill-list">
                        {(foundStudent.skills || []).map((skill) => (
                          <b key={skill}>{skill}</b>
                        ))}
                      </div>
                      <button
                        type="button"
                        className="hackmate-add-btn"
                        disabled={
                          !canAddMemberForFind ||
                          addingMember === String(foundStudent.user_id)
                        }
                        onClick={() => inviteMemberToTeam(foundStudent)}
                      >
                        {addingMember === String(foundStudent.user_id)
                          ? "INVITING..."
                          : canAddMemberForFind
                            ? "INVITE TO TEAM"
                            : currentTeamForFind
                              ? "TEAM FULL"
                              : "CREATE TEAM FIRST"}
                      </button>
                    </div>
                  )}

                  {searchNorm && !isIdQuery && (
                    <div className="hackmate-find-results">
                      {!searchResults.length ? (
                        <p className="hackmate-find-note">
                          No registered student matches “{searchQuery}” for
                          this hackathon. Try a CampusCode ID instead.
                        </p>
                      ) : (
                        searchResults.map((candidate) => (
                          <div
                            className="hackmate-find-row"
                            key={candidate.user_id}
                          >
                            <div className="hackmate-candidate-avatar">
                              {String(candidate.name || "U")
                                .split(" ")
                                .map((part) => part[0])
                                .join("")
                                .slice(0, 2)
                                .toUpperCase()}
                            </div>
                            <div className="hackmate-find-row-info">
                              <strong>{value(candidate.name)}</strong>
                              <small>
                                {value(candidate.match_score, 0)}% match
                                {Array.isArray(candidate.skills) &&
                                candidate.skills.length
                                  ? ` · ${candidate.skills.slice(0, 3).join(", ")}`
                                  : ""}
                              </small>
                            </div>
                            <button
                              type="button"
                              className="hackmate-add-btn"
                              disabled={
                                !canAddMemberForFind ||
                                addingMember === String(candidate.user_id)
                              }
                              onClick={() => inviteMemberToTeam(candidate)}
                            >
                              {addingMember === String(candidate.user_id)
                                ? "INVITING..."
                                : canAddMemberForFind
                                  ? "INVITE"
                                  : "FULL"}
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </>
              )}

              {findTab === "scan" && (
                <>
                  {!isMobileView ? (
                    <div className="hackmate-find-note">
                      <strong>QR scanning is mobile-only.</strong>
                      <br />
                      On a laptop you can&apos;t scan — use Search above, or
                      open HackMate on your phone and scan a friend&apos;s QR
                      there. Your own QR is on the left card.
                    </div>
                  ) : (
                    <>
                      <div id="hackmate-qr-reader" className="hackmate-qr-reader" />
                      {scanMessage && (
                        <p className="hackmate-find-note">{scanMessage}</p>
                      )}
                      {foundStudent && (
                        <div className="hackmate-found-card">
                          <h3>{value(foundStudent.name)}</h3>
                          <span>{value(foundStudent.campus_code_id)}</span>
                          <button
                            type="button"
                            className="hackmate-add-btn"
                            disabled={
                              !canAddMemberForFind ||
                              addingMember === String(foundStudent.user_id)
                            }
                            onClick={() => inviteMemberToTeam(foundStudent)}
                          >
                            {addingMember === String(foundStudent.user_id)
                              ? "INVITING..."
                              : canAddMemberForFind
                                ? "INVITE TO TEAM"
                                : currentTeamForFind
                                  ? "TEAM FULL"
                                  : "CREATE TEAM FIRST"}
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
            </div>

            {currentTeamForFind && isTeamLeaderForFind && (
              <div className="hackmate-find-card">
                <span>TEAM INVITES</span>
                <h2>INVITES SENT.</h2>
                <p>
                  Invited students must accept before they join. Cancel a
                  pending invite to free the seat.
                </p>
                {invitesLoading ? (
                  <p className="hackmate-find-note">Loading invites…</p>
                ) : !teamInvites.length ? (
                  <p className="hackmate-find-note">
                    No invites sent yet for this team.
                  </p>
                ) : (
                  teamInvites.map((invite) => (
                    <div className="hackmate-find-row" key={invite.id}>
                      <div className="hackmate-candidate-avatar">
                        {String(invite.invited_name || "U")
                          .split(" ")
                          .map((part) => part[0])
                          .join("")
                          .slice(0, 2)
                          .toUpperCase()}
                      </div>
                      <div className="hackmate-find-row-info">
                        <strong>{value(invite.invited_name)}</strong>
                        <small>
                          {value(invite.invited_campus_code_id)} ·{" "}
                          {value(invite.status)}
                        </small>
                      </div>
                      {invite.status === "PENDING" && (
                        <button
                          type="button"
                          className="student-outline-btn"
                          onClick={() => cancelInvite(invite.id)}
                        >
                          CANCEL
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </section>

          <section className="hackmate-matches-section">
            <div className="hackmate-matches-heading">
              <div>
                <span>COMPATIBILITY ENGINE</span>
                <h2>Recommended teammates</h2>
                <p>
                  These students are registered for the selected hackathon and are returned by HackMate with a compatibility score.
                </p>
              </div>
              {selectedHackathon && <b>{value(selectedHackathon.title, selectedHackathon.name)}</b>}
            </div>

            {!recommendations.length ? (
              <EmptyState
                title="NO MATCHES FOUND"
                text="No compatible registered students were returned for this hackathon."
              />
            ) : (
              <div className="hackmate-candidate-list">
                {recommendations.map((candidate) => {
                  const canAdd = Boolean(
                    currentTeam &&
                    Number(currentTeam.available_slots ?? 0) > 0 &&
                    String(currentTeam.leader_id || "") === String(
                      (() => {
                        try {
                          return JSON.parse(localStorage.getItem("user") || "{}").id || "";
                        } catch {
                          return "";
                        }
                      })()
                    )
                  );

                  return (
                    <article className="hackmate-candidate-card" key={candidate.user_id}>
                      <div className="hackmate-candidate-person">
                        <div className="hackmate-candidate-avatar">
                          {String(candidate.name || "U")
                            .split(" ")
                            .map((part) => part[0])
                            .join("")
                            .slice(0, 2)
                            .toUpperCase()}
                        </div>
                        <div>
                          <h3>{value(candidate.name)}</h3>
                          <span>{value(candidate.campus_code_id, "CampusCode student")}{candidate.college_name ? ` · ${candidate.college_name}` : ""}</span>
                          {candidate.bio && <p>{candidate.bio}</p>}
                        </div>
                      </div>

                      <div className="hackmate-candidate-score">
                        <small>MATCH SCORE</small>
                        <strong>{value(candidate.match_score, 0)}%</strong>
                      </div>

                      <div className="hackmate-candidate-details">
                        <small>SKILLS</small>
                        <div className="hackmate-skill-list">
                          {Array.isArray(candidate.skills) && candidate.skills.length ? (
                            candidate.skills.flatMap((skill) => String(skill).split(/[,;|]/).map((s) => s.trim()).filter(Boolean)).map((skill) => <b key={skill}>{skill}</b>)
                          ) : (
                            <span>No skills listed</span>
                          )}
                        </div>

                        {Array.isArray(candidate.complementary_skills) && candidate.complementary_skills.length > 0 && (
                          <>
                            <small className="hackmate-gap-label">FILLS SKILL GAP</small>
                            <div className="hackmate-skill-list gap">
                              {candidate.complementary_skills.slice(0, 5).map((skill) => (
                                <b key={skill}>+ {skill}</b>
                              ))}
                            </div>
                          </>
                        )}

                        {candidate.reason && <p>{candidate.reason}</p>}
                      </div>

                      <div className="hackmate-candidate-actions">
                        <button
                          type="button"
                          className="student-outline-btn"
                          onClick={() => setSelectedUser(candidate)}
                        >
                          VIEW PROFILE ↗
                        </button>

                        <button
                          type="button"
                          className="hackmate-add-btn"
                          disabled={!canAdd || addingMember === String(candidate.user_id)}
                          onClick={() => inviteMemberToTeam(candidate)}
                        >
                          {addingMember === String(candidate.user_id)
                            ? "INVITING..."
                            : canAdd
                              ? "INVITE TO TEAM"
                              : currentTeam
                                ? "TEAM FULL"
                                : "CREATE TEAM FIRST"}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {selectedUser && (
        <div className="match-modal-backdrop" onClick={() => setSelectedUser(null)}>
          <div className="match-modal" onClick={(e) => e.stopPropagation()}>
            <button className="match-modal-close" onClick={() => setSelectedUser(null)}>×</button>
            <span>HACKMATE PROFILE</span>
            <h2>{value(selectedUser.name)}</h2>
            <p>{value(selectedUser.campus_code_id, "CampusCode student")}{selectedUser.college_name ? ` · ${selectedUser.college_name}` : ""}</p>
            <p>{value(selectedUser.bio, "No bio provided by this student.")}</p>
            <div className="match-skills">
              {(selectedUser.skills || []).map((skill) => <b key={skill}>{skill}</b>)}
            </div>
            <small>{value(selectedUser.reason)}</small>
          </div>
        </div>
      )}
    </section>
  );
}

function RuleBotPage() {
  const [hackathons, setHackathons] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [rules, setRules] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loadingHackathons, setLoadingHackathons] = useState(true);
  const [loadingRules, setLoadingRules] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");

  const loadHackathons = async () => {
    setLoadingHackathons(true);
    setError("");
    try {
      const result = await apiFetch("/student/hackathons/my-hackathons");
      const items = dedupeHackathons(unwrapList(result, ["hackathons", "registrations", "events", "items"]));
      setHackathons(items);
      if (!selectedId && items.length) {
        setSelectedId(String(items[0].id || items[0].hackathon_id || ""));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingHackathons(false);
    }
  };

  useEffect(() => { loadHackathons(); }, []);

  const loadRules = async (hackathonId) => {
    if (!hackathonId) return;
    setLoadingRules(true);
    setError("");
    setMessages([]);
    try {
      const result = await apiFetch(`/rulebot/${encodeURIComponent(hackathonId)}/rules`);
      setRules(result);
    } catch (err) {
      setRules(null);
      setError(err.message);
    } finally {
      setLoadingRules(false);
    }
  };

  useEffect(() => {
    if (selectedId) loadRules(selectedId);
  }, [selectedId]);

  const ask = async (question = input.trim()) => {
    if (!question || !selectedId || asking) return;

    setInput("");
    setMessages((current) => [
      ...current,
      { id: `${Date.now()}-u`, sender: "user", text: question },
    ]);
    setAsking(true);
    setError("");

    try {
      const result = await apiFetch(`/rulebot/${encodeURIComponent(selectedId)}/ask`, {
        method: "POST",
        body: JSON.stringify({ question }),
      });

      const answer =
        result?.answer ||
        result?.response ||
        result?.message ||
        "RuleBot returned no answer.";

      setMessages((current) => [
        ...current,
        { id: `${Date.now()}-b`, sender: "bot", text: answer },
      ]);
    } catch (err) {
      setError(err.message);
    } finally {
      setAsking(false);
    }
  };

  if (loadingHackathons) return <LoadingState label="Loading your hackathons..." />;

  return (
    <section className="rulebot-page">
      <PageHeading
        eyebrow="CAMPUSCODE INTELLIGENCE / RULEBOT"
        title="RULEBOT AI."
        text="Ask questions against the selected hackathon's organizer-uploaded rulebook."
      />

      <div className="rulebot-card">
        <div className="rulebot-header">
          <div className="rulebot-header-title">
            <div className="rulebot-icon">✦</div>
            <div>
              <strong>RULEBOT</strong>
              <small>{rules?.has_rules ? `RULEBOOK: ${value(rules?.rules?.file_name)}` : "RULEBOOK NOT AVAILABLE"}</small>
            </div>
          </div>

          <select className="rulebot-select" value={selectedId} onChange={(e) => setSelectedId(e.target.value)}>
            <option value="">Choose a registered hackathon</option>
            {hackathons.map((item) => {
              const id = item.id || item.hackathon_id;
              return (
                <option key={id} value={id}>
                  {value(item.title, item.name, item.hackathon_name, item.hackathon_title)}
                </option>
              );
            })}
          </select>
        </div>

        {error && <div className="profile-message error" style={{ margin: "15px 25px 0" }}>{error}</div>}

        {!selectedId ? (
          <div className="rulebot-empty">
            <strong>SELECT A HACKATHON</strong>
            <span>RuleBot needs a specific hackathon because its answers are grounded in that event's rulebook.</span>
          </div>
        ) : loadingRules ? (
          <LoadingState label="Checking the selected hackathon rulebook..." />
        ) : !rules?.has_rules ? (
          <div className="rulebot-empty">
            <strong>RULEBOOK NOT UPLOADED</strong>
            <span>The selected hackathon does not have an organizer-uploaded rulebook yet.</span>
          </div>
        ) : (
          <>
            <div className="rulebot-messages">
              {messages.length === 0 && (
                <div className="rulebot-message">
                  <div className="rulebot-avatar">✦</div>
                  <div className="rulebot-bubble">
                    <strong>RuleBot is ready.</strong>
                    <div>Ask about eligibility, teams, rounds, submissions, deadlines or other rules in this hackathon's uploaded rulebook.</div>
                  </div>
                </div>
              )}

              {messages.map((item) => (
                <div className={`rulebot-message ${item.sender === "user" ? "user" : ""}`} key={item.id}>
                  {item.sender !== "user" && <div className="rulebot-avatar">✦</div>}
                  <div className="rulebot-bubble">{item.text}</div>
                </div>
              ))}

              {asking && (
                <div className="rulebot-message">
                  <div className="rulebot-avatar">✦</div>
                  <div className="rulebot-bubble">RuleBot is checking the rulebook…</div>
                </div>
              )}
            </div>

            <div className="rulebot-suggestions">
              <button onClick={() => ask("What are the team size rules?")}>Team size rules</button>
              <button onClick={() => ask("What are the submission requirements?")}>Submission requirements</button>
              <button onClick={() => ask("What are the deadlines?")}>Deadlines</button>
              <button onClick={() => ask("What are the eligibility rules?")}>Eligibility</button>
            </div>

            <div className="rulebot-input">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    ask();
                  }
                }}
                placeholder="Ask RuleBot about this hackathon..."
                disabled={asking}
              />
              <button onClick={() => ask()} disabled={asking}>↑</button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function StudentHackathonSelector({ value: selectedValue, onChange, items }) {
  const uniqueItems = dedupeHackathons(items);
  return (
    <select className="student-data-select" value={selectedValue} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choose a registered hackathon</option>
      {uniqueItems.map((item) => {
        const id = item.hackathon_id || item.id || item.hackathon?.id;
        return <option key={id} value={id}>{value(item.hackathon?.title, item.title, item.name, item.hackathon_name)}</option>;
      })}
    </select>
  );
}

// v6.9.5: shared hackathon selection — all tabs/pages stay in sync
// so switching tabs never resets the selector back to the first hackathon.
const SYNCED_HACKATHON_KEY = "campuscode_selected_hackathon";
const SYNCED_HACKATHON_EVENT = "campuscode:hackathon-change";
function useSyncedHackathon() {
  const [selected, setSelected] = useState(() => {
    try {
      return localStorage.getItem(SYNCED_HACKATHON_KEY) || "";
    } catch {
      return "";
    }
  });
  useEffect(() => {
    const onSync = (e) => setSelected(e.detail || "");
    window.addEventListener(SYNCED_HACKATHON_EVENT, onSync);
    return () => window.removeEventListener(SYNCED_HACKATHON_EVENT, onSync);
  }, []);
  const setSynced = (id) => {
    const next = id || "";
    setSelected(next);
    try {
      if (next) localStorage.setItem(SYNCED_HACKATHON_KEY, next);
      else localStorage.removeItem(SYNCED_HACKATHON_KEY);
    } catch {}
    window.dispatchEvent(new CustomEvent(SYNCED_HACKATHON_EVENT, { detail: next }));
  };
  return [selected, setSynced];
}

// v6.9.5: Forged Steel round lock — heavy chain + gunmetal padlock,
// sway/float/sheen animations, reduced-motion aware.
function RoundLock({ round = 2, reason }) {
  return (
    <div className="student-round-lock" role="img" aria-label={`Round ${round} is locked`}>
      <svg viewBox="0 0 400 380" className="student-lock-svg" aria-hidden="true">
        <defs>
          <linearGradient id="rLockSteel" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#2e3138" /><stop offset=".28" stopColor="#7d838c" />
            <stop offset=".5" stopColor="#dfe3e8" /><stop offset=".72" stopColor="#7d838c" />
            <stop offset="1" stopColor="#2e3138" />
          </linearGradient>
          <linearGradient id="rLockGun" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#565b64" /><stop offset=".12" stopColor="#33373e" />
            <stop offset=".55" stopColor="#1d2025" /><stop offset="1" stopColor="#101216" />
          </linearGradient>
          <linearGradient id="rLockChrome" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#5c6169" /><stop offset=".4" stopColor="#e9edf2" />
            <stop offset=".6" stopColor="#aeb4bd" /><stop offset="1" stopColor="#5c6169" />
          </linearGradient>
          <filter id="rLockDs" x="-40%" y="-40%" width="180%" height="180%">
            <feDropShadow dx="0" dy="14" stdDeviation="14" floodColor="#000" floodOpacity=".35" />
          </filter>
        </defs>
        <ellipse cx="200" cy="352" rx="110" ry="14" fill="#0f172a" opacity=".12" />
        <g className="rlock-sway">
          <g stroke="url(#rLockSteel)" strokeWidth="13" fill="none">
            <line x1="200" y1="0" x2="200" y2="26" />
            <ellipse cx="200" cy="46" rx="17" ry="24" />
            <ellipse cx="200" cy="92" rx="24" ry="17" />
            <ellipse cx="200" cy="136" rx="17" ry="24" />
          </g>
          <g className="rlock-floaty">
            <g filter="url(#rLockDs)">
              <path d="M168 210 L168 172 Q168 138 200 138 Q232 138 232 172 L232 210"
                stroke="url(#rLockChrome)" strokeWidth="24" fill="none" strokeLinecap="round" />
              <rect className="rlock-sheen" x="176" y="146" width="9" height="52" rx="4.5" fill="#fff" />
              <rect x="148" y="200" width="104" height="96" rx="20" fill="url(#rLockGun)" stroke="#0a0b0d" strokeWidth="2" />
              <rect x="158" y="210" width="84" height="10" rx="5" fill="#fff" opacity=".08" />
              <circle cx="200" cy="240" r="12" fill="#0b0c0e" stroke="#3c4048" strokeWidth="3" />
              <rect x="194" y="246" width="12" height="24" rx="6" fill="#0b0c0e" stroke="#3c4048" strokeWidth="3" />
              <circle cx="164" cy="216" r="4" fill="#8a8f98" /><circle cx="236" cy="216" r="4" fill="#8a8f98" />
              <circle cx="164" cy="280" r="4" fill="#8a8f98" /><circle cx="236" cy="280" r="4" fill="#8a8f98" />
            </g>
          </g>
        </g>
        <text x="200" y="348" textAnchor="middle" fill="#64748b" fontSize="11" letterSpacing="3" fontFamily="ui-monospace, monospace">ROUND {round} · LOCKED</text>
      </svg>
      <div className="student-round-lock-text">
        <strong>ROUND {round} IS LOCKED</strong>
        <span>{reason}</span>
      </div>
    </div>
  );
}

function StudentMyTeamPage({ lockedHackathonId, onGoToHackMate }) {
  const storedUser = useMemo(() => {
    try { return JSON.parse(localStorage.getItem("user") || "{}"); } catch { return {}; }
  }, []);

  const [registrations, setRegistrations] = useState([]);
  const [team, setTeam] = useState(null);
  const [members, setMembers] = useState([]);
  const [selectedHackathonId, setSelectedHackathonId] = useState(lockedHackathonId ? String(lockedHackathonId) : "");
  const [teamName, setTeamName] = useState("");
  const [loading, setLoading] = useState(true);
  const [teamLoading, setTeamLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [justCreated, setJustCreated] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [myInvites, setMyInvites] = useState([]);
  const [invitesLoading, setInvitesLoading] = useState(false);
  const [respondingInvite, setRespondingInvite] = useState("");

  const currentUserId = String(storedUser?.id || storedUser?.user_id || "");

  const getHackathonId = (item) => String(
    item?.hackathon_id || item?.hackathon?.id || item?.id || ""
  );

  const getHackathonTitle = (item) => value(
    item?.hackathon?.title,
    item?.title,
    item?.name,
    item?.hackathon_name,
    "Hackathon"
  );

  const getHackathonStatus = (item) => String(
    item?.hackathon?.status ||
    item?.status ||
    item?.hackathon_status ||
    ""
  ).toUpperCase();

  const isHackathonCompleted = (item) => {
    const status = getHackathonStatus(item);
    if (["COMPLETED", "COMPLETE", "FINISHED", "CLOSED", "ARCHIVED"].includes(status)) return true;
    // Completed events whose status was never flipped (e.g. FirstCommit):
    // current_round 4 / completed flag / past end_date all mean closed.
    if (Number(item?.hackathon?.current_round ?? item?.current_round) >= 4) return true;
    if (item?.hackathon?.completed === true || item?.completed === true) return true;
    const end = item?.hackathon?.end_date || item?.end_date;
    return Boolean(end && new Date() > new Date(end));
  };

  const leaderId = String(team?.leader_id || team?.leader?.id || "");
  const isLeader = Boolean(currentUserId && leaderId && currentUserId === leaderId);
  const selectedRegistration = registrations.find(
    (item) => getHackathonId(item) === String(selectedHackathonId)
  );
  const hackathonCompleted = isHackathonCompleted(selectedRegistration) ||
    isHackathonCompleted(team?.hackathon) ||
    ["COMPLETED", "COMPLETE", "FINISHED", "CLOSED", "ARCHIVED"].includes(
      String(team?.hackathon_status || "").toUpperCase()
    );
  const isBuilding = String(team?.status || "BUILDING").toUpperCase() === "BUILDING";
  const canModifyTeam = Boolean(team && !hackathonCompleted && isBuilding);
  const isSoloEvent = Number(selectedRegistration?.max_team_size) === 1;
  const maxTeamSize = Number(selectedRegistration?.max_team_size) || 0;
  const teamFull = maxTeamSize > 0 && members.length >= maxTeamSize;

  const normalizeTeams = (result) =>
    unwrapList(result, ["teams", "data", "items"]);

  const loadRegistrations = async () => {
    const result = await apiFetch("/student/hackathons/my-hackathons");
    const items = dedupeHackathons(unwrapList(result, ["hackathons", "registrations", "events", "data"]));
    setRegistrations(items);
    return items;
  };

  const loadTeamForHackathon = async (hackathonId, registrationList = registrations) => {
    if (!hackathonId) {
      setTeam(null);
      setMembers([]);
      setTeamName("");
      return;
    }

    setTeamLoading(true);
    setError("");

    try {
      // IMPORTANT: teams are loaded for the selected hackathon.
      // We never use /student/team here because that endpoint returns the
      // student's latest team and can therefore show an old hackathon team.
      const result = await apiFetch(`/hackathons/${encodeURIComponent(hackathonId)}/teams`);
      const teams = normalizeTeams(result);

      const matchingTeam = teams.find((candidate) => {
        const candidateMembers = Array.isArray(candidate?.members) ? candidate.members : [];
        const memberMatch = candidateMembers.some((member) =>
          String(member?.user_id || member?.id || "") === currentUserId
        );
        const leaderMatch = String(candidate?.leader_id || "") === currentUserId;
        return memberMatch || leaderMatch;
      }) || null;

      setTeam(matchingTeam);
      setMembers(Array.isArray(matchingTeam?.members) ? matchingTeam.members : []);
      setTeamName(matchingTeam?.name || matchingTeam?.team_name || "");

      const selected = registrationList.find(
        (item) => getHackathonId(item) === String(hackathonId)
      );

      if (matchingTeam && selected && !selected?.hackathon) {
        // Keep the registration object untouched; status is still read from
        // the selected hackathon/team data when available.
      }
    } catch (err) {
      setTeam(null);
      setMembers([]);
      setTeamName("");
      setError(err.message);
    } finally {
      setTeamLoading(false);
    }
  };

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const items = await loadRegistrations();
      // Hub-locked: the event is fixed by the hub, never the first list item.
      const firstId = lockedHackathonId
        ? String(lockedHackathonId)
        : (items.length ? getHackathonId(items[0]) : "");
      if (!firstId) {
        setSelectedHackathonId("");
        setTeam(null);
        setMembers([]);
        setTeamName("");
        return;
      }

      setSelectedHackathonId((current) => current || firstId);
      await loadTeamForHackathon(firstId, items);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    loadMyInvites();
  }, []);

  /* v6.56 — team invites sent to me by CC-ID. */
  const loadMyInvites = async () => {
    setInvitesLoading(true);
    try {
      const result = await apiFetch("/teams/invites/mine");
      setMyInvites(Array.isArray(result?.invites) ? result.invites : []);
    } catch {
      setMyInvites([]);
    } finally {
      setInvitesLoading(false);
    }
  };

  const respondToInvite = async (invite, accept) => {
    setRespondingInvite(String(invite.id));
    setError("");
    setMessage("");
    try {
      const result = await apiFetch(
        `/teams/invites/${encodeURIComponent(invite.id)}/${accept ? "accept" : "decline"}`,
        { method: "POST" }
      );
      setMessage(result?.message || (accept ? "Invite accepted." : "Invite declined."));
      await loadMyInvites();
      if (accept && String(invite.hackathon_id || "") === String(selectedHackathonId)) {
        await loadTeamForHackathon(selectedHackathonId, registrations);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setRespondingInvite("");
    }
  };

  const handleHackathonChange = async (nextId) => {
    setSelectedHackathonId(nextId);
    setTeam(null);
    setMembers([]);
    setTeamName("");
    setMessage("");
    setError("");
    await loadTeamForHackathon(nextId, registrations);
  };

  const createTeam = async () => {
    if (!selectedHackathonId) return setError("Choose a registered hackathon first.");
    if (hackathonCompleted) return setError("This hackathon is completed. Teams are read-only.");
    if (!teamName.trim()) return setError("Enter a team name first.");

    setCreating(true); setError(""); setMessage("");
    try {
      const result = await apiFetch(`/hackathons/${encodeURIComponent(selectedHackathonId)}/teams`, {
        method: "POST",
        body: JSON.stringify({ name: teamName.trim() }),
      });
      const created = result?.team || result?.data?.team || null;
      setMessage(result?.message || "Your team was created successfully.");
      setJustCreated(true); setTimeout(() => setJustCreated(false), 2500);
      if (created) {
        setTeam(created);
        setMembers(Array.isArray(created.members) ? created.members : []);
      }
      await loadTeamForHackathon(selectedHackathonId, registrations);
    } catch (err) {
      setError(err.message);
    } finally { setCreating(false); }
  };

  const updateTeam = async () => {
    if (!team?.id) return;
    if (!isLeader) return setError("Only the team leader can update the team.");
    if (!canModifyTeam) return setError("This team can no longer be edited.");
    if (!teamName.trim()) return setError("Enter a team name first.");

    setUpdating(true); setError(""); setMessage("");
    try {
      const result = await apiFetch(`/teams/${encodeURIComponent(team.id)}`, {
        method: "PUT",
        body: JSON.stringify({ name: teamName.trim() }),
      });
      const updated = result?.team || result?.data?.team || result?.data || null;
      if (updated) setTeam((current) => ({ ...current, ...updated }));
      setMessage(result?.message || "Team details updated successfully.");
      await loadTeamForHackathon(selectedHackathonId, registrations);
    } catch (err) {
      setError(err.message);
    } finally { setUpdating(false); }
  };

  const exitTeam = async () => {
    if (!team?.id || isLeader) return;
    if (!canModifyTeam) return setError("You cannot exit a completed or locked team.");

    const confirmed = window.confirm(
      `Exit ${team.name || team.team_name || "this team"}? You will leave the team.`
    );
    if (!confirmed) return;

    setLeaving(true); setError(""); setMessage("");
    try {
      const result = await apiFetch(`/teams/${encodeURIComponent(team.id)}/leave`, { method: "DELETE" });
      setTeam(null); setMembers([]); setTeamName("");
      setMessage(result?.message || "You have exited the team.");
    } catch (err) {
      setError(err.message);
    } finally { setLeaving(false); }
  };

  const deleteTeam = async () => {
    if (!team?.id || !isLeader) return;
    if (!canModifyTeam) return setError("Only active BUILDING teams can be deleted.");

    const confirmed = window.confirm(
      `Delete ${team.name || team.team_name || "this team"}? This action cannot be undone.`
    );
    if (!confirmed) return;

    setDeleting(true); setError(""); setMessage("");
    try {
      const result = await apiFetch(`/teams/${encodeURIComponent(team.id)}`, { method: "DELETE" });
      setTeam(null); setMembers([]); setTeamName("");
      setMessage(result?.message || "Team deleted successfully.");
    } catch (err) {
      setError(err.message);
    } finally { setDeleting(false); }
  };

  if (loading) return <LoadingState label="Loading your team workspace..." />;

  return (
    <section className="student-my-team-page">
      <PageHeading
        eyebrow="BUILD / COLLABORATION"
        title="MY TEAM."
        text="Select a hackathon to create, manage, or view your team history."
        count={members.length}
      />

      <div className="student-team-selector-card">
        <div>
          <span className="student-feature-label">01 / SELECT HACKATHON</span>
          <strong>{selectedRegistration ? getHackathonTitle(selectedRegistration) : "Choose a hackathon"}</strong>
          <small>{hackathonCompleted ? "HACKATHON COMPLETED · READ ONLY" : "TEAM MANAGEMENT CONTEXT"}</small>
        </div>
        {lockedHackathonId ? (
          <strong>{selectedRegistration ? getHackathonTitle(selectedRegistration) : "This event"}</strong>
        ) : (
          <select
            className="student-data-select student-team-hackathon-select"
            value={selectedHackathonId}
            onChange={(e) => handleHackathonChange(e.target.value)}
            disabled={teamLoading}
          >
            <option value="">Choose a registered hackathon</option>
            {registrations.map((item) => {
              const id = getHackathonId(item);
              return (
                <option key={id} value={id}>
                  {getHackathonTitle(item)}{isHackathonCompleted(item) ? " · COMPLETED" : ""}
                </option>
              );
            })}
          </select>
        )}
      </div>

      {!invitesLoading && myInvites.length > 0 && (
        <div className="student-feature-card">
          <span className="student-feature-label">TEAM REQUESTS</span>
          <h2>TEAM REQUESTS.</h2>
          <p>
            Team leaders invited you by your CampusCode ID. Accept to join
            — nothing happens until you say yes.
          </p>
          {myInvites.map((invite) => (
            <div className="student-member-row" key={invite.id}>
              <StudentAvatar name={value(invite.leader_name, "L")} size={40} />
              <div>
                <strong>{value(invite.team_name)}</strong>
                <span>
                  {value(invite.hackathon_title)} · invited by{" "}
                  {value(invite.leader_name)}
                </span>
              </div>
              <div>
                <button
                  type="button"
                  className="student-primary-btn"
                  disabled={respondingInvite === String(invite.id)}
                  onClick={() => respondToInvite(invite, true)}
                >
                  {respondingInvite === String(invite.id) ? "…" : "ACCEPT"}
                </button>
                <button
                  type="button"
                  className="student-outline-btn"
                  disabled={respondingInvite === String(invite.id)}
                  onClick={() => respondToInvite(invite, false)}
                >
                  DECLINE
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {error && <ErrorState message={error} retry={() => loadTeamForHackathon(selectedHackathonId, registrations)} />}
      {message && <div className="student-inline-success">{message}</div>}

      {teamLoading ? (
        <LoadingState label="Loading selected hackathon team..." />
      ) : !selectedHackathonId ? (
        <EmptyState title="SELECT A HACKATHON" text="Choose a registered hackathon above to view or create its team." />
      ) : !team ? (
        <div className="student-team-create-layout">
          <div className="student-feature-card student-team-create-card">
            <span className="student-feature-label">02 / NO TEAM</span>
            <h2>{hackathonCompleted ? "HACKATHON COMPLETED" : isSoloEvent ? "INDIVIDUAL PARTICIPATION" : "CREATE YOUR TEAM"}</h2>
            <p>
              {hackathonCompleted
                ? "This hackathon is completed. No team changes are available."
                : isSoloEvent
                  ? "This event is individual — you participate alone. Enter a team name for tracking; it will be used on your registration, portal, and submissions."
                  : `You are not part of a team for ${getHackathonTitle(selectedRegistration)} yet.`}
            </p>

            {!hackathonCompleted && (
              <div className="student-team-create-form">
                <label>{isSoloEvent ? "TEAM NAME (FOR TRACKING)" : "TEAM NAME"}</label>
                <input
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  placeholder="Enter your team name"
                  className="student-team-name-input"
                  maxLength={80}
                />
                <button
                  type="button"
                  className="student-primary-btn"
                  onClick={createTeam}
                  disabled={creating || !selectedHackathonId || !teamName.trim()}
                >
                  {creating ? (isSoloEvent ? "CREATING..." : "CREATING TEAM...") : (isSoloEvent ? "CREATE MY ENTRY ↗" : "CREATE TEAM ↗")}
                </button>
                {!isSoloEvent && (
                  <p className="student-muted" style={{ marginTop: 12 }}>
                    After creating your team, add teammates from HackMate AI — find them by CampusCode ID or scan their QR, then send an invite.
                  </p>
                )}
              </div>
            )}
          </div>

          <div className={`student-feature-card student-team-help-card ${hackathonCompleted ? "completed" : ""}`}>
            <span className="student-feature-label">HACKATHON STATE</span>
            {hackathonCompleted ? (
              <>
                <div className="student-team-mini-stamp">CAMPUSCODE<br />HACKATHON<br />COMPLETED ✓</div>
                <p>This hackathon is preserved as history. Team records remain read-only.</p>
              </>
            ) : (
              <>
                {isSoloEvent ? (
                  <>
                    <strong>INDIVIDUAL</strong><p>You participate alone in this event.</p>
                    <strong>TEAM NAME</strong><p>Your team name is for tracking only — it is used on your registration, portal, and submissions.</p>
                    <strong>NO MEMBERS</strong><p>Nobody else can join this entry. The event allows one participant per entry.</p>
                  </>
                ) : (
                  <>
                    <strong>CREATE</strong><p>The student who creates the team becomes the leader automatically.</p>
                    <strong>LEADER</strong><p>The leader can update or delete the team while it is BUILDING.</p>
                    <strong>MEMBER</strong><p>Members can leave the team while it is BUILDING.</p>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      ) : (
        <div className={`student-team-layout ${hackathonCompleted ? "student-team-completed-layout" : ""}`}>
          <div className="student-feature-card student-team-main-card">
            {hackathonCompleted && (
              <div className="student-completed-stamp" aria-label="CampusCode Hackathon Completed">
                <span>CAMPUSCODE</span>
                <strong>HACKATHON</strong>
                <b>COMPLETED ✓</b>
              </div>
            )}

            <div className="student-team-head">
              <div>
                <span className="student-feature-label">{hackathonCompleted ? "PAST TEAM / HISTORY" : isSoloEvent ? "INDIVIDUAL PARTICIPATION" : "CURRENT TEAM"}</span>
                <h2>{value(team.name, team.team_name)}</h2>
                <p>{getHackathonTitle(selectedRegistration)}</p>
              </div>
              <b className={`student-team-status ${hackathonCompleted ? "completed" : ""}`}>
                {hackathonCompleted ? "COMPLETED" : value(team.status, "BUILDING")}
              </b>
            </div>

            <div className="student-info-list">
              <div><span>{isSoloEvent ? "PARTICIPANT" : "TEAM LEADER"}</span><strong>{isLeader ? "YOU" : value(team.leader_name, team.leader?.name, "Team leader")}</strong></div>
              <div><span>{isSoloEvent ? "PARTICIPATION" : "MEMBERS"}</span><strong>{isSoloEvent ? "Individual" : members.length || value(team.member_count, 0)}</strong></div>
              <div><span>PROJECT</span><strong>{value(team.project_title, team.project?.title, "No project yet")}</strong></div>
            </div>

            <div className={`student-team-members ${justCreated ? "team-just-created" : ""}`}>
              <span className="student-feature-label">{isSoloEvent ? "PARTICIPANT" : "TEAM MEMBERS"}</span>
              {members.length ? members.map((member, index) => {
                const memberId = String(member.user_id || member.id || "");
                const memberIsLeader = memberId === leaderId || String(member.role || "").toUpperCase() === "LEADER";
                return (
                  <div className="student-member-row" key={member.id || member.user_id || member.name || index}>
                    <StudentAvatar name={value(member.name, "User")} size={40} />
                    <div>
                      <strong>{value(member.name, "User")}</strong>
                      <span>{memberIsLeader ? "LEADER" : "MEMBER"}</span>
                    </div>
                    {memberId === currentUserId && <b>YOU</b>}
                  </div>
                );
              }) : <p className="student-muted">No team members returned.</p>}
            </div>

            {!isSoloEvent && !hackathonCompleted && (
              <div style={{ borderTop: "1px solid #deded8", marginTop: 16, paddingTop: 16 }}>
                <span className="student-feature-label">ADD TEAMMATES</span>
                <h3 style={{ fontSize: 18, margin: "8px 0" }}>Do you want to add teammates?</h3>
                <p className="student-muted">Find them on HackMate AI by CampusCode ID or QR scan, then send an invite. They join once they accept.</p>
                {isLeader ? (
                  teamFull ? (
                    <p className="student-muted">Your team is full — cancel a pending invite on HackMate to free a seat.</p>
                  ) : (
                    onGoToHackMate && (
                      <button type="button" className="student-primary-btn" onClick={onGoToHackMate}>ADD TEAMMATES ON HACKMATE ↗</button>
                    )
                  )
                ) : (
                  <p className="student-muted">Only the team leader can add teammates — ask your leader to invite from HackMate AI.</p>
                )}
              </div>
            )}
          </div>

          {!hackathonCompleted && (
            <div className="student-feature-card student-team-next-card">
              <span className="student-feature-label">TEAM MANAGEMENT</span>
              <h3>{isSoloEvent ? "Entry controls" : isLeader ? "Leader controls" : "Member controls"}</h3>
              <p>
                {isSoloEvent
                  ? "This is your individual entry. Update the tracking name or delete the entry while it is BUILDING."
                  : isLeader
                  ? "You created this team, so you are the leader. Update or delete it while it is BUILDING."
                  : "You are a team member. You can leave the team while it is BUILDING."}
              </p>

              {isLeader && (
                <div className="student-team-control-form">
                  <label>{isSoloEvent ? "TEAM NAME (FOR TRACKING)" : "TEAM NAME"}</label>
                  <input
                    value={teamName}
                    onChange={(e) => setTeamName(e.target.value)}
                    disabled={!canModifyTeam || updating}
                    className="student-team-name-input"
                  />
                  <button
                    type="button"
                    className="student-primary-btn"
                    onClick={updateTeam}
                    disabled={!canModifyTeam || updating || !teamName.trim() || teamName.trim() === String(team.name || team.team_name || "").trim()}
                  >
                    {updating ? "UPDATING..." : "UPDATE TEAM ↗"}
                  </button>
                </div>
              )}

              <div className="student-team-danger-zone">
                <span className="student-feature-label">TEAM ACTION</span>
                {isLeader ? (
                  <>
                    <p>As leader, you cannot exit directly. Delete the team if you want to disband it.</p>
                    <button type="button" className="student-danger-btn" onClick={deleteTeam} disabled={deleting || !canModifyTeam}>
                      {deleting ? "DELETING TEAM..." : "DELETE TEAM"}
                    </button>
                  </>
                ) : (
                  <>
                    <p>Leaving removes you from this team. The team and other members remain unchanged.</p>
                    <button type="button" className="student-danger-btn" onClick={exitTeam} disabled={leaving || !canModifyTeam}>
                      {leaving ? "EXITING TEAM..." : "LEAVE TEAM"}
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {hackathonCompleted && (
            <div className="student-feature-card student-team-history-card">
              <span className="student-feature-label">03 / HISTORY</span>
              <h3>HACKATHON COMPLETED.</h3>
              <p>This team is now part of your CampusCode hackathon history. No create, update, leave, or delete controls are available.</p>
              <div className="student-history-lock">🔒 READ ONLY · TEAM HISTORY PRESERVED</div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function IdeaCheckAIPage() {
  const [idea, setIdea] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [error, setError] = useState("");

  const analyzeIdea = async () => {
    const description = idea.trim();
    if (description.length < 10) {
      setError("Enter at least 10 characters so IdeaCheck AI can analyze your idea.");
      return;
    }
    setLoading(true); setError(""); setResult(null);
    try {
      // Instant local result first, AI explanation fills in after.
      const response = await apiFetch("/ideacheck/check", {
        method: "POST",
        body: JSON.stringify({ project_description: description, local_only: true }),
      });
      setResult(response);
      setLoading(false);
      setAiLoading(true);
      try {
        const aiResponse = await apiFetch("/ideacheck/check/ai", {
          method: "POST",
          body: JSON.stringify({ project_description: description }),
        });
        setResult((current) => current ? { ...current, ai_analysis: aiResponse.ai_analysis } : current);
      } catch {
        setResult((current) => current ? { ...current, ai_analysis: { available: false, message: "AI explanation is temporarily unavailable. The similarity analysis is still available." } } : current);
      } finally { setAiLoading(false); }
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  };

  const similarity = result?.similarity_check || {};
  const evaluation = result?.idea_evaluation || {};
  const ai = result?.ai_analysis || {};
  const matched = similarity?.matched_project;
  const similarityScore = Number(similarity?.similarity_score || 0);
  const confidence = Number(ai?.confidence || 0);
  const aiAvailable = ai?.available !== false && Boolean(ai?.summary);

  return (
    <section className="ideacheck-page">
      <PageHeading
        eyebrow="CAMPUSCODE INTELLIGENCE / IDEACHECK"
        title="IDEACHECK AI."
        text="Check your idea against the CampusCode reference dataset, then get a Gemini-powered explanation and improvement plan."
      />

      <div className="ideacheck-hero-grid">
        <div className="ideacheck-input-card">
          <div className="ideacheck-card-head">
            <div><span className="student-feature-label">01 / YOUR IDEA</span><h2>WHAT ARE YOU BUILDING?</h2></div>
            <div className="ideacheck-ai-badge">GEMINI AI</div>
          </div>
          <textarea
            className="ideacheck-textarea"
            value={idea}
            onChange={(e) => setIdea(e.target.value.slice(0, 5000))}
            placeholder="Describe your project idea, the problem it solves, target users and the main features..."
            maxLength={5000}
          />
          <div className="ideacheck-input-footer">
            <span>{idea.length} / 5000</span>
            <button type="button" className="student-primary-btn ideacheck-analyze-btn" onClick={analyzeIdea} disabled={loading || aiLoading || idea.trim().length < 10}>
              {loading ? "CHECKING..." : aiLoading ? "AI EXPLANATION LOADING..." : "CHECK IDEA WITH AI ↗"}
            </button>
          </div>
          {error && <div className="student-inline-error">{error}</div>}
        </div>

        <div className="ideacheck-process-card">
          <span className="student-feature-label">HOW IT WORKS</span>
          <div className="ideacheck-process-step"><b>01</b><div><strong>DATASET CHECK</strong><span>Compares your idea against the CampusCode reference projects.</span></div></div>
          <div className="ideacheck-process-line" />
          <div className="ideacheck-process-step"><b>02</b><div><strong>SIMILARITY</strong><span>Calculates the strongest project similarity and identifies the matching reference.</span></div></div>
          <div className="ideacheck-process-line" />
          <div className="ideacheck-process-step"><b>03</b><div><strong>GEMINI AI</strong><span>Explains what is similar, what is different and how you can improve the idea.</span></div></div>
        </div>
      </div>

      {loading && <LoadingState label="IdeaCheck AI is analyzing your idea..." />}

      {result && !loading && (
        <div className="ideacheck-results">
          <div className="ideacheck-result-header">
            <div><span className="student-feature-label">02 / ANALYSIS COMPLETE</span><h2>YOUR IDEA REPORT.</h2></div>
            <div className={`ideacheck-verdict-pill ${String(ai?.ai_verdict || "").toLowerCase()}`}>{aiAvailable ? ai.ai_verdict : similarity.status}</div>
          </div>

          <div className="ideacheck-score-grid">
            <div className="ideacheck-score-card main"><span>SIMILARITY</span><strong>{similarityScore}%</strong><small>{similarity.status === "SIMILAR_FOUND" ? "Similar project found" : "No similar project found"}</small></div>
            <div className="ideacheck-score-card"><span>AI CONFIDENCE</span><strong>{aiAvailable ? `${confidence}%` : "—"}</strong><small>{aiAvailable ? value(ai.model_name, "Gemini") : aiLoading ? "AI loading..." : "AI temporarily unavailable"}</small></div>
            <div className="ideacheck-score-card"><span>IDEA SCORE</span><strong>{value(evaluation.overall, "—")}</strong><small>{value(evaluation.verdict, "Evaluation")}</small></div>
          </div>

          {matched && (
            <div className="ideacheck-match-card">
              <div><span className="student-feature-label">REFERENCE MATCH</span><h3>{value(matched.title, "Matched project")}</h3><p>{value(matched.description, "No project description available.")}</p></div>
              <div><span>CATEGORY</span><strong>{value(matched.category, "—")}</strong><span>TECHNOLOGY</span><strong>{value(matched.technology, "—")}</strong></div>
            </div>
          )}

          {aiAvailable ? (
            <>
              <div className="ideacheck-ai-summary"><span className="student-feature-label">GEMINI EXPLANATION</span><h3>{value(ai.summary)}</h3><p>{value(ai.similarity_explanation)}</p></div>
              <div className="ideacheck-ai-grid">
                <div className="ideacheck-ai-card"><span>WHAT MAKES IT DIFFERENT</span>{(ai.unique_points || []).map((item, index) => <div key={index}><b>+</b><p>{item}</p></div>)}</div>
                <div className="ideacheck-ai-card"><span>AI FEATURE SUGGESTIONS</span>{(ai.feature_suggestions || []).map((item, index) => <div key={index}><b>✦</b><p>{item}</p></div>)}</div>
                <div className="ideacheck-ai-card"><span>HOW TO IMPROVE</span>{(ai.improvement_suggestions || []).map((item, index) => <div key={index}><b>↗</b><p>{item}</p></div>)}</div>
                <div className="ideacheck-ai-card"><span>DIFFERENTIATION STRATEGY</span><p>{value(ai.differentiation_strategy)}</p></div>
              </div>
            </>
          ) : (
            <div className="ideacheck-ai-unavailable"><strong>{aiLoading || ai.pending ? "AI EXPLANATION LOADING..." : "AI EXPLANATION TEMPORARILY UNAVAILABLE"}</strong><span>{aiLoading || ai.pending ? "Your similarity result above is ready. Gemini explanation will appear here in a few seconds." : value(ai.message, "The dataset similarity result is still available. Try again in a moment.")}</span></div>
          )}

          <div className="ideacheck-evaluation-card">
            <div><span className="student-feature-label">LOCAL IDEA EVALUATION</span><strong>{value(evaluation.verdict, "—")}</strong></div>
            <div className="ideacheck-mini-scores"><span>TECH {value(evaluation.technology, "—")}</span><span>USAGE {value(evaluation.usage, "—")}</span><span>INNOVATION {value(evaluation.innovation, "—")}</span><span>PRACTICALITY {value(evaluation.practicality, "—")}</span><span>FEASIBILITY {value(evaluation.feasibility, "—")}</span></div>
          </div>
          <p className="ideacheck-disclaimer">{value(result.disclaimer)}</p>
        </div>
      )}

      {!result && !loading && <div className="ideacheck-empty"><div className="ideacheck-empty-icon">✦</div><strong>YOUR IDEA REPORT WILL APPEAR HERE</strong><span>Enter an idea above to run the CampusCode dataset check and Gemini AI analysis.</span></div>}
    </section>
  );
}

function StudentProjectPage({ setProject }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const load = async () => {
    setLoading(true); setError("");
    try {
      const teamResult = await apiFetch("/student/team");
      const team = teamResult?.team || teamResult?.data?.team || teamResult?.data;
      if (!team?.id) throw new Error("Create or join a team before creating a project.");
      const result = await apiFetch(`/projects/team/${team.id}`);
      const project = result?.project || result?.data || result;
      setData(project); setProject?.(project);
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);
  const update = (field, next) => setData((current) => ({ ...(current || {}), [field]: next }));
  const save = async () => {
    if (!data?.id) return;
    setSaving(true); setError(""); setMessage("");
    try {
      const result = await apiFetch(`/projects/${data.id}`, { method: "PUT", body: JSON.stringify(data) });
      const project = result?.project || result?.data || result;
      setData(project); setProject?.(project); setMessage("Project saved to the backend.");
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  };
  if (loading) return <LoadingState label="Loading your project..." />;
  if (error && !data) return <ErrorState message={error} retry={load} />;
  return (
    <section>
      <PageHeading eyebrow="BUILD / PROJECT" title="MY PROJECT." text="Project data is loaded and saved through the CampusCode API." />
      {error && <div className="student-inline-error">{error}</div>}
      {!data?.id ? <EmptyState title="NO PROJECT YET" text="No project exists for your team yet. Create one through the team project workflow." /> : (
        <div className="student-feature-card student-form-card">
          <input value={data.title || ""} onChange={(e) => update("title", e.target.value)} placeholder="Project title" />
          <input value={data.track || ""} onChange={(e) => update("track", e.target.value)} placeholder="Track" />
          <textarea rows={5} value={data.problem_statement || data.description || ""} onChange={(e) => update("problem_statement", e.target.value)} placeholder="Problem statement" />
          <textarea rows={5} value={data.solution || ""} onChange={(e) => update("solution", e.target.value)} placeholder="Solution" />
          <input value={data.github_url || ""} onChange={(e) => update("github_url", e.target.value)} placeholder="GitHub URL" />
          <input value={data.live_demo_url || data.demo || ""} onChange={(e) => update("live_demo_url", e.target.value)} placeholder="Live demo URL" />
          {message && <p className="student-inline-success">{message}</p>}
          <button className="student-primary-btn" disabled={saving} onClick={save}>{saving ? "SAVING..." : "SAVE PROJECT ↗"}</button>
        </div>
      )}
    </section>
  );
}


function AdaptionStudentCard({ hackathonId }) {
  const [state, setState] = useState(null);
  const [email, setEmail] = useState("");
  const [registered, setRegistered] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    apiFetch(`/hackathons/${encodeURIComponent(hackathonId)}/adaption/me`)
      .then((d) => { if (alive) { setState(d); setEmail(d.adaption_email || ""); setRegistered(Boolean(d.done)); } })
      .catch(() => { if (alive) setState({ hidden: true }); });
    return () => { alive = false; };
  }, [hackathonId]);
  if (!state || state.hidden || !state.is_openverse) return null;
  const team = state.team;
  const save = async () => {
    setSaving(true); setError("");
    try {
      const d = await apiFetch(`/hackathons/${encodeURIComponent(hackathonId)}/adaption/me`, {
        method: "POST",
        body: JSON.stringify({ adaption_email: email.trim(), adaption_registered: registered }),
      });
      setState((cur) => ({ ...cur, done: true, adaption_email: d.adaption_email, team: d.team }));
    } catch (e) { setError(e.message || "Could not save. Try again."); }
    finally { setSaving(false); }
  };
  return (
    <div className="adaption-r1-card">
      <div className="adaption-r1-head"><div className="adaption-r1-logos"><strong>adaption</strong><span>×</span><strong>CampusCode</strong></div><span className="adaption-r1-pill">{state.done ? "ADAPTION DONE ✓" : "REQUIRED FOR EVERY STUDENT"}</span></div>
      <div className="adaption-r1-body">
        <h3>{state.done ? "Adaption registration saved ✓" : <>Register on Adaption Labs, claim <mark>500 credits</mark></>}</h3>
        <p>{state.done
          ? <>Saved for <b>{state.adaption_email}</b>. Every teammate must do this individually — Round 1 submit unlocks only when the full team is done.</>
          : "Leader and every teammate must register individually. Round 1 submit unlocks only when your full team is done."}</p>
        {team && <p><b>Your team {team.name}:</b> {team.done}/{team.total} done{team.pending?.length ? <> — pending: <b>{team.pending.map((m) => m.name).join(", ")}</b></> : " — full team done ✓"}</p>}
        {!state.done && (<>
          <div className="adaption-r1-steps"><span><b>01</b> Open Adaption Labs</span><span><b>02</b> Create your account</span><span><b>03</b> Come back and save</span></div>
          <a className="adaption-r1-open" href="https://adaptionlabs.ai/app/auth/referral?ref=open-verse-26" target="_blank" rel="noreferrer">Open Adaption Labs ↗</a>
          <label>Adaption account email *</label>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={saving} placeholder="Email you used on Adaption Labs" />
          <label className="adaption-r1-check"><input type="checkbox" checked={registered} onChange={(e) => setRegistered(e.target.checked)} disabled={saving} /> I registered on Adaption Labs through the link above. *</label>
          {error && <p style={{ color: "#c0392b", fontWeight: 700 }}>{error}</p>}
          <button type="button" className="student-primary-btn" style={{ marginTop: 14 }} disabled={saving || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || !registered} onClick={save}>{saving ? "SAVING..." : "SAVE — DONE ✓"}</button>
        </>)}
      </div>
    </div>
  );
}

function AdaptionR1Card({hackathonId,email,setEmail,project,setProject,registered,setRegistered,disabled}) {
  const [savingAdaption,setSavingAdaption]=useState(false);
  const [savedEmail,setSavedEmail]=useState("");
  const [saveError,setSaveError]=useState("");
  const [pendingNames,setPendingNames]=useState(null);
  useEffect(() => {
    if (!hackathonId) return;
    let alive = true;
    apiFetch(`/hackathons/${encodeURIComponent(hackathonId)}/adaption/me`)
      .then((d) => {
        if (!alive) return;
        if (Array.isArray(d?.team?.pending)) setPendingNames(d.team.pending.map((m) => m.name).filter(Boolean));
        if (!d?.done) return;
        if (d.adaption_email) { setEmail(d.adaption_email); setSavedEmail(d.adaption_email.trim().toLowerCase()); }
        if (d.adaption_project_url) setProject(d.adaption_project_url);
        setRegistered(true);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [hackathonId]);
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const isSaved = Boolean(savedEmail) && savedEmail === email.trim().toLowerCase() && registered;
  const saveAdaption = async () => {
    if (!hackathonId || !emailValid || !registered) return;
    setSavingAdaption(true); setSaveError("");
    try {
      const d = await apiFetch(`/hackathons/${encodeURIComponent(hackathonId)}/adaption/me`, {
        method: "POST",
        body: JSON.stringify({ adaption_email: email.trim(), adaption_project_url: project.trim() || null, adaption_registered: registered }),
      });
      setSavedEmail(String(d.adaption_email || email.trim()).trim().toLowerCase());
      if (Array.isArray(d?.team?.pending)) setPendingNames(d.team.pending.map((m) => m.name).filter(Boolean));
    } catch (e) { setSaveError(e.message || "Could not save. Try again."); }
    finally { setSavingAdaption(false); }
  };
  return (<div className="adaption-r1-card">
    <div className="adaption-r1-head"><div className="adaption-r1-logos"><strong>adaption</strong><span>×</span><strong>CampusCode</strong></div><span className="adaption-r1-pill">{isSaved ? "ADAPTION DONE ✓" : "REQUIRED BEFORE SUBMIT"}</span></div>
    <div className="adaption-r1-body">
      <h3>Register on Adaption Labs, claim <mark>500 credits</mark></h3>
      <p>Official Partner benefit for OpenVerse &apos;26 teams. Register through the link below so your sign-up and credits are tracked. Every student saves their own Adaption email — teammates can save here without entering the problem statement.</p>
      {(pendingNames === null ? !isSaved : pendingNames.length > 0) && (
        <div className="adaption-pending-box">
          <strong>⚠ Adaption pending for your teammates</strong>
          <p>Registering on Adaption alone is not enough. Each teammate must login to CampusCode with their own account, open Round 1 and click <b>SAVE ADAPTION</b>. Leader can submit only after everyone shows completed.</p>
          {pendingNames?.length > 0 && <div className="adaption-pending-chips">{pendingNames.map((name) => <span key={name}>Pending: {name}</span>)}</div>}
        </div>
      )}
      <div className="adaption-green-box">
        <strong>How every teammate completes this</strong>
        <p><b>Step 1:</b> Register on Adaption through the link below and verify your email.</p>
        <p><b>Step 2:</b> Login to CampusCode with your own account.</p>
        <p><b>Step 3:</b> Enter your Adaption email here, tick the box and click SAVE ADAPTION.</p>
        <p className="adaption-login-example"><b>Teammate login example</b><br />Username: pavani@gmail.com<br />Password: pavani@gmail.com</p>
      </div>
      <div className="adaption-r1-steps"><span><b>01</b> Open Adaption Labs</span><span><b>02</b> Create your account</span><span><b>03</b> Come back and save</span></div>
      <a className="adaption-r1-open" href="https://adaptionlabs.ai/app/auth/referral?ref=open-verse-26" target="_blank" rel="noreferrer">Open Adaption Labs ↗</a>
      <label>Adaption account email *</label>
      <input type="email" value={email} onChange={(e)=>setEmail(e.target.value)} disabled={disabled || savingAdaption} placeholder="Email you used on Adaption Labs" />
      <label>Adaption project link (if created)</label>
      <input value={project} onChange={(e)=>setProject(e.target.value)} disabled={disabled || savingAdaption} placeholder="https://adaptionlabs.ai/..." />
      <label className="adaption-r1-check"><input type="checkbox" checked={registered} onChange={(e)=>setRegistered(e.target.checked)} disabled={disabled || savingAdaption} /> I registered on Adaption Labs through the link above. *</label>
      {saveError && <p style={{ color: "#c0392b", fontWeight: 700 }}>{saveError}</p>}
      {isSaved
        ? <p style={{ color: "#3d7a00", fontWeight: 800 }}>ADAPTION DONE ✓ Saved for {email.trim()}. This does not submit your problem statement.</p>
        : <button type="button" className="student-primary-btn" style={{ marginTop: 14 }} disabled={disabled || savingAdaption || !emailValid || !registered} onClick={saveAdaption}>{savingAdaption ? "SAVING..." : "SAVE ADAPTION"}</button>}
    </div></div>);
}

function StudentRoundOnePage() {
  const [items, setItems] = useState([]);
  const [selected, setSelected] = useSyncedHackathon();
  const [data, setData] = useState(null);
  const [statement, setStatement] = useState("");
  // v6.45 — demo-round fields (GitHub + live demo + optional
  // PDF + note for the organizer).
  const [github, setGithub] = useState("");
  const [demo, setDemo] = useState("");
  const [pdf, setPdf] = useState("");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [showAgreement, setShowAgreement] = useState(false);
  const [justSent, setJustSent] = useState(false);
  const [agreementAction, setAgreementAction] = useState("submit");
  const [leaderNote, setLeaderNote] = useState("");
  const [adaptionEmail,setAdaptionEmail]=useState(""); const [adaptionProject,setAdaptionProject]=useState(""); const [adaptionRegistered,setAdaptionRegistered]=useState(false);
  // Local snapshot of a just-completed submit. The server status refresh
  // can take a while on a cold backend, and until it lands the form stays
  // visible with no submitted state — so the submitted view renders from
  // this snapshot immediately, on every device.
  const [localSubmitted, setLocalSubmitted] = useState(null);

  const loadStatus = async (id) => {
    if (!id) return;
    setLoadingStatus(true); setError("");
    try {
      const result = await apiFetch(`/student/round1/hackathons/${id}`);
      // Keep the complete response. The backend returns
      // hackathon, round1, team and submission as sibling fields.
      setData(result);
      setLocalSubmitted(null);
      setStatement(result?.submission?.problem_statement || "");
      setGithub(result?.submission?.github_url || "");
      setDemo(result?.submission?.demo_url || "");
      setPdf(result?.submission?.pdf_url || "");
      setNote(result?.submission?.organizer_note || ""); setAdaptionEmail(result?.submission?.adaption_email||""); setAdaptionProject(result?.submission?.adaption_project_url||""); setAdaptionRegistered(Boolean(result?.submission?.adaption_registered));
      // Draft restore: if the team has no server submission yet, bring back
      // whatever was typed before a refresh, a crash, or a slow submit.
      if (!result?.submission) {
        try {
          const d = JSON.parse(localStorage.getItem(`campuscode-r1-draft-${id}`) || "null");
          if (d) {
            if (d.statement) setStatement(d.statement);
            if (d.github) setGithub(d.github);
            if (d.demo) setDemo(d.demo);
            if (d.pdf) setPdf(d.pdf);
            if (d.note) setNote(d.note);
          }
        } catch {}
      }
    } catch (err) { setData(null); setError(err.message || "Failed to fetch Round 1 status"); }
    finally { setLoadingStatus(false); }
  };

  useEffect(() => {
    apiFetch("/student/hackathons/my-hackathons").then((result) => {
      const list = dedupeHackathons(unwrapList(result, ["hackathons", "data"]));
      setItems(list); if (list[0]) setSelected(String(list[0].hackathon_id || list[0].id));
    }).catch((err) => setError(err.message)).finally(() => setLoading(false));
  }, []);
  const [hackathonTeams, setHackathonTeams] = useState([]);
  useEffect(() => {
    if (!selected) { setHackathonTeams([]); return; }
    let cancelled = false;
    apiFetch(`/hackathons/${encodeURIComponent(selected)}/teams`)
      .then((result) => { if (!cancelled) setHackathonTeams(unwrapList(result, ["teams", "data", "items"])); })
      .catch(() => { if (!cancelled) setHackathonTeams([]); });
    return () => { cancelled = true; };
  }, [selected]);
  useEffect(() => { setMessage(""); setLocalSubmitted(null); loadStatus(selected); }, [selected]);

  const hackathon = data?.hackathon || {};
  const round = data?.round || data?.round1 || {};
  const team = data?.team || null;
  const teamLabel = (() => {
    const base = value(team?.name, team?.team_name, "No team");
    const tid = String(team?.team_id || team?.id || "");
    if (!tid) return base;
    const mine = hackathonTeams.find((t) => String(t.id || t.team_id) === tid);
    const names = (mine?.members || []).map((m) => m.name).filter(Boolean);
    return names.length ? `${base} (${names.join(", ")})` : base;
  })();
  const organizerFeedback = data?.decision?.organizer_feedback || data?.decision?.feedback || "";
  // Prefer the just-submitted local snapshot over stale server data.
  const submission = localSubmitted || data?.submission || null;
  const currentRound = Number(hackathon.current_round ?? round.current_round ?? data?.current_round ?? 0);
  const roundStatus = String(round.status || "").toUpperCase();
  const roundCompleted = isRoundCompleted(data, 1) || isCompletedStatus(roundStatus);
  const hackathonCompleted = isCompletedRecord(hackathon) || Number(hackathon?.current_round) === 4;
  const accessible = !roundCompleted && !hackathonCompleted && (
    data?.accessible === true || round?.accessible === true || (roundStatus === "LIVE" && currentRound === 1)
  );
  const decisionValue = String(data?.decision?.decision || submission?.decision || submission?.status || "").toUpperCase();
  const isSelectedDecision = decisionValue === "SELECTED" || decisionValue === "SELECT";
  const isRejectedDecision = decisionValue === "REJECTED" || decisionValue === "REJECT";
  const isDecided = isSelectedDecision || isRejectedDecision;
  const submitted = submission?.status === "SUBMITTED" || isDecided;
  const pendingApproval = !isDecided && submission?.status === "PENDING_APPROVAL";
  const draft = submission?.status === "DRAFT";
  const currentUserId = (() => { try { return JSON.parse(localStorage.getItem("user") || "{}").id || ""; } catch { return ""; } })();
  const currentUserName = (() => { try { return JSON.parse(localStorage.getItem("user") || "{}").name || "You"; } catch { return "You"; } })();
  const isLeader = Boolean(team?.leader_id) && String(team.leader_id) === String(currentUserId);
  const canSubmit = accessible && Boolean(team) && !submitted && !pendingApproval && !isDecided && !saving;
  const isOpenVerse = /openverse/i.test(String(hackathon.title||""));
  const adaptionValid = !isOpenVerse || (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adaptionEmail.trim()) && adaptionRegistered);
  const adaptionCard = isOpenVerse ? <AdaptionR1Card hackathonId={selected} email={adaptionEmail} setEmail={setAdaptionEmail} project={adaptionProject} setProject={setAdaptionProject} registered={adaptionRegistered} setRegistered={setAdaptionRegistered} disabled={saving} /> : null;
  const submissionLabel = !submission ? "Not submitted" : submission.status === "PENDING_APPROVAL" ? "AWAITING LEADER APPROVAL" : submission.status === "DRAFT" ? "DRAFT — LEADER ASKED FOR CHANGES" : submission.status;
  // Draft autosave: every keystroke is kept in localStorage so a refresh,
  // a slow submit, or a closed tab never wipes the typed submission.
  const draftKey = selected ? `campuscode-r1-draft-${selected}` : "";
  useEffect(() => {
    if (!draftKey || submission) return;
    if (!statement && !github && !demo && !pdf && !note) return;
    try { localStorage.setItem(draftKey, JSON.stringify({ statement, github, demo, pdf, note })); } catch {}
  }, [statement, github, demo, pdf, note, draftKey, submission]);

  // v6.45 — demo rounds submit links, not a statement.
  const isDemo = round?.submission_type === "demo";
  const demoValid = Boolean(github.trim() && demo.trim());
  const demoDetails = (label) => (
    <div className="student-round-submitted-text">
      <span>{label}</span>
      <p><a href={submission?.github_url} target="_blank" rel="noreferrer">GitHub repository ↗</a></p>
      <p><a href={submission?.demo_url} target="_blank" rel="noreferrer">Live demo ↗</a></p>
      {submission?.pdf_url && (<p><a href={submission.pdf_url} target="_blank" rel="noreferrer">PDF ↗</a></p>)}
      <p><span>NOTE FOR ORGANIZER — </span>{submission?.organizer_note}</p>
    </div>
  );

  const doSubmit = async () => {
    if (!selected) return setError("Select a hackathon first.");
    if (!team) return setError("You must be part of a team before submitting Round 1.");
    const body = isDemo
      ? { github_url: github.trim(), demo_url: demo.trim(), pdf_url: pdf.trim() || null, organizer_note: note.trim(), adaption_email: adaptionEmail.trim(), adaption_project_url: adaptionProject.trim()||null, adaption_registered: adaptionRegistered }
      : { problem_statement: statement.trim(), adaption_email: adaptionEmail.trim(), adaption_project_url: adaptionProject.trim()||null, adaption_registered: adaptionRegistered };
    if (!isDemo && body.problem_statement.length < 20) return setError("Problem statement must contain at least 20 characters.");
    if (isDemo && !demoValid) return setError("GitHub link and live demo link are required.");
    if (!adaptionValid) return setError("Register on Adaption Labs and enter your Adaption account email to unlock submission.");
    // Snapshot of what was just sent, so the submitted view shows instantly.
    const snapshot = {
      status: isLeader ? "SUBMITTED" : "PENDING_APPROVAL",
      problem_statement: isDemo ? "" : statement.trim(),
      github_url: github.trim() || null,
      demo_url: demo.trim() || null,
      pdf_url: pdf.trim() || null,
      organizer_note: note.trim(),
      submitted_at: new Date().toISOString(),
      submitted_by_name: currentUserName,
    };
    setSaving(true); setError(""); setMessage("");
    try {
      const result = await apiFetch(`/student/round1/hackathons/${selected}/submit`, { method: "POST", body: JSON.stringify(body) });
      setMessage(result?.message || (isLeader ? (isDemo ? "Round 1 demo submitted successfully." : "Round 1 idea submitted successfully.") : (isDemo ? "Round 1 demo sent to your team leader for approval." : "Round 1 idea sent to your team leader for approval.")));
      setLocalSubmitted(snapshot);
      try { localStorage.removeItem(`campuscode-r1-draft-${selected}`); } catch {}
      setJustSent(true); setTimeout(() => setJustSent(false), 4000);
      await loadStatus(selected);
    } catch (err) {
      // A second click after a slow refresh used to show only an error toast.
      // If the server says it is already submitted, show the submitted state.
      if (/already submitted/i.test(err.message || "")) {
        setLocalSubmitted(snapshot);
        await loadStatus(selected);
      } else {
        setError(err.message || `Failed to submit Round 1 ${isDemo ? "demo" : "idea"}`);
      }
    }
    finally { setSaving(false); }
  };

  // Leader submits directly (agreement = final submission).
  // Member only proposes — the leader's approval is the submission.
  const handleSubmitClick = () => {
    if (isDecided || !canSubmit) return;
    if (isLeader) { setAgreementAction("submit"); setShowAgreement(true); }
    else doSubmit();
  };

  const approve = async () => {
    if (!selected) return setError("Select a hackathon first.");
    const body = isDemo
      ? { github_url: github.trim(), demo_url: demo.trim(), pdf_url: pdf.trim() || null, organizer_note: note.trim(), adaption_email: adaptionEmail.trim(), adaption_project_url: adaptionProject.trim()||null, adaption_registered: adaptionRegistered }
      : { problem_statement: statement.trim(), adaption_email: adaptionEmail.trim(), adaption_project_url: adaptionProject.trim()||null, adaption_registered: adaptionRegistered };
    if (!isDemo && body.problem_statement.length < 20) return setError("Problem statement must contain at least 20 characters.");
    if (isDemo && !demoValid) return setError("GitHub link and live demo link are required.");
    if (!adaptionValid) return setError("Register on Adaption Labs and enter your Adaption account email to unlock submission.");
    const snapshot = {
      status: "SUBMITTED",
      problem_statement: isDemo ? "" : statement.trim(),
      github_url: github.trim() || null,
      demo_url: demo.trim() || null,
      pdf_url: pdf.trim() || null,
      organizer_note: note.trim(),
      submitted_at: new Date().toISOString(),
      submitted_by_name: currentUserName,
    };
    setSaving(true); setError(""); setMessage("");
    try {
      await apiFetch(`/student/round1/hackathons/${selected}/approve`, { method: "POST", body: JSON.stringify(body) });
      setMessage(isDemo ? "Round 1 demo approved and submitted." : "Round 1 idea approved and submitted.");
      setLocalSubmitted(snapshot);
      try { localStorage.removeItem(`campuscode-r1-draft-${selected}`); } catch {}
      setJustSent(true); setTimeout(() => setJustSent(false), 4000);
      await loadStatus(selected);
    } catch (err) {
      if (/already submitted/i.test(err.message || "")) {
        setLocalSubmitted(snapshot);
        await loadStatus(selected);
      } else {
        setError(err.message || "Failed to approve Round 1 proposal");
      }
    }
    finally { setSaving(false); }
  };

  const reject = async () => {
    if (!selected) return setError("Select a hackathon first.");
    setSaving(true); setError(""); setMessage("");
    try {
      await apiFetch(`/student/round1/hackathons/${selected}/reject`, { method: "POST", body: JSON.stringify({ note: leaderNote.trim() }) });
      setMessage("Proposal sent back for changes.");
      setLeaderNote("");
      await loadStatus(selected);
    } catch (err) { setError(err.message || "Failed to reject Round 1 proposal"); }
    finally { setSaving(false); }
  };

  if (loading) return <LoadingState label="Loading Round 1..." />;
  return (
    <section>
      <PageHeading eyebrow="BUILD / ROUND 01" title={isDemo ? "DEMO LINKS." : "PROBLEM STATEMENT."} text={isDemo ? "Share your demo links when Round 1 is live." : "Submit your team's problem statement when Round 1 is live."} />
      {justSent && (<div className="r1-plane-strip" aria-hidden="true"><span className="r1-plane-trail" /><span className="r1-plane"><svg width="30" height="30" viewBox="0 0 24 24" fill="#111"><path d="M2 12L22 2l-8 20-2.5-8.5z" /></svg></span><span className="r1-plane-sent">SENT ↗</span></div>)}
      {error && <div className="student-inline-error">{error}</div>}
      {message && <div className="student-inline-success">{message}</div>}
      <div className={`student-feature-grid student-round-workspace ${roundCompleted || hackathonCompleted ? "student-round-completed-workspace" : ""}`}>
        <div className="student-feature-card student-round-status-card">
          {(roundCompleted || hackathonCompleted) && <CompletionStamp round={hackathonCompleted ? null : 1} />}
          <span className="student-feature-label">HACKATHON WORKSPACE</span>
          <h2>{value(hackathon.title, "Hackathon")}</h2>
          <div className="student-round-status-row"><span className={`student-round-status ${roundStatus === "LIVE" ? "live" : ""}`}>{roundStatus || "NOT AVAILABLE"}</span><span>{currentRound ? `CURRENT ROUND ${currentRound}` : "ROUND STATUS"}</span></div>
          <StudentHackathonSelector value={selected} onChange={setSelected} items={items} />
          {loadingStatus ? <LoadingState label="Loading round status..." /> : <div className="student-info-list"><div><span>TEAM</span><strong>{teamLabel}</strong></div><div><span>SUBMISSION</span><strong>{submissionLabel}</strong></div><div><span>DECISION</span><strong>{value(data?.decision?.decision, "Pending")}</strong></div><div><span>SCORE</span><strong>{value(data?.decision?.score != null ? `${data.decision.score} / 100` : "Not scored")}</strong></div>{organizerFeedback ? <div><span>FEEDBACK</span><strong>{organizerFeedback}</strong></div> : null}</div>}
        </div>
        <div className="student-feature-card student-round-form-card">
          <div className="student-feature-card-head"><div><span className="student-feature-label">ROUND 1 SUBMISSION</span><h2>{isDemo ? "Share your demo" : "What are you solving?"}</h2><p>{isDemo ? "Paste your GitHub repo, live demo link, optional PDF, and a note for the organizer." : "Explain the problem, who experiences it, and what your team plans to solve."}</p></div><div className="student-feature-icon"><Send size={18} /></div></div>
          {!team ? <div className="student-round-notice warning"><strong>TEAM REQUIRED</strong><span>Create or join a team before submitting Round 1.</span></div> : submitted ? (<div className="student-round-submitted-wrap"><div className="student-round-submitted"><CheckCircle2 size={18} /><div><strong>{isSelectedDecision ? "SELECTED FOR ROUND 2" : isRejectedDecision ? "ROUND 1 DECIDED" : "SUBMITTED SUCCESSFULLY"}</strong><span>{isSelectedDecision ? "Your team is selected. Round 1 submission is closed." : isRejectedDecision ? "Your Round 1 decision is final. Submission is closed." : submission.status || "SUBMITTED"}</span></div></div><div className="student-round-submitted-details"><div className="student-round-submitted-meta"><span>SUBMITTED BY</span><strong>{value(submission.submitted_by_name, "A teammate")}</strong></div><div className="student-round-submitted-meta"><span>SUBMITTED ON</span><strong>{formatDate(submission.submitted_at)}</strong></div>{isDemo ? demoDetails("DEMO LINKS — VISIBLE TO THE WHOLE TEAM") : (<div className="student-round-submitted-text"><span>PROBLEM STATEMENT — VISIBLE TO THE WHOLE TEAM</span><p>{submission.problem_statement}</p></div>)}</div></div>) : pendingApproval ? (isLeader ? (<div className="student-round-approval"><div className="student-round-approval-head"><strong>AWAITING YOUR APPROVAL</strong><span>Proposed by {value(submission.submitted_by_name, "a teammate")} — review it, edit if needed, then approve. Your approval submits it officially.</span></div>{isDemo ? (<><div className="student-form-label-row"><label>GITHUB LINK *</label></div><input value={github} onChange={(e) => setGithub(e.target.value)} disabled={saving} placeholder="GitHub repository URL" /><div className="student-form-label-row"><label>LIVE DEMO LINK *</label></div><input value={demo} onChange={(e) => setDemo(e.target.value)} disabled={saving} placeholder="Live demo URL" /><div className="student-form-label-row"><label>PDF URL (OPTIONAL)</label></div><input value={pdf} onChange={(e) => setPdf(e.target.value)} disabled={saving} placeholder="Google Drive PDF URL (optional)" /><div className="student-form-label-row"><label>NOTE FOR ORGANIZER <span>(OPTIONAL)</span></label></div><textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, 1000))} rows={3} maxLength={1000} disabled={saving} placeholder="What did your team build?" /></>) : (<><div className="student-form-label-row"><label>PROBLEM STATEMENT *</label><span>{statement.length} / 5000</span></div><textarea value={statement} onChange={(e) => setStatement(e.target.value.slice(0, 5000))} rows={10} maxLength={5000} disabled={saving} /></>)}{adaptionCard}<div className="student-round-approval-actions"><button className="student-primary-btn" disabled={saving || !adaptionValid || (isDemo ? !demoValid : statement.trim().length < 20)} onClick={() => { setAgreementAction("approve"); setShowAgreement(true); }}>{saving ? "APPROVING..." : "APPROVE & SUBMIT ↗"}</button></div><div className="student-round-reject"><div className="student-form-label-row"><label>NOTE FOR YOUR TEAM (OPTIONAL)</label></div><textarea value={leaderNote} onChange={(e) => setLeaderNote(e.target.value.slice(0, 1000))} rows={3} maxLength={1000} disabled={saving} placeholder="What should they change?" /><button className="student-outline-btn" disabled={saving} onClick={reject}>SEND BACK FOR CHANGES</button></div></div>) : (<div className="student-round-waiting"><div className="student-round-submitted"><CheckCircle2 size={18} /><div><strong>AWAITING LEADER APPROVAL</strong><span>Proposed by {value(submission.submitted_by_name, "a teammate")}</span></div></div><div className="student-round-submitted-details">{isDemo ? demoDetails("PROPOSED DEMO LINKS — VISIBLE TO THE WHOLE TEAM") : (<div className="student-round-submitted-text"><span>PROPOSED PROBLEM STATEMENT — VISIBLE TO THE WHOLE TEAM</span><p>{submission.problem_statement}</p></div>)}</div></div>)) : roundCompleted || hackathonCompleted ? <div className="student-round-notice student-round-completed-notice"><strong>{hackathonCompleted ? "HACKATHON COMPLETED" : "ROUND 1 COMPLETED"}</strong><span>{hackathonCompleted ? "This hackathon has finished. Round 1 is now read-only." : "Round 1 has been completed. New submissions are closed."}</span></div> : !accessible ? <RoundLock round={1} reason={round.reason === "ROUND_COMPLETED" ? "Round 1 has been completed." : "The organizer has not opened Round 1 yet."} /> : (
            <div className="student-round-form">{draft && submission.leader_note ? <div className="student-round-leader-note"><strong>LEADER ASKED FOR CHANGES</strong><span>{submission.leader_note}</span></div> : null}{isDemo ? (<><div className="student-form-label-row"><label>GITHUB LINK *</label></div><input value={github} onChange={(e) => setGithub(e.target.value)} disabled={!canSubmit} placeholder="GitHub repository URL" /><div className="student-form-label-row"><label>LIVE DEMO LINK *</label></div><input value={demo} onChange={(e) => setDemo(e.target.value)} disabled={!canSubmit} placeholder="Live demo URL" /><div className="student-form-label-row"><label>PDF URL (OPTIONAL)</label></div><input value={pdf} onChange={(e) => setPdf(e.target.value)} disabled={!canSubmit} placeholder="Google Drive PDF URL (optional)" /><div className="student-form-label-row"><label>NOTE FOR ORGANIZER <span>(OPTIONAL)</span></label></div><textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, 1000))} rows={3} maxLength={1000} disabled={!canSubmit} placeholder="What did your team build?" />{adaptionCard}<div className="student-form-actions"><span>{isLeader ? "Once submitted, your team cannot submit Round 1 again." : "Your leader reviews it before it becomes official."}</span><button className="student-primary-btn" disabled={!canSubmit || !adaptionValid || !demoValid} onClick={handleSubmitClick}>{saving ? "SUBMITTING..." : isLeader ? "SUBMIT ROUND 1 ↗" : "SEND TO LEADER FOR APPROVAL ↗"}</button></div>{saving && <div className="student-round-notice"><strong>SUBMITTING — PLEASE WAIT</strong><span>This can take up to a minute. Don't refresh or close the page — your draft is saved.</span></div>}</>) : (<><div className="student-form-label-row"><label>PROBLEM STATEMENT *</label><span>{statement.length} / 5000</span></div><textarea value={statement} onChange={(e) => setStatement(e.target.value.slice(0, 5000))} rows={10} maxLength={5000} disabled={!canSubmit} placeholder="Example: Students struggle to discover relevant hackathons and form teams with complementary skills..." />{adaptionCard}<div className="student-form-actions"><span>{isLeader ? "Minimum 20 characters. Once submitted, your team cannot submit Round 1 again." : "Minimum 20 characters. Your leader reviews it before it becomes official."}</span><button className="student-primary-btn" disabled={!canSubmit || !adaptionValid || statement.trim().length < 20} onClick={handleSubmitClick}>{saving ? "SUBMITTING..." : isLeader ? "SUBMIT ROUND 1 ↗" : "SEND TO LEADER FOR APPROVAL ↗"}</button></div>{saving && <div className="student-round-notice"><strong>SUBMITTING — PLEASE WAIT</strong><span>This can take up to a minute. Don't refresh or close the page — your draft is saved.</span></div>}</>)}</div>
          )}
        </div>
      </div>
      <ParticipantAgreementModal open={showAgreement && !isDecided} hackathonName={value(hackathon.title, "Hackathon")} accepted={false} onClose={() => setShowAgreement(false)} onAccept={() => { setShowAgreement(false); agreementAction === "approve" ? approve() : doSubmit(); }} />
    </section>
  );
}

function StudentRoundTwoPage() {
  const [items, setItems] = useState([]);
  const [selected, setSelected] = useSyncedHackathon();
  const [data, setData] = useState(null);
  const [github, setGithub] = useState("");
  const [pdf, setPdf] = useState("");
  // v6.45 — same demo fields as a demo Round 1.
  const [demo, setDemo] = useState("");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadStatus = async (id) => {
    if (!id) return;

    setLoadingStatus(true);
    setError("");

    try {
      const result = await apiFetch(
        `/student/round2/hackathons/${id}`
      );

      const payload = result;

      setData(payload);
      setGithub(
        payload?.submission?.github_url || ""
      );
      setPdf(
        payload?.submission?.pdf_url || ""
      );
      setDemo(
        payload?.submission?.demo_url || ""
      );
      setNote(
        payload?.submission?.organizer_note || ""
      );
      // Draft restore: if the team has no server submission yet, bring back
      // whatever was typed before a refresh, a crash, or a slow submit.
      if (!payload?.submission) {
        try {
          const d = JSON.parse(localStorage.getItem(`campuscode-r2-draft-${id}`) || "null");
          if (d) {
            if (d.github) setGithub(d.github);
            if (d.pdf) setPdf(d.pdf);
            if (d.demo) setDemo(d.demo);
            if (d.note) setNote(d.note);
          }
        } catch {}
      }
    } catch (err) {
      setData(null);
      setError(
        err.message ||
          "Failed to fetch Round 2 status"
      );
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    apiFetch(
      "/student/hackathons/my-hackathons"
    )
      .then((result) => {
        const list = dedupeHackathons(
          unwrapList(result, [
            "hackathons",
            "data",
          ])
        );

        setItems(list);

        if (list[0]) {
          setSelected(
            String(
              list[0].hackathon_id ||
                list[0].id
            )
          );
        }
      })
      .catch((err) =>
        setError(err.message)
      )
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    setMessage("");
    loadStatus(selected);
  }, [selected]);

  const submission =
    data?.submission || null;

  // Draft autosave: every keystroke is kept in localStorage so a refresh,
  // a slow submit, or a closed tab never wipes the typed submission.
  const draftKey = selected ? `campuscode-r2-draft-${selected}` : "";
  useEffect(() => {
    if (!draftKey || submission) return;
    if (!github && !pdf && !demo && !note) return;
    try { localStorage.setItem(draftKey, JSON.stringify({ github, pdf, demo, note })); } catch {}
  }, [github, pdf, demo, note, draftKey, submission]);

  const roundRecord =
    getRoundRecord(data, 2);

  const roundStatus = String(
    roundRecord?.status ||
      data?.round_status ||
      ""
  ).toUpperCase();

  const roundCompleted =
    isRoundCompleted(data, 2) ||
    isCompletedStatus(roundStatus);

  const hackathonCompleted =
    isCompletedRecord(
      data?.hackathon
    ) ||
    Number(
      data?.hackathon?.current_round
    ) === 4;

  const accessible =
    !roundCompleted &&
    !hackathonCompleted &&
    data?.accessible === true;

  const submitted =
    Boolean(submission);

  const submit = async () => {
    if (!selected) {
      return setError(
        "Select a hackathon first."
      );
    }

    /*
     * Only the Google Drive PPT/PDF link is required.
     * GitHub + live demo were removed from the R2 UI (v6.65);
     * note for the organizer is optional.
     */
    if (!pdf.trim()) {
      return setError(
        "PDF link is required."
      );
    }

    setSaving(true);
    setError("");
    setMessage("");

    try {
      const result = await apiFetch(
        `/student/round2/hackathons/${selected}/submit`,
        {
          method: "POST",
          body: JSON.stringify({
            github_url:
              github.trim(),
            demo_url:
              demo.trim(),
            pdf_url: pdf.trim() || null,
            organizer_note:
              note.trim(),
          }),
        }
      );

      if (result?.submission) {
        setData((current) => ({
          ...(current || {}),
          submission:
            result.submission,
        }));
      }

      setMessage(
        "Round 2 project submitted successfully."
      );
      try { localStorage.removeItem(`campuscode-r2-draft-${selected}`); } catch {}

      await loadStatus(selected);
    } catch (err) {
      setError(
        err.message ||
          "Failed to submit Round 2"
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <LoadingState
        label="Loading Round 2..."
      />
    );
  }

  return (
    <section>
      <PageHeading
        eyebrow="BUILD / ROUND 02"
        title="PROJECT SUBMISSION."
        text="Submit your PPT or PDF when Round 2 is live. Upload it to Google Drive and paste the shareable link. Note for the organizer is optional. AI-made PDFs or PPTs are not acceptable."
      />

      {error && (
        <div className="student-inline-error">
          {error}
        </div>
      )}

      {message && (
        <div className="student-inline-success">
          {message}
        </div>
      )}

      <div
        className={`student-feature-grid student-round-workspace ${
          roundCompleted ||
          hackathonCompleted
            ? "student-round-completed-workspace"
            : ""
        }`}
      >
        <div className="student-feature-card student-round-status-card">
          {(roundCompleted ||
            hackathonCompleted) && (
            <CompletionStamp
              round={
                hackathonCompleted
                  ? null
                  : 2
              }
            />
          )}

          <span className="student-feature-label">
            ROUND 2 STATUS
          </span>

          <StudentHackathonSelector
            value={selected}
            onChange={setSelected}
            items={items}
          />

          {loadingStatus ? (
            <LoadingState
              label="Loading round status..."
            />
          ) : (
            <div className="student-info-list">
              <div>
                <span>
                  ROUND 2 ACCESS
                </span>

                <strong>
                  {roundCompleted
                    ? "COMPLETED"
                    : accessible
                    ? "OPEN"
                    : value(
                        data?.message,
                        "LOCKED"
                      )}
                </strong>
              </div>

              <div>
                <span>
                  SUBMISSION
                </span>

                <strong>
                  {value(
                    submission?.status,
                    "Not submitted"
                  )}
                </strong>
              </div>

              <div>
                <span>
                  DECISION
                </span>

                <strong>
                  {value(
                    data?.decision?.decision,
                    "Pending"
                  )}
                </strong>
              </div>

              <div>
                <span>
                  SCORE
                </span>

                <strong>
                  {value(
                    data?.decision?.score != null
                      ? `${data.decision.score} / 100`
                      : "Not scored"
                  )}
                </strong>
              </div>
{data?.decision?.organizer_feedback ? (
              <div>
                <span>
                  FEEDBACK
                </span>

                <strong>
                  {data.decision.organizer_feedback}
                </strong>
              </div>
              ) : null}

            </div>
          )}
        </div>

        <div className="student-feature-card student-round-form-card">
          <div className="student-feature-card-head">
            <div>
              <span className="student-feature-label">
                IMPLEMENTATION
              </span>

              <h2>
                Submit your project
              </h2>

              <p>
                Google Drive link (PPT or PDF) is required. Note for
                the organizer is optional. AI-made PDFs or PPTs are
                not acceptable.
              </p>
            </div>

            <div className="student-feature-icon">
              <FolderGit2 size={18} />
            </div>
          </div>

          {submitted ? (
            <div className="student-round-submitted">
              <CheckCircle2 size={18} />

              <div>
                <strong>
                  ROUND 2 SUBMITTED
                </strong>

                <span>
                  {submission.status ||
                    "SUBMITTED"}
                </span>
              </div>
            </div>
          ) : roundCompleted ||
            hackathonCompleted ? (
            <div className="student-round-notice student-round-completed-notice">
              <strong>
                {hackathonCompleted
                  ? "HACKATHON COMPLETED"
                  : "ROUND 2 COMPLETED"}
              </strong>

              <span>
                {hackathonCompleted
                  ? "This hackathon has finished. Round 2 is now read-only."
                  : "Round 2 has been completed. New submissions are closed."}
              </span>
            </div>
          ) : !accessible ? (
            <RoundLock round={2} reason="Your Round 1 team decision must be selected and Round 2 must be active." />
          ) : (
            <div className="student-round-form">

              {/* REQUIRED DRIVE LINK (PPT or PDF) */}
              <label>
                GOOGLE DRIVE PPT / PDF URL{" "}
                <span className="student-required-mark">
                  *
                </span>
              </label>

              <div className="student-input-icon">
                <ExternalLink size={15} />

                <input
                  value={pdf}
                  onChange={(e) =>
                    setPdf(
                      e.target.value
                    )
                  }
                  placeholder="https://drive.google.com/file/d/.../view"
                />
              </div>

              {/* OPTIONAL NOTE FOR ORGANIZER */}
              <label>
                NOTE FOR ORGANIZER{" "}
                <span>(OPTIONAL)</span>
              </label>

              <textarea
                rows={3}
                maxLength={1000}
                value={note}
                onChange={(e) =>
                  setNote(
                    e.target.value.slice(0, 1000)
                  )
                }
                placeholder="What did your team build?"
              />

              <button
                className="student-primary-btn"
                disabled={
                  saving ||
                  !pdf.trim()
                }
                onClick={submit}
              >
                {saving
                  ? "SUBMITTING..."
                  : "SUBMIT ROUND 2 ↗"}
              </button>
              {saving && <div className="student-round-notice"><strong>SUBMITTING — PLEASE WAIT</strong><span>This can take up to a minute. Don't refresh or close the page — your draft is saved.</span></div>}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function StudentRoundThreePage() {
  const [items, setItems] = useState([]); const [selected, setSelected] = useSyncedHackathon(); const [data, setData] = useState(null); const [drive, setDrive] = useState(""); const [github, setGithub] = useState(""); const [demo, setDemo] = useState(""); const [note, setNote] = useState(""); const [loading, setLoading] = useState(true); const [loadingStatus, setLoadingStatus] = useState(false); const [saving, setSaving] = useState(false); const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const [hackathonTeams, setHackathonTeams] = useState([]);
  useEffect(() => {
    if (!selected) { setHackathonTeams([]); return; }
    let cancelled = false;
    apiFetch(`/hackathons/${encodeURIComponent(selected)}/teams`)
      .then((result) => { if (!cancelled) setHackathonTeams(unwrapList(result, ["teams", "data", "items"])); })
      .catch(() => { if (!cancelled) setHackathonTeams([]); });
    return () => { cancelled = true; };
  }, [selected]);
  const loadStatus = async (id) => { if (!id) return; setLoadingStatus(true); setError(""); try { const result = await apiFetch(`/student/round3/hackathons/${id}`); const payload = result?.round3 || result?.data || result; setData({ ...payload, team: result?.team || payload?.team || null, round2: result?.round2 || payload?.round2 }); setDrive(payload?.submission?.pdf_url || ""); setGithub(payload?.submission?.github_url || ""); setDemo(payload?.submission?.demo_url || ""); setNote(payload?.submission?.organizer_note || ""); if (!payload?.submission) { try { const d = JSON.parse(localStorage.getItem(`campuscode-r3-draft-${id}`) || "null"); if (d) { if (d.drive) setDrive(d.drive); if (d.github) setGithub(d.github); if (d.demo) setDemo(d.demo); if (d.note) setNote(d.note); } } catch {} } } catch (err) { setData(null); setError(err.message || "Failed to fetch Round 3 status"); } finally { setLoadingStatus(false); } };
  useEffect(() => { apiFetch("/student/hackathons/my-hackathons").then((result) => { const list = dedupeHackathons(unwrapList(result, ["hackathons", "data"])); setItems(list); if (list[0]) setSelected(String(list[0].hackathon_id || list[0].id)); }).catch((err) => setError(err.message)).finally(() => setLoading(false)); }, []);
  useEffect(() => { setMessage(""); loadStatus(selected); }, [selected]);
  const submission = data?.submission || null;
  const team = data?.team || null;
  const teamName = value(team?.name, team?.team_name, "No team");
  const memberNames = (() => {
    const tid = String(team?.team_id || team?.id || "");
    if (!tid) return [];
    const mine = hackathonTeams.find((t) => String(t.id || t.team_id) === tid);
    return (mine?.members || []).map((m) => m.name).filter(Boolean);
  })();
  const organizerFeedback = submission?.organizer_feedback || data?.organizer_feedback || "";
  const draftKey = selected ? `campuscode-r3-draft-${selected}` : "";
  useEffect(() => { if (!draftKey || submission) return; if (!drive && !github && !demo && !note) return; try { localStorage.setItem(draftKey, JSON.stringify({ drive, github, demo, note })); } catch {} }, [drive, github, demo, note, draftKey, submission]);
  const roundRecord = getRoundRecord(data, 3);
  const roundStatus = String(roundRecord?.status || data?.round_status || "").toUpperCase();
  const roundCompleted = isRoundCompleted(data, 3) || isCompletedStatus(roundStatus);
  const hackathonCompleted = isCompletedRecord(data?.hackathon) || Number(data?.hackathon?.current_round) === 4;
  const accessible = !roundCompleted && !hackathonCompleted && data?.accessible === true;
  const submitted = Boolean(submission);
  const submit = async () => { if (!selected) return setError("Select a hackathon first."); setSaving(true); setError(""); setMessage(""); try { const result = await apiFetch(`/student/round3/hackathons/${selected}/submit`, { method: "POST", body: JSON.stringify({ pdf_url: drive.trim() || null, github_url: github.trim() || null, demo_url: demo.trim() || null, organizer_note: note.trim() }) }); if (result?.submission) setData((current) => ({ ...(current || {}), submission: result.submission })); setMessage("Round 3 final submission sent successfully."); try { localStorage.removeItem(`campuscode-r3-draft-${selected}`); } catch {} await loadStatus(selected); } catch (err) { setError(err.message || "Failed to submit Round 3"); } finally { setSaving(false); } };
  if (loading) return <LoadingState label="Loading Round 3..." />;
  return <section><PageHeading eyebrow="BUILD / ROUND 03" title="FINAL SUBMISSION." text="Upload your demo video, project report and any additional project information in one Google Drive folder, then share the folder link below. Make sure anyone with the link can open it." />{error && <div className="student-inline-error">{error}</div>}{message && <div className="student-inline-success">{message}</div>}<div className={`student-feature-grid student-round-workspace ${roundCompleted || hackathonCompleted ? "student-round-completed-workspace" : ""}`}><div className="student-feature-card student-round-status-card">{(roundCompleted || hackathonCompleted) && <CompletionStamp round={hackathonCompleted ? null : 3} />}<span className="student-feature-label">FINAL ROUND STATUS</span><StudentHackathonSelector value={selected} onChange={setSelected} items={items}/>{loadingStatus ? <LoadingState label="Loading round status..." /> : <div className="student-info-list"><div><span>TEAM NAME</span><strong>{teamName}</strong></div><div><span>TEAM MEMBERS</span><strong>{memberNames.length ? memberNames.join(", ") : "—"}</strong></div><div><span>ROUND 3 ACCESS</span><strong>{roundCompleted ? "COMPLETED" : accessible ? "OPEN" : value(data?.message, "LOCKED")}</strong></div><div><span>SUBMISSION</span><strong>{value(submission?.status, "Not submitted")}</strong></div><div><span>SCORE</span><strong>{value(submission?.score, data?.score, "Not scored")}</strong></div><div><span>DECISION</span><strong>{value(submission?.decision, data?.decision?.decision, "Pending")}</strong></div>{organizerFeedback ? <div><span>FEEDBACK</span><strong>{organizerFeedback}</strong></div> : null}</div>}</div><div className="student-feature-card student-round-form-card"><div className="student-feature-card-head"><div><span className="student-feature-label">FINAL BUILD</span><h2>Ship the final project</h2><p>Submit your Drive folder, GitHub, live demo and note.</p></div><div className="student-feature-icon"><Terminal size={18}/></div></div>{submitted ? <div className="student-round-submitted"><CheckCircle2 size={18}/><div><strong>FINAL SUBMISSION RECEIVED</strong><span>{submission.status || "SUBMITTED"}</span></div></div> : roundCompleted || hackathonCompleted ? <div className="student-round-notice student-round-completed-notice"><strong>HACKATHON COMPLETED</strong><span>All three rounds are finished. This hackathon is now read-only.</span></div> : !accessible ? <RoundLock round={3} reason={value(data?.message, "Your team must be selected from Round 2 and Round 3 must be opened by the organizer.")} /> : <div className="student-round-form"><label>GOOGLE DRIVE FOLDER URL</label><div className="student-input-icon"><LinkIcon size={15}/><input value={drive} onChange={(e)=>setDrive(e.target.value)} placeholder="https://drive.google.com/drive/folders/..."/></div><p>Add your demo video, project report and any additional information inside this Drive folder. Set sharing to anyone with the link.</p><label>GITHUB REPOSITORY URL</label><div className="student-input-icon"><LinkIcon size={15}/><input value={github} onChange={(e)=>setGithub(e.target.value)} placeholder="https://github.com/username/project"/></div><label>LIVE DEMO URL</label><div className="student-input-icon"><ExternalLink size={15}/><input value={demo} onChange={(e)=>setDemo(e.target.value)} placeholder="https://your-project.vercel.app"/></div><label>NOTE FOR ORGANIZER</label><textarea rows={3} maxLength={1000} value={note} onChange={(e)=>setNote(e.target.value.slice(0,1000))} placeholder="Any additional information for the organizer..." /><button className="student-primary-btn" disabled={saving || !drive.trim()} onClick={submit}>{saving ? "SUBMITTING..." : "SUBMIT FINAL PROJECT ↗"}</button>{saving && <div className="student-round-notice"><strong>SUBMITTING — PLEASE WAIT</strong><span>This can take up to a minute. Don't refresh or close the page — your draft is saved.</span></div>}</div>}</div></div></section>;
}

function StudentSubmissionsPage({ project }) {
  const [submission, setSubmission] = useState(null); const [loading, setLoading] = useState(true); const [submitting, setSubmitting] = useState(false); const [error, setError] = useState("");
  const load = async () => { if (!project?.id) { setLoading(false); return; } try { const result = await apiFetch(`/submissions/projects/${project.id}`); setSubmission(result?.submission || result?.data || null); } catch (err) { setError(err.message); } finally { setLoading(false); } };
  useEffect(() => { load(); }, [project?.id]);
  const submit = async () => { if (!project?.id) return; setSubmitting(true); setError(""); try { const result = await apiFetch(`/submissions/projects/${project.id}`, { method: "POST" }); setSubmission(result?.submission || result?.data); } catch (err) { setError(err.message); } finally { setSubmitting(false); } };
  if (loading) return <LoadingState label="Loading submission..." />;
  return <section><PageHeading eyebrow="BUILD / DELIVERY" title="SUBMISSIONS." text="Submit your current project to the live hackathon backend." />{error && <div className="student-inline-error">{error}</div>}<div className="student-feature-card"><h2>{value(project?.title, "No project")}</h2><p>Project ID: {value(project?.id)}</p><div className="student-submission-status"><span>STATUS</span><strong>{value(submission?.status, "NOT SUBMITTED")}</strong>{submission?.submitted_at && <small>Submitted {formatDate(submission.submitted_at)}</small>}</div>{project?.id && !submission && <button className="student-primary-btn" disabled={submitting} onClick={submit}>{submitting ? "SUBMITTING..." : "SUBMIT PROJECT ↗"}</button>}</div></section>;
}

function StudentResultsPage() {
  const [hackathons, setHackathons] = useState([]);
  const [selected, setSelected] = useSyncedHackathon();
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingResults, setLoadingResults] = useState(false);
  const [hackathonError, setHackathonError] = useState("");
  const [error, setError] = useState("");

  const loadHackathons = async () => {
    setLoading(true);
    setHackathonError("");

    try {
      // Results should use the student's registered hackathons.
      // If that endpoint is temporarily unavailable or returns an empty
      // list, fall back to the available-hackathons endpoint so the selector
      // does not disappear from the page.
      let list = [];
      let registeredError = null;

      try {
        const registeredResult = await apiFetch("/student/hackathons/my-hackathons");
        list = dedupeHackathons(
          unwrapList(registeredResult, ["hackathons", "registrations", "items", "data"])
        );
      } catch (err) {
        registeredError = err;
      }

      if (!list.length) {
        try {
          const availableResult = await apiFetch("/student/hackathons");
          list = dedupeHackathons(
            unwrapList(availableResult, ["hackathons", "registrations", "events", "items", "data"])
          );
        } catch (availableErr) {
          throw registeredError || availableErr;
        }
      }

      setHackathons(list);
      setSelected((current) => {
        if (current && list.some((item) => String(item.hackathon_id || item.hackathon?.id || item.id) === String(current))) {
          return current;
        }
        return String(list[0]?.hackathon_id || list[0]?.hackathon?.id || list[0]?.id || "");
      });
    } catch (err) {
      setHackathons([]);
      setSelected("");
      setHackathonError(err.message || "Unable to fetch hackathons.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadHackathons(); }, []);

  useEffect(() => {
    if (!selected) {
      setResults([]);
      return;
    }

    setLoadingResults(true);
    setError("");
    apiFetch(`/results/hackathon/${encodeURIComponent(selected)}`)
      .then((data) => setResults(unwrapList(data, ["results", "data", "items"])))
      .catch(() => {
        // Unpublished results are an empty state, not an error.
        setResults([]);
        setError("");
      })
      .finally(() => setLoadingResults(false));
  }, [selected]);

  if (loading) return <LoadingState label="Loading results..." />;
  return (
    <section className="student-results-page">
      <PageHeading
        eyebrow="RESULTS / PUBLISHED"
        title="HACKATHON RESULTS."
        text="Results are loaded from the CampusCode result API after publication."
      />

      <div className="student-results-shell">
        <div className="student-results-toolbar">
          <div>
            <span>RESULTS BOARD</span>
            <strong>Published team results</strong>
          </div>
          <select
            className="student-data-select student-results-select"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
          >
            <option value="">No hackathons available</option>
            {hackathons.map((h) => {
              const id = h.hackathon_id || h.hackathon?.id || h.id;
              return (
              <option key={id} value={id}>
                {value(h.title, h.name, h.hackathon?.title, h.hackathon_name)}
              </option>
              );
            })}
          </select>
        </div>

        {hackathonError && <div className="student-inline-error">{hackathonError}</div>}
        {error && <div className="student-inline-error">{error}</div>}

        {loadingResults ? <LoadingState label="Loading published results..." /> : <div className="student-results-list">
          {results.map((result, index) => {
            const decision = String(result.decision || result.status || "PUBLISHED").toLowerCase();
            const score = value(result.score, result.overall_score, "—");
            const rank = result.rank ?? index + 1;
            const isWinner = rank <= 3;

            return (
              <article
                className={`student-result-card ${decision}${isWinner ? ` winner winner-${rank}` : ""}`}
                key={result.submission_id || result.team_id || index}
              >
                <div className="student-result-rank">
                  <span>RANK</span>
                  <strong>#{rank}</strong>
                </div>

                <div className="student-result-main">
                  <div className="student-result-title-row">
                    <div>
                      <span className="student-result-kicker">TEAM</span>
                      <h3>{value(result.team_name, result.team?.name, "Team")}</h3>
                      <p>{value(result.project_title, result.project?.title, "Project")}</p>
                    </div>
                    {isWinner ? (
                      <small className={`student-winner-badge winner-${rank}`}>
                        {rank === 1 ? "WINNER" : rank === 2 ? "2ND PLACE" : "3RD PLACE"}
                      </small>
                    ) : (
                      <small className="student-result-status finalist">FINALIST</small>
                    )}
                  </div>

                </div>

                <div className="student-result-score">
                  <span>R1 / R2 / R3</span>
                  <strong>{value(result.round1_score, "—")} / {value(result.round2_score, "—")} / {value(result.round3_score, "—")}</strong>
                  <span>TOTAL</span>
                  <strong>{value(result.total_score, score)}</strong>
                </div>
              </article>
            );
          })}

          {!results.length && !loadingResults && (
            <EmptyState
              image="/results-empty.webp"
              imageAlt="Trophy and sealed results envelope"
              title="RESULTS NOT PUBLISHED YET"
              text="Results will be visible after results are announced."
            />
          )}
        </div>}
      </div>
    </section>
  );
}

function StudentLeaderboardPage() {
  const [hackathons, setHackathons] = useState([]);
  const [selected, setSelected] = useSyncedHackathon();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingBoard, setLoadingBoard] = useState(false);
  const [error, setError] = useState("");

  const loadHackathons = async () => {
    setLoading(true);
    setError("");
    try {
      const result = await apiFetch("/student/hackathons/my-hackathons");
      const list = dedupeHackathons(unwrapList(result, ["hackathons", "registrations", "items", "data"]));
      setHackathons(list);
      if (!selected && list[0]) {
        setSelected(String(list[0].hackathon_id || list[0].id || list[0].hackathon?.id || ""));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const loadBoard = async (hackathonId) => {
    if (!hackathonId) { setItems([]); return; }
    setLoadingBoard(true);
    setError("");
    try {
      const result = await apiFetch(`/leaderboard/hackathons/${encodeURIComponent(hackathonId)}`);
      setItems(unwrapList(result, ["leaderboard", "results", "items", "data"]));
    } catch (err) {
      // Unpublished standings are an empty state, not an error.
      setItems([]);
      setError("");
    } finally {
      setLoadingBoard(false);
    }
  };

  useEffect(() => { loadHackathons(); }, []);
  useEffect(() => { if (selected) loadBoard(selected); }, [selected]);

  if (loading) return <LoadingState label="" />;

  return (
    <section>
      <PageHeading
        eyebrow="COMPETE / LEADERBOARD"
        title="LEADERBOARD."
        text="View published Round 3 standings for your registered hackathons."
      />

      <div className="student-feature-card student-leaderboard-card">
        <label className="student-feature-label">HACKATHON</label>
        <select className="student-data-select" value={selected} onChange={(e) => setSelected(e.target.value)}>
          <option value="">Choose a registered hackathon</option>
          {hackathons.map((item) => {
            const id = item.hackathon_id || item.id || item.hackathon?.id;
            return <option key={id} value={id}>{value(item.hackathon?.title, item.title, item.name, item.hackathon_name)}</option>;
          })}
        </select>

        {error && <div className="student-inline-error">{error}</div>}
        {loadingBoard ? <LoadingState label="" /> : items.length ? (
          <div className="student-leaderboard-list">
            {items.map((item, index) => (
              <article className="student-leaderboard-row" key={item.team_id || item.id || index}>
                <strong>#{value(item.rank, index + 1)}</strong>
                <div>
                  <b>{value(item.team_name, item.team?.name, "Team")}</b>
                  <span>{value(item.leader_name, item.leader?.name, "Team leader")}</span>
                </div>
                <em>R3: {value(item.score, "—")}</em>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState image="/leaderboard-empty.webp" imageAlt="Empty winners podium" title="STANDINGS COMING SOON" text="Leaderboard will be visible after results are announced." />
        )}
      </div>
    </section>
  );
}

function MilestoneConfetti() {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const W = (canvas.width = window.innerWidth);
    const H = (canvas.height = window.innerHeight);
    const COLORS = ["#a7f37a", "#7665ff", "#ffffff", "#e8b93c", "#23f39a"];
    const pieces = [];
    const burst = (x, spread) => {
      for (let i = 0; i < 70; i++) {
        pieces.push({
          x, y: H * 0.72,
          vx: (Math.random() - 0.5) * spread,
          vy: -Math.random() * 13 - 5,
          s: Math.random() * 7 + 4,
          r: Math.random() * Math.PI * 2,
          vr: (Math.random() - 0.5) * 0.3,
          c: COLORS[(Math.random() * COLORS.length) | 0],
          life: 1,
        });
      }
    };
    burst(W * 0.5, 16);
    setTimeout(() => burst(W * 0.22, 10), 180);
    setTimeout(() => burst(W * 0.78, 10), 320);
    let raf;
    const tick = () => {
      ctx.clearRect(0, 0, W, H);
      for (const p of pieces) {
        p.vy += 0.32; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.life -= 0.008;
        if (p.life <= 0 || p.y > H + 20) continue;
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.translate(p.x, p.y); ctx.rotate(p.r);
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.s / 2, -p.s / 2, p.s * 0.62);
        ctx.restore();
      }
      if (pieces.some((p) => p.life > 0 && p.y < H + 20)) raf = requestAnimationFrame(tick);
      else ctx.clearRect(0, 0, W, H);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="milestone-confetti" aria-hidden="true" />;
}

function StudentMilestoneOverlay({ milestone, onClose }) {
  if (!milestone) return null;
  const config = milestone.type === "registered"
    ? { eyebrow: "REGISTRATION CONFIRMED", title: "YOU'RE IN.", copy: `Your registration for ${milestone.hackathon || "this hackathon"} is confirmed. Time to build.` }
    : milestone.type === "advanced"
      ? { eyebrow: "NEXT ROUND UNLOCKED", title: "YOU MADE IT THROUGH.", copy: `Your Round ${milestone.fromRound || 1} submission was selected. Round ${milestone.toRound || 2} is now unlocked.` }
      : { eyebrow: "WINNER", title: "YOU DID IT.", copy: `Congratulations — you won ${milestone.hackathon || "the hackathon"}.` };
  return <div className="student-milestone-backdrop"><MilestoneConfetti /><div className="student-milestone-card"><div className="student-milestone-icon">✦</div><span>{config.eyebrow}</span><h2>{config.title}</h2><p>{config.copy}</p><button onClick={onClose}>CONTINUE BUILDING</button></div></div>;
}

function ParticipantAgreementModal({ open, hackathonName, accepted, onClose, onAccept }) {
  const [checked, setChecked] = useState(false);
  useEffect(() => { if (!open) setChecked(false); }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prevOverflow; };
  }, [open]);
  if (!open) return null;
  return createPortal(
    <div className="student-agreement-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="student-agreement-modal" role="dialog" aria-modal="true" aria-labelledby="agreement-title">
        <button type="button" className="student-agreement-close" onClick={onClose}>×</button>
        <span className="student-feature-label">BEFORE OFFICIAL SUBMISSION</span>
        <h2 id="agreement-title">Participant Agreement</h2>
        <p className="student-agreement-intro">Please review and accept this agreement before submitting your team's Round 1 idea for <strong>{hackathonName}</strong>.</p>
        <div className="student-agreement-points">
          <div><b>01</b><span><strong>Team responsibility</strong>Your team is responsible for the accuracy of the submitted problem statement.</span></div>
          <div><b>02</b><span><strong>Submission rules</strong>Once submitted, the Round 1 idea becomes an official hackathon submission.</span></div>
          <div><b>03</b><span><strong>Original work</strong>Submit work that your team is authorized to use and represent.</span></div>
          <div><b>04</b><span><strong>Organizer review</strong>Your submission may be reviewed according to the hackathon workflow and organizer decisions.</span></div>
        </div>
        <label className="student-agreement-check">
          <input type="checkbox" checked={checked || accepted} onChange={(e) => setChecked(e.target.checked)} disabled={accepted} />
          <span>I have read and agree to the Participant Agreement.</span>
        </label>
        <div className="student-agreement-actions">
          <button type="button" className="student-outline-btn" onClick={onClose}>CANCEL</button>
          <button type="button" className="student-primary-btn" disabled={!checked && !accepted} onClick={onAccept}>ACCEPT &amp; CONTINUE →</button>
        </div>
        <small className="student-agreement-version">Agreement version 1.0 · Acceptance is stored for this hackathon on this device.</small>
      </section>
    </div>,
    document.body
  );
}


function StudentGuidePage() {
  const [openFaq, setOpenFaq] = useState(0);
  const sections = [
    ["01", "GET STARTED", "Use your Dashboard to see your current activity, notifications and available hackathons."],
    ["02", "JOIN A HACKATHON", "Open Hackathons, review the event information and use JOIN HACKATHON when you are eligible."],
    ["03", "BUILD YOUR TEAM", "After joining, open My Team to create a team or use HackMate AI to discover compatible participants."],
    ["04", "SUBMIT YOUR IDEA", "When Round 1 is live, your team submits its problem statement. A Participant Agreement appears before the official submission."],
    ["05", "ROUND 1 → ROUND 3", "Watch the round status in each workspace. A later round can remain locked until the organizer workflow opens it for your team."],
    ["06", "CHECK RESULTS", "Use Results and Leaderboard to view published outcomes, scores and available organizer feedback."],
    ["07", "USE AI RESPONSIBLY", "IdeaCheck helps you review an idea. RuleBot helps with hackathon rules. Always treat the organizer's official instructions as authoritative."],
  ];
  const faqs = [
    ["Can I submit Round 1 without a team?", "No. The current StudentPanel requires you to be part of a team before Round 1 submission."],
    ["Why is my round locked?", "A round can be unavailable because the organizer has not opened it, the previous workflow has not selected your team, or the round has completed."],
    ["Where should I look for official communication?", "Use the Official Communication page and follow the official CampusCode WhatsApp channel linked there."],
    ["Can RuleBot replace organizer instructions?", "No. RuleBot is an assistance tool. For a final decision about a hackathon rule, follow the official organizer communication and rulebook."],
  ];
  return (
    <section className="student-guide-page">
      <PageHeading eyebrow="HELP / CAMPUSCODE GUIDE" title="STUDENT GUIDE." text="Everything you need to navigate CampusCode, from joining a hackathon to completing your final round." />
      <div className="student-guide-hero"><div><span className="student-feature-label">YOUR PLAYBOOK</span><h2>JOIN. BUILD. SUBMIT. ADVANCE.</h2><p>Follow the journey in order. Your dashboard and round pages will tell you what is currently available.</p></div><div className="student-guide-hero-mark"><CCMark /></div></div>
      <div className="student-guide-grid">{sections.map(([number, title, text]) => <article key={number} className="student-guide-card"><span>{number}</span><h3>{title}</h3><p>{text}</p></article>)}</div>
      <div className="student-guide-two-col">
        <section className="student-feature-card"><span className="student-feature-label">DO THIS</span><h2>WHAT TO DO</h2><ul className="student-guide-list"><li>Read the hackathon details before joining.</li><li>Create or join the correct team for the hackathon.</li><li>Check your round status before preparing a submission.</li><li>Keep your project information accurate and consistent.</li><li>Read official announcements and deadlines.</li><li>Use IdeaCheck and RuleBot as supporting tools.</li></ul></section>
        <section className="student-feature-card"><span className="student-feature-label">AVOID THIS</span><h2>WHAT NOT TO DO</h2><ul className="student-guide-list"><li>Do not submit copied or unauthorized work.</li><li>Do not share account credentials with other people.</li><li>Do not wait until the last moment to check a round.</li><li>Do not treat AI output as an official organizer decision.</li><li>Do not ignore organizer announcements.</li><li>Do not submit to the wrong hackathon or team.</li></ul></section>
      </div>
      <section className="student-feature-card student-guide-faq"><div className="student-feature-card-head"><div><span className="student-feature-label">FAQ</span><h2>COMMON QUESTIONS</h2></div><Bot size={19}/></div>{faqs.map(([q,a], index) => <div className="student-guide-faq-row" key={q}><button type="button" onClick={() => setOpenFaq(openFaq === index ? -1 : index)}><span>{q}</span><b>{openFaq === index ? "−" : "+"}</b></button>{openFaq === index && <p>{a}</p>}</div>)}</section>
    </section>
  );
}


function OfficialCommunicationPage() {
  const channel = "https://whatsapp.com/channel/0029Vb8gR7TEVccLc1pW4O2d";
  const [showToast, setShowToast] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setShowToast(false), 8000);
    return () => clearTimeout(t);
  }, []);
  return <section><PageHeading eyebrow="COMMUNICATION / OFFICIAL" title="OFFICIAL COMMUNICATION." text="Use the official CampusCode channel for important announcements and communication." />{showToast && (<div className="announce-toast" role="status"><span className="bell"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#a8e62e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" /></svg></span><div><strong>New announcement</strong><p>Follow the official CampusCode WhatsApp channel for hackathon updates, announcements and deadlines.</p></div><button type="button" onClick={() => setShowToast(false)} aria-label="Dismiss announcement">✕</button></div>)}<div className="student-communication-hero"><div className="student-communication-icon">◉</div><div><span className="student-feature-label">CAMPUSCODE OFFICIAL CHANNEL</span><h2>Stay connected.</h2><p>Follow the official WhatsApp channel for hackathon updates, announcements, deadlines and important communication.</p><a href={channel} target="_blank" rel="noreferrer" className="student-primary-btn">OPEN WHATSAPP CHANNEL ↗</a></div></div><div className="student-two-col"><div className="student-feature-card"><span className="student-feature-label">IMPORTANT</span><h3>Check official updates first.</h3><p>When a deadline, round instruction or organizer decision changes, rely on the official communication shared by CampusCode and your hackathon organizer.</p></div><div className="student-feature-card"><span className="student-feature-label">QUICK ACCESS</span><h3>Keep this channel easy to find.</h3><p>Save or follow the channel so you can quickly return to official announcements when you are working on a submission.</p></div></div></section>;
}


function HelpSupportPage() {
  return <section><PageHeading eyebrow="HELP / SUPPORT" title="HELP & SUPPORT." text="Start with the guide and FAQs. If you still need help, use the official communication channel or contact your organizer." /><div className="student-support-grid"><div className="student-support-card"><span>01</span><h3>Student Guide</h3><p>Learn how the CampusCode workflow works from joining a hackathon through results.</p><button className="student-outline-btn" onClick={() => window.dispatchEvent(new CustomEvent("campuscode:navigate", { detail: "Student Guide" }))}>OPEN GUIDE →</button></div><div className="student-support-card"><span>02</span><h3>FAQs</h3><p>Find answers about teams, rounds, submissions, AI assistance and communication.</p><button className="student-outline-btn" onClick={() => window.dispatchEvent(new CustomEvent("campuscode:navigate", { detail: "Student Guide" }))}>VIEW FAQ →</button></div><div className="student-support-card"><span>03</span><h3>Official WhatsApp</h3><p>Follow the official CampusCode channel for announcements and important updates.</p><a className="student-outline-btn" href="https://whatsapp.com/channel/0029Vb8gR7TEVccLc1pW4O2d" target="_blank" rel="noreferrer">OPEN CHANNEL →</a></div><div className="student-support-card"><span>04</span><h3>Email Support</h3><p>Write to the CampusCode team for account, certificate or event help.</p><a className="student-outline-btn" href="mailto:support@campuscode.co.in">support@campuscode.co.in →</a></div></div></section>;
}

function StudentRoundsPage({ hackathonId, event, initialRound }) {
  // v6.38 — tabs come from the event's actual rounds (1-3), not a
  // hardcoded three. Each tab opens with the round detail — what
  // to submit, the deadline, the AI rule and the big timer when
  // the organizer switched it on — above the existing submission
  // page for that round.
  const [synced] = useSyncedHackathon();
  const id = hackathonId || synced || "";
  const [rounds, setRounds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // v6.56 — the Overview flowchart can deep-link a round.
  const [tab, setTab] = useState(initialRound ? Number(initialRound) : null);

  useEffect(() => {
    if (!id) { setLoading(false); return; }
    setLoading(true); setError("");
    apiFetch(`/hackathons/${encodeURIComponent(id)}/rounds`)
      .then((data) => {
        const list = unwrapList(data, ["rounds", "data", "items"])
          .slice()
          .sort((a, b) => Number(a.round_number) - Number(b.round_number));
        setRounds(list);
        if (list.length) {
          const wanted = Number(initialRound);
          setTab(list.some((r) => Number(r.round_number) === wanted) ? wanted : Number(list[0].round_number));
        }
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [id]);

  const selected = rounds.find((r) => Number(r.round_number) === Number(tab)) || null;
  const showTimer = selected?.show_timer ?? (event?.show_timer === true || event?.hackathon?.show_timer === true);
  const bannerWeb = event?.banner_web_url || event?.hackathon?.banner_web_url;
  const bannerMobile = event?.banner_mobile_url || event?.hackathon?.banner_mobile_url;

  return (
    <section>
      <PageHeading
        eyebrow="BUILD / ROUNDS"
        title="ROUNDS."
        text={rounds.length ? `All ${rounds.length} round${rounds.length === 1 ? "" : "s"} on one page. Click a round to see what you need to submit, then submit below.` : "Rounds for this event."}
      />
      <EventBanner web={bannerWeb} mobile={bannerMobile} title={event?.title || event?.hackathon?.title} />
      {loading && <LoadingState />}
      {!loading && error && <ErrorState message={error} />}
      {!loading && !error && rounds.length === 0 && (
        <EmptyState title="NO ROUNDS YET" text="The organizer has not configured rounds for this event yet." />
      )}
      {!loading && !error && rounds.length > 0 && (
        <>
          <div className="rounds-tabs" role="tablist" aria-label="Hackathon rounds">
            {rounds.map((r) => {
              const n = Number(r.round_number);
              return (
                <button
                  key={n}
                  type="button"
                  role="tab"
                  aria-selected={tab === n}
                  className={`rounds-tab ${tab === n ? "active" : ""}`}
                  onClick={() => setTab(n)}
                >
                  <span className="rounds-tab-num">0{n}</span>
                  <span className="rounds-tab-text">
                    <strong>{String(r.title || `ROUND ${n}`).toUpperCase()}</strong>
                    <small>{String(r.status || "SCHEDULED")}</small>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="rounds-panel" key={tab} role="tabpanel">
            <RoundDetailCard round={selected} showTimer={showTimer} />
            {tab === 1 && <StudentRoundOnePage />}
            {tab === 2 && <StudentRoundTwoPage />}
            {tab === 3 && <StudentRoundThreePage />}
          </div>
        </>
      )}
    </section>
  );
}

/* =========================================================
   v6.17 — EVENT HUB
   One page per event. Rounds, team, results, leaderboard and
   certificates live here as tabs instead of top-level nav
   items — the Unstop pattern: the event is the home.
   Tabs reuse the existing pages; the hub only sets the synced
   event selection and (for id-only opens) resolves the record.
========================================================= */
/* =========================================================
   v6.17 — QUIZ (student side)
   QuizOverview: meta + attempt status for the hub Overview tab.
   StudentQuizPage: start → timed taking → instant result.
   QuizLeaderboard: submitted attempts, score desc, time asc.
   Correct answers are only ever rendered AFTER submit.
========================================================= */
function QuizOverview({ event, onGoToQuiz }) {
  const id = String(event?.hackathon_id || event?.hackathon?.id || event?.id || "");
  const [meta, setMeta] = useState(null);
  const [attempt, setAttempt] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(Boolean(id));
  const [error, setError] = useState("");

  useEffect(() => {
    if (!id) return;
    apiFetch(`/quizzes/${id}/attempts/mine`)
      .then((data) => { setMeta(data?.meta || null); setAttempt(data?.attempt || null); setResult(data?.result || null); })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <LoadingState label="Loading quiz details..." />;
  if (error) return <ErrorState message={error} retry={() => window.location.reload()} />;
  if (!meta) return <EmptyState title="QUIZ NOT FOUND" text="No quiz details were returned for this event." />;

  return (
    <section>
      {/* v6.24 — Sample 3 four-card stats: 4 stats, 4 equal cards,
          so the grid can never have an empty slot again. */}
      <div className="quiz-stat-cards">
        <div className="quiz-stat-card"><i style={{ background: "#7665ff" }} /><strong>{meta.question_count}</strong><span>QUESTIONS</span></div>
        <div className="quiz-stat-card"><i style={{ background: "#a8e62e" }} /><strong>{meta.total_marks}</strong><span>TOTAL MARKS</span></div>
        <div className="quiz-stat-card"><i style={{ background: "#111" }} /><strong>{meta.duration_minutes} MIN</strong><span>DURATION</span></div>
        <div className="quiz-stat-card"><i style={{ background: "#999" }} /><strong>{meta.negative_marks ? `−${meta.negative_marks}` : "NONE"}</strong><span>NEGATIVE</span></div>
      </div>
      <div className="student-panel-card" style={{ marginTop: 16 }}>
        <div className="student-panel-title"><span>HOW THIS QUIZ WORKS</span></div>
        <p style={{ lineHeight: 1.7, color: "#555" }}>
          Solo quiz, single attempt. The timer starts when you press Start and
          auto-submits at zero — answers saved so far are still scored.
          {meta.negative_marks ? ` Wrong answers cost ${meta.negative_marks} mark${meta.negative_marks === 1 ? "" : "s"} each; skipped questions cost nothing.` : " No negative marking."}
          {meta.start_date && ` Window opens ${formatDate(meta.start_date)}.`}
          {meta.end_date && ` Window closes ${formatDate(meta.end_date)}.`}
        </p>
        {attempt?.status === "SUBMITTED" && (
          <p style={{ marginTop: 12 }}>
            {attempt?.result_posted && result ? (
              <><strong>Your score: {result.score} / {result.total_marks}</strong> — announced by the organizer. Open the Quiz tab to view it.</>
            ) : (
              <><strong>Submitted successfully.</strong> Your score will appear here once the organizer posts the results — never which answers were right or wrong.</>
            )}
          </p>
        )}
        {attempt?.status === "IN_PROGRESS" && (
          <p style={{ marginTop: 12 }}><strong>Your attempt is in progress</strong> — open the Quiz tab to resume before the timer ends.</p>
        )}
        <div style={{ marginTop: 16 }}>
          <button className="student-primary-btn" onClick={onGoToQuiz}>
            {attempt?.status === "SUBMITTED" ? "VIEW RESULT ↗" : attempt?.status === "IN_PROGRESS" ? "RESUME QUIZ ↗" : "OPEN QUIZ ↗"}
          </button>
        </div>
      </div>
    </section>
  );
}

function QuizLeaderboard({ eventId }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const storedUser = useMemo(() => {
    try { return JSON.parse(localStorage.getItem("user") || "{}"); } catch { return {}; }
  }, []);
  const myId = String(storedUser?.id || storedUser?.user_id || "");

  useEffect(() => {
    apiFetch(`/quizzes/${eventId}/leaderboard`)
      .then((data) => setRows(Array.isArray(data?.leaderboard) ? data.leaderboard : []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [eventId]);

  if (loading) return <LoadingState label="Loading leaderboard..." />;
  if (error) return <ErrorState message={error} retry={() => window.location.reload()} />;
  if (!rows.length) return <EmptyState title="NO RESULTS YET" text="Results haven't been posted yet. The leaderboard fills up as the organizer posts results." />;

  return (
    <section>
      <PageHeading eyebrow="RESULTS / LEADERBOARD" title="LEADERBOARD." text="Highest score first; ties break by earliest submission." />
      <div className="student-panel-card">
        {rows.map((row, i) => (
          <div className="round-row" key={row.user_id} style={String(row.user_id) === myId ? { background: "rgba(168,230,46,.12)" } : undefined}>
            <div className="round-number">{i + 1}</div>
            <div><strong>{row.user_name || "Student"}</strong><span>{row.correct_count}/{row.question_count} correct</span></div>
            <b>{row.score} / {row.total_marks}</b>
          </div>
        ))}
      </div>
    </section>
  );
}

/* v6.19 — M1 quiz score count-up (0 → final score, ease-out) */
function QuizScoreCount({ score }) {
  const target = Number(score) || 0;
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const dur = 900;
    const tick = (t) => {
      const p = Math.min(1, (t - t0) / dur);
      setShown(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return <>{Number.isInteger(shown) ? Math.round(shown) : shown.toFixed(1)}</>;
}

function StudentQuizPage({ eventId }) {
  const [phase, setPhase] = useState("loading");
  const [meta, setMeta] = useState(null);
  const [attempt, setAttempt] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [detail, setDetail] = useState([]);
  const [result, setResult] = useState(null);
  const [answers, setAnswers] = useState({});
  const [current, setCurrent] = useState(0);
  const [remaining, setRemaining] = useState(null);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const answersRef = useRef({});
  // v6.19 — proctored quiz: terms gate, camera/mic presence check
  // (permission only — nothing recorded, streamed or stored),
  // fullscreen + exit/tab-switch flags, visited-question palette.
  const [termsChecked, setTermsChecked] = useState(false);
  const [permWarning, setPermWarning] = useState(false);
  const [permBusy, setPermBusy] = useState(false);
  const [showFsOverlay, setShowFsOverlay] = useState(false);
  const [visited, setVisited] = useState(() => new Set([0]));
  const mediaRef = useRef(null);
  const fsExitsRef = useRef(0);
  const tabSwitchesRef = useRef(0);
  const intentionalFsExitRef = useRef(false);

  const applyLoaded = (data) => {
    setMeta(data?.meta || null);
    setAttempt(data?.attempt || null);
    if (data?.attempt?.status === "SUBMITTED") {
      // Held results: the server sends only the posted score (or
      // nothing) — never the review or the correct answers.
      setQuestions([]);
      setDetail([]);
      setResult(data?.result || null);
      setPhase("submitted");
    } else if (data?.attempt?.status === "IN_PROGRESS") {
      const qs = Array.isArray(data?.questions) ? data.questions : [];
      const ans = data?.attempt?.answers || {};
      setQuestions(qs);
      setAnswers(ans);
      answersRef.current = ans;
      setRemaining(typeof data?.remaining_seconds === "number" ? data.remaining_seconds : null);
      // Refresh lands on a resume gate (media + fullscreen again),
      // never straight back into the quiz.
      setVisited(new Set([0, ...qs.map((q, i) => (ans[q.id] !== undefined && ans[q.id] !== null ? i : -1)).filter((i) => i >= 0)]));
      setPhase("resume");
    } else {
      setPhase("ready");
    }
  };

  const load = async () => {
    setPhase("loading"); setError("");
    try {
      const data = await apiFetch(`/quizzes/${eventId}/attempts/mine`);
      applyLoaded(data);
    } catch (err) {
      setError(err.message);
      setPhase("error");
    }
  };

  useEffect(() => {
    let cancelled = false;
    apiFetch(`/quizzes/${eventId}/attempts/mine`)
      .then((data) => { if (!cancelled) applyLoaded(data); })
      .catch((err) => { if (!cancelled) { setError(err.message); setPhase("error"); } });
    return () => { cancelled = true; };
  }, [eventId]);

  const submit = async (finalAnswers) => {
    if (submitting) return;
    setSubmitting(true); setError("");
    try {
      const data = await apiFetch(`/quizzes/${eventId}/attempts/${attempt.id}/submit`, {
        method: "POST",
        body: JSON.stringify({ answers: finalAnswers }),
      });
      setAttempt(data?.attempt || null);
      setDetail([]);
      setQuestions([]);
      setResult(data?.result || null);
      setPhase("submitted");
      // Quiz over: camera/mic indicator off, leave fullscreen.
      try { (mediaRef.current || []).forEach((t) => t.stop()); } catch {}
      mediaRef.current = null;
      try { if (document.fullscreenElement) { intentionalFsExitRef.current = true; await document.exitFullscreen(); } } catch {}
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  // Countdown: server-anchored start, client tick, auto-submit at zero.
  useEffect(() => {
    if (phase !== "taking" || remaining === null) return;
    if (remaining <= 0) { submit(answersRef.current); return; }
    const timer = setInterval(() => {
      setRemaining((r) => {
        if (r === null) return r;
        if (r <= 1) {
          clearInterval(timer);
          submit(answersRef.current);
          return 0;
        }
        return r - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, attempt?.id]);

  // v6.19 — proctored quiz: stop camera/mic tracks on unmount.
  useEffect(() => () => {
    try { (mediaRef.current || []).forEach((t) => t.stop()); } catch {}
    mediaRef.current = null;
  }, []);

  // v6.19 — proctored quiz: fullscreen exits + tab switches are
  // counted (not auto-submit) and reported best-effort.
  const sendProctor = () => {
    if (!attempt?.id) return;
    apiFetch(`/quizzes/${eventId}/attempts/${attempt.id}/proctor`, {
      method: "PUT",
      body: JSON.stringify({ fullscreen_exits: fsExitsRef.current, tab_switches: tabSwitchesRef.current }),
    }).catch(() => {});
  };
  useEffect(() => {
    if (phase !== "taking") return;
    const onFsChange = () => {
      if (document.fullscreenElement) return;
      if (intentionalFsExitRef.current) { intentionalFsExitRef.current = false; return; }
      fsExitsRef.current += 1;
      setShowFsOverlay(true);
      sendProctor();
    };
    const onVis = () => {
      if (document.hidden) { tabSwitchesRef.current += 1; sendProctor(); }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("visibilitychange", onVis);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, attempt?.id]);

  // v6.23 — while the attempt is live, hide the student sidebar
  // and topbars entirely (body class + CSS). Browser fullscreen
  // is still requested, but the quiz no longer depends on it to
  // look fullscreen: only the quiz question is ever visible.
  useEffect(() => {
    if (phase !== "taking") return;
    document.body.classList.add("quiz-taking");
    return () => document.body.classList.remove("quiz-taking");
  }, [phase]);

  const requestFullscreen = async () => {
    try { await document.documentElement.requestFullscreen(); } catch {}
  };

  // Camera + mic presence check only: permission is requested,
  // the browser indicator stays on during the quiz, tracks stop
  // at submit. Nothing is recorded, streamed, uploaded or stored.
  const beginAttempt = async () => {
    setPermBusy(true); setPermWarning(false);
    // Fullscreen FIRST, inside the click gesture: the camera
    // permission prompt that follows can take seconds, and by
    // then the browser no longer treats the call as a user
    // gesture — fullscreen used to fail silently here (v6.23).
    await requestFullscreen();
    let denied = false;
    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        mediaRef.current = stream.getTracks();
      } else denied = true;
    } catch { denied = true; }
    setPermBusy(false);
    // Warn-and-allow: a denial shows a warning and waits for the
    // student to press Continue, instead of locking them out.
    if (denied) { setPermWarning(true); return; }
    await start();
  };
  const continueWithoutCamera = async () => {
    setPermWarning(false);
    await requestFullscreen();
    await start();
  };

  const start = async () => {
    setStarting(true); setError("");
    try {
      const data = await apiFetch(`/quizzes/${eventId}/attempts`, { method: "POST", body: JSON.stringify({ terms_accepted: true }) });
      setAttempt(data?.attempt || null);
      setQuestions(Array.isArray(data?.questions) ? data.questions : []);
      setRemaining(typeof data?.remaining_seconds === "number" ? data.remaining_seconds : null);
      setCurrent(0);
      setVisited(new Set([0]));
      setPhase("taking");
    } catch (err) {
      setError(err.message);
    } finally {
      setStarting(false);
    }
  };

  const pick = (questionId, index) => {
    const next = { ...answers, [questionId]: index };
    setAnswers(next);
    answersRef.current = next;
    setVisited((prev) => { const n = new Set(prev); n.add(current); return n; });
    if (attempt?.id) {
      apiFetch(`/quizzes/${eventId}/attempts/${attempt.id}/answers`, {
        method: "PUT",
        body: JSON.stringify({ answers: next }),
      }).catch(() => {});
    }
  };

  const goTo = (i) => {
    setVisited((prev) => { const n = new Set(prev); n.add(i); return n; });
    setCurrent(i);
  };

  const fmtTime = (seconds) => {
    const s = Math.max(0, Number(seconds) || 0);
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  };

  if (phase === "loading") return <LoadingState label="Loading quiz..." />;
  if (phase === "error") return <ErrorState message={error} retry={load} />;

  if (phase === "ready") {
    return (
      <section>
        <PageHeading eyebrow="QUIZ / READY" title="READY WHEN YOU ARE." text="Single attempt. Review the rules and turn on camera & mic first — the timer starts after you accept." />
        {meta && (
          <div className="registration-detail-head">
            <div><span>QUESTIONS</span><strong>{meta.question_count}</strong></div>
            <div><span>DURATION</span><strong>{meta.duration_minutes} MIN</strong></div>
            <div><span>TOTAL MARKS</span><strong>{meta.total_marks}</strong></div>
            <div><span>NEGATIVE</span><strong>{meta.negative_marks ? `−${meta.negative_marks}` : "NONE"}</strong></div>
          </div>
        )}
        {error && <ErrorState message={error} retry={load} />}
        {meta?.status === "OPEN" ? (
          <div className="student-panel-card" style={{ marginTop: 20 }}>
            <p>Registration is open — the organizer hasn't started the quiz yet. Come back when it goes live.</p>
            {meta.start_date && <p style={{ marginTop: 8 }}>Window: {formatDate(meta.start_date)}{meta.end_date ? ` → ${formatDate(meta.end_date)}` : ""}</p>}
          </div>
        ) : meta?.status === "LIVE" ? (
          <div style={{ marginTop: 20 }}>
            <button className="student-primary-btn" disabled={starting} onClick={() => setPhase("terms")}>
              START QUIZ ↗
            </button>
          </div>
        ) : meta?.status === "COMPLETED" ? (
          <div className="student-panel-card" style={{ marginTop: 20 }}>
            <p>This quiz has ended.</p>
          </div>
        ) : (
          <div className="student-panel-card" style={{ marginTop: 20 }}>
            <p>The quiz is not live right now.</p>
          </div>
        )}
      </section>
    );
  }

  if (phase === "terms") {
    return (
      <section>
        <PageHeading eyebrow="QUIZ / RULES" title="READ BEFORE YOU START." text="Accept the rules to begin. The timer starts after you accept." />
        {meta && (
          <div className="registration-detail-head">
            <div><span>QUESTIONS</span><strong>{meta.question_count}</strong></div>
            <div><span>DURATION</span><strong>{meta.duration_minutes} MIN</strong></div>
            <div><span>TOTAL MARKS</span><strong>{meta.total_marks}</strong></div>
            {meta.end_date && (<div><span>WINDOW ENDS</span><strong>{formatDate(meta.end_date)}</strong></div>)}
          </div>
        )}
        <div className="student-panel-card" style={{ marginTop: 16 }}>
          <div style={{ maxHeight: 340, overflowY: "auto", paddingRight: 8 }}>
            <ol style={{ lineHeight: 1.8, paddingLeft: 22 }}>
              <li>Single attempt only — you cannot restart or re-attempt this quiz.</li>
              <li>The timer ({meta?.duration_minutes || "—"} minutes) starts the moment you accept, and the quiz auto-submits at zero or at the window end, whichever comes first.</li>
              <li>Your camera must remain ON for the entire quiz. Do not cover, turn off, or move away from the camera.</li>
              <li>Your microphone must remain ON for the entire quiz. Keep your surroundings quiet and free of disturbance.</li>
              <li>The quiz must be taken in fullscreen. Do not exit fullscreen at any point during the quiz.</li>
              <li>Every fullscreen exit is logged and visible to the organizer.</li>
              <li>Every tab switch or window switch is logged and visible to the organizer.</li>
              <li>Do not open any other tab, application, or window during the quiz.</li>
              <li>Do not use AI tools, chatbots, or search engines to answer any question.</li>
              <li>Do not use a second device — phone, tablet, or another laptop — during the quiz.</li>
              <li>Do not take help from any other person during the quiz.</li>
              <li>Do not copy, photograph, screenshot, record, or share any question.</li>
              <li>Do not refresh or close the browser mid-quiz unless you must resume — the timer keeps running and you return through the resume screen.</li>
              <li>Answers are autosaved as you pick them. Skipped questions can be revisited from the number grid until you submit.</li>
              <li>Negative marking applies as configured for this quiz — wrong answers reduce your score, skipped questions score zero.</li>
              <li>Your total score can never go below zero.</li>
              <li>Use only your own registered account. Impersonation leads to immediate disqualification.</li>
              <li>Do not share your login or quiz link with anyone else.</li>
              <li>Keep a stable internet connection. The timer keeps running through disconnections, and no extra time is given for connectivity loss.</li>
              <li>The quiz window closes at the scheduled end time — a late start does not extend your time.</li>
              <li>Any disturbance, malpractice, or rule violation may lead to your removal from the quiz and disqualification by the organizer.</li>
              <li>The organizer may mark an attempt invalid based on the logged fullscreen exits, tab switches, and permission status.</li>
              <li>Your score is shown only after the organizer posts the results. Correct answers are never shown.</li>
              <li>Scores and results once submitted are final. No re-evaluation requests will be entertained.</li>
              <li>The organizer's decision on disqualification, results, and rankings is final and binding.</li>
              <li>By accepting below, you agree to all the rules above and to the logging described in them.</li>
            </ol>
          </div>
          <label style={{ display: "flex", gap: 10, alignItems: "flex-start", marginTop: 16, cursor: "pointer" }}>
            <input type="checkbox" checked={termsChecked} onChange={(e) => setTermsChecked(e.target.checked)} style={{ marginTop: 4 }} />
            <span>I have read the rules and I accept them.</span>
          </label>
          {permWarning && (<div className="student-inline-error" style={{ marginTop: 12 }}>Camera or microphone permission was denied. You can continue without it, but the organizer will see that camera/mic permission was not granted. <button type="button" className="student-outline-btn" style={{ marginLeft: 8 }} onClick={continueWithoutCamera}>CONTINUE WITHOUT CAMERA</button></div>)}
          {error && <ErrorState message={error} retry={load} />}
          <div style={{ marginTop: 20, display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button className="student-primary-btn" disabled={!termsChecked || permBusy || starting} onClick={beginAttempt}>{permBusy ? "WAITING FOR PERMISSION…" : starting ? "STARTING…" : "ACCEPT & START QUIZ ↗"}</button>
            <button className="student-outline-btn" onClick={() => setPhase("ready")}>← BACK</button>
          </div>
        </div>
      </section>
    );
  }

  if (phase === "resume") {
    return (
      <section>
        <PageHeading eyebrow="QUIZ / RESUME" title="PICK UP WHERE YOU LEFT OFF." text="Your answers were autosaved. The timer kept running — resume in fullscreen to continue." />
        {attempt && (<div className="registration-detail-head"><div><span>TIME LEFT</span><strong style={{ color: remaining !== null && remaining < 60 ? "#991b1b" : undefined }}>{fmtTime(remaining)}</strong></div><div><span>ANSWERED</span><strong>{Object.keys(answers).length} / {questions.length}</strong></div></div>)}
        <div style={{ marginTop: 20 }}>
          <button className="student-primary-btn" disabled={permBusy} onClick={async () => { setPermBusy(true); await requestFullscreen(); try { if (navigator.mediaDevices?.getUserMedia) { const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: true }); mediaRef.current = s.getTracks(); } } catch {} finally { setPermBusy(false); } setPhase("taking"); }}>{permBusy ? "WAITING FOR PERMISSION…" : "RESUME QUIZ ↗"}</button>
        </div>
      </section>
    );
  }

  if (phase === "submitted") {
    const posted = Boolean(attempt?.result_posted && result);
    return (
      <section>
        <PageHeading eyebrow="QUIZ / RESULT" title={posted ? "YOUR RESULT." : "SUBMITTED."} text={posted ? "Your score, as posted by the organizer." : "Your answers are submitted. Results will be announced by the organizer."} />
        {posted ? (
          <div className="registration-detail-head">
            <div className="quiz-result-celebrate"><span className="join-confetti"><i /><i /><i /><i /><i /><i /><i /><i /></span><span className="quiz-score-check"><svg width="30" height="30" viewBox="0 0 30 30" fill="none"><circle cx="15" cy="15" r="13" stroke="#82b91a" strokeWidth="2.5" /><path d="M9 15.5l4 4 8-9" stroke="#82b91a" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /></svg></span><div><span>SCORE</span><strong><QuizScoreCount score={result.score} /> / {result.total_marks}</strong></div></div>
          </div>
        ) : (
          <div className="student-panel-card" style={{ marginTop: 16 }}>
            <p>Submitted successfully. You will see your score here once the organizer posts the results — only your score is shown, never which answers were right or wrong.</p>
          </div>
        )}
      </section>
    );
  }

  // taking
  const q = questions[current];
  const answeredCount = questions.filter((item) => answers[item.id] !== undefined && answers[item.id] !== null).length;
  const skippedCount = Math.max(0, visited.size - answeredCount);
  return (
    <section>
      <div className="registration-detail-head">
        <div><span>TIME LEFT</span><strong style={{ color: remaining !== null && remaining < 60 ? "#991b1b" : undefined }}>{fmtTime(remaining)}</strong></div>
        <div><span>QUESTION</span><strong>{questions.length ? `${current + 1} / ${questions.length}` : "—"}</strong></div>
        <div><span>ANSWERED</span><strong>{answeredCount} / {questions.length}</strong></div>
        <div><span>SKIPPED</span><strong>{skippedCount}</strong></div>
        <div><span>LEFT</span><strong>{questions.length - visited.size}</strong></div>
      </div>
      {error && <ErrorState message={error} retry={load} />}
      {!q ? (
        <EmptyState title="NO QUESTIONS" text="This quiz has no questions yet." />
      ) : (
        <div className="student-panel-card" style={{ marginTop: 16 }}>
          <div className="student-panel-title"><span>QUESTION {current + 1}</span><span>{q.marks} MARK{q.marks === 1 ? "" : "S"}</span></div>
          <h3 style={{ fontSize: 18, lineHeight: 1.5 }}>{q.question_text}</h3>
          <div style={{ display: "grid", gap: 10, marginTop: 16 }}>
            {(q.options || []).map((opt, i) => (
              <button
                key={i}
                type="button"
                onClick={() => pick(q.id, i)}
                style={{
                  textAlign: "left", padding: "12px 16px", borderRadius: 10, cursor: "pointer",
                  border: answers[q.id] === i ? "2px solid #111" : "1px solid #ddd",
                  background: answers[q.id] === i ? "#f7fee7" : "#fff",
                  font: "inherit",
                }}
              >
                <strong>{String.fromCharCode(65 + i)}.</strong> {opt}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", gap: 10, marginTop: 20, flexWrap: "wrap" }}>
            <button className="student-outline-btn" disabled={current === 0} onClick={() => goTo(current - 1)}>← PREVIOUS</button>
            <button className="student-outline-btn" disabled={current >= questions.length - 1} onClick={() => goTo(current + 1)}>NEXT →</button>
            <button
              className="student-primary-btn"
              disabled={submitting}
              onClick={() => {
                const answeredCount = Object.keys(answersRef.current || {}).length;
                if (window.confirm(`You have answered ${answeredCount} of ${questions.length} questions. Submit the whole quiz now? You cannot change answers after this.`)) submit(answersRef.current);
              }}
            >
              {submitting ? "SUBMITTING..." : "SUBMIT QUIZ"}
            </button>
          </div>
        </div>
      )}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 16 }}>
        {questions.map((item, i) => (
          <button
            key={item.id}
            type="button"
            onClick={() => goTo(i)}
            style={{
              width: 36, height: 36, borderRadius: 8, cursor: "pointer", font: "inherit", fontWeight: 700,
              border: i === current ? "2px solid #111" : visited.has(i) ? "1px solid #e11d48" : "1px solid #ddd",
              background: answers[item.id] !== undefined && answers[item.id] !== null ? "#a8e62e" : visited.has(i) ? "#fee2e2" : "#fff",
            }}
          >
            {i + 1}
          </button>
        ))}
      </div>
      {showFsOverlay && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", zIndex: 50, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div style={{ background: "#fff", borderRadius: 12, padding: 24, maxWidth: 420, textAlign: "center" }}>
            <h3>You left fullscreen</h3>
            <p style={{ marginTop: 8 }}>This exit has been counted. Return to fullscreen to continue the quiz.</p>
            <button className="student-primary-btn" style={{ marginTop: 16 }} onClick={async () => { await requestFullscreen(); setShowFsOverlay(false); }}>RETURN TO FULLSCREEN ↗</button>
          </div>
        </div>
      )}
    </section>
  );
}

function EventHub({ event, tab, setTab, onBack, onGoToHackMate }) {
  const [resolved, setResolved] = useState(event);
  // v6.56 — round the Overview flowchart jumped to (null = default first round).
  const [hubRound, setHubRound] = useState(null);
  // Id-only opens start in resolving state; no sync setState in the effect.
  const [resolving, setResolving] = useState(
    () =>
      Boolean(
        event?.hackathon_id || event?.hackathon?.id || event?.id
      ) &&
      !event?.title &&
      !event?.hackathon?.title &&
      !event?.name
  );

  const id = String(
    event?.hackathon_id || event?.hackathon?.id || event?.id || ""
  );
  const rawTitle =
    resolved?.hackathon?.title ||
    resolved?.title ||
    resolved?.name ||
    resolved?.hackathon_name ||
    "Event";
  const title = String(rawTitle);

  // v6.17 — quiz events get quiz tabs, not rounds/team tabs.
  const eventType = resolved?.event_type || resolved?.hackathon?.event_type || "hackathon";
  const isQuiz = eventType === "quiz";

  useEffect(() => {
    // Id-only opens (e.g. HackMate's "open my team") resolve the record.
    if (!id || resolved?.title || resolved?.hackathon?.title || resolved?.name) return;
    let cancelled = false;
    apiFetch("/student/hackathons/my-hackathons")
      .then((result) => {
        if (cancelled) return;
        const list = dedupeHackathons(
          unwrapList(result, ["hackathons", "registrations", "events", "items", "data"])
        );
        const found = list.find(
          (item) => String(item.hackathon_id || item.hackathon?.id || item.id || "") === id
        );
        if (found) setResolved(found);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setResolving(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, resolved]);

  // v6.20 — quizzes are solo: never land on the team tab for a quiz.
  useEffect(() => {
    if (isQuiz && tab === "team") setTab("overview");
  }, [isQuiz, tab, setTab]);

  const tabs = isQuiz
    ? [
        ["overview", "Overview"],
        ["quiz", "Quiz"],
        ["leaderboard", "Leaderboard"],
        ["certificates", "Certificates"],
        ["announcements", "Announcements"],
      ]
    : [
        ["overview", "Overview"],
        ["rounds", "Rounds"],
        ["team", "My Team"],
        ["results", "Results"],
        ["leaderboard", "Leaderboard"],
        ["certificates", "Certificates"],
        ["prizes", "Prizes"],
        ["feedback", "Feedback"],
        ["announcements", "Announcements"],
      ];

  return (
    <section>
      <button className="back-btn" onClick={onBack}>← ALL MY EVENTS</button>
      <PageHeading
        eyebrow="EVENT / LIVE HUB"
        title={`${title.toUpperCase()}.`}
        text={
          isQuiz
            ? "Everything for this quiz lives here — the timed quiz, leaderboard and certificates."
            : "Everything for this event lives here — rounds, team, results, leaderboard and certificates."
        }
      />
      {/* v6.24 — the quiz banner lives in the journey header, so it
          greets the student the moment the journey opens, on every
          tab — not just on the event card or the Overview tab. */}
      {isQuiz && (resolved?.banner_web_url || resolved?.hackathon?.banner_web_url || resolved?.banner_mobile_url || resolved?.hackathon?.banner_mobile_url) && (
        <EventBanner
          web={resolved?.banner_web_url || resolved?.hackathon?.banner_web_url}
          mobile={resolved?.banner_mobile_url || resolved?.hackathon?.banner_mobile_url}
          title={title}
        />
      )}
      <div className="event-hub-tabs" role="tablist" aria-label="Event sections">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`event-hub-tab ${tab === key ? "active" : ""}`}
            onClick={() => { if (key === "rounds") setHubRound(null); setTab(key); }}
          >
            {label}
          </button>
        ))}
      </div>
      {resolving && <LoadingState label="Loading event..." />}
      {!resolving && (
        <div key={tab} className="event-hub-panel">
          {tab === "overview" && (
            isQuiz
              ? <QuizOverview event={resolved} onGoToQuiz={() => setTab("quiz")} />
              : <RegistrationDetail registration={resolved} onBack={onBack} bare onGoToRounds={(n) => { setHubRound(n); setTab("rounds"); }} onGoToTeam={() => setTab("team")} onGoToHackMate={onGoToHackMate} />
          )}
          {tab === "rounds" && <StudentRoundsPage hackathonId={id} event={resolved} initialRound={hubRound} />}
          {tab === "team" && !isQuiz && <StudentMyTeamPage lockedHackathonId={id} onGoToHackMate={onGoToHackMate} />}
          {tab === "results" && <StudentResultsPage />}
          {tab === "quiz" && <StudentQuizPage eventId={id} />}
          {tab === "leaderboard" && (
            isQuiz ? <QuizLeaderboard eventId={id} /> : <StudentLeaderboardPage />
          )}
          {tab === "certificates" && <CertificatesPage hackathonId={id} />}
          {tab === "prizes" && <StudentPrizes hackathonId={id} />}
          {tab === "feedback" && <StudentFeedback hackathonId={id} />}
          {tab === "announcements" && <OfficialCommunicationPage />}
        </div>
      )}
    </section>
  );
}

function StudentPanel() {
  const navigate = useNavigate();
  const [activeNav, setActiveNav] = useState("Overview");
  // Starting splash: plays once per mount, then fades to the dashboard
  // (rendered underneath from the start).
  const [splashDone, setSplashDone] = useState(false);
  // Theme toggle: light by default, persisted across reloads.
  const [darkTheme, setDarkTheme] = useState(() => {
    try { return localStorage.getItem("campuscode-theme") === "dark"; } catch { return false; }
  });
  const toggleTheme = () => {
    setDarkTheme((current) => {
      const next = !current;
      try { localStorage.setItem("campuscode-theme", next ? "dark" : "light"); } catch { /* private mode */ }
      return next;
    });
  };
  const [selectedHackathon, setSelectedHackathon] = useState(null);
  const [hubTab, setHubTab] = useState("overview");
  const [syncedId, setSyncedId] = useSyncedHackathon();
  const [project, setProject] = useState(null);
  const [milestone, setMilestone] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const showMilestone = (type, payload = {}) => { setMilestone({ type, ...payload }); window.clearTimeout(window.__campusCodeMilestoneTimer); window.__campusCodeMilestoneTimer = window.setTimeout(() => setMilestone(null), 4800); };
  const { unread, toasts, clearBadge, dismissToast } = useLiveNotifications();

  const storedUser = useMemo(() => {
    try { return JSON.parse(localStorage.getItem("user") || "{}"); } catch { return {}; }
  }, []);
  const displayName = storedUser.name || "Student";
  const initials = displayName.split(" ").filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase();

  const navItems = [
    ["Overview", <LayoutDashboard size={16} strokeWidth={1.8} />],
    ["Events", <Trophy size={16} strokeWidth={1.8} />],
    ["My Events", <Clock3 size={16} strokeWidth={1.8} />],
    ["HackMate AI", <Sparkles size={16} strokeWidth={1.8} />],
    ["IdeaCheck AI", <Sparkles size={16} strokeWidth={1.8} />],
    ["Certificates", <Award size={16} strokeWidth={1.8} />],
    ["Digital Card", <IdCard size={16} strokeWidth={1.8} />],
    ["RuleBot AI", <Bot size={16} strokeWidth={1.8} />],
    ["Student Guide", <Bot size={16} strokeWidth={1.8} />],
    ["Official Communication", <Bell size={16} strokeWidth={1.8} />],
    ["Notifications", <Bell size={16} strokeWidth={1.8} />],
    ["Help & Support", <Bot size={16} strokeWidth={1.8} />],
    ["Profile", <UserCircle size={16} strokeWidth={1.8} />],
  ];
  const handleNav = (label) => { setActiveNav(label); setSelectedHackathon(null); requestAnimationFrame(() => { const main = document.querySelector(".student-main"); if (main) main.scrollTo({ top: 0, behavior: "smooth" }); }); };
  // Help & Support cards dispatch this event to open the Guide — without
  // this listener those buttons did nothing.
  useEffect(() => {
    const go = (event) => { if (typeof event?.detail === "string") handleNav(event.detail); };
    window.addEventListener("campuscode:navigate", go);
    return () => window.removeEventListener("campuscode:navigate", go);
  }, []);
  // Open an event's hub. Per-event pages (rounds, team, results,
  // leaderboard) are hub tabs now, not top-level nav items.
  const openHub = (item, tab = "overview") => {
    setSelectedHackathon(item);
    setHubTab(tab);
    const id = String(item?.hackathon_id || item?.hackathon?.id || item?.id || "");
    if (id) setSyncedId(id);
    setActiveNav("EventHub");
    requestAnimationFrame(() => { const main = document.querySelector(".student-main"); if (main) main.scrollTo({ top: 0, behavior: "smooth" }); });
  };
  const openHubTeam = () => {
    if (syncedId) openHub({ id: syncedId }, "team");
    else handleNav("My Events");
  };
  const closeHub = () => { setSelectedHackathon(null); handleNav("My Events"); };
  const logout = () => { localStorage.removeItem("token"); localStorage.removeItem("user"); localStorage.removeItem("role"); navigate("/login", { replace: true }); };
  const refreshStudentPage = async () => {
    setRefreshKey((current) => current + 1);
  };

  // Rushi's floating bottom Dock (ported byte-identical from the preview
  // repo) — the only navigation now that the sidebar is gone. Its internal
  // navigate() does window.location.assign, which would leave the SPA, so
  // the navigation object passed down overrides navigate to drive the
  // existing state-based handleNav instead. Component itself untouched.
  const dockViewFor = (nav) => {
    if (nav === "Overview") return "overview";
    if (nav === "Events") return "explore";
    if (nav === "My Events") return "my-events";
    if (nav === "EventHub") return "event";
    if (nav === "HackMate AI") return "hackmate";
    if (nav === "IdeaCheck AI") return "ideacheck";
    if (nav === "RuleBot AI") return "tools";
    if (nav === "Notifications" || nav === "Official Communication") return "communications";
    if (nav === "Digital Card") return "digital-id";
    return String(nav || "").toLowerCase().replace(/[^a-z]/g, "");
  };
  const dockNav = useStudentNavigation(dockViewFor(activeNav));
  // Dec 7 — Account menu: Digital QR opens the Digital Card view,
  // Account opens the Account menu. The Account pill highlights while
  // the menu or any of its sub-pages (Profile, Certificates, Settings,
  // Terms, Help & Support, Guide) is open; Digital QR highlights only
  // for the Digital Card view. (Replaces the dockDigitalId workaround
  // from HEAD 8188b517, same visible behaviour, simpler state.)
  const ACCOUNT_VIEWS = ["Account", "Profile", "Certificates", "Settings", "Terms", "Help & Support", "Student Guide", "CC Hype"];
  const dockNavigation = {
    ...dockNav,
    selected:
      activeNav === "Digital Card"
        ? { id: "digital-qr", group: true }
        : ACCOUNT_VIEWS.includes(activeNav)
          ? { id: "account", group: true }
          : dockNav.selected,
    navigate: (_href, next) => {
      dockNav.setToolsOpen(false);
      if (next?.tool === "ideacheck") handleNav("IdeaCheck AI");
      else if (next?.tool === "rulebot") handleNav("RuleBot AI");
      else if (next?.id === "overview") handleNav("Overview");
      else if (next?.id === "explore") handleNav("Events");
      else if (next?.id === "my-events") handleNav("My Events");
      else if (next?.id === "hackmate") handleNav("HackMate AI");
      else if (next?.id === "digital-qr") handleNav("Digital Card");
      else if (next?.id === "account") handleNav("Account");
    },
  };

  let content = <OverviewPage navigate={handleNav} studentName={displayName} />;
  if (activeNav === "Events") content = <HackathonsPage onOpen={(item) => openHub(item)} onJoined={(payload) => showMilestone("registered", payload)} />;
  if (activeNav === "My Events") content = <RegistrationsPage onOpen={(item) => openHub(item)} />;
  if (activeNav === "EventHub") content = selectedHackathon ? <EventHub event={selectedHackathon} tab={hubTab} setTab={setHubTab} onBack={closeHub} onGoToHackMate={() => handleNav("HackMate AI")} /> : <RegistrationsPage onOpen={(item) => openHub(item)} />;
  if (activeNav === "HackMate AI") content = <HackMatePage onGoToMyTeam={openHubTeam} />;
  if (activeNav === "IdeaCheck AI") content = <IdeaCheckAIPage />;
  if (activeNav === "RuleBot AI") content = <RuleBotPage />;
  if (activeNav === "Student Guide") content = <StudentGuidePage />;
  if (activeNav === "Official Communication") content = <OfficialCommunicationPage />;
  if (activeNav === "Notifications") content = <NotificationsPage />;
  if (activeNav === "Help & Support") content = <HelpSupportPage />;
  if (activeNav === "Digital Card") content = <DigitalCard />;
  if (activeNav === "Certificates") content = <CertificatesPage />;
  if (activeNav === "Account") content = <AccountMenu navigate={handleNav} onLogout={logout} />;
  if (activeNav === "Profile") content = <ProfilePage navigate={handleNav} />;
  if (activeNav === "Settings") content = <SettingsPage />;
  if (activeNav === "Terms") content = <TermsPage />;
  if (activeNav === "CC Hype") content = <HypePage />;

  return (
    <div className={darkTheme ? "student-panel dark" : "student-panel"}>
      {!splashDone ? <StartingSplash onDone={() => setSplashDone(true)} /> : null}
      <StudentMilestoneOverlay milestone={milestone} onClose={() => { window.clearTimeout(window.__campusCodeMilestoneTimer); setMilestone(null); }} />
      <NotificationToasts toasts={toasts} onDismiss={dismissToast} />
      <div className="student-bg-grid" />
      <div className="student-bg-orb one" /><div className="student-bg-orb two" />
      <div className="student-mobile-topbar"><Brand mobile /><div className="student-mobile-avatar">{initials || "S"}</div><button type="button" className="student-mobile-logout" onClick={logout}>LOG OUT</button></div>
      <main className="student-main"><header className="student-topbar">
          <div className="student-topbar-brand"><CCMark small /><div><span>CAMPUSCODE / STUDENT</span><strong>{activeNav.toUpperCase()}</strong></div></div>
          <div className="student-top-actions">
            <button type="button" className="student-top-notification" onClick={() => { clearBadge(); handleNav("Notifications"); }} aria-label="Open notifications">
              <Bell size={16} strokeWidth={1.8} />
              {unread > 0 ? <b className="notif-badge">{unread > 9 ? "9+" : unread}</b> : <i />}
            </button>
            <button type="button" className="student-top-theme" onClick={toggleTheme} aria-label={darkTheme ? "Switch to light theme" : "Switch to dark theme"} title={darkTheme ? "Switch to light theme" : "Switch to dark theme"}>
              {darkTheme ? <Sun size={16} strokeWidth={1.8} /> : <Moon size={16} strokeWidth={1.8} />}
            </button>
            <CampusCodeRefresh onRefresh={refreshStudentPage} />
            <div className="topbar-user"><StudentAvatar name={displayName} size={34} /><span>{displayName}</span></div>
            <button type="button" className="logout-btn logout-btn-topbar" onClick={logout}><span>↪</span> LOG OUT</button>
          </div>
        </header><div className="student-content" key={refreshKey}><div className="student-view" key={activeNav}>{content}</div></div></main>
      <StudentNavigation navigation={dockNavigation} onNavigate={() => {}} />
    </div>
  );
}

export default StudentPanel;
