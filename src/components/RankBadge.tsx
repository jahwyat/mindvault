// Rank badge with a dropdown of the whole ladder: hover (or tap) to see what's left to climb.
import { useEffect, useRef, useState } from "react";
import { formatMoney, formatMoneyShort } from "../../shared/ladder.ts";
import { RANKS, rankFor } from "../../shared/ranks.ts";

/** `ladder={false}` shows just the badge and progress (the menu); the dropdown lives on the Account page. */
export function RankBadge({ lifetime, ladder = true }: { lifetime: number; ladder?: boolean }) {
  const { rank, label, next, progress } = rankFor(lifetime);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);

  if (!ladder)
    return (
      <div className="rank">
        <span className="rank-badge">{rank.icon} {label}</span>
        {next && (
          <span className="rank-progress" aria-label={`${Math.floor(progress * 100)}% to ${next.label}`}>
            <span style={{ transform: `scaleX(${progress})` }} />
          </span>
        )}
        {next && <span className="rank-next">{next.icon} {formatMoneyShort(next.min)}</span>}
      </div>
    );

  return (
    <div
      className={`rank ${open ? "open" : ""}`}
      ref={ref}
      onPointerEnter={(e) => e.pointerType === "mouse" && setOpen(true)}
      onPointerLeave={(e) => e.pointerType === "mouse" && setOpen(false)}
    >
      <button className="rank-badge" aria-expanded={open} onClick={() => setOpen((o) => (matchMedia("(hover: hover)").matches ? true : !o))}>
        {rank.icon} {label} <span className="rank-caret" aria-hidden>▾</span>
      </button>
      {next && (
        <span className="rank-progress" aria-label={`${Math.floor(progress * 100)}% to ${next.label}`}>
          <span style={{ transform: `scaleX(${progress})` }} />
        </span>
      )}
      {next && <span className="rank-next">{next.icon} {formatMoneyShort(next.min)}</span>}

      {open && (
        <div className="rank-menu" role="list">
          <div className="rank-menu-head">
            {next ? (
              <>
                <b>{formatMoney(next.min - lifetime)}</b> more lifetime earnings to {next.icon} {next.label}
              </>
            ) : (
              <>You've reached the top rank.</>
            )}
          </div>
          {[...RANKS].reverse().map((r) => {
            const done = lifetime >= r.min;
            const current = r === rank;
            return (
              <div key={r.title} role="listitem" className={`rank-row ${done ? "done" : ""} ${current ? "current" : ""}`}>
                <span className="rank-row-icon">{r.icon}</span>
                <span className="rank-row-title">{r.title}</span>
                <span className="rank-row-min">{r.min ? formatMoneyShort(r.min) : "Start"}</span>
                <span className="rank-row-mark">{current ? label.replace(r.title, "").trim() || "You" : done ? "✓" : ""}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
