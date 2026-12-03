import { hackathons } from "./landingContent";
import EventTickets from "./EventTickets";
import EventCalendar from "./EventCalendar";

export default function HackathonsSection({ variant = "tickets" }) {
  return (
    <section
      id="hackathons"
      className="border-line bg-canvas landing-section"
    >
      <div className="workspace-width">
        <p className="mb-4 font-mono text-[8.75px] uppercase tracking-[.14em] text-purple">
          04 / The arena
        </p>
        <div className="mb-9 flex flex-wrap items-end justify-between gap-5 md:mb-11">
          <div>
            <h2 className="arena-heading">
              Enter the arena<span className="text-purple">.</span>
            </h2>
            <p className="mt-3 text-[12.25px] leading-relaxed text-muted">
              Find a challenge worth building.
            </p>
          </div>
          <a href="/register" className="arena-view-all">
            View all <span aria-hidden="true">↗</span>
          </a>
        </div>
        {variant === "calendar" ? (
          <EventCalendar events={hackathons} />
        ) : (
          <EventTickets events={hackathons} />
        )}
      </div>
    </section>
  );
}
