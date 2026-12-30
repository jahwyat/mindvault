import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/outfit";
import "./styles.css";
import "./custom.css";
import { App } from "./App.tsx";
import { loadKeptCreds } from "./lib/api.ts";
import { hideKeyboardBar, isApp } from "./lib/native.ts";

// Styles that only the iPhone app gets (no rubber-banding); the website keeps pull-to-refresh.
if (isApp) {
  document.documentElement.classList.add("app");
  // No pinch or double-tap zoom: screens are laid out to fit the phone they're on.
  document.querySelector('meta[name="viewport"]')?.setAttribute("content", "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover");
  hideKeyboardBar();
  // The keyboard opens when a box is tapped and closes once what was typed is sent.
  const box = () => (document.activeElement?.matches("input, textarea") ? (document.activeElement as HTMLElement) : null);
  addEventListener("keydown", (e) => {
    const el = box();
    if (e.key === "Enter" && el?.tagName === "INPUT") setTimeout(() => el.blur());
  }, true);
  addEventListener("submit", () => setTimeout(() => box()?.blur()), true);
  // With Safari's checkmark bar hidden, tapping anywhere else puts the keyboard away.
  addEventListener("click", (e) => {
    if (!(e.target as HTMLElement).closest("input, textarea, select, button, label, a, .pin")) box()?.blur();
  });
}
// The strip behind the clock only appears once something has scrolled up under it.
addEventListener("scroll", () => document.documentElement.classList.toggle("scrolled", scrollY > 4), { passive: true });
// A panel's ✕ sits where the Friends and Settings buttons are, so a second tap would reopen one of them.
let panelClosed = 0;
addEventListener(
  "click",
  (e) => {
    const el = e.target as HTMLElement;
    if (el.closest("[data-close]")) panelClosed = Date.now();
    else if (el.closest(".top-right") && Date.now() - panelClosed < 500) e.stopPropagation();
  },
  true,
);

void loadKeptCreds().finally(() =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  ),
);

// Needs HTTPS, so this is active on mindvault.lol and skipped on the plain home-network address.
if (!isApp && import.meta.env.PROD && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => {});
