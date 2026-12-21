import { useId } from "react";

/** The M's solid shape (100×100 box), shared by the logo, the intro and the app icons. */
export const M_PATH = "M14 86V16h8l28 34 28-34h8v70h-14V42L56 64h-12L28 42v44z";
/** Engraved inner line that makes the M read like a vault door. */
const M_ENGRAVE = "M20 80V24l30 36 30-36v56";
/** Keyhole under the V. */
const M_KEY = "M50 67a5 5 0 1 1-.01 0z M47 75h6l2 10h-10z";

/**
 * The Mindvault "M": a bold gold M with an engraved line and a vault keyhole under the V.
 * `draw` adds an outline that traces itself in (the intro screen animates it).
 */
export function MGlyph({ className, draw = false }: { className?: string; draw?: boolean }) {
  // Gradient ids must be unique per instance; useId's punctuation isn't valid in url(#…).
  const id = "m" + useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg className={`m-glyph ${className ?? ""}`} viewBox="0 0 100 100" aria-hidden>
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff1b8" />
          <stop offset="0.5" stopColor="#ffd166" />
          <stop offset="1" stopColor="#f08c1a" />
        </linearGradient>
      </defs>
      {draw && <path className="m-outline" d={M_PATH} fill="none" stroke="#ffd166" strokeWidth="1.6" strokeLinejoin="round" pathLength={1} />}
      <path className="m-body" d={M_PATH} fill={`url(#${id}g)`} />
      <path className="m-engrave" d={M_ENGRAVE} fill="none" stroke="#1a1000" strokeOpacity="0.35" strokeWidth="1.6" />
      <path className="m-key" d={M_KEY} fill={`url(#${id}g)`} />
    </svg>
  );
}

/** Wordmark: the M glyph stands in for the first letter of MINDVAULT. */
export function Logo({ big = false }: { big?: boolean }) {
  return (
    <div className={`logo ${big ? "big" : ""}`} role="img" aria-label="Mindvault">
      <span className="logo-text" aria-hidden>
        <MGlyph className="logo-m" />
        IND<span className="logo-vault">VAULT</span>
      </span>
    </div>
  );
}
