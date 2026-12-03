import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { MagneticButton } from "./ui/magnetic-button.tsx";

// Ported from the preview's App.jsx SiteHeader. Adapted for the real app:
// Login / Sign up / logo use react-router <Link> (SPA navigation, no full
// reload); section links stay plain <a href="#..."> anchors that scroll
// within the landing. The header is only rendered inside the landing.

export default function SiteHeader({ menuOpen, setMenuOpen }) {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={`site-header${scrolled ? " is-scrolled" : ""}`}
      id={"top"}
    >
      {" "}
      <Link
        className={"brand"}
        to="/"
        aria-label={"CAMPUSCODE home"}
      >
        {" "}
        <img
          className={"brand-mark"}
          src="/campuscode-logo-mark.png"
          alt=""
          aria-hidden="true"
        />{" "}
        <span className={"brand-wordmark"}>CAMPUSCODE</span>
      </Link>{" "}
      <button
        type={"button"}
        className={`menu-toggle${menuOpen ? " is-open" : ""}`}
        aria-label={menuOpen ? "Close navigation" : "Open navigation"}
        aria-expanded={menuOpen}
        aria-controls={"primary-nav"}
        onClick={() => setMenuOpen(!menuOpen)}
      >
        <span></span>
        <span></span>
      </button>{" "}
      <nav
        className={`nav-links${menuOpen ? " nav-open" : ""}`}
        id={"primary-nav"}
        aria-label={"Primary navigation"}
      >
        {" "}
        <a href={"#about"}>Ecosystem</a>{" "}
        <a href={"#watch"}>Watch</a>{" "}
        <a href={"#how-it-works"}>How it works</a>{" "}
        <a href={"#tracks"}>Tickets</a>{" "}
        <a href={"#mission"}>Mission</a>{" "}
        <div className={"nav-mobile-auth"}>
          <Link className={"nav-mobile-login"} to={"/login"}>
            Login
          </Link>{" "}
          <Link className={"button button-dark button-small"} to={"/signup"}>
            Sign up <span aria-hidden={"true"}>↗</span>
          </Link>
        </div>{" "}
      </nav>{" "}
      <div className={"nav-actions"}>
        {" "}
        <Link className={"nav-login"} to={"/login"}>
          Login
        </Link>{" "}
        <MagneticButton>
          <Link className={"button button-dark button-small"} to={"/signup"}>
            Sign up <span aria-hidden={"true"}>↗</span>
          </Link>
        </MagneticButton>{" "}
      </div>{" "}
    </header>
  );
}
