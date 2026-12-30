// Playing your 10 questions of a VS match.
import { usePaintedOpen } from "../lib/paint.ts";
import { useWakeLock } from "../lib/wake.ts";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatMoney } from "../../shared/ladder.ts";
import { VS_QUESTIONS, type VsAnswerResult, type VsMatch, type VsQuestion } from "../../shared/social.ts";
import { api } from "../lib/api.ts";
import { sfx } from "../lib/audio.ts";
import { clearEffects, playLockEffect, playWinEffect } from "../lib/confetti.ts";
import { shake, vibrate } from "../lib/fx.ts";
import { useKeys } from "../lib/hooks.ts";
import { Timer } from "../components/Timer.tsx";
import { Avatar, Name } from "../components/Cosmetics.tsx";
import { celebrateResult } from "./Social.tsx";
import { ReportButton } from "./Game.tsx";

const LETTERS = ["A", "B", "C", "D"];
type Phase = "loading" | "reading" | "question" | "locked" | "reveal" | "done";

export function VsGame({ matchId, answerFx: fx, onExit }: { matchId: string; answerFx: string | null; onExit: () => void }) {
  useWakeLock();
  const [q, setQ] = useState<VsQuestion | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [chosen, setChosen] = useState<number | null>(null);
  const [result, setResult] = useState<VsAnswerResult | null>(null);
  const [total, setTotal] = useState(0);
  const [match, setMatch] = useState<VsMatch | null>(null);
  const [deadline, setDeadline] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const answersRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setPhase("loading");
    try {
      const next = await api.vsNext(matchId);
      if (!next) {
        const m = await api.vsGet(matchId);
        setMatch(m);
        setPhase("done");
        celebrateResult(m);
        return;
      }
      const offset = next.serverNow - Date.now();
      const opensIn = next.opensAt - (Date.now() + offset);
      setQ(next);
      setTotal(next.points);
      setChosen(null);
      setResult(null);
      setDeadline(performance.now() + (next.deadline - next.serverNow));
      setPhase(opensIn > 0 ? "reading" : "question");
      sfx.whoosh();
      if (opensIn > 0) setTimeout(() => setPhase((p) => (p === "reading" ? "question" : p)), opensIn);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [matchId]);
  useEffect(() => void load(), [load]);

  const ready = usePaintedOpen(phase === "question");
  // Each new question starts with a clean screen.
  useEffect(() => clearEffects, [q?.question.id]);
  const submit = useCallback(
    async (choice: number | null) => {
      if (busy.current || phase !== "question" || !q || (choice !== null && !ready.current)) return;
      busy.current = true;
      setChosen(choice);
      setPhase("locked");
      if (choice !== null) {
        playLockEffect(fx, answersRef.current?.children[choice] ?? null);
        sfx.lock();
      }
      try {
        const [r] = await Promise.all([api.vsAnswer(matchId, choice), new Promise((res) => setTimeout(res, 600))]);
        setResult(r);
        setTotal(r.totalPoints);
        setMatch(r.match);
        setPhase("reveal");
        if (r.correct) {
          sfx.correct(q.index);
          if (fx) playWinEffect(fx, answersRef.current?.children[r.correctIndex] ?? null, 0.8);
        } else {
          sfx.wrong();
          vibrate([60, 30, 60]);
          shake(gameRef.current, 0.3);
        }
      } catch (e) {
        setError((e as Error).message);
      } finally {
        busy.current = false;
      }
    },
    [phase, q, matchId, fx],
  );

  const next = () => {
    if (phase !== "reveal" || !result) return;
    if (result.done) {
      setPhase("done");
      celebrateResult(result.match);
    } else void load();
  };

  useKeys(
    (k) => {
      if (phase === "question") {
        const i = Math.max("1234".indexOf(k), "abcd".indexOf(k));
        if (k.length === 1 && i >= 0) return void submit(i), true;
      } else if (phase === "reveal" && (k === "enter" || k === " ")) return next(), true;
      else if (phase === "done" && (k === "enter" || k === "escape")) return onExit(), true;
    },
    [phase, submit, result],
  );

  if (error)
    return (
      <div className="screen center">
        <p className="error">{error}</p>
        <button className="btn primary" onClick={onExit}>Back</button>
      </div>
    );
  if (phase === "done" && match) return <VsDone m={match} onExit={onExit} />;
  if (!q) return <div className="screen center"><div className="spinner" /></div>;

  const cls = (i: number) => {
    const c = ["answer"];
    if (phase === "locked" && chosen === i) c.push("locked");
    if (phase === "reveal" && result) c.push(i === result.correctIndex ? "correct" : i === chosen ? "wrong" : "dim");
    else if (phase === "locked" && chosen !== i) c.push("dim");
    return c.join(" ");
  };

  return (
    <div ref={gameRef} className={`screen game vs ${phase === "reading" ? "reading" : ""}`}>
      <section className="game-main vs-main">
        <header className="game-top">
          <div className="bank">
            <div className="bank-label">VS points</div>
            <div className="bank-value money">{total.toLocaleString()}</div>
            <div className="bank-sub">Right answers: 500 + up to 500 for speed</div>
          </div>
          <div className="rung-strip">
            <span className="rung-strip-n">Q{q.index + 1}/{VS_QUESTIONS}</span>
            <span className="rung-strip-for">{"★".repeat(q.question.difficulty)}</span>
          </div>
        </header>
        <div className="q-card" key={q.question.id}>
          <div className="q-meta">
            <span className="q-cat" style={{ "--c": q.question.category.color } as React.CSSProperties}>{q.question.category.icon} {q.question.category.name}</span>
          </div>
          <h1 className="q-text">{q.question.text}</h1>
          <Timer key={deadline} deadline={deadline} limitMs={q.question.timeLimitMs} running={phase === "question"} onExpire={() => void submit(null)} />
        </div>
        {phase === "reading" ? (
          <div className="reading-hint" aria-hidden>Answers in a moment…</div>
        ) : (
          <div className="answers" key={`a-${q.question.id}`} ref={answersRef}>
            {q.question.answers.map((a, i) => (
              <button key={i} className={cls(i)} style={{ animationDelay: `${60 + i * 50}ms` }} disabled={phase !== "question"} onClick={() => void submit(i)}>
                <span className="answer-letter">{LETTERS[i]}</span>
                <span className="answer-text">{a}</span>
              </button>
            ))}
          </div>
        )}
        <div className="game-bottom">
          {phase === "reveal" && result && (
            <div className={`reveal ${result.correct ? "good" : "bad"}`}>
              <div className="reveal-head">{result.correct ? `+${result.points} points` : result.timedOut ? "⏱ Out of time · 0" : "Wrong · 0"}</div>
              {result.explanation && <p className="explanation">{result.explanation}</p>}
              {result.pickedNote && <p className="explanation picked"><b>About the pick:</b> {result.pickedNote}</p>}
              <div className="reveal-actions">
                <button className="btn primary" onClick={next} autoFocus>
                  {result.done ? "See the result" : `Next question`} <kbd>Enter</kbd>
                </button>
                <ReportButton key={q.question.id} questionId={q.question.id} />
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function VsDone({ m, onExit }: { m: VsMatch; onExit: () => void }) {
  const them = m.them.player;
  const over = m.status === "done";
  return (
    <div className="screen center vs-done">
      <div className="vs-face">
        <div className="vs-side">
          <Avatar player={m.you.player} size={72} />
          <Name name="You" style={m.you.player.cosmetics.name} />
          <div className="vs-points">{m.you.points.toLocaleString()}</div>
        </div>
        <div className="compare-vs">VS</div>
        <div className="vs-side">
          <Avatar player={them} size={72} />
          <Name name={them.name} style={them.cosmetics.name} id={them.id} />
          <div className="vs-points">{over ? m.them.points.toLocaleString() : m.them.finished ? "done" : `${m.them.answered}/10`}</div>
        </div>
      </div>
      <h2 className={`vs-verdict ${m.winner ?? ""}`}>
        {!over ? `Your 10 are in. ${them.name}'s score stays hidden until they've played too.` : m.winner === "you" ? "🏆 You win!" : m.winner === "them" ? `${them.name} wins this one` : "🤝 It's a tie"}
      </h2>
      {over && m.wager > 0 && (
        <p className="vs-money">{m.winner === "you" ? `+${formatMoney(m.payout)} to your balance` : m.winner === "tie" ? `Your ${formatMoney(m.wager)} came back` : `You lost your ${formatMoney(m.wager)} stake`}</p>
      )}
      {m.prize > 0 && <p className="vs-money">+{formatMoney(m.prize)} to your balance</p>}
      {!over && m.status === "pending" && <p className="muted">They still have to accept the challenge.</p>}
      <button className="btn primary" onClick={onExit} autoFocus>Back to VS</button>
    </div>
  );
}
