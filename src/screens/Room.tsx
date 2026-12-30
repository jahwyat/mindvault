// Co-op room: lobby → shared ladder → results → pick categories → again.
// One team, one answer: whoever clicks first locks it in for everybody, and everyone sees who did.
import { usePaintedOpen } from "../lib/paint.ts";
import { useWakeLock } from "../lib/wake.ts";
import { RateStars, ReportButton } from "./Game.tsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LADDER, formatMoney, readTimeMs, suspenseMs } from "../../shared/ladder.ts";
import { FINAL_INTRO_MS, FINAL_SUSPENSE_MS, type RoomState } from "../../shared/coop.ts";
import type { Category } from "../../shared/types.ts";
import { api, shareBase } from "../lib/api.ts";
import type { Friend } from "../../shared/social.ts";
import { sfx } from "../lib/audio.ts";
import { afterEffects, clearEffects, burst, playLockEffect, playWinEffect } from "../lib/confetti.ts";
import { flyCoins, pulse, shake, vibrate } from "../lib/fx.ts";
import { useKeys } from "../lib/hooks.ts";
import { useRoom, type RoomConnection } from "../lib/room.ts";
import { AllToggle, CategoryGrid } from "../components/CategoryGrid.tsx";
import { ClimbScene } from "../components/ClimbScene.tsx";
import { Timer } from "../components/Timer.tsx";
import { categoryBlurb } from "./Categories.tsx";
import { Avatar, Name, Title } from "../components/Cosmetics.tsx";
import { LifelineBar } from "../components/Lifelines.tsx";
import { ShopButtons } from "../components/ShopOverlay.tsx";
import { useCardActions, type CardAction } from "../components/PlayerCard.tsx";
import { LIFELINE_BY_ID } from "../../shared/lifelines.ts";

const FINAL = LADDER.length - 1;
const LETTERS = ["A", "B", "C", "D"];

interface Props {
  code: string;
  categories: Category[];
  onLeave: () => void;
  onProfileChanged: () => void;
  /** Free cases this run earned (shown as a popup by the app). */
  onGift: (cases: string[]) => void;
}

export function Room({ code, categories, onLeave, onProfileChanged, onGift, canRate }: Props & { canRate?: boolean }) {
  useWakeLock();
  const conn = useRoom(code);
  const state = conn.state;
  const gifted = useRef<string | null>(null);
  const summary = state?.summary;
  const won = state?.outcome === "won";
  useEffect(() => {
    if (!summary?.freeCases?.length || gifted.current === summary.runId) return;
    // After a win, let the win effect finish before the popup covers the screen.
    const gift = () => {
      gifted.current = summary.runId;
      onGift(summary.freeCases!);
    };
    if (!won) return gift();
    return afterEffects(gift, 2500);
  }, [summary?.runId, won]);

  if (conn.fatal)
    return (
      <div className="screen center">
        <h2>Can't join room {code}</h2>
        <p className="muted">{conn.fatal}</p>
        <button className="btn primary" onClick={onLeave}>Back to menu</button>
      </div>
    );
  if (!state) return <div className="screen center"><div className="spinner" /><p className="muted">Joining room {code}…</p></div>;

  return (
    <>
      {conn.status === "reconnecting" && <div className="conn-banner">Connection lost, reconnecting…</div>}
      {conn.lastError && <ErrorToast key={conn.lastError.at} message={conn.lastError.message} />}
      {state.requests.length > 0 &&
        createPortal(
          <div className="join-requests" role="alert">
            {state.requests.map((r) => (
              <div key={r.id} className="join-request">
                <Avatar player={r} size={30} />
                <span><Name name={r.name} style={r.cosmetics.name} id={r.id} /> wants to join{state.status !== "lobby" && state.status !== "finished" ? " mid-run" : ""}</span>
                <button className="btn small primary" onClick={() => conn.send({ type: "admit", id: r.id, allow: true })}>Let in</button>
                <button className="btn small ghost" onClick={() => conn.send({ type: "admit", id: r.id, allow: false })}>No</button>
              </div>
            ))}
          </div>,
          document.body,
        )}
      {state.status === "lobby" ? (
        <Lobby state={state} categories={categories} conn={conn} onLeave={onLeave} />
      ) : (
        <Play state={state} categories={categories} conn={conn} onLeave={onLeave} onProfileChanged={onProfileChanged} canRate={canRate} />
      )}
    </>
  );
}

