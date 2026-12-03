import { useEffect, useRef } from 'react';
import Stack from './rb/Stack';
import BlurText from './rb/BlurText';
import Barcode from './Barcode';
import Reveal from './Reveal';

// Ported: the preview read placeholder tickets from ./r5/landingContent
// (other organisations' events). The real app passes REAL events in via
// the `events` prop instead — see LandingPage.jsx. No invented data.

/* ------------------------------------------------------------------ */
/* Crossing "caution tape" marquee + SHUFFLE THE DECK                 */
/* ------------------------------------------------------------------ */

const BANDS = [
  {
    words: ["IDEAS", "PEOPLE", "PRODUCTS", "INNOVATION", "COMMUNITY"],
    bg: "bg-[var(--lime)]",
    text: "text-black",
    star: "text-black",
    rotate: "-rotate-[4deg] md:-rotate-[2deg]",
    layer: "z-10",
    animation: "tape-scroll 40s linear infinite",
  },
  {
    words: [
      "REGISTRATIONS OPEN",
      "ONLINE HACKATHONS",
      "FREE TO JOIN",
      "TEAM UP",
    ],
    bg: "bg-[var(--purple)]",
    text: "text-white",
    star: "text-[var(--lime)]",
    rotate: "rotate-[5deg] md:rotate-[3deg]",
    layer: "z-0",
    animation: "tape-scroll 46s linear infinite reverse",
  },
];

const COPIES = 3; // repeats of the word list inside one group

function Star({ className }) {
  return (
    <svg
      viewBox="0 0 20 20"
      className={`h-3 w-3 shrink-0 md:h-4 md:w-4 ${className}`}
      fill="currentColor"
    >
      <path d="M10 1C11 7 13 9 19 10C13 11 11 13 10 19C9 13 7 11 1 10C7 9 9 7 10 1Z" />
    </svg>
  );
}

function Band({ band }) {
  const items = Array.from({ length: COPIES }, () => band.words).flat();

  return (
    <div
      className={`absolute left-1/2 top-1/2 w-[140%] -translate-x-1/2 -translate-y-1/2 overflow-hidden py-2.5 shadow-[0_10px_28px_rgba(0,0,0,0.18)] md:py-3.5 ${band.rotate} ${band.layer} ${band.bg} ${band.text}`}
    >
      <div
        className="tape-track flex w-max"
        style={{ animation: band.animation }}
      >
        {[0, 1].map((copy) => (
          <div key={copy} className="flex shrink-0 items-center">
            {items.map((word, i) => (
              <span
                key={i}
                className="flex items-center gap-3 pr-3 text-base font-black uppercase leading-none tracking-tight sm:text-xl md:gap-5 md:pr-5 md:text-3xl"
              >
                <span className="whitespace-nowrap">{word}</span>
                <Star className={band.star} />
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function KeywordMarquee() {
  const scope = useRef(null);

  useEffect(() => {
    const section = scope.current;
    let visible = false;
    const sync = () => {
      section.dataset.visible = String(visible && !document.hidden);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    sync();
    observer.observe(section);
    document.addEventListener("visibilitychange", sync);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  return (
    <section
      ref={scope}
      className="relative z-20 -mt-10 h-[120px] w-full overflow-hidden bg-transparent sm:-mt-12 sm:h-[150px] md:-mt-14 md:h-[200px]"
      aria-label="Ideas, people, products, innovation, community. Registrations open for free online hackathons."
    >
      <style>{`
        @keyframes tape-scroll {
          from { transform: translateX(0); }
          to   { transform: translateX(-50%); }
        }
        [data-visible="false"] .tape-track { animation-play-state: paused !important; }
        @media (prefers-reduced-motion: reduce) {
          .tape-track { animation: none !important; }
        }
      `}</style>

      <div className="absolute inset-0" aria-hidden="true">
        {BANDS.map((band, i) => (
          <Band key={i} band={band} />
        ))}
      </div>
    </section>
  );
}

export { KeywordMarquee as MarqueeSection };

export function SectionHead({ n, label, title }) {
  return (
    <Reveal className="section-head">
      <p className="section-head__label label">
        <span className="purple">{n}</span> {label}
      </p>
      <h2>
        <BlurText text={title} animateBy="words" direction="top" delay={90} className="section-head__blur" />
      </h2>
    </Reveal>
  );
}

/* ---------------- HACKATHON TICKETS: draggable deck of arena passes ---------------- */
/* Tickets come from the `events` prop (real events, mapped in LandingPage). */
const TICKET_TONES = ['purple', 'ink', 'lime'];

function Tracks({ events = [] }) {
  const HACKATHON_TICKETS = events.map((h, i) => ({
    ...h,
    code: `CC-0${i + 1}`,
    tone: TICKET_TONES[i % TICKET_TONES.length],
  }));
  return (
    <section className="section wrap tracks-zoom" id="tracks">
      <div className="tracks tracks--center">
        <div className="tracks__copy tracks__copy--center">
          <SectionHead n="03" label="Enter the arena" title="SHUFFLE THE TICKETS." />
          <p className="tracks__lead tracks__lead--center">
            {HACKATHON_TICKETS.length > 1
              ? `${HACKATHON_TICKETS.length} hackathons, one arena pass. Drag the top ticket away to preview the next challenge.`
              : 'Drag the top ticket away to preview the next challenge.'}
          </p>
        </div>

        <Reveal className="tracks__stack">
          <Stack
            layout="fan"
            visible={3}
            radius={18}
            sendToBackOnClick
            autoplay
            autoplayDelay={3400}
            pauseOnHover
            cards={HACKATHON_TICKETS.map((t) => (
              <div key={t.title} className={`trackcard trackcard--ticket trackcard--${t.tone}`}>
                <div className="trackcard__top label">
                  <span className="trackcard__cat">{t.category}</span>
                  <span className="trackcard__status">{t.status}</span>
                </div>
                <p className="trackcard__title">{t.title}</p>
                <p className="trackcard__desc">{t.description}</p>
                <div className="trackcard__foot">
                  <Barcode value={t.code} height={26} />
                </div>
              </div>
            ))}
          />
        </Reveal>

        <div className="tracks__pills" aria-label="Hackathon statuses">
          {HACKATHON_TICKETS.map((t) => (
            <span key={t.title} className="tracks__pill">
              <span className="mono purple">{t.status}</span>
              <span aria-hidden="true">·</span>
              <span>{t.title}</span>
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

export { Tracks as TracksSection };
