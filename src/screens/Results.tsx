import { useEffect, useState } from "react";
import { LADDER, formatMoney } from "../../shared/ladder.ts";
import { rankFor } from "../../shared/ranks.ts";
import type { RunSummary } from "../../shared/types.ts";
import { sfx } from "../lib/audio.ts";
import { shareBase } from "../lib/api.ts";
import { burst } from "../lib/confetti.ts";
import { useCountUp, useKeys } from "../lib/hooks.ts";
import { Ladder } from "../components/Ladder.tsx";
import { SlotNumber } from "../components/SlotNumber.tsx";

interface Props {
  summary: RunSummary;
  onPlayAgain: () => Promise<void> | void;
  onMenu: () => void;
}

const away = (s: RunSummary) => LADDER.length - s.cleared;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

function headline(s: RunSummary): { title: string; sub: string } {
  switch (s.outcome) {
    case "won":
      return { title: "MILLIONAIRE!", sub: "Eleven for eleven. Absolutely flawless." };
    case "wrong":
    case "timeout": {
      const title = s.outcome === "timeout" ? "Out of time" : s.cleared >= 8 ? "So close!" : s.cleared >= 5 ? "Tough one" : "Wrong answer";
      const sub = away(s) <= 3 ? `You were ${plural(away(s), "question")} away from $1,000,000.` : `${plural(away(s), "question")} from the million.`;
      return { title, sub };
    }
  }
}

export function Results({ summary: s, onPlayAgain, onMenu }: Props) {
  const [starting, setStarting] = useState(false);
  const won = s.outcome === "won";
  const head = headline(s);
  const rankBefore = rankFor(s.lifetimeBefore).rank;
  const rankAfter = rankFor(s.lifetimeAfter).rank;
  const rankUp = rankAfter.min > rankBefore.min;
  const anyRecord = s.newBest || s.records.fastest || s.records.lightningStreak;

  const payout = useCountUp(s.payout, { from: 0, duration: Math.min(2200, 700 + s.cleared * 140), delay: 450, onTick: () => sfx.coin() });
  const lifetime = useCountUp(s.lifetimeAfter, { from: s.lifetimeBefore, duration: 1200, delay: 1500 });

  useEffect(() => {
    sfx.droneOff();
    sfx.heartbeatOff();
    const timers: number[] = [];
    const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));
    if (won) {
      sfx.fanfare();
      burst(3, true);
      later(900, () => burst(2, true));
      later(1800, () => burst(2));
    } else if (anyRecord || rankUp) {
      later(600, () => {
        sfx.fanfare();
        burst(1.2);
      });
    }
    if (rankUp) later(won ? 2600 : 2000, () => sfx.checkpoint());
    return () => timers.forEach(clearTimeout);
  }, [s, won, anyRecord, rankUp]);

  const share = async () => {
    const text = won ? "I won $1,000,000 on Mindvault! 🏆" : `I got ${s.cleared} of ${LADDER.length} on Mindvault. Beat that.`;
    await navigator.share({ text, url: await shareBase() }).catch(() => {});
  };

  const again = async () => {
    if (starting) return;
    setStarting(true);
    sfx.select();
    await onPlayAgain();
    setStarting(false);
  };

  useKeys(
    (k) => {
      if (k === "enter" || k === " ") return void again(), true;
      if (k === "escape") return onMenu(), true;
    },
    [starting],
  );

  // "Beat it?" framing: always give the player a target for the next run.
  const target =
    !s.newBest && s.previousBest > 0
      ? `Your best: ${formatMoney(s.previousBest)}. Beat it?`
      : !won && s.cleared > 0
        ? s.cleared === LADDER.length - 1
          ? "The million is waiting."
          : `Next target: ${formatMoney(LADDER[s.cleared].prize)}.`
        : null;

  return (
    <div className={`screen results ${s.outcome} ${won ? "good" : ""}`}>
      <div className="results-main">
        <div className="results-head">
          <div className="stamps">
            {s.newBest && <span className="record-stamp" style={{ animationDelay: "0.9s" }}>★ NEW PERSONAL BEST</span>}

            {s.records.fastest && <span className="record-stamp" style={{ animationDelay: "1.1s" }}>⚡ NEW RECORD · FASTEST {(s.fastestMs! / 1000).toFixed(1)}s</span>}
            {s.records.lightningStreak && <span className="record-stamp" style={{ animationDelay: "1.3s" }}>🔥 NEW RECORD · {s.lightningStreak}× LIGHTNING</span>}
          </div>
          <h1 className={`results-title ${won ? "stamped" : ""}`}>{head.title}</h1>
          {won && <div className="shockwave" aria-hidden />}
          <p className="muted">{head.sub}</p>
        </div>

        <div className="payout">
          <div className="payout-label">{won ? "You take home" : "You keep"}</div>
          <div className="payout-value money">{formatMoney(payout)}</div>
          <div className="breakdown">
            <span>
              Ladder <b>{formatMoney(s.ladderWinnings)}</b>
              {!won && s.cleared > 0 && <em> ({formatMoney(LADDER[s.cleared - 1].prize)} lost)</em>}
            </span>
            <span>
              Speed bonus <b>{formatMoney(s.speedBonusTotal)}</b> <em>(kept)</em>
            </span>
          </div>
        </div>

        <div className="run-stats">
          <div>
            <b>{s.correctCount}</b>
            <span>correct</span>
          </div>
          <div>
            <b>{s.fastestMs === null ? "—" : `${(s.fastestMs / 1000).toFixed(1)}s`}</b>
            <span>fastest answer</span>
          </div>
          <div>
            <b>{s.lightningStreak || "—"}</b>
            <span>lightning streak</span>
          </div>
        </div>

        <div className="lifetime-row">
          <span>Lifetime earnings</span>
          {won ? <SlotNumber className="money" from={s.lifetimeBefore} to={s.lifetimeAfter} delay={1400} /> : <b className="money">{formatMoney(lifetime)}</b>}
        </div>

        {rankUp && (
          <div className="rank-up" style={{ animationDelay: won ? "2.6s" : "2s" }}>
            <span className="rank-up-label">RANK UP</span>
            <span className="rank-up-title">
              {rankAfter.icon} {rankAfter.title}
            </span>
          </div>
        )}

        <div className="results-actions">
          {target && <p className="target">{target}</p>}
          <button className="btn play" onClick={again} disabled={starting}>
            <span>PLAY AGAIN</span>
            <kbd>Enter</kbd>
          </button>
          {"share" in navigator && (
            <button className="btn ghost" onClick={share}>Share result</button>
          )}
          <button className="btn ghost" onClick={onMenu}>
            Menu <kbd>Esc</kbd>
          </button>
        </div>
      </div>

      <aside className="results-side">
        <Ladder cleared={s.cleared} active={null} lost={s.outcome === "wrong" || s.outcome === "timeout"} />
      </aside>
    </div>
  );
}