function ErrorToast({ message }: { message: string }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setVisible(false), 3000);
    return () => clearTimeout(t);
  }, []);
  return visible ? <div className="toast" role="status">{message}</div> : null;
}

// ---------------------------------------------------------------- shared bits

function TeamBar({ state, onKick }: { state: RoomState; onKick?: (id: string) => void }) {
  // Hover (or tap) a name for their card: Add friend for everyone, Remove from room for the host.
  const iAmHost = state.players.some((p) => p.id === state.you && p.host);
  const inRoom = state.players.map((p) => p.id).join(",");
  const kick = useRef(onKick);
  kick.current = onKick;
  const actions = useCallback(
    (id: string): CardAction[] =>
      iAmHost && inRoom.split(",").includes(id) ? [{ label: "🚫 Remove from room", danger: true, run: (who) => kick.current?.(who) }] : [],
    [iAmHost, inRoom],
  );
  useCardActions(actions);
  return (
    <div className="team-bar">
      {state.players.map((p) => (
        <span key={p.id} className={`team-chip ${p.connected ? "" : "away"} ${state.lock?.playerId === p.id ? "voted" : ""} ${p.id === state.you ? "me" : ""}`}>
          <Avatar player={p} size={24} />
          <span className="team-name"><Name name={p.name} style={p.cosmetics.name} id={p.id} />{p.host && " 👑"}</span>
          {!p.inRun ? <span className="team-status">next run</span> : !p.connected ? <span className="team-status">away</span> : null}
        </span>
      ))}
    </div>
  );
}

function InviteBox({ code }: { code: string }) {
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    void shareBase().then((b) => setUrl(`${b}/join/${code}`));
  }, [code]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked: the link is visible to copy by hand */
    }
  };
  return (
    <div className="invite">
      <div className="room-code" aria-label={`Room code ${code}`}>{code}</div>
      <div className="invite-link">
        <code>{url}</code>
        <button className="btn small" onClick={copy}>{copied ? "Copied!" : "Copy invite link"}</button>
      </div>
    </div>
  );
}

