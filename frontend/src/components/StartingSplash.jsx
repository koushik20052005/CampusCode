// Starting splash — the approved 3s intro card sequence (BUILD. / COMPETE. /
// SHIP. / brand card), copied from the campuscode-starting-animation-preview
// artifact. Full-screen overlay on the white #ffffff background with a
// subtle light-grey dot texture; plays once on
// StudentPanel mount, then fades out to reveal the dashboard underneath.
// The dashboard is rendered underneath from the start, so a timer failure
// can never leave a blank screen — a hard fallback also forces completion.
import { useEffect, useMemo, useRef, useState } from "react";

// 0 BUILD card (seg 1) · 1 COMPETE card (seg 2) · 2 SHIP card (seg 3)
// 3 Brand card (seg 4) — 750ms each, 3s total — then beat 4, the overlay
// fades out and the dashboard underneath is revealed (dur 0 = no loop).
const BEATS = [
  { card: 0, segs: 1, dur: 750 },
  { card: 1, segs: 2, dur: 750 },
  { card: 2, segs: 3, dur: 750 },
  { card: 3, segs: 4, dur: 750 },
  { card: 4, segs: 4, dur: 0 },
];

const SEG_FILL = ["c-lime", "c-violet", "c-bright", "c-violet"];

// Starfield: 46 tiny faint dots, same distribution as the preview.
function makeStars() {
  const out = [];
  for (let i = 0; i < 46; i++) {
    out.push({
      left: (Math.random() * 100).toFixed(2) + "%",
      top: (Math.random() * 100).toFixed(2) + "%",
      size: Math.random() < 0.75 ? 1 : 2,
      opacity: (0.14 + Math.random() * 0.4).toFixed(2),
    });
  }
  return out;
}

// The three-slash mark, verbatim from the preview.
function SlashMark() {
  return (
    <svg className="brand-logo" viewBox="0 0 56 36" aria-hidden="true">
      <polygon className="slash-1" points="2,36 12,0 20,0 10,36" />
      <polygon className="slash-2" points="21,36 31,0 39,0 29,36" />
      <polygon className="slash-3" points="40,36 50,0 58,0 48,36" transform="translate(-4,0)" />
    </svg>
  );
}

export default function StartingSplash({ onDone }) {
  const [beat, setBeat] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const stars = useMemo(makeStars, []);
  const doneRef = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    let cancelled = false;
    const timers = [];
    const finish = () => {
      if (doneRef.current || cancelled) return;
      doneRef.current = true;
      onDoneRef.current();
    };
    // Reduced motion: skip the intro entirely.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      finish();
      return undefined;
    }
    const advance = (i) => {
      if (cancelled) return;
      setBeat(i);
      if (i < 4) {
        timers.push(setTimeout(() => advance(i + 1), BEATS[i].dur));
      } else {
        setLeaving(true);
        timers.push(setTimeout(finish, 500));
      }
    };
    timers.push(setTimeout(() => advance(1), BEATS[0].dur));
    // Hard fallback: the overlay must never trap the dashboard.
    timers.push(setTimeout(finish, 5000));
    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
    };
  }, []);

  const segs = BEATS[beat].segs;

  return (
    <div
      className={`starting-splash${beat === 4 ? " dash-on" : ""}${leaving ? " leaving" : ""}`}
      role="img"
      aria-label="CampusCode intro sequence: BUILD, COMPETE, SHIP cards, brand card, then the student dashboard"
    >
      <div className="stars" aria-hidden="true">
        {stars.map((s, i) => (
          <span
            key={i}
            style={{ left: s.left, top: s.top, width: s.size, height: s.size, opacity: s.opacity }}
          />
        ))}
      </div>

      <div className={beat === 0 ? "card active" : "card"}>
        <span className="card-tag">01 / Hackathons</span>
        <div className="card-center">
          <span className="card-pill">01 / Hackathons</span>
          <div className="word-wrap">
            <span className="ghost" aria-hidden="true">BUILD</span>
            <p className="big-word">BUILD<span className="dot-lime">.</span></p>
          </div>
          <span className="underline bar-lime"></span>
        </div>
      </div>

      <div className={beat === 1 ? "card active" : "card"}>
        <span className="card-tag">02 / Teams</span>
        <div className="card-center">
          <span className="card-pill">02 / Teams</span>
          <div className="word-wrap">
            <span className="ghost is-compete" aria-hidden="true">COMPETE</span>
            <p className="big-word is-compete">COMPETE<span className="dot-violet">.</span></p>
          </div>
          <span className="underline bar-violet"></span>
        </div>
      </div>

      <div className={beat === 2 ? "card active" : "card"}>
        <span className="card-tag">03 / Demo</span>
        <div className="card-center">
          <span className="card-pill">03 / Demo</span>
          <div className="word-wrap">
            <span className="ghost is-ship" aria-hidden="true">SHIP</span>
            <p className="big-word">SHIP<span className="dot-bright">.</span></p>
          </div>
          <span className="underline bar-bright"></span>
        </div>
      </div>

      <div className={beat === 3 ? "card active" : "card"}>
        <span className="card-tag"><span className="tag-dot" aria-hidden="true"></span>CampusCode</span>
        <div className="card-center">
          <span className="card-pill">Build · Compete · Ship</span>
          <SlashMark />
          <div className="wordmark">CAMPUSCODE</div>
          <p className="brand-line">AI-Powered Hackathon Platform</p>
        </div>
      </div>

      <div className="segments" aria-hidden="true">
        {SEG_FILL.map((fill, si) => (
          <span key={si} className={si < segs ? "segm on" : "segm"}>
            <span className={`segm-fill ${fill}`}></span>
          </span>
        ))}
      </div>
    </div>
  );
}
