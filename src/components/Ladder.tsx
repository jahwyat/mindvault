import { useLayoutEffect, useRef, useState } from "react";
import { LADDER, formatMoney } from "../../shared/ladder.ts";
import { Avatar, type Who } from "./Cosmetics.tsx";
import { sfx } from "../lib/audio.ts";

interface Props {
  cleared: number;
  /** Rung being played right now (null once the run is over). */
  active: number | null;
  lost?: boolean;
  /**
   * Between questions: the cleared rungs power up bottom to top, the one just won slams in, then these
   * players' pictures ride a beam of light up to the next one.
   */
  climbers?: Who[];
  /** Fires when the rung just won lights up, with its element (the climb scene flies coins off it). */
  onLit?: (rung: HTMLElement) => void;
  /** Avatar size for the climbers. */
  avatarSize?: number;
}

/** Gap between cleared rungs lighting up in the power-up cascade. */
const CASCADE_STEP_MS = 55;
const CLIMB_TRAVEL_MS = 900;

/** When the rung just won lights up, after the cascade below it. */
export const climbLightMs = (cleared: number) => 150 + (cleared - 1) * CASCADE_STEP_MS;
/** When the climbers land on the next rung. */
export const climbLandMs = (cleared: number) => climbLightMs(cleared) + 550 + CLIMB_TRAVEL_MS;

export function Ladder({ cleared, active, lost, climbers, onLit, avatarSize = 30 }: Props) {
  const climber = climbers?.length ? climbers : null;
  const climberKey = climber?.map((p) => p.id).join(",");
  const listRef = useRef<HTMLOListElement>(null);
  const [climbTop, setClimbTop] = useState<number | null>(null);
  const [beam, setBeam] = useState<{ top: number; height: number } | null>(null);
  const [lit, setLit] = useState(!climber);
  const [rising, setRising] = useState(false);
  const [landed, setLanded] = useState(!climber);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!climber || !list || cleared < 1) return;
    const centre = (i: number) => {
      const el = list.querySelector<HTMLElement>(`[data-rung="${i}"]`)!;
      return el.offsetTop + el.offsetHeight / 2;
    };
    // Start on the rung just answered; once it lights up, ride the beam to the next question.
    setClimbTop(centre(cleared - 1));
    setBeam(null);
    setLit(false);
    setRising(false);
    setLanded(false);
    const light = climbLightMs(cleared);
    const timers = [
      setTimeout(() => {
        setLit(true);
        sfx.correct(cleared - 1);
        onLit?.(list.querySelector<HTMLElement>(`[data-rung="${cleared - 1}"]`)!);
      }, light),
    ];
    if (cleared < LADDER.length) {
      timers.push(
        setTimeout(() => {
          const from = centre(cleared - 1);
          const to = centre(cleared);
          setBeam({ top: to, height: from - to });
          setRising(true);
          setClimbTop(to);
          sfx.rise(CLIMB_TRAVEL_MS);
        }, light + 550),
      );
      timers.push(setTimeout(() => (setLanded(true), sfx.kaching()), light + 550 + CLIMB_TRAVEL_MS));
    }
    return () => timers.forEach(clearTimeout);
  }, [climberKey, cleared]); // eslint-disable-line react-hooks/exhaustive-deps -- re-climb only when the rung changes

  const step = (i: number) => (i < LADDER.length && i > 0 ? LADDER[i].prize - LADDER[i - 1].prize : LADDER[0].prize);

  return (
    <ol ref={listRef} className={`ladder ${climber ? "climb" : ""} ${rising ? "rising" : ""} ${landed && climber ? "landed" : ""}`} aria-label="Money ladder">
      {climber && beam && <li className="climb-beam" style={{ top: beam.top, height: beam.height }} aria-hidden />}
      {climber && climbTop != null && (
        <>
          <li className={`ladder-rail left ${lit ? "lit" : ""}`} style={{ "--y": `${climbTop - 12}px` } as React.CSSProperties} aria-hidden />
          <li className={`ladder-rail right ${lit ? "lit" : ""}`} style={{ "--y": `${climbTop - 12}px` } as React.CSSProperties} aria-hidden />
        </>
      )}
      {LADDER.map((r, i) => ({ r, i }))
        .reverse()
        .map(({ r, i }) => {
          const cls = [
            "rung",
            i < cleared && (!climber || lit || i < cleared - 1) && "done",
            i === active && "active",
            i === cleared - 1 && lit && "latest",
            climber && lit && i === cleared - 1 && "just",
            climber && i === cleared && "next",
            lost && i === cleared && "lost",
            i === LADDER.length - 1 && "top",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <li key={i} className={cls} data-rung={i} style={climber && i < cleared - 1 ? ({ "--i": i } as React.CSSProperties) : undefined}>
              <span className="rung-n">{i + 1}</span>
              <span className="rung-prize">{formatMoney(r.prize)}</span>
              {climber && i === cleared && <span className="rung-gain">+{formatMoney(step(i))}</span>}
            </li>
          );
        })}
      {climber && climbTop != null && (
        <li className={`climber ${landed ? "landed" : ""}`} style={{ transform: `translateY(calc(${climbTop}px - 50%))` }} aria-hidden>
          {climber.map((p, i) => (
            <span key={p.id} style={{ animationDelay: `${i * 60}ms` }}>
              <Avatar player={p} size={avatarSize} />
            </span>
          ))}
        </li>
      )}
    </ol>
  );
}
