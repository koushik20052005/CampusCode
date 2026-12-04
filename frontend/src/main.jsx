import * as Sentry from "@sentry/react";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";

Sentry.init({
  dsn: "https://9542bae7e3d55c473169bfd77cc70d0b@o4512541544087552.ingest.us.sentry.io/4512541553917952",
  integrations: [
    Sentry.browserTracingIntegration(),
    Sentry.replayIntegration(),
  ],
  // Tracing — 1.0 is fine for now, CampusCode traffic is low.
  tracesSampleRate: 1.0,
  // Only send tracing headers to our own backend (was the placeholder yourserver.io).
  tracePropagationTargets: ["localhost", /^https:\/\/campuscode-backend-bszo\.onrender\.com\/api/],
  // Session Replay
  replaysSessionSampleRate: 0.1,
  replaysOnErrorSampleRate: 1.0,
});

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);