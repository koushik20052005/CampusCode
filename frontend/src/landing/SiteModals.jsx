import { useCallback, useEffect, useRef, useState } from 'react';
import './site-modals.css';

/* Shared modal system for the legal/support links.
 *
 * The footer (R4Footer) and the signup form (AuthPage) both need to open
 * these popups, and both are rendered in different branches of App.jsx,
 * so the opener is a tiny window event bus: any component calls
 * openSiteModal(kind) and the single <SiteModals /> mounted in App.jsx
 * renders it. No prop drilling, no duplicate modal code.
 */

export function openSiteModal(kind) {
  window.dispatchEvent(new CustomEvent('campuscode:open-modal', { detail: kind }));
}

const TITLES = {
  terms: { eyebrow: 'CAMPUSCODE / LEGAL', title: 'Terms and Conditions' },
  privacy: { eyebrow: 'CAMPUSCODE / LEGAL', title: 'Privacy Policy' },
  contact: { eyebrow: 'CAMPUSCODE / SUPPORT', title: 'Contact us' },
  rules: { eyebrow: 'CAMPUSCODE / GUIDES', title: 'Hackathon Rules' },
  faq: { eyebrow: 'CAMPUSCODE / GUIDES', title: 'Frequently asked questions' },
};

function TermsBody() {
  return (
    <div className="site-modal-body">
      <p className="site-modal-updated">Last updated: December 2026</p>
      <h3>1. Who can join</h3>
      <p>CampusCode is free for students. You must be a currently enrolled college student (or a recent graduate) to join a hackathon. We may ask for a valid college email or student ID to verify you.</p>
      <h3>2. Your account</h3>
      <p>You are responsible for everything that happens under your account. Keep your password private and do not share your account. One account per person.</p>
      <h3>3. Fair play</h3>
      <p>Build your own work. Do not copy another team&apos;s project or pass off someone else&apos;s work as your own. Teams that break this can be disqualified, and their certificates revoked.</p>
      <h3>4. Code of conduct</h3>
      <p>Be respectful to other participants, organisers, and judges. No harassment, hate speech, or cheating. Organisers may remove anyone who breaks this, without a refund of any fee paid.</p>
      <h3>5. Your submissions</h3>
      <p>You keep full ownership of your project. By submitting, you allow CampusCode to show it on leaderboards, results pages, and social media posts for that event.</p>
      <h3>6. Certificates</h3>
      <p>Certificates are issued for participation and results, as shown on your profile. CampusCode may revoke a certificate if a submission is later found to break these terms.</p>
      <h3>7. Your data</h3>
      <p>We collect your name, email, college, and submissions to run the platform. We never sell your data. See our Privacy Policy for the full detail.</p>
      <h3>8. Prizes and liability</h3>
      <p>CampusCode is a student-run platform provided as-is. Prizes and goodies are as announced for each event. We may change an event&apos;s dates or rounds with notice. We are not liable for any loss from participating.</p>
      <h3>9. Changes to these terms</h3>
      <p>We may update these terms from time to time. The version on this page is the one that applies.</p>
    </div>
  );
}

function PrivacyBody() {
  return (
    <div className="site-modal-body">
      <p className="site-modal-updated">Last updated: December 2026</p>
      <h3>What we collect</h3>
      <p>Your name, email address, college name, CampusCode ID, team details, and your submissions (links and text you submit). We also collect basic usage data so we can see which pages break and fix them.</p>
      <h3>How we use it</h3>
      <p>To run hackathons: registrations, teams, rounds, judging, results, and certificates. To email you about events you joined. To improve the platform. Nothing else.</p>
      <h3>What we never do</h3>
      <p>We never sell your data. We never share it with advertisers. We never show your email address publicly.</p>
      <h3>Who can see what</h3>
      <p>Your name, college, and team are visible to event organisers and on public leaderboards and results pages. Your email is visible only to CampusCode organisers — never to other participants.</p>
      <h3>How long we keep it</h3>
      <p>We keep your data while your account is active. You can ask us to delete your account and your data at any time.</p>
      <h3>Your rights</h3>
      <p>Write to <a className="site-modal-mail" href="mailto:support@campuscode.co.in">support@campuscode.co.in</a> to ask what data we hold about you, correct it, or delete it. We will answer within a few working days.</p>
    </div>
  );
}

