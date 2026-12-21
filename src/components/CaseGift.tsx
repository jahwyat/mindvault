// "You earned a free case!" popup, so a drop never lands silently.
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { CASES } from "../../shared/cosmetics.ts";
import { sfx } from "../lib/audio.ts";
import { burst } from "../lib/confetti.ts";
import { useKeyTrap, useKeys } from "../lib/hooks.ts";

export function CaseGift({ cases, onOpen, onClose }: { cases: string[]; onOpen: () => void; onClose: () => void }) {
  useEffect(() => {
    sfx.unbox(2);
    burst(1.2);
  }, []);
  useKeyTrap();
  useKeys((k) => {
    if (k === "escape") return onClose(), true;
  }, [onClose], true);
  const defs = cases.map((id) => CASES.find((c) => c.id === id)).filter((c) => !!c);
  return createPortal(
    <div className="case-modal gift-modal" role="dialog" aria-label="Free case earned">
      <div className="gift-panel">
        <div className="gift-art" aria-hidden>{defs.map((d) => d!.art).join(" ")}</div>
        <div className="gift-kicker">🎁 Free case earned</div>
        <h2>{defs.length === 1 ? `A free ${defs[0]!.label}!` : `${defs.length} free cases!`}</h2>
        <p className="muted">{defs.map((d) => d!.label).join(" + ")} {defs.length === 1 ? "is" : "are"} waiting in your Locker.</p>
        <div className="unbox-actions">
          <button className="btn play" onClick={onOpen} autoFocus>Open it now</button>
          <button className="btn ghost" onClick={onClose}>Later</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
