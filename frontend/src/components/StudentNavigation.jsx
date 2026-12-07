import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import {
  CalendarDays,
  Compass,
  LayoutDashboard,
  QrCode,
  Sparkles,
  UserRound,
  UsersRound,
} from "lucide-react";
import "../styles/student-navigation.css";

const links = [
  { id: "overview", label: "Overview", icon: LayoutDashboard, href: "/dashboard" },
  { id: "explore", label: "Explore Hackathons", shortLabel: "Explore", icon: Compass, href: "/explore" },
  { id: "my-events", label: "My Events", icon: CalendarDays, href: "/my-events" },
  { id: "hackmate", label: "HackMate", icon: UsersRound, href: "/hackmate" },
  { id: "tools", label: "AI Tools", icon: Sparkles },
  { id: "digital-qr", label: "Digital QR", shortLabel: "QR", icon: QrCode, href: "/digital-id" },
  { id: "account", label: "Account", icon: UserRound, href: "/digital-id" },
];

const tools = [
  { id: "ideacheck", label: "IdeaCheck", href: "/ideacheck" },
  { id: "rulebot", label: "RuleBot", href: "/dashboard#rulebot" },
];

function getSelection(view, hash) {
  if (view === "overview") {
    if (hash === "#rulebot") return { id: "tools", tool: "rulebot" };
  }
  if (view === "ideacheck") return { id: "tools", tool: "ideacheck" };
  if (view === "event") return { id: "my-events", group: true };
  if (view === "digital-id") return { id: "digital-qr", group: true };
  return { id: view };
}

export function useStudentNavigation(view) {
  const reduceMotion = useReducedMotion();
  const [hash, setHash] = useState(() => window.location.hash);
  const [pending, setPending] = useState(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const navigationTimer = useRef(null);
  const current = getSelection(view, hash);

  useEffect(() => {
    function syncLocation() {
      window.clearTimeout(navigationTimer.current);
      setHash(window.location.hash);
      setPending(null);
      setToolsOpen(false);
    }

    const locationEvents = ["hashchange", "popstate", "pageshow"];
    locationEvents.forEach((name) => window.addEventListener(name, syncLocation));
    return () => {
      locationEvents.forEach((name) => window.removeEventListener(name, syncLocation));
      window.clearTimeout(navigationTimer.current);
    };
  }, []);

  function navigate(href, next) {
    setToolsOpen(false);
    setPending(next);
    window.clearTimeout(navigationTimer.current);
    if (reduceMotion) {
      window.location.assign(href);
    } else {
      navigationTimer.current = window.setTimeout(() => window.location.assign(href), 300);
    }
  }

  return { current, selected: pending ?? current, toolsOpen, setToolsOpen, navigate };
}

export default function StudentNavigation({ navigation, onNavigate }) {
  const { selected, toolsOpen, setToolsOpen, navigate } = navigation;
  const toolsGroup = useRef(null);
  const toolsTrigger = useRef(null);

  useEffect(() => {
    if (!toolsOpen) return;
    function closeFromOutside(event) {
      if (!toolsGroup.current?.contains(event.target)) setToolsOpen(false);
    }
    document.addEventListener("pointerdown", closeFromOutside);
    return () => document.removeEventListener("pointerdown", closeFromOutside);
  }, [toolsOpen, setToolsOpen]);

  function followLink(event, href, next) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (next.tool) toolsTrigger.current?.focus();
    navigate(href, next);
    onNavigate();
  }

  return (
    <div className="student-dock-position">
      <nav className="student-dock" aria-label="Student workspace">
        {links.map(({ id, label, shortLabel, icon: Icon, href }) => {
          const active = selected.id === id;
          const content = (
            <>
              <Icon size={19} strokeWidth={1.8} aria-hidden="true" />
              <span className="student-dock-label" aria-hidden="true">
                <span className="student-dock-label-text">
                  {shortLabel ? (
                    <>
                      <span className="student-dock-full-label">{label}</span>
                      <span className="student-dock-short-label">{shortLabel}</span>
                    </>
                  ) : label}
                </span>
              </span>
            </>
          );
          const className = `student-dock-control${active ? " is-active" : ""}`;

          return (
            <div
              key={id}
              className="student-dock-item"
              ref={href ? undefined : toolsGroup}
              onBlur={href ? undefined : (event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setToolsOpen(false);
              }}
              onKeyDown={href ? undefined : (event) => {
                if (event.key !== "Escape" || !toolsOpen) return;
                event.preventDefault();
                setToolsOpen(false);
                toolsTrigger.current?.focus();
              }}
            >
              {href ? (
                <a
                  className={className}
                  href={href}
                  aria-label={label}
                  aria-current={active ? (selected.group ? "location" : "page") : undefined}
                  onClick={(event) => followLink(event, href, { id })}
                >
                  {content}
                </a>
              ) : (
                <button
                  ref={toolsTrigger}
                  type="button"
                  className={className}
                  aria-label={label}
                  aria-expanded={toolsOpen}
                  aria-controls="student-dock-tools"
                  aria-current={active ? "location" : undefined}
                  onClick={() => setToolsOpen(!toolsOpen)}
                >
                  {content}
                </button>
              )}
              <span className="student-dock-tooltip" aria-hidden="true">{label}</span>
              {!href && (
                <div id="student-dock-tools" className="student-dock-tools" hidden={!toolsOpen}>
                  {tools.map((tool) => (
                    <a
                      key={tool.id}
                      href={tool.href}
                      aria-current={selected.tool === tool.id ? (tool.id === "rulebot" ? "location" : "page") : undefined}
                      onClick={(event) => followLink(event, tool.href, { id, tool: tool.id })}
                    >
                      {tool.label}
                    </a>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </nav>
    </div>
  );
}