function ContactBody() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);

  if (sent) {
    return (
      <div className="site-modal-body site-modal-success">
        <div className="site-modal-check" aria-hidden="true">✓</div>
        <h3>Thanks — we&apos;ll get back to you.</h3>
        <p>Your message is noted. We usually reply within a couple of working days.</p>
        <p className="site-modal-note">Preview only — this form doesn&apos;t send a real email yet. To reach us for real, write to <a className="site-modal-mail" href="mailto:support@campuscode.co.in">support@campuscode.co.in</a>.</p>
        <button type="button" className="site-modal-btn" onClick={() => { setSent(false); setName(''); setEmail(''); setMessage(''); }}>
          Send another message
        </button>
      </div>
    );
  }

  return (
    <div className="site-modal-body">
      <p>Stuck somewhere, or have a question about an event? Write to us directly:</p>
      <p>
        <a className="site-modal-mail" href="mailto:support@campuscode.co.in">support@campuscode.co.in</a>
        <br />
        <a className="site-modal-mail" href="mailto:hello@campuscode.co.in">hello@campuscode.co.in</a>
      </p>
      <p>Or leave a message here and we&apos;ll get back to you at the email you give us.</p>
      <form
        className="site-modal-form"
        noValidate
        onSubmit={(e) => { e.preventDefault(); setSent(true); }}
      >
        <label>
          <span>Your name</span>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your full name" required />
        </label>
        <label>
          <span>Your email</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@college.edu" required />
        </label>
        <label>
          <span>Message</span>
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} placeholder="How can we help?" rows={4} required />
        </label>
        <button type="submit" className="site-modal-btn">Send message →</button>
      </form>
    </div>
  );
}

function RulesBody() {
  return (
    <div className="site-modal-body">
      <h3>Teams</h3>
      <p>Teams are 1 to 4 members. Solo is allowed, and inter-college teams are allowed unless an event says otherwise.</p>
      <h3>Deadlines</h3>
      <p>Every round has a deadline on the portal. Late submissions don&apos;t count — the portal closes the round on time.</p>
      <h3>Your own work</h3>
      <p>Your project must be your own. Don&apos;t copy another team&apos;s project. Using AI tools is allowed unless the event rules say otherwise, but you must be able to explain your own code in the demo.</p>
      <h3>Submissions</h3>
      <p>One submission per team per round. The team leader submits for the whole team, and the submission is final once the round closes.</p>
      <h3>Judging</h3>
      <p>Scores come from the published rubric — theme fit, innovation, feasibility, and clarity. The organiser&apos;s decision is final.</p>
      <h3>Conduct</h3>
      <p>No harassment or hate speech. Breaking the code of conduct can get a team removed from the event.</p>
      <h3>Prizes</h3>
      <p>Prizes are announced per event and go out after results are published.</p>
    </div>
  );
}

function FaqBody() {
  return (
    <div className="site-modal-body">
      <h3>Who can join?</h3>
      <p>Any college student in India. Most events are free for students.</p>
      <h3>Is it free?</h3>
      <p>Yes — taking part is free. A few events may have a small fee, shown clearly before you register.</p>
      <h3>How big can a team be?</h3>
      <p>1 to 4 members. You can join solo and find teammates on the platform.</p>
      <h3>How do rounds work?</h3>
      <p>Each event has up to 3 rounds — Idea, then Prototype, then Demo. Only selected teams move to the next round.</p>
      <h3>Do I get a certificate?</h3>
      <p>Yes. Every team that submits gets a participation certificate, and top teams get certificates of achievement on their profile.</p>
      <h3>How do I get my prize?</h3>
      <p>Winners are announced on the results page. Prizes go out within the timeline announced for that event.</p>
      <h3>I can&apos;t log in / my OTP isn&apos;t coming</h3>
      <p>Write to <a className="site-modal-mail" href="mailto:support@campuscode.co.in">support@campuscode.co.in</a> with your registered email and CampusCode ID, and we&apos;ll help.</p>
    </div>
  );
}

function ModalBody({ kind }) {
  if (kind === 'terms') return <TermsBody />;
  if (kind === 'privacy') return <PrivacyBody />;
  if (kind === 'contact') return <ContactBody />;
  if (kind === 'rules') return <RulesBody />;
  if (kind === 'faq') return <FaqBody />;
  return null;
}

/** Single modal host — mount once in App.jsx. Listens for openSiteModal(). */
export default function SiteModals() {
  const [kind, setKind] = useState(null);
  const closeRef = useRef(null);

  useEffect(() => {
    const onOpen = (e) => {
      if (e.detail && TITLES[e.detail]) setKind(e.detail);
    };
    window.addEventListener('campuscode:open-modal', onOpen);
    return () => window.removeEventListener('campuscode:open-modal', onOpen);
  }, []);

  const close = useCallback(() => setKind(null), []);

  useEffect(() => {
    if (!kind) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (closeRef.current) closeRef.current.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [kind, close]);

  if (!kind) return null;
  const meta = TITLES[kind];

  return (
    <div className="site-modal-root">
      <div
        className="site-modal-backdrop"
        onClick={close}
        data-testid="site-modal-backdrop"
      >
        <div
          className="site-modal"
          role="dialog"
          aria-modal="true"
          aria-label={meta.title}
          data-modal-kind={kind}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="site-modal-head">
            <div>
              <div className="site-modal-eyebrow">{meta.eyebrow}</div>
              <h2 className="site-modal-title">{meta.title}</h2>
            </div>
            <button
              type="button"
              className="site-modal-close"
              aria-label="Close"
              ref={closeRef}
              onClick={close}
            >
              ×
            </button>
          </div>
          <ModalBody kind={kind} />
        </div>
      </div>
    </div>
  );
}
