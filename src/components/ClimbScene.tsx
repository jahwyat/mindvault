import { useEffect, useMemo, useRef, useState } from "react";
import { LADDER, formatMoney } from "../../shared/ladder.ts";
import { flyCoins, pulse, shake, vibrate } from "../lib/fx.ts";
import { sfx } from "../lib/audio.ts";
import { Ladder, climbLandMs, climbLightMs } from "./Ladder.tsx";
import { SlotNumber } from "./SlotNumber.tsx";
import type { Who } from "./Cosmetics.tsx";

interface Props {
  /** Rungs cleared so far (1..LADDER.length - 1: the scene plays between questions). */
  cleared: number;
  climbers: Who[];
  team?: boolean;
  footer: string;
}

/**
 * Between questions: the ladder powers up, coins burst off the rung just won into the money on the line,
 * the climbers ride a beam up to the next rung along gold rails, then the next prize and the stakes.
 * Everything gets bigger and brighter the higher you are.
 */
export function ClimbScene({ cleared, climbers, team, footer }: Props) {
  const [landed, setLanded] = useState(false);
  const bankRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<HTMLDivElement>(null);
  const won = LADDER[cleared - 1].prize;
  const before = cleared > 1 ? LADDER[cleared - 2].prize : 0;
  const next = LADDER[cleared];
  const nextIsFinal = cleared === LADDER.length - 1;
  const stakes = cleared / (LADDER.length - 1); // 0..1

  // Sparks drifting up the background: more of them, and faster, the higher you are.
  const sparks = useMemo(
    () =>
      Array.from({ length: 10 + cleared * 3 }, () => ({
        left: Math.random() * 100,
        delay: -Math.random() * 6,
        dur: 4 + Math.random() * 4 - stakes * 1.5,
        size: 2 + Math.random() * 3,
      })),
    [cleared], // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setLanded(true);
    setLanded(false);
    const t = setTimeout(() => setLanded(true), climbLandMs(cleared));
    return () => clearTimeout(t);
  }, [cleared]);

  const onLit = (rung: HTMLElement) => {
    shake(sceneRef.current, 0.15 + stakes * 0.45);
    vibrate(25);
    flyCoins(rung, bankRef.current, 5 + cleared * 2, () => {
      sfx.coin();
      pulse(bankRef.current);
    });
  };

  return (
    <div ref={sceneRef} className={`payday ${landed ? "landed" : ""} ${nextIsFinal ? "to-final" : ""}`} style={{ "--stakes": stakes } as React.CSSProperties}>
      <div className="payday-sparks" aria-hidden>
        {sparks.map((s, i) => (
          <span key={i} style={{ left: `${s.left}%`, width: s.size, height: s.size, animationDelay: `${s.delay}s`, animationDuration: `${s.dur}s` }} />
        ))}
      </div>

      <div className="payday-head">
        <div className="payday-kicker">{team ? "Team cleared" : "Cleared"} Q{cleared} of {LADDER.length}</div>
        <div className="payday-label">On the line</div>
        <div className="payday-bank-wrap" ref={bankRef}>
          <span className="payday-rays" aria-hidden />
          <SlotNumber className="payday-bank money" from={before} to={won} delay={climbLightMs(cleared)} />
        </div>
      </div>

      <Ladder cleared={cleared} active={null} climbers={climbers} onLit={onLit} avatarSize={38} />

      <div className="payday-next">
        <span className="payday-next-label">{nextIsFinal ? "Final question for" : "Next for"}</span>
        <span className="payday-next-prize money">{formatMoney(next.prize)}</span>
        <span className="payday-risk">Miss and it's all gone</span>
      </div>
      <div className="climb-skip">{footer}</div>
    </div>
  );
}
