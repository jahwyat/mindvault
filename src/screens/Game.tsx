import { painted, usePaintedOpen } from "../lib/paint.ts";
import { useWakeLock } from "../lib/wake.ts";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LADDER, formatMoney, ladderValue, readTimeMs, suspenseMs } from "../../shared/ladder.ts";
import type { AnswerResult, QuestionView, RunSummary, RunView, StartRunResponse } from "../../shared/types.ts";
import { api } from "../lib/api.ts";
import { sfx } from "../lib/audio.ts";
import { flyCoins, pulse, shake, vibrate } from "../lib/fx.ts";
import { afterEffects, clearEffects, playLockEffect, playWinEffect, prewarmEffect } from "../lib/confetti.ts";
import { useCountUp, useKeys } from "../lib/hooks.ts";
import { ClimbScene } from "../components/ClimbScene.tsx";
import type { Who } from "../components/Cosmetics.tsx";
import { Timer } from "../components/Timer.tsx";
import { LifelineBar } from "../components/Lifelines.tsx";
import type { LifelineCounts, LifelineId } from "../../shared/lifelines.ts";
import { CLIMB_MS, FINAL_INTRO_MS, FINAL_SUSPENSE_MS } from "../../shared/coop.ts";

interface Props {
  start: StartRunResponse;
  onFinish: (s: RunSummary) => void;
  /** Skip the results screen and start another run with the same categories. */
  onPlayAgain: (s: RunSummary) => void;
  onExit: () => void;
  onError: (msg: string) => void;
  /** Free cases this run earned: announced the moment the run ends. */
  onGift: (cases: string[]) => void;
  /** Whose picture climbs the ladder between questions. */
  player?: Who;
}

type Phase = "reading" | "question" | "locked" | "reveal" | "loading";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const FINAL = LADDER.length - 1;
const LETTERS = ["A", "B", "C", "D"];

