import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import SiteModals, { openSiteModal } from './landing/SiteModals.jsx';
import './arena-auth.css';

/* ------------------------------------------------------------------ */
/* Arena login/signup — ported from the preview (campuscode-changes     */
/* AuthPage.jsx + arena-auth.css) and WIRED to the real backend.        */
/*                                                                      */
/* Single-form flow (no tabs): the login form is the default view,      */
/* "Create account" switches to the signup form, which has a terms      */
/* checkbox + an 18+ checkbox and then a REAL OTP step (6 boxes)        */
/* before the success builder pass (real CampusCode ID).                */
/*                                                                      */
/* Wiring (all calls go to the real API, no mock anywhere):             */
/*  - GET  /auth/captcha        → real SVG captcha (single-use, 5 min)  */
/*  - POST /auth/login          → { email, password, captchaId,         */
/*    captchaText, tfaKey? } — captcha is verified inside login() on    */
/*    the FIRST call only; the 2FA resubmit sends { email, password,    */
/*    tfaKey } with NO captcha (staff without a key get                  */
/*    { requiresTfa: true } and the 2FA card).                          */
/*  - POST /auth/send-otp       → { email, purpose: "register",         */
/*    captchaId, captchaText } (real emailed 6-digit code)              */
/*  - POST /auth/verify-otp     → { email, otp, purpose: "register" }   */
/*  - POST /auth/register       → { name, email, password,              */
/*    age_confirmed, role: "STUDENT", college_name }                    */
/*  - POST /auth/forgot-password / reset-password (forgot flow)         */
/*                                                                      */
/* apiFetch is deliberately NOT used here: it throws on error and       */
/* discards the response flags (captchaFailed / requiresTfa) the        */
/* login flow needs to decide what to show. The local postJSON          */
/* helper below returns { ok, status, data } instead.                   */
/* ------------------------------------------------------------------ */

const API_URL =
  import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

async function postJSON(path, body) {
  const r = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
}

async function getJSON(path) {
  const r = await fetch(`${API_URL}${path}`);
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
}

const EYE_OPEN = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const EYE_OFF = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c6.5 0 10 8 10 8a18.5 18.5 0 0 1-2.16 3.19M6.61 6.61A13.53 13.53 0 0 0 2 12s3.5 8 10 8a9.74 9.74 0 0 0 5.39-1.61" />
    <line x1="2" y1="2" x2="22" y2="22" />
    <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
  </svg>
);

const BARCODE_HEIGHTS = [24, 16, 26, 12, 22, 26, 14, 20, 25];

const STRENGTH_LEVELS = [
  { w: '20%', c: '#c22727', t: 'Too weak — add length, numbers or symbols.' },
  { w: '40%', c: '#c22727', t: 'Weak — keep going.' },
  { w: '60%', c: '#d97706', t: 'Okay — a symbol would help.' },
  { w: '80%', c: '#8fce12', t: 'Strong password.' },
  { w: '100%', c: '#8fce12', t: 'Excellent — very strong.' },
];

function validEmail(v) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());
}

/* Same bar as the backend: min 8 chars, upper + lower + number. */
function passwordMeetsBackend(v) {
  return v.length >= 8 && /[A-Z]/.test(v) && /[a-z]/.test(v) && /[0-9]/.test(v);
}

function strengthFor(v) {
  if (!v) return null;
  let score = 0;
  if (v.length >= 8) score++;
  if (v.length >= 12) score++;
  if (/[a-z]/.test(v) && /[A-Z]/.test(v)) score++;
  if (/\d/.test(v)) score++;
  if (/[^A-Za-z0-9]/.test(v)) score++;
  return STRENGTH_LEVELS[Math.min(score, 4)];
}

const EMPTY_OTP = ['', '', '', '', '', ''];

