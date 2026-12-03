import EventTickets from "./EventTickets";

// Ported from the preview. Adapted: the preview read placeholder events
// from ./landingContent (other organisations' events) and rendered an
// unused calendar variant. The real app passes REAL events in via the
// `events` prop (mapped in LandingPage.jsx from GET /hackathons/public,
// with an OpenVerse '26 fallback when nothing is live). No invented data.

export default function HackathonsSection({ events = [] }) {
  return (
    <section
      id="hackathons"
      className="border-line bg-canvas landing-section"
    >
      <div className="workspace-width">
        <p className="mb-4 font-mono text-[10px] uppercase tracking-[.14em] text-purple">
          04 / The arena
        </p>
        <div className="mb-9 flex flex-wrap items-end justify-between gap-5 md:mb-11">
          <div>
            <h2 className="arena-heading">
              Enter the arena<span className="text-purple">.</span>
            </h2>
            <p className="mt-3 text-[14px] leading-relaxed text-muted">
              Find a challenge worth building.
            </p>
          </div>
          <a href="/register" className="arena-view-all">
            View all <span aria-hidden="true">↗</span>
          </a>
        </div>
        <EventTickets events={events} />
      </div>
    </section>
  );
}
