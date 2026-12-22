import React, { useEffect, useState } from "react";

import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useNavigate,
  useParams,
} from "react-router-dom";

import LandingPage from "./LandingPage";
import Login from "./Login";
import Register from "./Register";
import Initializing from "./Initializing";

import StudentPanel from "./StudentPanel";
import OrganizerPanel from "./OrganizerPanel";
import AdminPanel from "./AdminPanel";
import PartnerPanel from "./PartnerPanel";
import PublicDigitalCard from "./pages/PublicDigitalCard";
import PublicVerify from "./pages/PublicVerify";
import { apiFetch } from "./api";



/* =========================================================
   ROLE HELPER
========================================================= */

function getStoredUser() {
  try {
    return JSON.parse(
      localStorage.getItem("user") || "{}"
    );
  } catch {
    return {};
  }
}


/* =========================================================
   PROTECTED ROLE ROUTE
========================================================= */

function RoleRoute({
  role,
  children,
}) {
  const token =
    localStorage.getItem("token");

  const user = getStoredUser();

  const actualRole = String(
    user.role ||
      localStorage.getItem("role") ||
      ""
  ).toUpperCase();


  /* ---------------------------------------------------------
     Not logged in
  --------------------------------------------------------- */

  if (!token) {
    return (
      <Navigate
        to="/login"
        replace
      />
    );
  }


  /* ---------------------------------------------------------
     Wrong role
  --------------------------------------------------------- */

  if (actualRole !== role) {

    if (actualRole === "STUDENT") {
      return (
        <Navigate
          to="/student"
          replace
        />
      );
    }

    if (actualRole === "ORGANIZER") {
      return (
        <Navigate
          to="/organizer"
          replace
        />
      );
    }

    if (actualRole === "ADMIN") {
      return (
        <Navigate
          to="/admin"
          replace
        />
      );
    }

    return (
      <Navigate
        to="/login"
        replace
      />
    );
  }


  return children;
}



/* =========================================================
   FORCED PASSWORD CHANGE GATE
   Imported students first log in with their email as the
   temporary password. Until they set a real password the
   dashboard stays behind this screen (the API enforces the
   same gate server-side). No skip — only change or log out.
========================================================= */

