import { useId } from "react";

// The column M from the app icon (assets/icon.svg), in a 100×100 box. Every part is drawn clockwise, so overlaps stay solid.
const rect = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`;
const column = (c: number) =>
  rect(c - 10, 16, 20, 4) + rect(c - 8.5, 20.6, 17, 3) + `M${c - 6.6} 24.2H${c + 6.6}L${c + 7.4} 78.4H${c - 7.4}Z` +
  rect(c - 8.5, 79, 17, 3) + rect(c - 10, 82.6, 20, 3.4);
/** Solid shape: the line over the M, two Roman columns and the V between them. Shared by the logo and the intro. */
export const M_PATH = rect(11, 5.5, 78, 6) + column(21) + column(79) + "M25.8 16H33L50 38L67 16H74.2V36L56 60H44L25.8 36Z";
/** Grooves cut into the columns. */
const M_ENGRAVE = [21, 79].map((c) => `M${c - 2.6} 27.5L${c - 2.9} 75M${c + 2.6} 27.5L${c + 2.9} 75`).join("");
/** Keyhole under the V. */
const M_KEY = "M50 67a5.3 5.3 0 1 1-.01 0z M47 75h6l2.4 11h-10.8z";

/**
 * The Mindvault "M": a bold gold M on fluted columns with a vault keyhole under the V.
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
      <path className="m-engrave" d={M_ENGRAVE} fill="none" stroke="#1a1000" strokeOpacity="0.45" strokeWidth="2.2" strokeLinecap="round" />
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