export function Game({ start, onFinish, onPlayAgain, onExit, onError, onGift, canRate, player }: Props & { canRate?: boolean }) {
  useWakeLock();
  const [run, setRun] = useState<RunView>(start.run);
  const [q, setQ] = useState<QuestionView>(start.question);
  const [phase, setPhase] = useState<Phase>("reading");
  const [deadline, setDeadline] = useState(() => performance.now() + readTimeMs(start.question.text) + start.question.timeLimitMs);
  const [chosen, setChosen] = useState<number | null>(null);
  const [result, setResult] = useState<AnswerResult | null>(null);
  const [urgent, setUrgent] = useState(false);
  const [bonusPop, setBonusPop] = useState<{ key: number; amount: number; tier: string | null } | null>(null);
  const [flash, setFlash] = useState<"good" | "bad" | "final" | null>(null);
  const [edge, setEdge] = useState(0); // lightning edge-flash key
  const [lightning, setLightning] = useState(0); // consecutive LIGHTNING answers
  const [intro, setIntro] = useState(false);
  const [slowmo, setSlowmo] = useState(false);
  const [climb, setClimb] = useState(false);
  const skipClimb = useRef<(() => void) | null>(null);
  const busy = useRef(false);
  // Lifelines: inventory plus what's been used on the current question.
  const [lifelines, setLifelines] = useState<LifelineCounts>({});
  const [used, setUsed] = useState<Set<LifelineId>>(new Set());
  const [removed, setRemoved] = useState<Set<number>>(new Set());
  const [hint, setHint] = useState<string | null>(null);
  const [poll, setPoll] = useState<number[] | null>(null);
  const [extraMs, setExtraMs] = useState(0);
  const [dip, setDip] = useState<"armed" | "missed" | null>(null);
  const [usingLifeline, setUsingLifeline] = useState<LifelineId | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fx, setFx] = useState<string | null>(null);
  const [answerFx, setAnswerFx] = useState<string | null>(null);
  useEffect(() => {
    api.shop().then((s) => {
      setLifelines(s.lifelines);
      setFx(s.equipped.fx);
      setAnswerFx(s.equipped.answer);
      prewarmEffect(s.equipped.answer);
      prewarmEffect(s.equipped.fx);
    }, () => {});
  }, []);
  const gameRef = useRef<HTMLDivElement>(null);
  const answersRef = useRef<HTMLDivElement>(null);
  const bankRef = useRef<HTMLDivElement>(null);

  const banked = ladderValue(run.cleared);
  const shownBank = useCountUp(banked, { duration: 1100, delay: 250, onTick: () => sfx.coin() });
  const shownBonus = useCountUp(run.speedBonusTotal, { duration: 800, delay: 450 });
  const rung = LADDER[q.rungIndex];
  const isFinal = q.rungIndex === FINAL;

  // Tension bed follows the stakes; the final question drops to a bare heartbeat.
  useEffect(() => {
    if (phase === "question" && isFinal) {
      sfx.droneOff();
      sfx.heartbeatOn();
    } else if (phase === "question") sfx.droneOn(q.rungIndex / FINAL);
    else if (phase === "reveal") {
      sfx.droneOff();
      sfx.heartbeatOff();
    }
  }, [phase, q.rungIndex, isFinal]);
  useEffect(
    () => () => {
      sfx.droneOff();
      sfx.heartbeatOff();
    },
    [],
  );

  const fail = useCallback((e: unknown) => onError((e as Error).message), [onError]);

  const ready = usePaintedOpen(phase === "question");
  // The win effect starts late: leaving (or "Play again") cancels it and wipes anything still playing.
  const winTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cancelGift = useRef<() => void>(undefined);
  useEffect(
    () => () => {
      clearTimeout(winTimer.current);
      cancelGift.current?.(); // the case is in the locker either way
      clearEffects();
    },
    [run.id],
  );

  const submit = useCallback(
    async (choice: number | null) => {
      if (busy.current || phase !== "question" || (choice !== null && !ready.current)) return;
      busy.current = true;
      setChosen(choice);
      setPhase("locked");
      setUrgent(false);
      const suspense = choice === null ? 350 : isFinal ? FINAL_SUSPENSE_MS : suspenseMs(q.rungIndex);
      if (choice !== null) {
        playLockEffect(answerFx, answersRef.current?.children[choice] ?? null);
        sfx.lock();
        vibrate(15);
        if (isFinal) {
          sfx.heartbeatOff();
          sfx.drumroll(FINAL_SUSPENSE_MS);
        } else sfx.suspense(suspense, q.rungIndex / FINAL);
      }
      try {
        const [res] = await Promise.all([api.answer(run.id, choice), wait(suspense)]);
        if (res.retry) {
          // Double Dip: that guess was wrong, but the question stays open for one more try.
          setRemoved((r) => new Set(r).add(choice!));
          setDip("missed");
          setChosen(null);
          setPhase("question");
          sfx.wrong();
          vibrate([60, 30, 60]);
          shake(gameRef.current, 0.3);
          return;
        }
        setResult(res);
        setRun(res.run);
        // A free case from a win waits for the win effect to finish, or the two play on top of each other.
        if (res.summary?.freeCases?.length) {
          const gift = () => onGift(res.summary!.freeCases!);
          if (res.summary.outcome !== "won") setTimeout(gift, 1400);
          else cancelGift.current = afterEffects(gift, 2500);
        }
        setPhase("reveal");
        if (res.correct) celebrate(res, choice!);
        else {
          setLightning(0);
          setFlash("bad");
          vibrate(isFinal ? [120, 60, 120, 60, 240] : [80, 40, 80]);
          if (isFinal) {
            setSlowmo(true);
            sfx.wrong(true);
          } else sfx.wrong();
        }
      } catch (e) {
        fail(e);
      } finally {
        busy.current = false;
      }
    },
    [phase, run.id, q.rungIndex, fail, fx],
  );

  /** Correct-answer juice; everything scales with the rung just cleared. */
  const celebrate = (res: AnswerResult, choice: number) => {
    const cleared = res.run.cleared;
    const stakes = (cleared - 1) / FINAL; // 0..1
    sfx.correct(cleared - 1);
    vibrate(30);
    setFlash(cleared === LADDER.length ? "final" : "good");
    shake(gameRef.current, cleared === LADDER.length ? 1 : stakes * 0.7);
    const answerEl = answersRef.current?.children[choice] ?? null;
    const wonRun = cleared === LADDER.length;
    if (answerFx) playWinEffect(answerFx, answerEl, wonRun ? 2 : 1);
    if (fx && wonRun) winTimer.current = setTimeout(() => playWinEffect(fx, answerEl, 2), answerFx === "fx-sealed" ? 1700 : answerFx ? 700 : 0);
    flyCoins(answerEl, bankRef.current, 4 + cleared, () => {
      sfx.coin();
      pulse(bankRef.current);
    });
    if (res.speedTier === "lightning") {
      setLightning((n) => n + 1);
      setEdge(Date.now());
      setTimeout(() => sfx.zap(), 120);
    } else setLightning(0);
    if (res.speedBonus > 0) {
      setTimeout(() => sfx.sparkle(), 350);
      setBonusPop({ key: Date.now(), amount: res.speedBonus, tier: res.speedTier });
    }
  };

  const showQuestion = (next: QuestionView) => {
    setUsed(new Set());
    setRemoved(new Set());
    setHint(null);
    setPoll(null);
    setExtraMs(0);
    setDip(null);
    setQ(next);
    setChosen(null);
    setResult(null);
    setFlash(null);
    setBonusPop(null);
    setDeadline(performance.now() + readTimeMs(next.text) + next.timeLimitMs);
    setPhase("reading");
    sfx.whoosh();
  };

  // Reading time: the question sits big on its own, then the answers appear and the clock starts.
  useEffect(() => {
    if (phase !== "reading") return;
    const t = setTimeout(() => setPhase("question"), readTimeMs(q.text));
    return () => clearTimeout(t);
  }, [phase, q.id, q.text]);

  const useLifeline = async (kind: LifelineId) => {
    if (phase !== "question" || usingLifeline) return;
    setUsingLifeline(kind);
    try {
      const { effect, lifelines: left, runLeft } = await api.useLifeline(run.id, kind);
      setLifelines(left);
      setRun((r) => ({ ...r, lifelinesLeft: runLeft }));
      sfx.select();
      if (effect.question) return showQuestion(effect.question);
      setUsed((u) => new Set(u).add(kind));
      if (effect.removed) setRemoved((r) => new Set([...r, ...effect.removed!]));
      if (effect.hint) setHint(effect.hint);
      if (effect.poll) setPoll(effect.poll);
      if (effect.extraMs) {
        setExtraMs((e) => e + effect.extraMs!);
        setDeadline((d) => d + effect.extraMs!);
        setUrgent(false);
      }
      if (kind === "double") setDip("armed");
    } catch (e) {
      // Not worth ending the run over ("already used", "none left"): just say so.
      setNotice((e as Error).message);
      setTimeout(() => setNotice(null), 3500);
    } finally {
      setUsingLifeline(null);
    }
  };

  const advance = useCallback(async () => {
    if (busy.current || phase !== "reveal" || !result) return;
    if (result.summary) return onFinish(result.summary);
    busy.current = true;
    setPhase("loading");
    try {
      // The ladder interlude plays before fetching: the server clock starts on fetch.
      clearEffects();
      setClimb(true);
      sfx.whoosh();
      await new Promise<void>((done) => {
        const t = setTimeout(done, CLIMB_MS);
        skipClimb.current = () => {
          clearTimeout(t);
          done();
        };
      });
      skipClimb.current = null;
      if (run.cleared === FINAL) {
        // Make the last question an event. The server clock only starts when we fetch it.
        setIntro(true);
        setClimb(false);
        sfx.droneOff();
        sfx.finalIntro();
        await wait(FINAL_INTRO_MS);
      }
      await painted(); // the clock starts on this fetch: not while the screen is stuck
      const next = await api.next(run.id);
      setIntro(false);
      showQuestion(next);
      setClimb(false);
    } catch (e) {
      setClimb(false);
      fail(e);
    } finally {
      busy.current = false;
    }
  }, [phase, result, run.id, onFinish, fail]);

  useKeys(
    (k) => {
      if (phase === "question") {
        const idx = Math.max("1234".indexOf(k), "abcd".indexOf(k));
        if (k.length === 1 && idx >= 0 && !removed.has(idx)) return void submit(idx), true;
      } else if (phase === "reveal" && (k === "enter" || k === " ")) return void advance(), true;
      else if (phase === "reveal" && k === "r" && result?.summary) return onPlayAgain(result.summary), true;
      else if (climb && (k === "enter" || k === " ")) return void skipClimb.current?.(), true;
    },
    [phase, submit, advance, removed, climb],
  );

  const answerClass = (i: number) => {
    const c = ["answer"];
    if (removed.has(i) && phase !== "reveal" && phase !== "loading") c.push("gone");
    if (phase === "locked" && chosen === i) c.push("locked");
    if ((phase === "reveal" || phase === "loading") && result) {
      if (i === result.correctIndex) c.push("correct");
      else if (i === result.chosenIndex) c.push("wrong");
      else c.push("dim");
    } else if (phase === "locked" && chosen !== i) c.push("dim");
    return c.join(" ");
  };

  const finished = result?.summary != null;
  // Streak heat: a wrong answer ends the run, so the streak is simply rungs cleared.
  const heat = finished || run.cleared < 3 ? 0 : run.cleared < 6 ? 1 : run.cleared < 9 ? 2 : 3;
  const nextPrize = LADDER[run.cleared]?.prize;

  return (
    <div ref={gameRef} className={`screen game solo ${phase === "reading" ? "reading" : ""} ${isFinal && phase !== "loading" ? "final-mode" : ""} ${slowmo ? "slowmo" : ""}`}>
      {/* Full-screen overlays live on <body>: the animated .screen would otherwise clip position:fixed. */}
      {createPortal(
        <>
          <div className={`vignette ${urgent ? "on" : ""}`} aria-hidden />
          {flash && <div className={`flash ${flash}`} key={`${q.id}-${flash}`} aria-hidden />}
          {edge > 0 && <div className="edge-flash" key={edge} aria-hidden />}
          {climb && (
            <div className="climb-overlay" onClick={() => skipClimb.current?.()} role="status">
              <ClimbScene cleared={run.cleared} climbers={[player ?? { id: "you", name: "You" }]} footer="Tap to continue" />
            </div>
          )}
          {intro && (
            <div className="final-intro" role="status">
              <div className="final-intro-label">FINAL QUESTION</div>
              <div className="final-intro-prize money">{formatMoney(LADDER[FINAL].prize)}</div>
            </div>
          )}
        </>,
        document.body,
      )}

      <section className="game-main">
        <header className="game-top">
          <div className="bank">
            <div className="bank-label">On the line</div>
            <div className="bank-value money" ref={bankRef}>
              {formatMoney(shownBank)}
            </div>
            <div className="bank-sub">
              {run.speedBonusTotal > 0 ? (
                <span className="bonus-total" title="Speed bonuses are yours to keep, win or lose">
                  +{formatMoney(shownBonus)} speed bonus kept
                </span>
              ) : (
                <span>All or nothing</span>
              )}
            </div>
            {lightning >= 3 && !finished && (
              <div className="on-fire" key={lightning}>
                🔥 ON FIRE <span>×{lightning}</span>
              </div>
            )}
            {bonusPop && (
              <div className="bonus-pop" key={bonusPop.key}>
                +{formatMoney(bonusPop.amount)}
                {bonusPop.tier && <span className={`tier ${bonusPop.tier}`}>{bonusPop.tier === "lightning" ? "⚡ LIGHTNING" : "QUICK"}</span>}
              </div>
            )}
          </div>

          <div className="rung-strip">
            <span className="rung-strip-n">Q{Math.min((phase === "reveal" && !finished ? run.cleared : q.rungIndex) + 1, LADDER.length)}/{LADDER.length}</span>
            <span className="rung-strip-for">
              {finished ? "Run over" : <>for <b className="money">{formatMoney(phase === "reveal" ? nextPrize : rung.prize)}</b></>}
            </span>
          </div>

          {run.cleared === 0 && phase === "question" && (
            <button className="btn ghost small exit" onClick={onExit} title="Back to menu">✕</button>
          )}
        </header>

        <div className="q-card" key={q.id}>
          <div className="q-meta">
            <span className="q-cat" style={{ "--c": q.category.color } as React.CSSProperties}>
              {q.category.icon} {q.category.name}
            </span>
            <span className="q-diff" aria-label={`Difficulty ${q.difficulty} of 5`}>
              {"★".repeat(q.difficulty)}
              <span className="off">{"★".repeat(5 - q.difficulty)}</span>
            </span>
          </div>
          <h1 className="q-text">{q.text}</h1>
          <Timer
            key={deadline}
            deadline={deadline}
            limitMs={q.timeLimitMs + extraMs}
            running={phase === "question"}
            onExpire={() => void submit(null)}
            onUrgent={setUrgent}
          />
        </div>

        {phase === "reading" ? (
          <div className="reading-hint" aria-hidden>Answers in a moment…</div>
        ) : (
        <div className={`answers heat-${heat}`} key={`a-${q.id}`} ref={answersRef}>
          {q.answers.map((a, i) => (
            <button
              key={i}
              className={answerClass(i)}
              style={{ animationDelay: `${80 + i * 55}ms` }}
              disabled={phase !== "question" || removed.has(i)}
              onClick={() => submit(i)}
            >
              <span className="answer-letter">{LETTERS[i]}</span>
              <span className="answer-text">{a}</span>
              {poll && phase === "question" && !removed.has(i) && (
                <span className="poll" style={{ "--p": `${poll[i]}%` } as React.CSSProperties}>
                  <span className="poll-fill" />
                  <span className="poll-pct">{poll[i]}%</span>
                </span>
              )}
            </button>
          ))}
        </div>
        )}

        <div className="game-bottom">
          {(phase === "reveal" || phase === "loading") && result ? (
            <div className={`reveal ${result.correct ? "good" : "bad"}`}>
              <div className="reveal-head">
                {result.correct
                  ? finished
                    ? "🏆 YOU WON THE MILLION!"
                    : "Correct!"
                  : result.timedOut
                    ? "⏱ Out of time"
                    : "Wrong answer"}
                {result.correct && <span className="reveal-time">{(result.elapsedMs / 1000).toFixed(1)}s</span>}
              </div>
              {result.explanation && <p className="explanation">{result.explanation}</p>}
              {result.pickedNote && <p className="explanation picked"><b>About the pick:</b> {result.pickedNote}</p>}
              <div className="reveal-actions">
                {finished && result.summary && (
                  <button className="btn primary" onClick={() => onPlayAgain(result.summary!)}>
                    ↻ Play again <kbd>R</kbd>
                  </button>
                )}
                <button className={`btn ${finished ? "ghost" : "primary"}`} onClick={advance} disabled={phase === "loading"} autoFocus>
                  {finished ? "See results" : `Next: ${formatMoney(nextPrize)}`} <kbd>Enter</kbd>
                </button>
                <ReportButton key={q.id} questionId={q.id} />
              </div>
              {canRate && <RateStars key={q.id} questionId={q.id} current={q.difficulty} />}
            </div>
          ) : (
            <div className="game-hints">
              {hint && phase === "question" && <div className="hint-box" role="status">💡 {hint}</div>}
              {dip === "armed" && phase === "question" && <div className="dip-box">🎯 Double Dip is on: a wrong first guess gets you a second try.</div>}
              {dip === "missed" && phase === "question" && <div className="dip-box missed">🎯 Not that one! Last try.</div>}
              {notice && <div className="dip-box missed">{notice}</div>}
              <LifelineBar counts={lifelines} used={used} removedCount={removed.size} disabled={phase !== "question"} spent={used.size > 0} left={run.lifelinesLeft} busy={usingLifeline} onUse={(k) => void useLifeline(k)} />
              <span className="key-hint">Keys 1–4</span>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

export function ReportButton({ questionId }: { questionId: string }) {
  const [state, setState] = useState<"open" | "done" | null>(null);
  if (state === "done") return <span className="report done">Thanks, noted</span>;
  if (state === "open")
    return (
      <span className="report open">
        {["Too easy", "Too hard", "Wrong answer", "Unclear", "Typo"].map((r) => (
          <button key={r} className="chip" onClick={() => { void api.report(questionId, r); setState("done"); }}>{r}</button>
        ))}
      </span>
    );
  return (
    <button className="report" onClick={() => setState("open")} title="Report a problem with this question">
      ⚑ Rate / report
    </button>
  );
}

/** Trusted raters: re-rate a question on the spot, right or wrong. */
export function RateStars({ questionId, current }: { questionId: string; current: number }) {
  const [stars, setStars] = useState<number | null>(null);
  const [hover, setHover] = useState(0);
  const [error, setError] = useState(false);
  const shown = hover || stars || current;
  return (
    <div className="rate-stars" onMouseLeave={() => setHover(0)}>
      <span className="muted small">{stars ? "Re-rated" : "Re-rate"}</span>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          className={`rate-star ${n <= shown ? "on" : ""}`}
          aria-label={`${n} star${n > 1 ? "s" : ""}`}
          title={`Make this a ${n}-star question`}
          onMouseEnter={() => setHover(n)}
          onClick={() => {
            setError(false);
            api.rate(questionId, n).then(() => setStars(n), () => setError(true));
          }}
        >
          ★
        </button>
      ))}
      {stars && <span className="ok-note small">✓ now ★{stars}</span>}
      {error && <span className="error small">Couldn't save</span>}
    </div>
  );
}
