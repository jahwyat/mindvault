import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/outfit";
import "./styles.css";
import { App } from "./App.tsx";
import { loadKeptCreds } from "./lib/api.ts";
import { isApp } from "./lib/native.ts";

void loadKeptCreds().finally(() =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  ),
);

// Needs HTTPS, so this is active on mindvault.lol and skipped on the plain home-network address.
if (!isApp && import.meta.env.PROD && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => {});
