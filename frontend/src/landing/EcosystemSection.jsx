import { useEffect, useId, useRef, useState } from "react";

const ORBITS = [
  { tilt: 0, speed: 0.55, phase: 0, color: "#7665ff" },
  { tilt: 60, speed: 0.55, phase: (Math.PI * 2) / 3, color: "#a8e62e" },
  { tilt: -60, speed: 0.55, phase: (Math.PI * 4) / 3, color: "#7665ff" },
];

const RX = 210;
const RY = 72;

function orbitPoint(tiltDeg, angle) {
  const rad = (tiltDeg * Math.PI) / 180;
  const x0 = Math.cos(angle) * RX;
  const y0 = Math.sin(angle) * RY;
  const x = 320 + x0 * Math.cos(rad) - y0 * Math.sin(rad);
  const y = 320 + x0 * Math.sin(rad) + y0 * Math.cos(rad);
  const depth = Math.sin(angle);
  const scale = 0.78 + (depth + 1) * 0.16;
  const opacity = 0.45 + (depth + 1) * 0.275;
  return { x, y, depth, scale, opacity };
}

function orbitPath(tiltDeg, front) {
  const rad = (tiltDeg * Math.PI) / 180;
  const cosT = Math.cos(rad);
  const sinT = Math.sin(rad);
  const startAngle = front ? 0 : Math.PI;
  const endAngle = front ? Math.PI : Math.PI * 2;
  const steps = 36;
  let d = "";
  for (let i = 0; i <= steps; i++) {
    const a = startAngle + ((endAngle - startAngle) * i) / steps;
    const x0 = Math.cos(a) * RX;
    const y0 = Math.sin(a) * RY;
    const x = 320 + x0 * cosT - y0 * sinT;
    const y = 320 + x0 * sinT + y0 * cosT;
    d += `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)} `;
  }
  return d;
}

function AtomScene({ energized }) {
  const id = useId().replaceAll(":", "");
  const [tick, setTick] = useState(0);
  const svgRef = useRef(null);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let rafId = null;
    let visible = false;
    let last = performance.now();

    const loop = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const mult = energized ? 2.6 : 1;
      setTick((t) => t + dt * mult);
      if (visible) rafId = requestAnimationFrame(loop);
    };

    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible && !rafId) {
        last = performance.now();
        rafId = requestAnimationFrame(loop);
      } else if (!visible && rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    });

    observer.observe(el);
    return () => {
      observer.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [energized]);

  const points = ORBITS.map((o) =>
    orbitPoint(o.tilt, o.phase + tick * o.speed)
  );

  function renderAvatars(front) {
    return points.map((point, index) => (
      <g
        key={index}
        transform={`translate(${point.x.toFixed(1)} ${point.y.toFixed(1)}) scale(${point.scale.toFixed(2)})`}
        opacity={point.opacity}
        visibility={(point.depth >= 0) === front ? "visible" : "hidden"}
      >
        <circle
          r="24"
          fill="var(--white, #ffffff)"
          stroke="var(--purple, #7665ff)"
          strokeOpacity="0.65"
          strokeWidth="1.5"
        />
        <circle
          cy="-6"
          r="6"
          fill="none"
          stroke="var(--purple, #7665ff)"
          strokeWidth="1.8"
        />
        <path
          d="M-11 13 C-11 1 11 1 11 13"
          fill="none"
          stroke="var(--purple, #7665ff)"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </g>
    ));
  }

  return (
    <svg
      ref={svgRef}
      className="h-auto w-full max-w-[460px] select-none"
      viewBox="0 0 640 640"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`${id}-sphere`} cx="32%" cy="25%" r="80%">
          <stop stopColor="#ffffff" />
          <stop offset="0.63" stopColor="#f0eeff" />
          <stop offset="1" stopColor="#7665ff" stopOpacity="0.24" />
        </radialGradient>
        <radialGradient id={`${id}-shadow`}>
          <stop stopColor="#7665ff" stopOpacity="0.14" />
          <stop offset="1" stopColor="#7665ff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-rim`}>
          <stop offset="0.7" stopColor="#7665ff" stopOpacity="0" />
          <stop offset="0.85" stopColor="#7665ff" stopOpacity="0.09" />
          <stop offset="1" stopColor="#7665ff" stopOpacity="0" />
        </radialGradient>
        <clipPath id={`${id}-clip`}>
          <circle cx="320" cy="320" r="91" />
        </clipPath>
      </defs>

      <ellipse cx="320" cy="486" rx="128" ry="29" fill={`url(#${id}-shadow)`} />

      {ORBITS.map((orbit, index) => (
        <path
          key={`back-${index}`}
          d={orbitPath(orbit.tilt, false)}
          stroke={orbit.color}
          strokeOpacity={orbit.color === "#a8e62e" ? "0.45" : "0.24"}
          strokeWidth="1.25"
        />
      ))}

      <g
        stroke="var(--lime, #a8e62e)"
        strokeWidth={energized ? "1.8" : "1.1"}
        opacity={energized ? "0.75" : "0.45"}
      >
        <polygon
          points={points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")}
        />
        {points.map((p, index) => (
          <line key={index} x1="320" y1="320" x2={p.x} y2={p.y} />
        ))}
      </g>

      {renderAvatars(false)}

      <g>
        <circle cx="320" cy="320" r="115" fill={`url(#${id}-rim)`} />
        <circle cx="320" cy="320" r="91" fill="#ffffff" />
        <circle
          cx="320"
          cy="320"
          r="91"
          fill={`url(#${id}-sphere)`}
          stroke="#7665ff"
          strokeOpacity="0.14"
        />
        <g clipPath={`url(#${id}-clip)`}>
          <text
            x="320"
            y="337"
            textAnchor="middle"
            fill="#7665ff"
            fontFamily="Inter, ui-sans-serif, system-ui, sans-serif"
            fontSize="42.875"
            fontWeight="900"
            letterSpacing="-2.625"
          >
            CC
          </text>
        </g>
      </g>

      {ORBITS.map((orbit, index) => (
        <path
          key={`front-${index}`}
          d={orbitPath(orbit.tilt, true)}
          stroke={orbit.color}
          strokeOpacity={orbit.color === "#a8e62e" ? "0.6" : "0.34"}
          strokeWidth="1.25"
        />
      ))}

      <circle
        cx="320"
        cy="320"
        r={energized ? "5" : "3.5"}
        fill="var(--lime, #a8e62e)"
      />

      {renderAvatars(true)}
    </svg>
  );
}

