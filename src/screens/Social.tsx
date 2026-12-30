import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { LADDER, formatMoney, formatMoneyShort } from "../../shared/ladder.ts";
import { VS_PRIZE_DAILY_CAP, VS_PRIZE_PER_CORRECT, type CompareStats, type Friend, type FriendsState, type PlayerCard, type VsMatch } from "../../shared/social.ts";
import type { Profile } from "../../shared/types.ts";
import { cardTrigger } from "../components/PlayerCard.tsx";
import { api } from "../lib/api.ts";
import { sfx } from "../lib/audio.ts";
import { burst } from "../lib/confetti.ts";
import { useKeys } from "../lib/hooks.ts";
import { isApp } from "../lib/native.ts";
import { Avatar, Name, Title } from "../components/Cosmetics.tsx";
import { Friends } from "./Friends.tsx";

// Website only. VITE_APP is set on app builds, so the wager screens aren't in them at all.
const WAGERS = !import.meta.env.VITE_APP && !isApp;

export type SocialTab = "coop" | "vs" | "friends";

interface Props {
  profile: Profile;
  /** Categories picked for solo play, used as the default for a new co-op room. */
  selected: string[];
  onEnterRoom: (code: string) => void;
  tab: SocialTab;
  onTab: (t: SocialTab) => void;
  onPlay: (matchId: string) => void;
  onBack: () => void;
}

