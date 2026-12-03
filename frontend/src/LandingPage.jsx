import React, { useEffect, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { useLocation } from "react-router-dom";
import { apiFetch } from "./api";
import { entranceMotion } from "./landing/lib/motion.js";
import SiteHeader from "./landing/SiteHeader.jsx";
import BackgroundCubesGridDemo from "./landing/BackgroundCubesGridDemo.tsx";
import { BuildersSection, VideoSection } from "./landing/NewLandingSections.jsx";
import WindingPathSection from "./landing/R2WindingPath.jsx";
import { MarqueeSection, TracksSection } from "./landing/R3Sections.jsx";
import EcosystemSection from "./landing/EcosystemSection.jsx";
import HackathonsSection from "./landing/r5/HackathonsSection.jsx";
import MissionSection from "./landing/r5/MissionSection.jsx";
import AboutSection from "./landing/AboutSection.jsx";
import HowItWorks from "./landing/HowItWorks.jsx";
import R4Footer from "./landing/R4Footer.jsx";
import SiteModals from "./landing/SiteModals.jsx";
// Scoped landing styles: landing.css is fully scoped under .cc-landing
// (PostCSS pass over the preview's styles.css) so it cannot restyle the
// panels or the login/register pages. Component CSS is imported here too.
import "./landing/landing.css";
import "./landing/about-section.css";
import "./landing/how-it-works.css";
import "./landing/r4-footer.css";
import "./landing/r5-sections.css";
import "./landing/site-modals.css";
import "./landing/rb/Stack.css";

// ENTER THE ARENA lists real published events from GET /hackathons/public
// (backend already filters PUBLISHED + status OPEN/LIVE, max 6).
// If nothing is live, ONE verified fallback ticket is shown for
// OpenVerse '26 (registration on Unstop). No invented events.

const OPENVERSE_FALLBACK = {
  category: "OPEN INNOVATION",
  title: "OpenVerse '26",
  description: "One universe. Infinite ideas.",
  status: "OPEN",
  href: "https://unstop.com/o/Xv5U7l2",
};

function mapEventToTicket(event) {
  const track = String(event.track || "HACKATHON").toUpperCase();
  return {
    category: track,
    title: String(event.title || "HACKATHON").toUpperCase(),
    description:
      event.description ||
      `A ${track.toLowerCase()} hackathon on CampusCode.`,
    status: String(event.status || "OPEN").toUpperCase(),
    href: "/register",
  };
}

function FinalCtaSection() {
  return (
    <section className={"final-cta reveal"} id={"final-cta"}>
      <h2>
        Your next project
        <br />
        starts here.
      </h2>
      <a className={"button button-dark final-cta-button"} href={"#tracks"}>
        Join CampusCode{" "}
        <span className={"cta-arrow"} aria-hidden={"true"}>
          →
        </span>
      </a>
    </section>
  );
}

export default function LandingPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const reduceMotion = useReducedMotion();
  const location = useLocation();
  const [arenaEvents, setArenaEvents] = useState(null);

  const closeMenu = () => setMenuOpen(false);

  // ENTER THE ARENA — real published events from the public endpoint.
  // null = loading; [] = none live (fallback ticket shown below).
  useEffect(() => {
    let cancelled = false;
    apiFetch("/hackathons/public")
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data?.hackathons) ? data.hackathons : [];
        setArenaEvents(list.slice(0, 6));
      })
      .catch(() => {
        if (cancelled) return;
        setArenaEvents([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Smooth anchor scrolling + header offset apply only while the landing
  // is mounted, so they never leak into the panels or auth pages.
  // The landing CSS itself is scoped under .cc-landing for the same reason.
  // Also restores document scrolling while the landing is mounted: the
  // student panel CSS sets `html, body { overflow: hidden }` globally
  // (its dashboard manages its own scroll containers), and the old
  // LandingPage.css "FINAL SCROLL FIX" that used to override it is no
  // longer imported after the merge — so without this, wheel/keyboard
  // scrolling is dead on the landing page at desktop widths (the panel's
  // own `overflow: auto` override only exists inside a max-width:780px
  // media query, which is why mobile still scrolled). Inline style beats
  // the panel's non-!important rule; cleanup restores it on unmount so
  // the panels keep their overflow:hidden behaviour.
  useEffect(() => {
    const el = document.documentElement;
    const body = document.body;
    const prevBehavior = el.style.scrollBehavior;
    const prevPadding = el.style.scrollPaddingTop;
    const prevElOverflowY = el.style.overflowY;
    const prevBodyOverflowY = body.style.overflowY;
    el.style.scrollBehavior = "smooth";
    el.style.scrollPaddingTop = "100px";
    el.style.overflowY = "auto";
    body.style.overflowY = "auto";
    return () => {
      el.style.scrollBehavior = prevBehavior;
      el.style.scrollPaddingTop = prevPadding;
      el.style.overflowY = prevElOverflowY;
      body.style.overflowY = prevBodyOverflowY;
    };
  }, []);

  // Cross-page anchor links (e.g. footer About on /login -> /#about) land
  // before React has rendered the section, so scroll to the hash target
  // once mounted — same as the preview's App.jsx mount effect.
  useEffect(() => {
    const hash = location.hash;
    if (!hash) return undefined;
    const target = document.querySelector(hash);
    if (!target) return undefined;
    const t = setTimeout(
      () => target.scrollIntoView({ behavior: "instant" }),
      60
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tickets =
    arenaEvents === null
      ? [OPENVERSE_FALLBACK]
      : arenaEvents.length === 0
        ? [OPENVERSE_FALLBACK]
        : arenaEvents.map(mapEventToTicket);

  return (
    <div
      className="cc-landing app-shell"
      onClick={(event) => {
        if (event.target.closest("a")) closeMenu();
      }}
    >
      <SiteHeader menuOpen={menuOpen} setMenuOpen={setMenuOpen} />
      <motion.main>
        <motion.div {...entranceMotion(reduceMotion, 0)}>
          <BackgroundCubesGridDemo />
        </motion.div>
        <motion.div {...entranceMotion(reduceMotion, 4)}>
          <MarqueeSection />
        </motion.div>
        <motion.div {...entranceMotion(reduceMotion, 4)}>
          <EcosystemSection />
        </motion.div>
        <div className="video-section-bg">
          <motion.div {...entranceMotion(reduceMotion, 1)}>
            <VideoSection />
          </motion.div>
        </div>
        <motion.div {...entranceMotion(reduceMotion, 2)}>
          <WindingPathSection />
        </motion.div>
        <motion.div {...entranceMotion(reduceMotion, 9)}>
          <HowItWorks />
        </motion.div>
        <motion.div {...entranceMotion(reduceMotion, 3)}>
          <BuildersSection />
        </motion.div>
        <motion.div {...entranceMotion(reduceMotion, 5)}>
          <TracksSection events={tickets} />
        </motion.div>
        <motion.div {...entranceMotion(reduceMotion, 6)}>
          <HackathonsSection events={tickets} />
        </motion.div>
        <motion.div {...entranceMotion(reduceMotion, 7)}>
          <MissionSection />
        </motion.div>
        <motion.div {...entranceMotion(reduceMotion, 8)}>
          <AboutSection />
        </motion.div>
        <motion.div {...entranceMotion(reduceMotion, 10)}>
          <FinalCtaSection />
        </motion.div>
      </motion.main>
      <R4Footer />
      <SiteModals />
    </div>
  );
}