/** Host only: one-tap invites to friends (they get a card on their main menu). */
function InviteFriends({ code, inRoom }: { code: string; inRoom: string[] }) {
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [sent, setSent] = useState<Set<string>>(new Set());
  useEffect(() => {
    api.friends().then((f) => setFriends(f.friends), () => setFriends([]));
  }, []);
  if (!friends) return null;
  const list = friends.filter((f) => !inRoom.includes(f.id));
  return (
    <section className="invite-friends">
      <h4>Invite friends</h4>
      {friends.length === 0 ? (
        <p className="muted small">Add friends with the 👥 button up top and you can invite them here with one tap.</p>
      ) : list.length === 0 ? (
        <p className="muted small">All your friends are already here.</p>
      ) : (
        <div className="invite-friend-row">
          {list.map((f) => (
            <button
              key={f.id}
              className={`invite-friend ${sent.has(f.id) ? "sent" : ""}`}
              disabled={sent.has(f.id)}
              onClick={() => void api.inviteFriend(code, f.id).then(() => (sfx.select(), setSent((s) => new Set(s).add(f.id))))}
            >
              <span className="who-pic">
                <Avatar player={f} size={28} />
                <span className={`dot ${f.online ? "on" : ""}`} />
              </span>
              <Name name={f.name} style={f.cosmetics.name} id={f.id} />
              <span className="invite-friend-cta">{sent.has(f.id) ? "✓ Invited" : "Invite"}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- lobby

function Lobby({ state, categories, conn, onLeave }: { state: RoomState; categories: Category[]; conn: RoomConnection; onLeave: () => void }) {
  const me = state.players.find((p) => p.id === state.you);
  const isHost = !!me?.host;
  const host = state.players.find((p) => p.host);
  const setCats = (ids: string[]) => conn.send({ type: "categories", categories: ids });
  const start = () => {
    if (!state.categories.length) return;
    sfx.select();
    conn.send({ type: "start" });
  };
  useKeys((k) => (isHost && (k === "enter" || k === " ") ? (start(), true) : undefined), [isHost, state.categories]);

  return (
    <div className="screen room-lobby">
      <header className="screen-head wide">
        <button className="btn ghost" onClick={onLeave}>← Leave</button>
        <h2>Room</h2>
        <span />
      </header>
      <InviteBox code={state.code} />
      {isHost && <InviteFriends code={state.code} inRoom={state.players.map((p) => p.id)} />}
      <section className="lobby-players">
        <h4>Team · {state.players.length}</h4>
        <TeamBar state={state} onKick={(id) => conn.send({ type: "kick", id })} />
        <p className="muted small lobby-rules">One team, one answer: whoever clicks first locks it in for everybody.</p>
      </section>
      <section className="lobby-cats">
        <div className="lobby-cats-head">
          <h4>Pick categories · anyone can change them</h4>
          <AllToggle categories={categories} selected={state.categories} onChange={setCats} />
        </div>
        <CategoryGrid categories={categories} selected={state.categories} onChange={setCats} compact />
      </section>
      <footer className="cat-footer">
        {isHost ? (
          <button className="btn play" onClick={start} disabled={!state.categories.length}>
            <span>START RUN</span>
            <kbd>Enter</kbd>
          </button>
        ) : (
          <p className="waiting">Waiting for {host?.name ?? "the host"} to start…</p>
        )}
        <p className="muted small">{categoryBlurb(state.categories.length, categories.length)}</p>
        <ShopButtons />
      </footer>
    </div>
  );
}

// ---------------------------------------------------------------- play

function Play({ state, categories, conn, onLeave, onProfileChanged, canRate }: { state: RoomState; categories: Category[]; conn: RoomConnection; onLeave: () => void; onProfileChanged: () => void; canRate?: boolean }) {
  const [showResults, setShowResults] = useState(false);
  const [intro, setIntro] = useState(false);
  const [climb, setClimb] = useState(false);
  const [reading, setReading] = useState(false);
  const [flash, setFlash] = useState<"good" | "bad" | "final" | null>(null);
  const gameRef = useRef<HTMLDivElement>(null);
  const answersRef = useRef<HTMLDivElement>(null);
  const bankRef = useRef<HTMLDivElement>(null);
  const celebrated = useRef<string | null>(null);
  const lockHeard = useRef<string | null>(null);

  const q = state.question!;
  const me = state.players.find((p) => p.id === state.you)!;
  const { lock, reveal } = state;
  const open = state.status === "question" && !climb && !intro && !reading;
  const ready = usePaintedOpen(open);
  const winTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(winTimer.current);
      clearEffects();
    },
    [],
  );
  const finished = state.status === "finished";
  const isFinal = q.rungIndex === FINAL;
  const key = `${state.runNumber}:${q.id}`;

  // New run → back to the board.
  useEffect(() => setShowResults(false), [state.runNumber]);

  // Local timing derived from the server clock.
  const timing = useMemo(() => {
    const serverNow = Date.now() + conn.offset;
    // The answers open at startsAt; before that is the reading time, and before that the final-question intro.
    const readUntil = state.startsAt! > serverNow ? Date.now() + (state.startsAt! - serverNow) : 0;
    const introUntil = readUntil && isFinal ? readUntil - readTimeMs(q.text) : 0;
    // Before the intro: the ladder climb, on every question after the first.
    const climbUntil = readUntil && q.rungIndex > 0 ? readUntil - readTimeMs(q.text) - (isFinal ? FINAL_INTRO_MS : 0) : 0;
    return {
      perfDeadline: performance.now() + (state.deadline! - serverNow),
      readUntil,
      introUntil: introUntil > Date.now() ? introUntil : 0,
      climbUntil: climbUntil > Date.now() ? climbUntil : 0,
    };
    // Recomputed when the deadline moves too (Extra Time).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, state.deadline]);

  // Final-question lead-in, then reading time.
  const phaseKey = `${key}:${timing.readUntil > 0}`;
  useEffect(() => {
    if (!timing.readUntil || state.status !== "question") return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const startIntro = () => {
      setClimb(false);
      if (timing.introUntil) {
        setIntro(true);
        sfx.droneOff();
        sfx.finalIntro();
        timers.push(setTimeout(() => (setIntro(false), setReading(true)), timing.introUntil - Date.now()));
      } else setReading(true);
    };
    if (timing.climbUntil) {
      clearEffects();
      setClimb(true);
      timers.push(setTimeout(startIntro, timing.climbUntil - Date.now()));
    } else startIntro();
    timers.push(setTimeout(() => setReading(false), timing.readUntil - Date.now()));
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phaseKey]);

  // Tension bed.
  useEffect(() => {
    if (open) {
      if (isFinal) {
        sfx.droneOff();
        sfx.heartbeatOn();
      } else sfx.droneOn(q.rungIndex / FINAL);
    } else {
      sfx.droneOff();
      if (state.status !== "locked") sfx.heartbeatOff();
    }
  }, [open, isFinal, q.rungIndex, state.status]);
  useEffect(() => () => (sfx.droneOff(), sfx.heartbeatOff()), []);
  useEffect(() => {
    sfx.whoosh();
    setFlash(null);
  }, [key]);

  // Someone locked in (maybe a teammate): everyone hears it.
  useEffect(() => {
    if (!lock || lockHeard.current === key) return;
    lockHeard.current = key;
    playLockEffect(lock.cosmetics.answer, answersRef.current?.children[lock.choice] ?? null);
    if (lock.playerId !== state.you) {
      sfx.lock();
      vibrate(15);
    }
    if (isFinal) {
      sfx.heartbeatOff();
      sfx.drumroll(FINAL_SUSPENSE_MS);
    } else sfx.suspense(suspenseMs(q.rungIndex), q.rungIndex / FINAL);
  }, [lock, key, isFinal, state.you]);

  // Reveal juice, once per question.
  useEffect(() => {
    if (!reveal || celebrated.current === key) return;
    celebrated.current = key;
    const won = state.outcome === "won";
    if (reveal.correct) {
      sfx.correct(state.cleared - 1);
      vibrate(30);
      setFlash(won ? "final" : "good");
      shake(gameRef.current, won ? 1 : ((state.cleared - 1) / FINAL) * 0.7);
      // Effects belong to whoever locked in the right answer: their answer effect every time, their win effect on the winner.
      const el = answersRef.current?.children[reveal.correctIndex] ?? null;
      const answerFx = state.lock?.cosmetics.answer;
      const fx = state.lock?.cosmetics.fx;
      if (answerFx) playWinEffect(answerFx, el, won ? 2 : 1);
      if (fx && won) winTimer.current = setTimeout(() => playWinEffect(fx, el, 2), answerFx === "fx-sealed" ? 1700 : answerFx ? 700 : 0);
      flyCoins(answersRef.current?.children[reveal.correctIndex] ?? null, bankRef.current, 4 + state.cleared, () => {
        sfx.coin();
        pulse(bankRef.current);
      });
      if (reveal.tier === "lightning") setTimeout(() => sfx.zap(), 120);
      if (reveal.bonus > 0) setTimeout(() => sfx.sparkle(), 350);
      if (won) {
        sfx.fanfare();
        burst(3, true);
        setTimeout(() => burst(2, true), 900);
      }
    } else {
      setFlash("bad");
      vibrate(isFinal ? [120, 60, 120, 60, 240] : [80, 40, 80]);
      sfx.wrong(isFinal);
    }
    if (finished) onProfileChanged();
  }, [reveal, key, state.cleared, state.outcome, finished, isFinal, onProfileChanged]);

  const ll = state.lifelines;
  const removed = new Set(ll?.removed ?? []);
  const logLen = ll?.log.length ?? 0;
  useEffect(() => {
    if (logLen) sfx.select();
  }, [logLen]);

  const answer = (i: number) => {
    if (!ready.current) return;
    if (!open || !me.inRun || removed.has(i)) return;
    sfx.lock();
    vibrate(15);
    conn.send({ type: "answer", choice: i });
  };
  const next = () => {
    if (state.status === "reveal") conn.send({ type: "next" });
  };
  const again = () => {
    if (!finished || !state.categories.length) return;
    sfx.select();
    conn.send({ type: "start" });
  };

  useKeys(
    (k) => {
      if (showResults) return;
      if (open) {
        const idx = Math.max("1234".indexOf(k), "abcd".indexOf(k));
        if (k.length === 1 && idx >= 0) return answer(idx), true;
      } else if (reveal && (k === "enter" || k === " ")) {
        if (finished) return again(), true;
        return next(), true;
      } else if (finished && k === "r") return setShowResults(true), true;
    },
    [open, reveal, showResults, finished, state.categories],
  );

  if (finished && showResults) return <RoomResults state={state} categories={categories} conn={conn} onLeave={onLeave} />;

  const locker = lock ? state.players.find((p) => p.id === lock.playerId) ?? { id: lock.playerId, name: lock.name, cosmetics: lock.cosmetics } : null;
  const answerClass = (i: number) => {
    const c = ["answer"];
    if (!reveal && removed.has(i)) c.push("gone");
    if (reveal) {
      if (i === reveal.correctIndex) c.push("correct");
      else if (lock && i === lock.choice) c.push("wrong");
      else c.push("dim");
    } else if (lock) c.push(i === lock.choice ? "locked" : "dim");
    return c.join(" ");
  };
  const heat = finished || state.cleared < 3 ? 0 : state.cleared < 6 ? 1 : state.cleared < 9 ? 2 : 3;
  const nextPrize = LADDER[state.cleared]?.prize;
  const byMe = lock?.playerId === state.you;

  return (
    <div ref={gameRef} className={`screen game solo coop ${reading ? "reading" : ""} ${isFinal && !reveal ? "final-mode" : ""} ${finished && reveal && !reveal.correct && isFinal ? "slowmo" : ""}`}>
      {createPortal(
        <>
          {flash && <div className={`flash ${flash}`} key={`${key}-${flash}`} aria-hidden />}
          {climb && (
            <div className="climb-overlay" role="status">
              <ClimbScene cleared={state.cleared} climbers={state.players.filter((p) => p.inRun)} team footer="The team climbs together" />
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
            <div className="bank-label">Team is on</div>
            <div className="bank-value money" ref={bankRef}>{formatMoney(state.cleared ? LADDER[state.cleared - 1].prize : 0)}</div>
            <div className="bank-sub">
              {state.teamBonus > 0 ? <span className="bonus-total">+{formatMoney(state.teamBonus)} team speed bonus</span> : <span>All or nothing, together</span>}
            </div>
            {reveal && reveal.bonus > 0 && (
              <div className="bonus-pop" key={`${key}-pop`}>
                +{formatMoney(reveal.bonus)}
                {reveal.tier && <span className={`tier ${reveal.tier}`}>{reveal.tier === "lightning" ? "⚡ LIGHTNING" : "QUICK"}</span>}
              </div>
            )}
          </div>
          <div className="rung-strip">
            <span className="rung-strip-n">ROOM {state.code} · Q{Math.min((reveal && !finished ? state.cleared : q.rungIndex) + 1, LADDER.length)}/{LADDER.length}</span>
            <span className="rung-strip-for">
              {finished ? "Run over" : <>for <b className="money">{formatMoney(reveal ? nextPrize : LADDER[q.rungIndex].prize)}</b></>}
            </span>
          </div>
        </header>

        <TeamBar state={state} onKick={(id) => conn.send({ type: "kick", id })} />

        <div className="q-card" key={q.id}>
          <div className="q-meta">
            <span className="q-cat" style={{ "--c": q.category.color } as React.CSSProperties}>{q.category.icon} {q.category.name}</span>
            <span className="q-diff" aria-label={`Difficulty ${q.difficulty} of 5`}>
              {"★".repeat(q.difficulty)}
              <span className="off">{"★".repeat(5 - q.difficulty)}</span>
            </span>
          </div>
          <h1 className="q-text">{q.text}</h1>
          <Timer key={key} deadline={timing.perfDeadline} limitMs={q.timeLimitMs + (ll?.extraMs ?? 0)} running={open} onExpire={() => {}} />
        </div>

        {reading ? (
          <div className="reading-hint" aria-hidden>Answers in a moment…</div>
        ) : (
        <div className={`answers heat-${heat}`} key={`a-${q.id}`} ref={answersRef}>
          {q.answers.map((a, i) => (
            <button key={i} className={answerClass(i)} style={{ animationDelay: `${80 + i * 55}ms` }} disabled={!open || !me.inRun || removed.has(i)} onClick={() => answer(i)}>
              <span className="answer-letter">{LETTERS[i]}</span>
              <span className="answer-text">{a}</span>
              {ll?.poll && !reveal && !lock && !removed.has(i) && (
                <span className="poll" style={{ "--p": `${ll.poll[i]}%` } as React.CSSProperties}>
                  <span className="poll-fill" />
                  <span className="poll-pct">{ll.poll[i]}%</span>
                </span>
              )}
              {lock && locker && i === lock.choice && (
                <span className="lock-tag">
                  <Avatar player={locker} size={28} />
                  <Name name={locker.id === state.you ? "You" : locker.name} style={locker.cosmetics?.name} />
                  <Title id={locker.cosmetics?.title} />
                </span>
              )}
            </button>
          ))}
        </div>
        )}

        <div className="game-bottom">
          {reveal ? (
            <div className={`reveal ${reveal.correct ? "good" : "bad"}`}>
              <div className="reveal-head">
                {reveal.correct ? (finished ? "🏆 THE TEAM WON THE MILLION!" : "Correct! The team climbs") : reveal.timedOut ? "⏱ Nobody answered in time" : "Wrong answer"}
              </div>
              {lock && (
                <p className="you-line">
                  {byMe ? "You" : lock.name} locked in {LETTERS[lock.choice]} after {(lock.at / 1000).toFixed(1)}s
                  {reveal.bonus > 0 ? `: +${formatMoney(reveal.bonus)} speed bonus for everyone.` : "."}
                </p>
              )}
              {reveal.explanation && <p className="explanation">{reveal.explanation}</p>}
              {reveal.pickedNote && <p className="explanation picked"><b>About the pick:</b> {reveal.pickedNote}</p>}
              <div className="reveal-actions">
                {finished ? (
                  <>
                    <button className="btn primary" onClick={again} autoFocus>↻ Play again <kbd>Enter</kbd></button>
                    <button className="btn ghost" onClick={() => setShowResults(true)}>Results &amp; categories</button>
                  </>
                ) : (
                  <button className="btn primary" onClick={next} autoFocus>Next: {formatMoney(nextPrize)} <kbd>Enter</kbd></button>
                )}
                <ReportButton key={q.id} questionId={q.id} />
              </div>
              {canRate && <RateStars key={q.id} questionId={q.id} current={q.difficulty} />}
            </div>
          ) : (
            <div className="game-hints">
              {ll && ll.log.length > 0 && (
                <div className="lifeline-log">
                  {ll.log.map((e, i) => (
                    <span key={i}>{LIFELINE_BY_ID.get(e.kind)?.icon} {e.by === me.name ? "You" : e.by} used {LIFELINE_BY_ID.get(e.kind)?.label}</span>
                  ))}
                </div>
              )}
              {ll?.hint && <div className="hint-box" role="status">💡 {ll.hint}</div>}
              {ll?.doubleDip === "armed" && !lock && <div className="dip-box">🎯 Double Dip is on: a wrong first guess gets the team a second try.</div>}
              {ll?.doubleDip === "missed" && !lock && <div className="dip-box missed">🎯 Not that one! Last try.</div>}
              {me.inRun && (
                <LifelineBar
                  counts={state.myLifelines}
                  used={new Set(ll?.used ?? [])}
                  removedCount={removed.size}
                  disabled={!open}
                  spent={ll?.mineUsed ?? false}
                  left={ll?.myLeft ?? 0}
                  busy={null}
                  onUse={(kind) => conn.send({ type: "lifeline", kind })}
                />
              )}
              <span className="key-hint">
                {lock ? `${byMe ? "You" : lock.name} locked it in…` : !me.inRun ? "Watching: you'll join next run" : me.late ? "Joined after $10,000: play along, no payout this run" : "First click answers for the whole team · Keys 1–4"}
              </span>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- results

function RoomResults({ state, categories, conn, onLeave }: { state: RoomState; categories: Category[]; conn: RoomConnection; onLeave: () => void }) {
  const won = state.outcome === "won";
  const lostAt = LADDER[state.cleared]?.prize;
  const runners = state.players.filter((p) => p.inRun);
  const late = !!state.summary?.late;
  const takeHome = late ? 0 : (won ? LADDER[FINAL].prize : 0) + state.teamBonus;
  const setCats = (ids: string[]) => conn.send({ type: "categories", categories: ids });
  const again = () => {
    if (!state.categories.length) return;
    sfx.select();
    conn.send({ type: "start" });
  };
  useKeys((k) => (k === "enter" || k === " " ? (again(), true) : undefined), [state.categories]);

  return (
    <div className="screen room-results">
      <div className="results-head">
        <h1 className={`results-title ${won ? "stamped" : ""}`} style={won ? undefined : { color: "#ffb4b4" }}>
          {won ? "MILLIONAIRES!" : state.cleared >= 8 ? "So close!" : "Run over"}
        </h1>
        <p className="muted">
          {won
            ? "The whole team takes home $1,000,000."
            : `The team fell on the ${formatMoney(lostAt)} question. Everyone keeps the ${formatMoney(state.teamBonus)} speed bonus.`}
        </p>
        <p className="team-takehome">{late ? "You joined after the $10,000 question, so this run pays you" : "Everyone takes home"} <b className="money">{formatMoney(takeHome)}</b></p>
      </div>

      <table className="team-table">
        <thead>
          <tr><th>Player</th><th>Answered</th><th>Right</th></tr>
        </thead>
        <tbody>
          {runners
            .slice()
            .sort((a, b) => b.correctLocks - a.correctLocks || b.locks - a.locks)
            .map((p) => (
              <tr key={p.id} className={p.id === state.you ? "me" : ""}>
                <td><Avatar player={p} size={24} /> <Name name={p.name} style={p.cosmetics.name} id={p.id} /> <Title id={p.cosmetics.title} /></td>
                <td>{p.locks}</td>
                <td>{p.correctLocks}</td>
              </tr>
            ))}
        </tbody>
      </table>
      {state.summary && <p className="lifetime-row"><span>Your lifetime earnings</span> <b className="money">{formatMoney(state.summary.lifetimeAfter)}</b></p>}

      <section className="lobby-cats">
        <div className="lobby-cats-head">
          <h4>Categories for the next run · anyone can change them</h4>
          <AllToggle categories={categories} selected={state.categories} onChange={setCats} />
        </div>
        <CategoryGrid categories={categories} selected={state.categories} onChange={setCats} compact />
      </section>

      <div className="results-actions">
        <button className="btn play" onClick={again} disabled={!state.categories.length}>
          <span>PLAY AGAIN</span>
          <kbd>Enter</kbd>
        </button>
        <ShopButtons />
        <button className="btn ghost" onClick={() => conn.send({ type: "lobby" })}>Back to lobby</button>
        <button className="btn ghost" onClick={onLeave}>Leave room</button>
      </div>
    </div>
  );
}