export function Social({ profile, selected, onEnterRoom, tab, onTab, onPlay, onBack }: Props) {
  const [friends, setFriends] = useState<FriendsState | null>(null);
  const [matches, setMatches] = useState<VsMatch[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [comparing, setComparing] = useState<Friend | null>(null);
  const [challenging, setChallenging] = useState<PlayerCard | null>(null);

  const load = useCallback(() => {
    api.friends().then(setFriends, (e) => setError((e as Error).message));
    api.vsList().then(setMatches, () => {});
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [load]);
  useKeys((k) => (k === "escape" && !comparing && !challenging ? (onBack(), true) : undefined), [comparing, challenging]);

  const act = async <T,>(fn: () => Promise<T>, then?: (r: T) => void) => {
    setError(null);
    try {
      const r = await fn();
      then?.(r);
      sfx.select();
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const waiting = matches?.filter((m) => (m.status === "pending" && m.challenged) || (m.status === "active" && !m.you.finished)).length ?? 0;

  return (
    <div className="screen social social-v2">
      <header className="social-head">
        <button className="btn ghost" data-back onClick={tab === "friends" ? () => onTab("coop") : onBack}>← Back</button>
        <h2 className="social-title">{tab === "friends" ? "👥 Friends" : "Play with friends"}</h2>
      </header>
      {error && <p className="error">{error}</p>}

      {tab === "friends" ? (
        <FriendsTab
          state={friends}
          onAdd={(name, done) => act(() => api.friendRequest(name), (s) => (setFriends(s), done()))}
          onRespond={(id, ok) => act(() => api.friendRespond(id, ok), setFriends)}
          onRemove={(id) => act(() => api.friendRemove(id), setFriends)}
          onCompare={setComparing}
          onChallenge={setChallenging}
        />
      ) : (
        <div className="social-split">
          <section className="social-card coop-card" aria-label="Team up">
            <header className="social-card-head">
              <span className="social-card-icon" aria-hidden>🤝</span>
              <div>
                <h3>Team up</h3>
                <p>One ladder, one team. Whoever answers first answers for everyone.</p>
              </div>
            </header>
            <Friends selected={selected} onEnterRoom={onEnterRoom} onBack={onBack} embedded />
          </section>

          <section className="social-card vs-card" aria-label="Head-to-head">
            <header className="social-card-head">
              <span className="social-card-icon" aria-hidden>⚔️</span>
              <div>
                <h3>Head-to-head {waiting ? <span className="tab-badge">{waiting}</span> : null}</h3>
                <p>Same 10 questions, points for speed. Play on your own time{WAGERS ? ", and wager if you dare" : "; the winner earns cash"}.</p>
              </div>
            </header>
            <VsTab
              friends={friends?.friends ?? []}
              onNew={setChallenging}
              matches={matches}
              onRespond={(id, ok) => act(() => api.vsRespond(id, ok), (m) => ok && onPlay(m.id))}
              onCancel={(id) => act(() => api.vsCancel(id))}
              onPlay={onPlay}
              onFriends={() => onTab("friends")}
            />
          </section>
        </div>
      )}

      {comparing && friends && createPortal(<Compare me={profile} mine={friends.me} friend={comparing} onClose={() => setComparing(null)} onChallenge={() => (setChallenging(comparing), setComparing(null))} />, document.body)}
      {challenging &&
        createPortal(
          <ChallengeDialog
            them={challenging}
            balance={profile.balance}
            onClose={() => setChallenging(null)}
            onSend={(wager) =>
              act(
                () => api.vsChallenge(challenging.id, wager, []),
                (m) => {
                  setChallenging(null);
                  onPlay(m.id);
                },
              )
            }
          />,
          document.body,
        )}
    </div>
  );
}

// ---------------------------------------------------------------- friends

function Who({ p, sub }: { p: PlayerCard; sub?: React.ReactNode }) {
  return (
    <div className="who clickable" {...cardTrigger(p.id)}>
      <span className="who-pic">
        <Avatar player={p} size={40} />
        <span className={`dot ${p.online ? "on" : ""}`} title={p.online ? "Online now" : "Offline"} />
      </span>
      <div className="who-text">
        <div className="who-name"><Name name={p.name} style={p.cosmetics.name} id={p.id} /> <Title id={p.cosmetics.title} /></div>
        <div className="who-sub">{p.rankIcon} {p.rank}{sub}</div>
      </div>
    </div>
  );
}

function FriendsTab({
  state,
  onAdd,
  onRespond,
  onRemove,
  onCompare,
  onChallenge,
}: {
  state: FriendsState | null;
  onAdd: (name: string, done: () => void) => void;
  onRespond: (id: string, accept: boolean) => void;
  onRemove: (id: string) => void;
  onCompare: (f: Friend) => void;
  onChallenge: (f: PlayerCard) => void;
}) {
  const [name, setName] = useState("");
  if (!state) return <div className="spinner" />;
  return (
    <div className="social-body">
      <form className="add-friend" onSubmit={(e) => (e.preventDefault(), name.trim() && onAdd(name, () => setName("")))}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Add a friend by name" maxLength={24} />
        <button className="btn primary" disabled={!name.trim()}>Add</button>
      </form>

      {state.incoming.length > 0 && (
        <section>
          <h3 className="social-h">Friend requests</h3>
          {state.incoming.map((p) => (
            <div key={p.id} className="social-row">
              <Who p={p} sub=" · wants to be friends" />
              <div className="social-actions">
                <button className="btn small primary" onClick={() => onRespond(p.id, true)}>Accept</button>
                <button className="btn small ghost" onClick={() => onRespond(p.id, false)}>No</button>
              </div>
            </div>
          ))}
        </section>
      )}

      <section>
        <h3 className="social-h">Friends · {state.friends.length}</h3>
        {state.friends.length === 0 && <p className="muted">No friends yet. Add someone by their name above.</p>}
        {state.friends.map((f) => (
          <div key={f.id} className="social-row">
            <Who p={f} sub={f.record.wins + f.record.losses + f.record.ties ? ` · you're ${f.record.wins}-${f.record.losses}${f.record.ties ? `-${f.record.ties}` : ""} vs them` : ""} />
            <div className="social-actions">
              <button className="btn small" onClick={() => onCompare(f)}>📊 Compare</button>
              <button className="btn small primary" onClick={() => onChallenge(f)}>⚔️ Challenge</button>
            </div>
          </div>
        ))}
      </section>

      {state.outgoing.length > 0 && (
        <section>
          <h3 className="social-h">Sent requests</h3>
          {state.outgoing.map((p) => (
            <div key={p.id} className="social-row muted-row">
              <Who p={p} sub=" · waiting for them to accept" />
              <button className="btn small ghost" onClick={() => onRemove(p.id)}>Cancel</button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

const ROWS: { key: keyof CompareStats; label: string; show: (v: number | null) => string; low?: boolean }[] = [
  { key: "lifetimeEarnings", label: "Lifetime earnings", show: (v) => formatMoney(v ?? 0) },
  { key: "millionaires", label: "Million-dollar wins", show: (v) => String(v ?? 0) },
  { key: "bestRun", label: "Best run", show: (v) => formatMoney(v ?? 0) },
  { key: "highestRung", label: "Highest rung", show: (v) => (v ? formatMoneyShort(LADDER[v - 1].prize) : "—") },
  { key: "accuracy", label: "Accuracy", show: (v) => (v === null ? "—" : `${v}%`) },
  { key: "fastestMs", label: "Fastest correct answer", show: (v) => (v === null ? "—" : `${(v / 1000).toFixed(1)}s`), low: true },
  { key: "bestLightningStreak", label: "Lightning streak", show: (v) => (v ? `⚡ ${v}` : "—") },
  { key: "runsPlayed", label: "Runs played", show: (v) => (v ?? 0).toLocaleString() },
];

function Compare({ me, mine, friend, onClose, onChallenge }: { me: Profile; mine: CompareStats; friend: Friend; onClose: () => void; onChallenge: () => void }) {
  useKeys((k) => (k === "escape" ? (onClose(), true) : undefined), []);
  let you = 0;
  let them = 0;
  const rows = ROWS.map((r) => {
    const a = mine[r.key];
    const b = friend.stats[r.key];
    let lead: "a" | "b" | null = null;
    if (a !== null && b !== null && a !== b) lead = (r.low ? a < b : a > b) ? "a" : "b";
    else if (a !== null && b === null) lead = "a";
    else if (b !== null && a === null) lead = "b";
    if (lead === "a") you++;
    if (lead === "b") them++;
    return { ...r, a, b, lead };
  });
  return (
    <div className="case-modal" role="dialog" aria-label="Compare stats" onClick={onClose}>
      <div className="compare" onClick={(e) => e.stopPropagation()}>
        <div className="compare-head">
          <div className="compare-side">
            <Avatar player={{ id: me.id, name: me.name, cosmetics: me.cosmetics }} size={56} />
            <Name name="You" style={me.cosmetics.name} />
            <span className="compare-score">{you}</span>
          </div>
          <div className="compare-vs">VS</div>
          <div className="compare-side">
            <Avatar player={friend} size={56} />
            <Name name={friend.name} style={friend.cosmetics.name} id={friend.id} />
            <span className="compare-score">{them}</span>
          </div>
        </div>
        <div className="compare-rows">
          {rows.map((r) => (
            <div key={r.key} className="compare-row">
              <span className={`compare-val ${r.lead === "a" ? "lead" : ""}`}>{r.show(r.a)}</span>
              <span className="compare-label">{r.label}</span>
              <span className={`compare-val ${r.lead === "b" ? "lead" : ""}`}>{r.show(r.b)}</span>
            </div>
          ))}
        </div>
        <p className="muted small center-text">
          Head to head: {friend.record.wins}-{friend.record.losses}
          {friend.record.ties ? `-${friend.record.ties}` : ""} in VS
        </p>
        <div className="unbox-actions">
          <button className="btn primary" onClick={onChallenge}>⚔️ Challenge {friend.name}</button>
          <button className="btn ghost" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

function ChallengeDialog({ them, balance, onClose, onSend }: { them: PlayerCard; balance: number; onClose: () => void; onSend: (wager: number) => void }) {
  const [mode, setMode] = useState<"regular" | "wager">("regular");
  const [amount, setAmount] = useState(50_000);
  useKeys((k) => (k === "escape" ? (onClose(), true) : undefined), []);
  const tooMuch = mode === "wager" && amount > balance;
  return (
    <div className="case-modal" role="dialog" aria-label="Challenge" onClick={onClose}>
      <div className="challenge" onClick={(e) => e.stopPropagation()}>
        <h2>⚔️ Challenge {them.name}</h2>
        <p className="muted small">10 questions, easy to hard. Right answers score 500 points plus up to 500 more for speed. You each play whenever you like; higher score wins.</p>
        {WAGERS && <div className="mode-pick">
          <button className={`mode ${mode === "regular" ? "on" : ""}`} onClick={() => setMode("regular")}>
            <b>Regular</b>
            <span>Winner earns a prize</span>
          </button>
          <button className={`mode ${mode === "wager" ? "on" : ""}`} onClick={() => setMode("wager")}>
            <b>💰 Wager</b>
            <span>Winner takes the pot</span>
          </button>
        </div>}
        {mode === "regular" && (
          <p className="muted small">
            The winner gets {formatMoney(VS_PRIZE_PER_CORRECT)} for each question they got right, up to {formatMoney(VS_PRIZE_DAILY_CAP)} a day.
          </p>
        )}
        {WAGERS && mode === "wager" && (
          <div className="wager">
            <div className="wager-presets">
              {[10_000, 25_000, 50_000, 100_000, 250_000].map((v) => (
                <button key={v} className={`chip ${amount === v ? "on" : ""}`} onClick={() => setAmount(v)} disabled={v > balance}>
                  {formatMoneyShort(v)}
                </button>
              ))}
            </div>
            <label className="wager-custom">
              <span>$</span>
              <input type="number" min={1000} step={1000} value={amount} onChange={(e) => setAmount(Math.max(0, Math.floor(Number(e.target.value))))} />
            </label>
            <p className="muted small">
              You both put in {formatMoney(amount)}; the winner takes {formatMoney(amount * 2)}. A tie or a decline gives everyone their money back. Your balance: {formatMoney(balance)}.
            </p>
            {tooMuch && <p className="error small">That's more than your balance.</p>}
          </div>
        )}
        <div className="unbox-actions">
          <button className="btn play" disabled={tooMuch || (mode === "wager" && amount < 1000)} onClick={() => onSend(mode === "wager" ? amount : 0)}>
            Send & play my 10
          </button>
          <button className="btn ghost" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- VS

function VsTab({
  friends,
  onNew,
  matches,
  onRespond,
  onCancel,
  onPlay,
  onFriends,
}: {
  friends: Friend[];
  onNew: (f: PlayerCard) => void;
  matches: VsMatch[] | null;
  onRespond: (id: string, ok: boolean) => void;
  onCancel: (id: string) => void;
  onPlay: (id: string) => void;
  onFriends: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  if (!matches) return <div className="spinner" />;
  return (
    <div className="social-body">
      <button className="btn play new-challenge" onClick={() => (sfx.select(), setPicking((p) => !p))}>NEW CHALLENGE</button>
      {picking && (
        <section className="friend-picker">
          {friends.length === 0 ? (
            <p className="muted">
              You need a friend to challenge.{" "}
              <button className="linklike" onClick={onFriends}>Add one with the 👥 button up top →</button>
            </p>
          ) : (
            friends.map((f) => (
              <button key={f.id} className="picker-row" onClick={() => (setPicking(false), onNew(f))}>
                <Who p={f} sub={f.record.wins + f.record.losses + f.record.ties ? ` · ${f.record.wins}-${f.record.losses} vs them` : ""} />
                <span className="picker-cta">Challenge ›</span>
              </button>
            ))
          )}
        </section>
      )}
      {matches.length > 0 && <h4 className="social-sub">Your matches</h4>}
      {matches.length === 0 && !picking && <p className="muted small center-text">No matches yet. Hit New challenge and pick a friend.</p>}
      {matches.map((m) => (
        <MatchCard key={m.id} m={m} open={open === m.id} onToggle={() => setOpen(open === m.id ? null : m.id)} onRespond={onRespond} onCancel={onCancel} onPlay={onPlay} />
      ))}
    </div>
  );
}

function MatchCard({ m, open, onToggle, onRespond, onCancel, onPlay }: { m: VsMatch; open: boolean; onToggle: () => void; onRespond: (id: string, ok: boolean) => void; onCancel: (id: string) => void; onPlay: (id: string) => void }) {
  const them = m.them.player.name;
  const stake = !WAGERS ? null : m.wager ? <span className="wager-chip">💰 {formatMoneyShort(m.wager)}</span> : <span className="wager-chip plain">Regular</span>;
  let status: React.ReactNode;
  let actions: React.ReactNode = null;
  if (m.status === "pending" && m.challenged) {
    status = <>{them} challenged you{m.wager ? ` for ${formatMoney(m.wager)}` : ""}!</>;
    actions = (
      <>
        <button className="btn small play" onClick={() => onRespond(m.id, true)}>Accept & play</button>
        <button className="btn small ghost" onClick={() => onRespond(m.id, false)}>Decline</button>
      </>
    );
  } else if (m.status === "pending") {
    status = <>Waiting for {them} to accept{m.you.finished ? ` · you scored ${m.you.points.toLocaleString()}` : ""}</>;
    actions = (
      <>
        {!m.you.finished && <button className="btn small primary" onClick={() => onPlay(m.id)}>{m.you.answered ? `Resume (${m.you.answered}/10)` : "Play my 10"}</button>}
        <button className="btn small ghost" onClick={() => onCancel(m.id)}>Cancel</button>
      </>
    );
  } else if (m.status === "active") {
    status = m.you.finished ? <>You scored {m.you.points.toLocaleString()} · waiting for {them} ({m.them.answered}/10)</> : <>Your turn{m.them.finished ? ` · ${them} has played` : ""}</>;
    if (!m.you.finished) actions = <button className="btn small play" onClick={() => onPlay(m.id)}>{m.you.answered ? `Resume (${m.you.answered}/10)` : "Play"}</button>;
  } else if (m.status === "done") {
    const head = m.winner === "you" ? "🏆 You won" : m.winner === "them" ? `${them} won` : "🤝 Tie";
    status = (
      <>
        {head} · {m.you.points.toLocaleString()} – {m.them.points.toLocaleString()}
        {m.wager ? <b className={`vs-payout ${m.winner}`}> {m.winner === "you" ? `+${formatMoney(m.payout)}` : m.winner === "tie" ? "refunded" : `−${formatMoney(m.wager)}`}</b> : null}
        {m.prize > 0 && <b className="vs-payout you"> +{formatMoney(m.prize)}</b>}
      </>
    );
    actions = <button className="btn small ghost" onClick={onToggle}>{open ? "Hide" : "Details"}</button>;
  } else status = <>{m.status === "declined" ? `${m.challenged ? "You" : them} declined` : "Cancelled"}{m.wager ? " · refunded" : ""}</>;

  return (
    <div className={`match ${m.status} ${m.winner ?? ""}`}>
      <div className="match-top">
        <Who p={m.them.player} />
        {stake}
      </div>
      <div className="match-status">{status}</div>
      {actions && <div className="social-actions">{actions}</div>}
      {open && m.you.perQuestion && m.them.perQuestion && (
        <div className="match-detail">
          <div className="md-row md-head"><span>Q</span><span>You</span><span>{them}</span></div>
          {m.you.perQuestion.map((p, i) => {
            const t = m.them.perQuestion![i] ?? 0;
            return (
              <div key={i} className="md-row">
                <span>{i + 1}</span>
                <span className={p > t ? "lead" : ""}>{p || "✗"}</span>
                <span className={t > p ? "lead" : ""}>{t || "✗"}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Shown after you finish your 10. */
export function celebrateResult(m: VsMatch) {
  if (m.status === "done" && m.winner === "you") {
    sfx.fanfare();
    burst(m.wager || m.prize ? 2.4 : 1.4, !!(m.wager || m.prize));
  }
}

/** Friends as a slide-out panel from the top-right icon, on any screen. */
export function FriendsDrawer({ profile, onClose, onPlay }: { profile: Profile; onClose: () => void; onPlay: (matchId: string) => void }) {
  const [friends, setFriends] = useState<FriendsState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [comparing, setComparing] = useState<Friend | null>(null);
  const [challenging, setChallenging] = useState<PlayerCard | null>(null);
  const load = useCallback(() => void api.friends().then(setFriends, (e) => setError((e as Error).message)), []);
  useEffect(() => {
    load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [load]);
  // Escape closes just the panel, not the screen underneath (capture phase, so it gets there first).
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || comparing || challenging) return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [comparing, challenging, onClose]);
  const act = async <T,>(fn: () => Promise<T>, then?: (r: T) => void) => {
    setError(null);
    try {
      const r = await fn();
      then?.(r);
      sfx.select();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return createPortal(
    <>
      <div className="drawer-scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label="Friends">
        <header className="drawer-head">
          <h2>👥 Friends</h2>
          <button className="btn ghost small panel-x" data-close onClick={onClose} aria-label="Close">✕</button>
        </header>
        {error && <p className="error small">{error}</p>}
        <FriendsTab
          state={friends}
          onAdd={(name, done) => act(() => api.friendRequest(name), (s) => (setFriends(s), done()))}
          onRespond={(id, ok) => act(() => api.friendRespond(id, ok), setFriends)}
          onRemove={(id) => act(() => api.friendRemove(id), setFriends)}
          onCompare={setComparing}
          onChallenge={setChallenging}
        />
      </aside>
      {comparing && friends && <Compare me={profile} mine={friends.me} friend={comparing} onClose={() => setComparing(null)} onChallenge={() => (setChallenging(comparing), setComparing(null))} />}
      {challenging && (
        <ChallengeDialog
          them={challenging}
          balance={profile.balance}
          onClose={() => setChallenging(null)}
          onSend={(wager) => act(() => api.vsChallenge(challenging.id, wager, []), (m) => (setChallenging(null), onClose(), onPlay(m.id)))}
        />
      )}
    </>,
    document.body,
  );
}