export default function ArenaAuth({ initialMode = 'login' }) {
  const navigate = useNavigate();
  const initialView = initialMode === 'register' ? 'register' : 'login';
  const [view, setView] = useState(initialView);
  const [success, setSuccess] = useState(null);
  const [copied, setCopied] = useState(false);

  const [liEmail, setLiEmail] = useState('');
  const [liPass, setLiPass] = useState('');
  const [rgName, setRgName] = useState('');
  const [rgEmail, setRgEmail] = useState('');
  const [rgCollege, setRgCollege] = useState('');
  const [rgPass, setRgPass] = useState('');
  const [rgPass2, setRgPass2] = useState('');
  const [terms, setTerms] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [errors, setErrors] = useState({});
  const [showPw, setShowPw] = useState({ 'li-pass': false, 'rg-pass': false, 'rg-pass2': false, 'reset-pass': false });

  // OTP step (register email verification + password-reset code)
  const [otp, setOtp] = useState(EMPTY_OTP);
  const [otpError, setOtpError] = useState('');
  const [otpNote, setOtpNote] = useState('');
  const [otpVerified, setOtpVerified] = useState(false);
  const [devOtp, setDevOtp] = useState(null);
  const [resendIn, setResendIn] = useState(0);

  // Staff 2FA (8-digit key) + forgot-password reset
  const [tfaKey, setTfaKey] = useState('');
  const [pendingCreds, setPendingCreds] = useState(null); // { email, password } for the 2FA resubmit
  const [resetEmail, setResetEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const otpRefs = useRef([]);

  // Captcha (real, server-side) + request state
  const [captchaId, setCaptchaId] = useState('');
  const [captchaSvg, setCaptchaSvg] = useState('');
  const [captchaText, setCaptchaText] = useState('');
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState('');
  const [serverNote, setServerNote] = useState('');

  const strength = strengthFor(rgPass);

  const loadCaptcha = async () => {
    // Render free tier spins down: first request can take ~50s or fail
    // while waking. Retry for up to ~2 min instead of leaving '...'
    // forever (2 Jan 2027: captcha stuck loading on login).
    for (let attempt = 0; attempt < 24; attempt++) {
      try {
        const { ok, data } = await getJSON(`/auth/captcha?t=${Date.now()}`);
        if (ok && data.success && data.svg) {
          setCaptchaId(data.captchaId);
          setCaptchaSvg(data.svg);
          setCaptchaText('');
          return;
        }
      } catch { /* server waking — retry below */ }
      await new Promise((r) => setTimeout(r, 3000));
    }
  };

  useEffect(() => { loadCaptcha(); }, []);

  // Auth pages must scroll: StudentPanel.css sets `html, body {
  // overflow: hidden }` globally (its dashboard manages its own scroll
  // containers), and the landing page's identical override only lives
  // while the landing is mounted — it is restored on unmount, so /login
  // and /signup inherit overflow:hidden and the tall card cannot be
  // scrolled on desktop (the panel's own `overflow: auto` override only
  // exists inside a max-width:780px media query, which is why mobile
  // still scrolled). Same pattern as LandingPage.jsx: inline
  // overflow-y:auto while mounted, restore on cleanup so the panels
  // keep their overflow:hidden behaviour. Also reset to the top:
  // React Router keeps the landing page's scroll offset across
  // navigation, which is why the card's top arrives cut off.
  useEffect(() => {
    const el = document.documentElement;
    const body = document.body;
    const prevElOverflowY = el.style.overflowY;
    const prevBodyOverflowY = body.style.overflowY;
    el.style.overflowY = 'auto';
    body.style.overflowY = 'auto';
    window.scrollTo(0, 0);
    return () => {
      el.style.overflowY = prevElOverflowY;
      body.style.overflowY = prevBodyOverflowY;
    };
  }, []);

  // Resend countdown (server allows one OTP send per email per 5 min)
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const go = (next) => {
    navigate(next === 'register' ? '/signup' : '/login');
  };

  const setErr = (id, msg) => {
    setErrors((prev) => ({ ...prev, [id]: msg || '' }));
    return !msg;
  };

  const clearErr = (id) => {
    setErrors((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const clearServer = () => { setServerError(''); setServerNote(''); };

  // Disabled 9 Dec 2026 — old initializing loader: the new StartingSplash
  // (3s BUILD/COMPETE/SHIP intro) is now the only intro on login.
  // Re-enable by setting SHOW_LEGACY_INITIALIZING = true; the
  // /initializing route and Initializing.jsx are kept intact for rollback.
  const SHOW_LEGACY_INITIALIZING = false;

  const storeSessionAndEnter = (data) => {
    localStorage.setItem('token', data.token);
    localStorage.setItem('user', JSON.stringify(data.user));
    localStorage.setItem('role', data.user.role);
    if (SHOW_LEGACY_INITIALIZING) {
      navigate('/initializing', { replace: true, state: { role: data.user.role } });
      return;
    }
    const role = data.user.role;
    navigate(
      role === 'STUDENT' ? '/student' : role === 'ORGANIZER' ? '/organizer' : role === 'ADMIN' ? '/admin' : '/',
      { replace: true }
    );
  };

  /* ---------------- LOGIN ---------------- */

  const handleLoginSubmit = async (event) => {
    event.preventDefault();
    clearServer();
    let ok = setErr('li-email', validEmail(liEmail) ? '' : 'Enter a valid email address.');
    ok = setErr('li-pass', liPass.length ? '' : 'Enter your password.') && ok;
    ok = setErr('li-captcha', captchaText.trim().length === 5 ? '' : 'Enter the 5-digit code above.') && ok;
    if (!ok) return;
    const email = liEmail.trim().toLowerCase();
    try {
      setBusy(true);
      const { ok: rok, data } = await postJSON('/auth/login', {
        email,
        password: liPass,
        captchaId,
        captchaText: captchaText.trim(),
      });
      if (!rok) {
        if (data.captchaFailed) loadCaptcha();
        // Staff with a 2FA key: password + captcha passed, show the 2FA card.
        if (data.requiresTfa) {
          setPendingCreds({ email, password: liPass });
          setTfaKey('');
          loadCaptcha();
          setView('tfa');
          return;
        }
        throw new Error(data.message || 'Invalid email or password.');
      }
      if (!data.token || !data.user) throw new Error('Invalid login response from server.');
      storeSessionAndEnter(data);
    } catch (err) {
      setServerError(err.message || 'Unable to sign in. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  /* ---------------- STAFF 2FA ---------------- */

  // 2FA resubmit needs NO captcha: the user only reaches this card
  // after a captcha + password check already passed, and the backend
  // skips verifyCaptcha when the request carries a tfaKey.
  const handleTfaSubmit = async (event) => {
    event.preventDefault();
    clearServer();
    const code = tfaKey.replace(/\D/g, '');
    if (code.length !== 8) { setServerError('Enter the 8-digit 2FA key.'); return; }
    if (!pendingCreds) { setServerError('Session expired — sign in again.'); setView('login'); return; }
    try {
      setBusy(true);
      const { ok: rok, data } = await postJSON('/auth/login', {
        email: pendingCreds.email,
        password: pendingCreds.password,
        tfaKey: code,
      });
      if (!rok) {
        throw new Error(data.message || 'Incorrect 2FA key.');
      }
      if (!data.token || !data.user) throw new Error('Invalid login response from server.');
      storeSessionAndEnter(data);
    } catch (err) {
      setServerError(err.message || 'Verification failed. Try again.');
    } finally {
      setBusy(false);
    }
  };

  /* ---------------- FORGOT / RESET PASSWORD ---------------- */

  const handleForgotSubmit = async (event) => {
    event.preventDefault();
    clearServer();
    let ok = setErr('fg-email', validEmail(liEmail) ? '' : 'Enter a valid email address.');
    ok = setErr('fg-captcha', captchaText.trim().length === 5 ? '' : 'Enter the 5-digit code above.') && ok;
    if (!ok) return;
    const email = liEmail.trim().toLowerCase();
    try {
      setBusy(true);
      const { ok: rok, data } = await postJSON('/auth/forgot-password', {
        email,
        captchaId,
        captchaText: captchaText.trim(),
      });
      if (!rok) {
        if (data.captchaFailed) loadCaptcha();
        throw new Error(data.message || 'Could not send reset code.');
      }
      if (!data.delivered && !data.dev_otp) throw new Error(data.message || 'Could not send reset code.');
      setResetEmail(email);
      setDevOtp(data.dev_otp || null);
      setOtp(EMPTY_OTP);
      setOtpError('');
      setNewPassword('');
      setView('reset');
    } catch (err) {
      setServerError(err.message || 'Could not send reset code.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetSubmit = async (event) => {
    event.preventDefault();
    clearServer();
    const code = otp.join('');
    if (code.length !== 6) { setOtpError('Enter all 6 digits.'); return; }
    if (!passwordMeetsBackend(newPassword)) {
      setServerError('Password needs min 8 characters with an uppercase letter, a lowercase letter, and a number.');
      return;
    }
    try {
      setBusy(true);
      const { ok: rok, data } = await postJSON('/auth/reset-password', {
        email: resetEmail,
        otp: code,
        newPassword,
      });
      if (!rok) throw new Error(data.message || 'Reset failed.');
      setOtp(EMPTY_OTP);
      setNewPassword('');
      setDevOtp(null);
      setView('login');
      loadCaptcha();
      setServerNote('Password reset. Log in with your new password.');
    } catch (err) {
      setServerError(err.message || 'Reset failed. Try again.');
    } finally {
      setBusy(false);
    }
  };

  /* ---------------- REGISTER ---------------- */

  const sendRegisterOtp = async (email) => {
    const { ok: rok, status, data } = await postJSON('/auth/send-otp', {
      email,
      purpose: 'register',
      captchaId,
      captchaText: captchaText.trim(),
    });
    if (!rok) {
      if (data.captchaFailed) loadCaptcha();
      // Surface the 429 details: the backend 429s only when a live code
      // already exists for this email, and says how long until a resend
      // is possible — callers use that to route the user instead of
      // stranding them on the register form.
      const err = new Error(data.message || 'Could not send the code.');
      err.status = status;
      err.alreadySent = !!data.alreadySent;
      err.retryAfter = data.retryAfter || 0;
      throw err;
    }
    if (!data.delivered && !data.dev_otp) {
      throw new Error(data.message || 'Could not send the code. Try again later.');
    }
    return data;
  };

  const handleRegisterSubmit = async (event) => {
    event.preventDefault();
    clearServer();
    setDevOtp(null);
    let ok = setErr('rg-name', rgName.trim().length < 2 ? 'Enter your full name.' : '');
    ok = setErr('rg-email', validEmail(rgEmail) ? '' : 'Enter a valid email address.') && ok;
    ok = setErr('rg-college', rgCollege.trim().length < 2 ? 'Enter your college name.' : '') && ok;
    ok = setErr('rg-pass', passwordMeetsBackend(rgPass) ? '' : 'Use at least 8 characters with an upper + lower + number.') && ok;
    ok = setErr('rg-pass2', rgPass2 !== rgPass || !rgPass2 ? 'Passwords don’t match.' : '') && ok;
    ok = setErr('rg-terms', terms ? '' : 'Please accept the terms and conditions to continue.') && ok;
    ok = setErr('rg-age', ageConfirmed ? '' : 'Please confirm that you are 18 years of age or older.') && ok;
    ok = setErr('rg-captcha', captchaText.trim().length === 5 ? '' : 'Enter the 5-digit code above.') && ok;
    if (!ok) return;
    const email = rgEmail.trim().toLowerCase();
    try {
      setBusy(true);
      const data = await sendRegisterOtp(email);
      setDevOtp(data.dev_otp || null);
      setOtp(EMPTY_OTP);
      setOtpError('');
      setOtpNote('');
      setOtpVerified(false);
      setResendIn(300);
      loadCaptcha(); // fresh captcha, so RESEND on the OTP step works
      setView('otp');
      setTimeout(() => otpRefs.current[0]?.focus(), 60);
    } catch (err) {
      if (err.alreadySent || err.status === 429) {
        // A live code already exists for this email (sent by an earlier
        // attempt) — take the user to the OTP step with the resend
        // countdown instead of stranding them on the register form with
        // no code box and no way forward.
        setDevOtp(null);
        setOtp(EMPTY_OTP);
        setOtpError('');
        setOtpNote(`A code was already sent to ${email}. Enter it below — or resend when the timer ends.`);
        setOtpVerified(false);
        setResendIn(Math.max(1, err.retryAfter || 60));
        loadCaptcha(); // fresh captcha, so RESEND on the OTP step works
        setView('otp');
        setTimeout(() => otpRefs.current[0]?.focus(), 60);
      } else {
        setServerError(err.message || 'Could not send the code. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleOtpVerify = async (event) => {
    event.preventDefault();
    clearServer();
    const code = otp.join('');
    if (otp.some((d) => !d)) {
      setOtpError('Enter all 6 digits.');
      return;
    }
    const email = rgEmail.trim().toLowerCase();
    try {
      setBusy(true);
      const { ok: rok, data } = await postJSON('/auth/verify-otp', {
        email,
        otp: code,
        purpose: 'register',
      });
      if (!rok) throw new Error(data.message || 'Code did not match. Try again.');
      // Email verified — create the account (real CampusCode ID comes back).
      const { ok: cok, data: cdata } = await postJSON('/auth/register', {
        name: rgName.trim(),
        email,
        password: rgPass,
        age_confirmed: ageConfirmed,
        role: 'STUDENT',
        college_name: rgCollege.trim(),
      });
      if (!cok) throw new Error(cdata.message || 'Unable to create account.');
      setOtpVerified(true);
      setTimeout(() => {
        setSuccess({
          title: 'Your pass is ready',
          msg: 'Account created — welcome to the arena.',
          pass: {
            name: rgName.trim(),
            meta: `${rgCollege.trim().toUpperCase()} · ${email.toUpperCase()}`,
            id: cdata.user?.campus_code_id || 'CC-2026',
          },
        });
        setView('success');
      }, 650);
    } catch (err) {
      setServerError(err.message || 'Verification failed. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleOtpResend = async (event) => {
    event.preventDefault();
    clearServer();
    if (captchaText.trim().length !== 5) {
      setServerError('Enter the 5-digit captcha code below, then resend.');
      return;
    }
    try {
      setBusy(true);
      const data = await sendRegisterOtp(rgEmail.trim().toLowerCase());
      setDevOtp(data.dev_otp || null);
      setOtp(EMPTY_OTP);
      setOtpError('');
      setOtpNote(`New code sent to ${rgEmail.trim()}.`);
      setResendIn(300);
      loadCaptcha();
      otpRefs.current[0]?.focus();
    } catch (err) {
      if (err.alreadySent || err.status === 429) {
        // A live code already exists — stay on the OTP step and restart
        // the resend countdown from the server's remaining time.
        setResendIn(Math.max(1, err.retryAfter || 60));
        setOtpNote('A code was already sent — enter it below, or resend when the timer ends.');
      } else {
        setServerError(err.message || 'Could not resend the code.');
      }
    } finally {
      setBusy(false);
    }
  };

  /* ---------------- OTP BOXES ---------------- */

  const handleOtpChange = (i, value) => {
    const d = value.replace(/\D/g, '').slice(-1);
    setOtp((prev) => {
      const next = [...prev];
      next[i] = d;
      return next;
    });
    setOtpError('');
    if (d && i < 5) otpRefs.current[i + 1]?.focus();
  };

  const handleOtpKeyDown = (i, event) => {
    if (event.key === 'Backspace' && !otp[i] && i > 0) otpRefs.current[i - 1]?.focus();
  };

  const handleOtpPaste = (event) => {
    event.preventDefault();
    const digits = (event.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6).split('');
    if (!digits.length) return;
    setOtp((prev) => {
      const next = [...prev];
      digits.forEach((d, j) => { next[j] = d; });
      return next;
    });
    setOtpError('');
    otpRefs.current[Math.min(digits.length, 5)]?.focus();
  };

  const renderOtpBoxes = () => (
    <div className="otp-boxes">
      {otp.map((d, i) => (
        <input
          key={i}
          ref={(el) => { otpRefs.current[i] = el; }}
          className={d ? 'otp-box filled' : 'otp-box'}
          style={{ animationDelay: `${i * 60}ms` }}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          size={1}
          maxLength={1}
          aria-label={`Digit ${i + 1}`}
          value={d}
          onChange={(e) => handleOtpChange(i, e.target.value)}
          onKeyDown={(e) => handleOtpKeyDown(i, e)}
          onPaste={handleOtpPaste}
          disabled={busy}
        />
      ))}
    </div>
  );

  const copyPass = () => {
    if (!success?.pass) return;
    const done = () => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(success.pass.id).then(done, done);
    else done();
  };

  const eyeToggle = (id) => (
    <button
      type="button"
      className="eye"
      data-eye={id}
      aria-label={showPw[id] ? 'Hide password' : 'Show password'}
      onClick={() => setShowPw((prev) => ({ ...prev, [id]: !prev[id] }))}
    >
      {showPw[id] ? EYE_OFF : EYE_OPEN}
    </button>
  );

  const errBlock = (id) => (
    <div className={errors[id] ? 'err show' : 'err'} id={`${id}-err`}>
      {errors[id] || ''}
    </div>
  );

  const serverBanner = () => (
    <>
      {serverError && <div className="form-error" role="alert">{serverError}</div>}
      {serverNote && <div className="form-note" role="status">{serverNote}</div>}
    </>
  );

  const renderCaptchaField = (errId) => (
    <div className="field">
      <label>Captcha</label>
      <div className="captcha-row">
        {captchaSvg ? (
          <span className="captcha-img" dangerouslySetInnerHTML={{ __html: captchaSvg }} />
        ) : (
          <span className="captcha-img captcha-loading" role="status" aria-label="Loading captcha"><span className="captcha-spinner" aria-hidden="true" /></span>
        )}
        <button
          type="button"
          className="btn btn-ghost captcha-refresh"
          onClick={loadCaptcha}
          disabled={busy}
          aria-label="New captcha"
        >
          ↻ NEW
        </button>
      </div>
      <div className="control" style={{ marginTop: '.6rem' }}>
        <input
          type="text"
          value={captchaText}
          onChange={(e) => { setCaptchaText(e.target.value.replace(/\D/g, '').slice(0, 5)); clearErr(errId); clearServer(); }}
          placeholder="Enter the 5-digit code above"
          autoComplete="off"
          disabled={busy}
          maxLength={5}
          inputMode="numeric"
          className={errors[errId] ? 'invalid' : ''}
        />
      </div>
      {errBlock(errId)}
    </div>
  );

  return (
    <div className="arena-auth">
      <SiteModals />
      <div className="bgfx" aria-hidden="true" />
      <main>
        <div className="arena-wrap">
          <div className="intro">
            <span>● THE DIGITAL HOME FOR STUDENT INNOVATION</span>
            <span className="lbl">CAMPUSCODE / 001 — ARENA</span>
            <button type="button" className="link" onClick={() => navigate('/')}>← BACK TO HOME</button>
          </div>

          <div className="auth-card" id="card">
            <div className="panel">
              <h1 className="panel-headline">
                BUILD
                <br />
                <span className="ol">COMPETE</span>
                <br />
                SHIP.
              </h1>
              <span className="panel-badge">YOUR TEAM IS WAITING</span>
              <div className="panel-img">
                <img
                  src="/arena-students.webp"
                  alt="Illustration of two students seen from behind at a hackathon table, each laptop facing its owner with code blocks on the screen and their hands on the keyboard"
                />
              </div>
              <div className="panel-foot">CAMPUSCODE · THE ARENA</div>
            </div>

            <div className="formside">
              <div className="arena-eyebrow">CAMPUSCODE / YOUR ACCOUNT</div>

              {/* ---------------- LOGIN ---------------- */}
              <div className={view === 'login' ? 'view on' : 'view'} data-view="login">
                <h2 className="form-title">Welcome back</h2>
                <p className="lede">Log in to your builder space — your team, your arena, your build.</p>
                <form data-form="login" noValidate onSubmit={handleLoginSubmit}>
                  <div className="field">
                    <label htmlFor="li-email">Email address</label>
                    <div className="control">
                      <input
                        id="li-email"
                        name="email"
                        type="email"
                        placeholder="you@college.edu"
                        autoComplete="email"
                        value={liEmail}
                        onChange={(e) => { setLiEmail(e.target.value); clearErr('li-email'); }}
                        className={errors['li-email'] ? 'invalid' : ''}
                        disabled={busy}
                      />
                    </div>
                    {errBlock('li-email')}
                  </div>
                  <div className="field">
                    <label htmlFor="li-pass">Password</label>
                    <div className="control">
                      <input
                        id="li-pass"
                        name="password"
                        type={showPw['li-pass'] ? 'text' : 'password'}
                        placeholder="Enter your password"
                        autoComplete="current-password"
                        value={liPass}
                        onChange={(e) => { setLiPass(e.target.value); clearErr('li-pass'); }}
                        className={errors['li-pass'] ? 'invalid' : ''}
                        disabled={busy}
                      />
                      {eyeToggle('li-pass')}
                    </div>
                    {errBlock('li-pass')}
                  </div>
                  {renderCaptchaField('li-captcha')}
                  {serverBanner()}
                  <div className="row-between">
                    <span className="note">For students &amp; organisers</span>
                    <a className="link" href="#" onClick={(e) => { e.preventDefault(); clearServer(); setView('forgot'); loadCaptcha(); }}>
                      FORGOT PASSWORD?
                    </a>
                  </div>
                  <button className="btn btn-main" type="submit" disabled={busy}>
                    {busy ? 'SIGNING IN…' : 'SIGN IN →'}
                  </button>
                </form>
                <hr className="divider" />
                <div className="alt-row">
                  <span>New to CampusCode?</span>
                  <button type="button" className="btn btn-alt" data-go="register" onClick={() => go('register')}>
                    Create account →
                  </button>
                </div>
              </div>

              {/* ---------------- REGISTER ---------------- */}
              <div className={view === 'register' ? 'view on' : 'view'} data-view="register">
                <h2 className="form-title">Create your account</h2>
                <p className="lede">Create your account — verify your email and generate your builder pass.</p>
                <form data-form="register" noValidate onSubmit={handleRegisterSubmit}>
                  <div className="grid2">
                    <div className="field">
                      <label htmlFor="rg-name">Full name</label>
                      <div className="control">
                        <input
                          id="rg-name"
                          name="name"
                          type="text"
                          placeholder="Your name"
                          autoComplete="name"
                          value={rgName}
                          onChange={(e) => { setRgName(e.target.value); clearErr('rg-name'); }}
                          className={errors['rg-name'] ? 'invalid' : ''}
                          disabled={busy}
                        />
                      </div>
                      {errBlock('rg-name')}
                    </div>
                    <div className="field">
                      <label htmlFor="rg-email">Email</label>
                      <div className="control">
                        <input
                          id="rg-email"
                          name="email"
                          type="email"
                          placeholder="you@college.edu"
                          autoComplete="email"
                          value={rgEmail}
                          onChange={(e) => { setRgEmail(e.target.value); clearErr('rg-email'); }}
                          className={errors['rg-email'] ? 'invalid' : ''}
                          disabled={busy}
                        />
                      </div>
                      {errBlock('rg-email')}
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor="rg-college">College</label>
                    <div className="control">
                      <input
                        id="rg-college"
                        name="college"
                        type="text"
                        placeholder="Your college"
                        autoComplete="organization"
                        value={rgCollege}
                        onChange={(e) => { setRgCollege(e.target.value); clearErr('rg-college'); }}
                        className={errors['rg-college'] ? 'invalid' : ''}
                        disabled={busy}
                      />
                    </div>
                    {errBlock('rg-college')}
                  </div>
                  <div className="grid2">
                    <div className="field">
                      <label htmlFor="rg-pass">Password</label>
                      <div className="control">
                        <input
                          id="rg-pass"
                          name="password"
                          type={showPw['rg-pass'] ? 'text' : 'password'}
                          placeholder="Create a password"
                          autoComplete="new-password"
                          value={rgPass}
                          onChange={(e) => { setRgPass(e.target.value); clearErr('rg-pass'); }}
                          className={errors['rg-pass'] ? 'invalid' : ''}
                          disabled={busy}
                        />
                        {eyeToggle('rg-pass')}
                      </div>
                      {errBlock('rg-pass')}
                      <div className={strength ? 'strength show' : 'strength'} id="strength">
                        <div className="bar">
                          <div
                            className="fill"
                            id="strength-fill"
                            style={strength ? { width: strength.w, background: strength.c } : undefined}
                          />
                        </div>
                        <div className="lbl" id="strength-lbl">
                          {strength ? strength.t : ''}
                        </div>
                      </div>
                    </div>
                    <div className="field">
                      <label htmlFor="rg-pass2">Confirm password</label>
                      <div className="control">
                        <input
                          id="rg-pass2"
                          name="confirmPassword"
                          type={showPw['rg-pass2'] ? 'text' : 'password'}
                          placeholder="Re-enter password"
                          autoComplete="new-password"
                          value={rgPass2}
                          onChange={(e) => { setRgPass2(e.target.value); clearErr('rg-pass2'); }}
                          className={errors['rg-pass2'] ? 'invalid' : ''}
                          disabled={busy}
                        />
                        {eyeToggle('rg-pass2')}
                      </div>
                      {errBlock('rg-pass2')}
                    </div>
                  </div>
                  {renderCaptchaField('rg-captcha')}
                  <div className="field terms-check">
                    <label className="terms-label" htmlFor="rg-terms">
                      <input
                        id="rg-terms"
                        name="terms"
                        type="checkbox"
                        checked={terms}
                        onChange={(e) => { setTerms(e.target.checked); clearErr('rg-terms'); }}
                        disabled={busy}
                      />
                      <span>
                        I accept the{' '}
                        <a href="#" onClick={(e) => { e.preventDefault(); openSiteModal('terms'); }}>
                          Terms and Conditions
                        </a>{' '}
                        and{' '}
                        <a href="#" onClick={(e) => { e.preventDefault(); openSiteModal('privacy'); }}>
                          Privacy Policy
                        </a>{' '}
                        of CampusCode.
                      </span>
                    </label>
                    {errBlock('rg-terms')}
                  </div>
                  <div className="field terms-check">
                    <label className="terms-label" htmlFor="rg-age">
                      <input
                        id="rg-age"
                        name="age"
                        type="checkbox"
                        checked={ageConfirmed}
                        onChange={(e) => { setAgeConfirmed(e.target.checked); clearErr('rg-age'); }}
                        disabled={busy}
                      />
                      <span>
                        I confirm that I am <b>18 years of age or older</b>.
                      </span>
                    </label>
                    {errBlock('rg-age')}
                  </div>
                  {serverBanner()}
                  <button className="btn btn-alt" type="submit" disabled={busy}>
                    {busy ? 'SENDING CODE…' : 'CREATE ACCOUNT →'}
                  </button>
                </form>
                <hr className="divider" />
                <div className="alt-row">
                  <span>Already have an account?</span>
                  <button type="button" className="btn btn-ghost" data-go="login" onClick={() => go('login')}>
                    Sign in →
                  </button>
                </div>
              </div>

              {/* ---------------- OTP (register email verification) ---------------- */}
              <div className={view === 'otp' ? 'view on view-center' : 'view'} data-view="otp">
                <h2 className="form-title">Enter the code</h2>
                <p className="lede">
                  We sent a 6-digit code to <strong>{rgEmail.trim() || 'your email'}</strong>. Enter it below to verify your account.
                </p>
                <form data-form="otp" noValidate onSubmit={handleOtpVerify}>
                  {renderOtpBoxes()}
                  <div className={otpError ? 'err show' : 'err'} id="otp-err">
                    {otpError || ''}
                  </div>
                  {serverBanner()}
                  <button className="btn btn-main otp-verify" type="submit" disabled={busy || otpVerified}>
                    {otpVerified ? 'VERIFYING…' : busy ? 'VERIFYING…' : 'VERIFY →'}
                  </button>
                  {otpVerified && (
                    <div className="otp-success" role="status">
                      <span className="tick" aria-hidden="true">✓</span>
                      Code verified — welcome to the arena!
                    </div>
                  )}
                  {devOtp && (
                    <div className="otp-note">Mail is not configured — your test code is <strong>{devOtp}</strong>.</div>
                  )}
                  <div className="otp-resend">
                    Didn’t get the code?{' '}
                    <a
                      className="link"
                      href="#"
                      onClick={(e) => { e.preventDefault(); if (resendIn > 0 || busy) return; handleOtpResend(e); }}
                    >
                      {resendIn > 0
                        ? `RESEND IN ${Math.floor(resendIn / 60)}:${String(resendIn % 60).padStart(2, '0')}`
                        : 'RESEND CODE'}
                    </a>
                  </div>
                  {otpNote && <div className="otp-note">{otpNote}</div>}
                  <div className="field" style={{ marginTop: '1rem' }}>
                    <label>Captcha — needed to resend the code</label>
                    <div className="captcha-row">
                      {captchaSvg ? (
                        <span className="captcha-img" dangerouslySetInnerHTML={{ __html: captchaSvg }} />
                      ) : (
                        <span className="captcha-img captcha-loading" role="status" aria-label="Loading captcha"><span className="captcha-spinner" aria-hidden="true" /></span>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost captcha-refresh"
                        onClick={loadCaptcha}
                        disabled={busy}
                        aria-label="New captcha"
                      >
                        ↻ NEW
                      </button>
                    </div>
                    <div className="control" style={{ marginTop: '.6rem' }}>
                      <input
                        type="text"
                        value={captchaText}
                        onChange={(e) => { setCaptchaText(e.target.value.replace(/\D/g, '').slice(0, 5)); clearServer(); }}
                        placeholder="Enter the 5-digit code above"
                        autoComplete="off"
                        disabled={busy}
                        maxLength={5}
                        inputMode="numeric"
                      />
                    </div>
                  </div>
                </form>
              </div>

              {/* ---------------- STAFF 2FA ---------------- */}
              <div className={view === 'tfa' ? 'view on view-center' : 'view'} data-view="tfa">
                <h2 className="form-title">Staff verification</h2>
                <p className="lede">
                  Your account has 2FA enabled. Enter the 8-digit 2FA key given to you by the admin.
                </p>
                <form data-form="tfa" noValidate onSubmit={handleTfaSubmit}>
                  <div className="field">
                    <label htmlFor="tfa-key">8-digit 2FA key</label>
                    <div className="control">
                      <input
                        id="tfa-key"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        value={tfaKey}
                        onChange={(e) => { setTfaKey(e.target.value.replace(/\D/g, '').slice(0, 8)); clearServer(); }}
                        placeholder="••••••••"
                        maxLength={8}
                        disabled={busy}
                        autoFocus
                      />
                    </div>
                  </div>
                  {serverBanner()}
                  <button className="btn btn-main" type="submit" disabled={busy}>
                    {busy ? 'VERIFYING…' : 'VERIFY & LOG IN →'}
                  </button>
                  <div className="otp-resend">
                    <a className="link" href="#" onClick={(e) => { e.preventDefault(); clearServer(); setTfaKey(''); setPendingCreds(null); setView('login'); loadCaptcha(); }}>
                      ← BACK TO LOGIN
                    </a>
                  </div>
                </form>
              </div>

              {/* ---------------- FORGOT PASSWORD ---------------- */}
              <div className={view === 'forgot' ? 'view on view-center' : 'view'} data-view="forgot">
                <h2 className="form-title">Reset your password</h2>
                <p className="lede">Enter your email and we will send a 6-digit reset code.</p>
                <form data-form="forgot" noValidate onSubmit={handleForgotSubmit}>
                  <div className="field">
                    <label htmlFor="fg-email">Email address</label>
                    <div className="control">
                      <input
                        id="fg-email"
                        name="email"
                        type="email"
                        placeholder="you@college.edu"
                        autoComplete="email"
                        value={liEmail}
                        onChange={(e) => { setLiEmail(e.target.value); clearErr('fg-email'); }}
                        className={errors['fg-email'] ? 'invalid' : ''}
                        disabled={busy}
                      />
                    </div>
                    {errBlock('fg-email')}
                  </div>
                  {renderCaptchaField('fg-captcha')}
                  {serverBanner()}
                  <button className="btn btn-main" type="submit" disabled={busy}>
                    {busy ? 'SENDING…' : 'SEND RESET CODE →'}
                  </button>
                  <div className="otp-resend">
                    <a className="link" href="#" onClick={(e) => { e.preventDefault(); clearServer(); setView('login'); loadCaptcha(); }}>
                      ← BACK TO LOGIN
                    </a>
                  </div>
                </form>
              </div>

              {/* ---------------- RESET PASSWORD ---------------- */}
              <div className={view === 'reset' ? 'view on view-center' : 'view'} data-view="reset">
                <h2 className="form-title">Enter the code</h2>
                <p className="lede">
                  We sent a 6-digit code to <strong>{resetEmail || 'your email'}</strong>. Enter it below with your new password.
                </p>
                <form data-form="reset" noValidate onSubmit={handleResetSubmit}>
                  {renderOtpBoxes()}
                  <div className={otpError ? 'err show' : 'err'} id="reset-otp-err">
                    {otpError || ''}
                  </div>
                  <div className="field">
                    <label htmlFor="reset-pass">New password</label>
                    <div className="control">
                      <input
                        id="reset-pass"
                        name="newPassword"
                        type={showPw['reset-pass'] ? 'text' : 'password'}
                        placeholder="Min 8 chars, upper + lower + number"
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => { setNewPassword(e.target.value); clearServer(); }}
                        disabled={busy}
                      />
                      {eyeToggle('reset-pass')}
                    </div>
                  </div>
                  {devOtp && (
                    <div className="otp-note">Mail is not configured — your test code is <strong>{devOtp}</strong>.</div>
                  )}
                  {serverBanner()}
                  <button className="btn btn-main otp-verify" type="submit" disabled={busy}>
                    {busy ? 'RESETTING…' : 'RESET PASSWORD →'}
                  </button>
                  <div className="otp-resend">
                    <a className="link" href="#" onClick={(e) => { e.preventDefault(); clearServer(); setOtp(EMPTY_OTP); setNewPassword(''); setDevOtp(null); setView('login'); loadCaptcha(); }}>
                      ← BACK TO LOGIN
                    </a>
                  </div>
                </form>
              </div>

              {/* ---------------- SUCCESS (builder pass) ---------------- */}
              <div className={view === 'success' ? 'success on view-center' : 'success'} data-view="success" role="status">
                <h2>{success?.title || 'Your pass is ready'}</h2>
                <p className="msg">{success?.msg || ''}</p>
                {success?.pass && (
                  <div className="mini-pass">
                    <div className="fc-tag">CAMPUSCODE · ADMIT ONE</div>
                    <div className="fc-big">Builder.</div>
                    <div className="pname">{success.pass.name}</div>
                    <div className="pmeta">{success.pass.meta}</div>
                    <div className="pass-perf" />
                    <div className="pass-row">
                      <div className="pid">{success.pass.id}</div>
                      <div className="arena-barcode" aria-hidden="true">
                        {BARCODE_HEIGHTS.map((h, i) => (
                          <i key={i} style={{ height: h }} />
                        ))}
                      </div>
                    </div>
                  </div>
                )}
                <div className="copy-row">
                  {success?.pass && (
                    <button className="btn btn-ghost" type="button" data-copy onClick={copyPass}>
                      {copied ? 'COPIED ✓' : 'COPY PASS ID'}
                    </button>
                  )}
                  <button className="btn btn-main" type="button" onClick={() => navigate('/login')}>
                    SIGN IN →
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
