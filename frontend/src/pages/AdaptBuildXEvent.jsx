import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import SiteHeader from "../landing/SiteHeader.jsx";
import R4Footer from "../landing/R4Footer.jsx";
import "../landing/landing.css";
import "../landing/r4-footer.css";
import "./AdaptBuildXEvent.css";

const BANNER = "https://d8it4huxumps7.cloudfront.net/uploads/images/opportunity/banner/6b3654b8addeb_adaptbuildx.png";
const WHATSAPP = "https://chat.whatsapp.com/KN2svZHtJYI5eGSMlEUm2t";
const UNSTOP = "https://unstop.com/p/adaptbuildx-campus-code-1905771";

export default function AdaptBuildXEvent() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [registered, setRegistered] = useState(null);
  useEffect(() => {
    const el = document.documentElement; const body = document.body;
    const prevEl = el.style.overflowY; const prevBody = body.style.overflowY;
    el.style.overflowY = "auto"; body.style.overflowY = "auto";
    window.scrollTo(0,0);
    fetch("https://campuscode-production-cec1337d.up.railway.app/api/hackathons/public").then(r=>r.json()).then(j=>{const h=(j.hackathons||[]).find(x=>x.title==="AdaptBuildX"); if(h) setRegistered(h.participant_count ?? h.registered_count ?? h.registrations ?? 0);}).catch(()=>setRegistered(0));
    return () => { el.style.overflowY = prevEl; body.style.overflowY = prevBody; };
  }, []);
  return (
    <div className="cc-landing app-shell">
      <SiteHeader menuOpen={menuOpen} setMenuOpen={setMenuOpen} />
    <main className="abx-page">
      <section className="abx-hero">
        <img src={BANNER} alt="AdaptBuildX — Official Partner Adaption, Powered By Unstop, prize pool Rs 25,000" />
        <p className="abx-eyebrow">National Online Hackathon · Official Partner: Adaption · Powered By Unstop</p>
        <h1>Adapt<span>Build</span><em>X</em></h1>
        <p className="abx-tag">Turn Ideas Into Real Solutions</p>
        <p className="abx-lead">Registrations 1 Jan – 4 Feb 2027 · Team 1–4 · Cross-college allowed · Free entry</p>
        <div className="abx-actions">
          <Link className="abx-btn primary" to="/register">Register on CampusCode</Link>
          <Link className="abx-btn" to="/login">Login</Link>
          <a className="abx-btn dark" href={UNSTOP} target="_blank" rel="noreferrer">Register on Unstop</a>
        </div>
        <p className="abx-note">Create your CampusCode account for submissions. Official registration is also available on Unstop.</p>
        <div className="abx-registered"><span>Registered Students</span><strong>{registered === null ? "—" : registered}</strong><small>Registrations open 1 Jan 2027 · Team 1–4</small></div>
      </section>
      <section className="abx-grid">
        <article className="student-panel-card"><div className="student-panel-title"><span>PRIZE POOL</span></div><h2>₹25,000 Prize Pool</h2><ul><li>1st — ₹8,000</li><li>2nd — ₹5,000</li><li>3rd — ₹3,000</li><li>9 winners — ₹1,000 each</li></ul></article>
        <article className="student-panel-card"><div className="student-panel-title"><span>ADAPTION CREDITS</span></div><h2>Adaption Credits</h2><p><b>500 credits</b> for every participant in Round 1 prototyping.</p><p><b>+500 credits</b> for teams advancing to Round 2.</p></article>
        <article className="student-panel-card"><div className="student-panel-title"><span>WHO CAN JOIN</span></div><h2>Who can join?</h2><p>College students, team size 1–4, cross-college teams allowed, free entry, fully online.</p></article>
      </section>
      <section className="abx-rounds">
        <h2>Rounds</h2>
        <article><span>Round 1 · 5–7 Feb 2027 · Starts 9:00 AM IST</span><h3>Problem, Solution and Adaption Prototyping</h3><p><b>What to submit:</b> Your own problem statement, your solution, and Adaption prototyping proof.</p><p>Use Adaption to create training datasets or experiment with building custom models. Every participant gets 500 Adaption credits.</p><p><b>Submission on:</b> CampusCode</p></article>
        <article><span>Round 2 · 9–12 Feb 2027 · Starts 9:00 AM IST</span><h3>Build With Adaption AI</h3><p><b>What to submit:</b> Full working solution, demo video, project report, GitHub repository and live demo.</p><p>Selected teams get 500 additional Adaption credits and build the complete product.</p><p><b>Submission on:</b> CampusCode</p></article>
      </section>
      <section className="abx-cta">
        <h2>Joining the WhatsApp group is mandatory</h2>
        <p>All updates and submission instructions will be shared there.</p>
        <div className="abx-actions center">
          <a className="abx-btn primary" href={WHATSAPP} target="_blank" rel="noreferrer">Join WhatsApp Group</a>
          <Link className="abx-btn" to="/register">Create CampusCode Account</Link>
        </div>
      </section>
    </main>
      <R4Footer />
    </div>
  );
}