function MustChangePasswordGate({ children }) {
  const navigate = useNavigate();
  const [mustChange, setMustChange] = useState(
    () => getStoredUser().must_change_password === true
  );
  const [checked, setChecked] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiFetch("/auth/me")
      .then((data) => {
        if (cancelled) return;
        const flag = data?.user?.must_change_password === true;
        setMustChange(flag);
        const stored = getStoredUser();
        stored.must_change_password = flag;
        localStorage.setItem("user", JSON.stringify(stored));
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setChecked(true); });
    return () => { cancelled = true; };
  }, []);

  if (!mustChange) return children;
  if (!checked && !getStoredUser().must_change_password) return children;

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }
    setSaving(true);
    try {
      await apiFetch("/users/me/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const stored = getStoredUser();
      stored.must_change_password = false;
      localStorage.setItem("user", JSON.stringify(stored));
      setMustChange(false);
    } catch (err) {
      setError(err.message || "Could not update password. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const logout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    localStorage.removeItem("role");
    navigate("/login", { replace: true });
  };

  const inputStyle = {
    width: "100%", padding: "12px 14px", borderRadius: 10,
    border: "1px solid #deded8", fontSize: 15, marginTop: 6,
    boxSizing: "border-box", background: "#fff", color: "#111",
  };
  const labelStyle = {
    display: "block", fontSize: 12, letterSpacing: 1,
    textTransform: "uppercase", color: "#666", marginTop: 16,
    fontFamily: "'DM Mono', monospace",
  };

  return (
    <div style={{
      minHeight: "100vh", background: "#f8f8f5", display: "flex",
      alignItems: "center", justifyContent: "center", padding: 20,
      fontFamily: "Inter, system-ui, sans-serif",
    }}>
      <form onSubmit={submit} style={{
        background: "#fff", border: "1px solid #deded8", borderRadius: 16,
        padding: "32px 28px", maxWidth: 420, width: "100%",
        boxShadow: "0 12px 40px rgba(0,0,0,0.08)",
      }}>
        <h1 style={{ fontSize: 26, fontWeight: 900, margin: "0 0 8px", color: "#111" }}>
          Set your password
        </h1>
        <p style={{ color: "#555", fontSize: 14, lineHeight: 1.5, margin: 0 }}>
          You logged in with a temporary password. Set a real
          password to open your dashboard — this takes 10 seconds.
        </p>
        <label style={labelStyle}>Current password (your email)</label>
        <input style={inputStyle} type="password" autoComplete="current-password"
          value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required />
        <label style={labelStyle}>New password</label>
        <input style={inputStyle} type="password" autoComplete="new-password"
          value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required />
        <p style={{ color: "#888", fontSize: 12, margin: "6px 0 0" }}>
          At least 8 characters with uppercase, lowercase and a number. Not your email.
        </p>
        <label style={labelStyle}>Confirm new password</label>
        <input style={inputStyle} type="password" autoComplete="new-password"
          value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required />
        {error && (
          <p style={{ color: "#c0392b", fontSize: 14, marginTop: 14 }}>{error}</p>
        )}
        <button type="submit" disabled={saving} style={{
          width: "100%", marginTop: 22, padding: "13px 16px", border: "none",
          borderRadius: 10, background: "#a7d94b", color: "#111",
          fontWeight: 800, fontSize: 15, cursor: saving ? "wait" : "pointer",
        }}>
          {saving ? "Saving…" : "Set password & open dashboard"}
        </button>
        <button type="button" onClick={logout} style={{
          width: "100%", marginTop: 10, padding: "10px 16px", border: "none",
          background: "transparent", color: "#888", fontSize: 13, cursor: "pointer",
        }}>
          Log out
        </button>
      </form>
    </div>
  );
}

/* =========================================================
   ORGANIZER PAGE
========================================================= */

function OrganizerPage() {

  const navigate =
    useNavigate();

  const { section } =
    useParams();

  const [
    sidebarOpen,
    setSidebarOpen,
  ] = useState(false);


  const user =
    getStoredUser();


  const navigateOrganizer = (
    nextSection
  ) => {

    navigate(
      `/organizer/${nextSection}`
    );

    setSidebarOpen(false);
  };


  const handleLogout = () => {

    localStorage.removeItem(
      "token"
    );

    localStorage.removeItem(
      "user"
    );

    localStorage.removeItem(
      "role"
    );

    navigate(
      "/login",
      {
        replace: true,
      }
    );
  };


  return (
    <OrganizerPanel

      section={
        section ||
        "dashboard"
      }

      navigate={
        navigateOrganizer
      }

      sidebarOpen={
        sidebarOpen
      }

      setSidebarOpen={
        setSidebarOpen
      }

      user={
        user
      }

      onLogout={
        handleLogout
      }

    />
  );
}


/* =========================================================
   ADMIN PAGE
========================================================= */

function AdminPage() {

  const navigate =
    useNavigate();

  const { section } =
    useParams();

  const [
    sidebarOpen,
    setSidebarOpen,
  ] = useState(false);


  const user =
    getStoredUser();


  const navigateAdmin = (
    nextSection
  ) => {

    navigate(
      `/admin/${nextSection}`
    );

    setSidebarOpen(false);
  };


  const handleLogout = () => {

    localStorage.removeItem(
      "token"
    );

    localStorage.removeItem(
      "user"
    );

    localStorage.removeItem(
      "role"
    );

    navigate(
      "/login",
      {
        replace: true,
      }
    );
  };


  return (
    <AdminPanel

      section={
        section ||
        "dashboard"
      }

      navigate={
        navigateAdmin
      }

      sidebarOpen={
        sidebarOpen
      }

      setSidebarOpen={
        setSidebarOpen
      }

      user={
        user
      }

      onLogout={
        handleLogout
      }

    />
  );
}


/* =========================================================
   APP
========================================================= */

function App() {

  const isPartnerHost =
    typeof window !== "undefined" &&
    window.location.hostname === "partner.campuscode.co.in";

  if (isPartnerHost) {
    return (
      <BrowserRouter>
        <Routes>
          <Route path="*" element={<PartnerPanel />} />
        </Routes>
      </BrowserRouter>
    );
  }

  return (

    <BrowserRouter>

      <Routes>


        {/* ===================================================
            LANDING
        =================================================== */}

        <Route
          path="/"
          element={
            <LandingPage />
          }
        />


        {/* ===================================================
            LOGIN
        =================================================== */}

        <Route
          path="/login"
          element={
            <Login />
          }
        />


        {/* ===================================================
            REGISTER
        =================================================== */}

        <Route
          path="/register"
          element={
            <Register />
          }
        />


        {/* ===================================================
            SIGNUP (alias of /register — navbar "Sign up" link)
        =================================================== */}

        <Route
          path="/signup"
          element={
            <Register />
          }
        />


        {/* ===================================================
            INITIALIZATION
        =================================================== */}

        <Route
          path="/initializing"
          element={
            <Initializing />
          }
        />


        {/* ===================================================
            PUBLIC QR DIGITAL CARD
        =================================================== */}

        <Route
          path="/u/:campusId"
          element={<PublicDigitalCard />}
        />


        {/* ===================================================
            PUBLIC CERTIFICATE VERIFICATION
        =================================================== */}

        <Route
          path="/verify/:code"
          element={<PublicVerify />}
        />


        {/* ===================================================
            STUDENT
        =================================================== */}

        <Route
          path="/student"
          element={
            <RoleRoute
              role="STUDENT"
            >
              <MustChangePasswordGate>
                <StudentPanel />
              </MustChangePasswordGate>
            </RoleRoute>
          }
        />


        {/* ===================================================
            ORGANIZER
        =================================================== */}

        <Route
          path="/organizer"
          element={
            <RoleRoute
              role="ORGANIZER"
            >
              <OrganizerPage />
            </RoleRoute>
          }
        />


        <Route
          path="/organizer/:section"
          element={
            <RoleRoute
              role="ORGANIZER"
            >
              <OrganizerPage />
            </RoleRoute>
          }
        />


        {/* ===================================================
            ADMIN
        =================================================== */}

        <Route
          path="/admin"
          element={
            <RoleRoute
              role="ADMIN"
            >
              <AdminPage />
            </RoleRoute>
          }
        />


        <Route
          path="/admin/:section"
          element={
            <RoleRoute
              role="ADMIN"
            >
              <AdminPage />
            </RoleRoute>
          }
        />


        <Route path="/partner/login" element={<PartnerPanel />} />
        <Route path="/partner" element={<PartnerPanel />} />

        {/* ===================================================
            FALLBACK
        =================================================== */}

        <Route
          path="*"
          element={
            <Navigate
              to="/"
              replace
            />
          }
        />

      </Routes>

    </BrowserRouter>
  );
}

export default App;