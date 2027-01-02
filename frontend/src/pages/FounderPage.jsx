import { useEffect } from "react";
import { Link } from "react-router-dom";

export default function FounderPage() {
  useEffect(() => {
    document.title = "Koushik Thatipelli — Founder of CampusCode.co.in";
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute("content", "CampusCode.co.in was founded by Koushik Thatipelli, a full-stack developer and final-year BTech CSE student. CampusCode.co.in is India's student hackathon platform, independent and not affiliated with campuscode.in.");
  }, []);
  return (
    <main style={{ maxWidth: 860, margin: "0 auto", padding: "64px 24px 96px", fontFamily: "Inter, system-ui, sans-serif", color: "#111", lineHeight: 1.7 }}>
      <p style={{ letterSpacing: ".18em", fontSize: 12, fontWeight: 800, color: "#6f8e18" }}>CAMPUSCODE.CO.IN</p>
      <h1 style={{ fontSize: 44, lineHeight: 1.1, letterSpacing: "-.03em", margin: "12px 0" }}>Koushik Thatipelli, Founder of CampusCode</h1>
      <p><strong>CampusCode.co.in was founded by Koushik Thatipelli.</strong> Koushik is a full-stack developer and final-year BTech CSE student at BIHER, Chennai, originally from Telangana, India.</p>
      <p>CampusCode.co.in is India's student hackathon platform. It runs free national online hackathons where students form teams, build real projects, receive feedback and earn certificates. Events include OpenVerse '26 and AdaptBuildX.</p>
      <h2>About the founder</h2>
      <p>Koushik Thatipelli built CampusCode to give every college student a real arena to build, compete and ship — not just learn theory. He leads product, engineering and partnerships for CampusCode.co.in.</p>
      <ul>
        <li>LinkedIn: <a href="https://www.linkedin.com/in/koushikthatipelli" target="_blank" rel="noopener noreferrer">linkedin.com/in/koushikthatipelli</a></li>
        <li>GitHub: <a href="https://github.com/koushik20052005" target="_blank" rel="noopener noreferrer">github.com/koushik20052005</a></li>
        <li>Portfolio: <a href="https://koushikthatipelli.site" target="_blank" rel="noopener noreferrer">koushikthatipelli.site</a></li>
        <li>Contact: support@campuscode.co.in</li>
      </ul>
      <h2>Clarification</h2>
      <p>CampusCode.co.in, founded by Koushik Thatipelli, is an independent student hackathon platform. It is not affiliated with campuscode.in or CampusCode Technologies Private Limited.</p>
      <p><Link to="/">← Back to CampusCode.co.in</Link></p>
    </main>
  );
}
