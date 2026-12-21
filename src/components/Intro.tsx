// A short title card on phones and home-screen launches: the M traces itself in, MINDVAULT spells out, then it
// fades into the app. Tap anywhere to skip. Shown once per browser session.
import { useEffect } from "react";
import { MGlyph } from "./Logo.tsx";

const KEY = "mv-intro-shown";
const DURATION_MS = 2700;

/** Phones (touch screens) and launches from a home-screen icon, once per session. */
export function shouldShowIntro(): boolean {
  try {
    if (sessionStorage.getItem(KEY)) return false;
  } catch {
    /* storage blocked: still fine to show it */
  }
  const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return standalone || matchMedia("(pointer: coarse)").matches;
}

export function Intro({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, "1");
    } catch {
      /* ignore */
    }
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(onDone, reduced ? 900 : DURATION_MS);
    return () => clearTimeout(t);
  }, [onDone]);

  return (
    <div className="intro" onClick={onDone} role="presentation">
      <div className="intro-word" role="img" aria-label="Mindvault">
        <MGlyph className="intro-m" draw />
        <span className="intro-rest" aria-hidden>
          {"INDVAULT".split("").map((c, i) => (
            <span key={i} className={i >= 3 ? "gold" : undefined} style={{ "--i": i } as React.CSSProperties}>
              {c}
            </span>
          ))}
        </span>
      </div>
      <div className="intro-tag">How much do you really know?</div>
    </div>
  );
}