export default function EcosystemSection() {
  const [energized, setEnergized] = useState(false);

  const handleBoost = () => {
    setEnergized(true);
    window.setTimeout(() => setEnergized(false), 1800);
  };

  return (
    <section
      id="about"
      className="w-full overflow-hidden border-b border-[var(--line)] bg-[var(--paper)] pt-6 pb-16 md:pt-10 md:pb-24"
    >
      <div className="mx-auto w-full max-w-[var(--wrap,1280px)] px-5 md:px-10">
        <div className="font-mono text-[8.75px] uppercase tracking-[0.14em] text-[var(--purple)]">
          01 / The ecosystem
        </div>

        <div className="mt-6 grid grid-cols-1 items-center gap-10 lg:grid-cols-2 lg:gap-14">
          <div className="relative z-10">
            <h2 className="m-0 text-[clamp(33.25px,9.188vw,66.5px)] font-black uppercase leading-[0.92] tracking-[-0.045em] text-[var(--ink)] sm:text-[clamp(42px,5.25vw,66.5px)]">
              <span className="block">Where</span>
              <span className="block">Students</span>
              <span className="block">
                <button
                  type="button"
                  onClick={handleBoost}
                  className="cursor-pointer border-0 bg-transparent p-0 text-left font-black uppercase text-[var(--purple)] transition-transform duration-200 hover:translate-x-1"
                  aria-label="Build: energize the student network"
                >
                  Build.
                </button>
              </span>
            </h2>

            <p className="mt-6 text-lg font-bold tracking-[-0.025em] text-[var(--ink)] sm:mt-7 sm:text-2xl">
              Big ideas. Connected people.
            </p>
            <p className="mt-2.5 max-w-[440px] text-[12.25px] leading-[1.65] text-[var(--muted)] sm:mt-3 sm:text-[13.125px]">
              CampusCode brings students, teams, organizers and hackathons into
              one connected ecosystem.
            </p>
          </div>

          <div className="flex items-center justify-center">
            <AtomScene energized={energized} />
          </div>
        </div>
      </div>
    </section>
  );
}
