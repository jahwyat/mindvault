// Mystery Road Trip: a weekly drive across countries. Five questions a day keep the gas and snacks coming,
// and the daily hooks (road streak, passport stamps, scratch cards) make every day worth showing up for.
import { isApp } from "../lib/native.ts";
import { useEffect, useRef, useState } from "react";
import { formatMoney } from "../../shared/ladder.ts";
import type { TrailAnswerResult, TrailDayLog, TrailQuestion, TrailView } from "../../shared/trail.ts";
import type { Profile } from "../../shared/types.ts";
import { api } from "../lib/api.ts";
import { sfx } from "../lib/audio.ts";
import { burst } from "../lib/confetti.ts";
import { shake, vibrate } from "../lib/fx.ts";
import { useKeys } from "../lib/hooks.ts";
import { Avatar, Name } from "../components/Cosmetics.tsx";

interface Props {
  profile: Profile;
  onBack: () => void;
  onGift: (cases: string[]) => void;
}

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const LETTERS = ["A", "B", "C", "D"];
const TAG = {
  food: { icon: "🍔", label: "Grabbing a bite" },
  fuel: { icon: "⛽", label: "Filling up" },
  both: { icon: "🪧", label: "Road sign" },
};

export function Trail({ profile, onBack, onGift }: Props) {
  const [view, setView] = useState<TrailView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The last answer, shown until the player moves on. */
  const [shown, setShown] = useState<TrailAnswerResult | null>(null);

  useEffect(() => {
    api.trail().then(setView, (e) => setError((e as Error).message));
  }, []);
  useKeys((k) => (k === "escape" ? (onBack(), true) : undefined), []);

  const act = async (fn: () => Promise<TrailView>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setView(await fn());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const answer = async (choice: number | null) => {
    if (busy || shown) return;
    setBusy(true);
    try {
      const r = await api.trailAnswer(choice);
      setShown(r);
      if (r.correct) {
        sfx.correct(2);
        sfx.coin();
        vibrate(30);
      } else {
        sfx.wrong();
        vibrate([80, 40, 80]);
      }
      if (r.arrived) {
        sfx.fanfare();
        burst(3, true);
      }
      if (r.freeCases.length) setTimeout(() => onGift(r.freeCases), 1800);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const moveOn = () => {
    if (!shown) return;
    setView(shown.view);
    setShown(null);
    if (shown.view.run?.question) sfx.whoosh();
    else if (shown.view.run?.status === "dead") shake(document.body, 0.6);
  };

  // On the road with a question up: phones show only what you need to answer it.
  const driving = !!view?.run && (!!shown || (view.run.today === "playing" && !!view.run.question));
  useEffect(() => {
    if (driving) scrollTo(0, 0);
  }, [driving]);

  if (!view)
    return (
      <div className="screen center">
        {error ? <p className="error">{error}</p> : <div className="spinner" />}
      </div>
    );

  const run = view.run;
  const v = shown ? { ...view, run: view.run && { ...view.run, food: shown.view.run!.food, fuel: shown.view.run!.fuel } } : view;

  return (
    <div className={`screen trail ${driving ? "driving" : ""}`}>
      <header className="trail-head">
        <button className="btn ghost" data-back onClick={onBack} aria-label="Back">← Back</button>
        <div className="trail-title">
          <h2>🚗 Mystery Road Trip</h2>
          <div className="trail-sub">
            {view.start} <span className="trail-arrow">→</span> {view.end}
            <span className="muted"> · {view.weekLabel}</span>
          </div>
        </div>
      </header>

      <StreakBar view={view} />
      <TrailMap view={v} me={profile} />

      {run && <Supplies food={v.run!.food} fuel={v.run!.fuel} max={view.rules.maxSupply} cost={view.rules.dayCost} status={run.status} />}
      <DayStrip view={view} />

      {error && <p className="error small">{error}</p>}

      {!run ? (
        <JoinCard view={view} busy={busy} onJoin={() => act(api.trailJoin)} />
      ) : shown ? (
        <AnswerReveal r={shown} question={run.question} onNext={moveOn} />
      ) : run.today === "playing" && run.question ? (
        <>
          {view.event && <EventCard e={view.event} />}
          <QuestionCard key={run.question.index} view={view} onAnswer={answer} busy={busy} />
        </>
      ) : run.today === "ready" ? (
        <section className="trail-panel">
          <h3>Day {view.day + 1}: the road out of {view.known[view.known.length - 1]}</h3>
          <p className="muted">
            Today's leg burns {view.rules.dayCost} ⛽ and {view.rules.dayCost} 🍔. Then five timed questions about where you are fill the car back up.
          </p>
          <button className="btn play" disabled={busy} onClick={() => (sfx.select(), act(api.trailSetOut))} autoFocus={!isApp}>
            <span>HIT THE ROAD</span>
          </button>
        </section>
      ) : run.status === "dead" ? (
        <Stranded view={view} name={profile.name} balance={profile.balance} busy={busy} onTow={() => (sfx.select(), act(api.trailTow))} />
      ) : (
        <>
          <ScratchCard view={view} onGift={onGift} onView={setView} />
          {run.status === "arrived" ? <Arrived view={view} /> : <DayDone view={view} />}
        </>
      )}

      <Passport view={view} />
      <Convoy view={view} you={profile.id} />
      <Rules view={view} />
    </div>
  );
}

// ---------------------------------------------------------------- map

const W = 600;
const H = 340;

function TrailMap({ view, me }: { view: TrailView; me: Profile }) {
  const b = view.bounds;
  const px = (lon: number) => ((lon - b.minLon) / (b.maxLon - b.minLon)) * W;
  // Headroom above the northernmost stop for the car and pictures, and room below the southernmost for its name.
  const py = (lat: number) => 52 + ((b.maxLat - lat) / (b.maxLat - b.minLat)) * (H - 84);
  const pos = new Map(view.map.map((s) => [s.name, s]));
  const pts = view.known.map((n) => pos.get(n)!).filter(Boolean);
  const here = pts[pts.length - 1];
  const end = view.endPoint;
  const arrived = view.run?.status === "arrived";
  const dead = view.run?.status === "dead";
  const wrecks = view.wagonTrain.filter((t) => t.status === "dead" && t.diedIn && t.id !== me.id);
  // Only on countries you've reached: a car further ahead would give away the mystery country.
  const riders = view.wagonTrain.filter((t) => t.status !== "dead" && t.id !== me.id && view.known.includes(t.at));
  const hereName = here?.name;
  const elsewhere = new Map<string, typeof riders>();
  for (const t of riders.filter((t) => t.at !== hereName)) elsewhere.set(t.at, [...(elsewhere.get(t.at) ?? []), t]);
  const pct = (lon: number, lat: number) => ({ left: `${(px(lon) / W) * 100}%`, top: `${(py(lat) / H) * 100}%` });
  // Label the newest stops first and skip any that would land on top of one already placed (capitals can be close).
  const labels = new Map<string, { x: number; y: number }>();
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    const below = i === pts.length - 1 || i % 2 === 1;
    const at = { x: px(p.lon), y: py(p.lat) + (below ? 20 : -10) };
    const crowded = [...labels.values()].some((l) => Math.abs(l.x - at.x) < 70 && Math.abs(l.y - at.y) < 16);
    if (!crowded) labels.set(p.name, at);
  }

  return (
    <div className="trail-map">
      <svg viewBox={`0 0 ${W} ${H}`} aria-label="Road trip map">
        {view.map.map((s) => (
          <circle key={s.name} cx={px(s.lon)} cy={py(s.lat)} r={view.known.includes(s.name) ? 0 : 2.6} className="map-dot">
            <title>{s.name}</title>
          </circle>
        ))}
        {!arrived && here && <line x1={px(here.lon)} y1={py(here.lat)} x2={px(end.lon)} y2={py(end.lat)} className="trail-ahead" />}
        <polyline points={pts.map((p) => `${px(p.lon)},${py(p.lat)}`).join(" ")} className="trail-done" />
        {pts.map((p, i) => {
          // The car sits above the current stop, so its name goes underneath; the rest alternate to dodge each other.
          const l = labels.get(p.name);
          return (
            <g key={p.name}>
              <circle cx={px(p.lon)} cy={py(p.lat)} r={i === 0 ? 6 : 5} className={`trail-stop ${i === 0 ? "first" : ""}`}>
                <title>{p.name}</title>
              </circle>
              {l && <text x={l.x} y={l.y} className="trail-label">{p.name}</text>}
            </g>
          );
        })}
        {!arrived && here && (
          <g className="trail-unknown">
            <text x={(px(here.lon) + px(end.lon)) / 2} y={(py(here.lat) + py(end.lat)) / 2 - 6}>?</text>
          </g>
        )}
        <text x={px(end.lon)} y={py(end.lat) + 5} className="trail-flag">🏁</text>
        {!view.known.includes(view.end) && <text x={px(end.lon)} y={py(end.lat) + 22} className="trail-label end">{view.end}</text>}
      </svg>
      {wrecks.map((g) => {
        const s = pos.get(g.diedIn!);
        return s ? (
          <span key={g.id} className="trail-grave" style={pct(s.lon, s.lat)} title={`${g.name} broke down in ${g.diedIn}`}>🚧</span>
        ) : null;
      })}
      {[...elsewhere].map(([place, ts]) => {
        const s = pos.get(place);
        return s ? (
          <span key={place} className="trail-wagon other" style={pct(s.lon, s.lat)} title={ts.map((t) => t.name).join(", ")}>
            {ts.slice(0, 3).map((t) => (
              <Avatar key={t.id} player={t} size={20} />
            ))}
            {ts.length > 3 && <span className="wagon-more">+{ts.length - 3}</span>}
          </span>
        ) : null;
      })}
      {here && (
        <span className={`trail-wagon ${dead ? "dead" : ""}`} style={pct(here.lon, here.lat)}>
          {riders.filter((t) => t.at === hereName).slice(0, 4).map((t) => (
            <Avatar key={t.id} player={t} size={22} />
          ))}
          <Avatar player={me} size={30} />
          {dead ? <span className="wagon-icon">🚧</span> : <span className="wagon-icon car">🚗</span>}
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- status bits

function StreakBar({ view }: { view: TrailView }) {
  const s = view.roadStreak;
  const r = view.rules;
  const doneToday = view.run?.today === "done";
  if (!s.current && !view.run) return null;
  const toCase = 7 - (s.current % 7);
  return (
    <div className={`road-streak ${s.atRisk ? "at-risk" : ""} ${s.current ? "lit" : ""}`}>
      <span className="road-streak-flame" aria-hidden>{s.current ? "🔥" : "🧊"}</span>
      <div className="road-streak-text">
        <b>{s.current ? `${s.current}-day road streak` : "No road streak yet"}</b>
        <span>
          {s.atRisk
            ? `Finish today's leg or it resets at midnight. Today's streak bonus: ${formatMoney(s.nextBonus)}.`
            : doneToday
              ? `Come back tomorrow for ${formatMoney(s.nextBonus)}${toCase === 1 ? " and a free case" : ""}.`
              : `Finish a leg every day: the bonus grows ${formatMoney(r.streakStep)} a day, up to ${formatMoney(r.streakStep * r.streakCap)}.`}
        </span>
      </div>
      {s.current > 0 && (
        <span className="road-streak-case" title="A free case every 7 days of streak">
          🎁 {toCase === 7 && doneToday ? "earned!" : `in ${toCase}`}
        </span>
      )}
    </div>
  );
}

function Supplies({ food, fuel, max, cost, status }: { food: number; fuel: number; max: number; cost: number; status: string }) {
  const bar = (n: number, cls: string, icon: string, label: string) => (
    <div className={`supply ${cls} ${n < cost && status === "alive" ? "low" : ""}`}>
      <span className="supply-icon" aria-hidden>{icon}</span>
      <span className="supply-bar">
        <span className="supply-fill" style={{ width: `${(n / max) * 100}%` }} />
        <span className="supply-cost" style={{ left: `${(cost / max) * 100}%` }} title={`One day's drive: ${cost}`} />
      </span>
      <span className="supply-n" aria-label={`${label}: ${n} of ${max}`}>{n}/{max}</span>
    </div>
  );
  return (
    <div className="supplies">
      {bar(fuel, "fuel", "⛽", "Gas")}
      {bar(food, "food", "🍔", "Snacks")}
      {status === "alive" && (food < cost || fuel < cost) && (
        <p className="supply-warn">⚠️ Running low. Miss a day now and you'll break down on the side of the road.</p>
      )}
    </div>
  );
}

function DayStrip({ view }: { view: TrailView }) {
  const log = view.run?.log ?? [];
  return (
    <ol className="day-strip">
      {DAY_NAMES.map((d, i) => {
        const l = log.find((x) => x.day === i && !x.died) ?? log.find((x) => x.day === i);
        const before = view.run ? i < view.run.joinedDay : true;
        let mark = "";
        let cls = "";
        if (l?.died) (mark = "🚧"), (cls = "died");
        else if (l?.missed) (mark = "✗"), (cls = "missed");
        else if (l) (mark = `${l.correct}/5`), (cls = l.correct === 5 ? "perfect" : l.correct >= 3 ? "ok" : "poor");
        else if (i === view.day) (mark = view.run?.today === "playing" ? "…" : "today"), (cls = "today");
        else if (i > view.day) cls = "future";
        else if (before) (mark = "—"), (cls = "future");
        return (
          <li key={d} className={`day-chip ${cls} ${i === view.day ? "now" : ""}`}>
            <span className="day-name">{d}</span>
            <span className="day-mark">{mark}</span>
          </li>
        );
      })}
    </ol>
  );
}

function EventCard({ e }: { e: NonNullable<TrailView["event"]> }) {
  const parts = [e.fuel && `${e.fuel > 0 ? "+" : ""}${e.fuel} ⛽`, e.food && `${e.food > 0 ? "+" : ""}${e.food} 🍔`].filter(Boolean);
  return (
    <div className={`trail-event ${e.food + e.fuel >= 0 ? "good" : "bad"}`} role="status">
      📻 {e.text} <b>{parts.join(" ")}</b>
    </div>
  );
}

// ---------------------------------------------------------------- questions

function QuestionCard({ view, onAnswer, busy }: { view: TrailView; onAnswer: (c: number | null) => void; busy: boolean }) {
  const q = view.run!.question!;
  const [left, setLeft] = useState(Math.max(0, q.timeLimitMs - q.elapsedMs));
  const fired = useRef(false);
  useEffect(() => {
    const started = performance.now() - q.elapsedMs;
    const t = setInterval(() => {
      const l = Math.max(0, q.timeLimitMs - (performance.now() - started));
      setLeft(l);
      if (l <= 0 && !fired.current) {
        fired.current = true;
        onAnswer(null);
      }
    }, 100);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.index]);
  useKeys(
    (k) => {
      const i = Math.max("1234".indexOf(k), "abcd".indexOf(k));
      if (k.length === 1 && i >= 0) return onAnswer(i), true;
    },
    [q.index],
  );
  const tag = TAG[q.tag];
  return (
    <section className={`trail-q tag-${q.tag}`}>
      <div className="trail-q-meta">
        <span className="trail-tag">{tag.icon} {tag.label}</span>
        <span className="muted">Question {q.index + 1} of 5</span>
      </div>
      <h3 className="trail-q-text">{q.text}</h3>
      <div className="trail-timer" aria-hidden>
        <span style={{ width: `${(left / q.timeLimitMs) * 100}%` }} className={left < 5000 ? "urgent" : ""} />
      </div>
      <div className="answers trail-answers">
        {q.answers.map((a, i) => (
          <button key={i} className="answer" disabled={busy} onClick={() => onAnswer(i)}>
            <span className="answer-letter">{LETTERS[i]}</span>
            <span className="answer-text">{a}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function AnswerReveal({ r, question, onNext }: { r: TrailAnswerResult; question: TrailQuestion | null; onNext: () => void }) {
  useKeys((k) => (k === "enter" || k === " " ? (onNext(), true) : undefined), [r]);
  const gain = [r.reward.fuel && `+${r.reward.fuel} ⛽`, r.reward.food && `+${r.reward.food} 🍔`].filter(Boolean).join(" ");
  const run = r.view.run!;
  const nextLabel = run.status === "dead" ? "See what happened" : r.arrived ? "Reach the destination" : r.dayDone ? "Park for the night" : "Next question";
  return (
    <section className={`trail-q revealed ${r.correct ? "good" : "bad"}`}>
      {question && (
        <>
          <h3 className="trail-q-text">{question.text}</h3>
          <div className="answers trail-answers">
            {question.answers.map((a, i) => (
              <div key={i} className={`answer ${i === r.correctIndex ? "correct" : "dim"}`}>
                <span className="answer-letter">{LETTERS[i]}</span>
                <span className="answer-text">{a}</span>
              </div>
            ))}
          </div>
        </>
      )}
      <div className="trail-verdict">
        <b>{r.correct ? "✓ Right!" : r.timedOut ? "⏱ Too slow" : "✗ Not quite"}</b> {r.explain}
        {r.cash > 0 && <span className="trail-gain">{gain}{gain && " · "}+{formatMoney(r.cash)}</span>}
      </div>
      <button className="btn primary" onClick={onNext} autoFocus={!isApp}>
        {nextLabel} <kbd>Enter</kbd>
      </button>
    </section>
  );
}

// ---------------------------------------------------------------- outcomes

function JoinCard({ view, busy, onJoin }: { view: TrailView; busy: boolean; onJoin: () => void }) {
  const late = view.day > 0;
  return (
    <section className="trail-panel join">
      <h3>This week's road trip is leaving</h3>
      <p>
        Drive from <b>{view.start}</b> to <b>{view.end}</b>, one country a day. The countries in between are a mystery until you cross the border.
      </p>
      <ul className="trail-rules-short">
        <li>Each day's drive burns {view.rules.dayCost} ⛽ gas and {view.rules.dayCost} 🍔 snacks. Your car holds {view.rules.maxSupply} of each.</li>
        <li>Answer 5 questions a day about the country you're in (capitals, food, famous people born there) to fill back up.</li>
        <li>Every day you play grows your 🔥 road streak, stamps your passport, and gets you a scratch card.</li>
        {!late && <li>Reach {view.end} by Sunday for {formatMoney(view.rules.arrivalBonus)}+ and a <b>free case</b>.</li>}
      </ul>
      {late && <p className="muted small">The convoy left on Monday. Join now and you pick up the road in {view.known[view.known.length - 1]}, without the arrival bonus.</p>}
      <button className="btn play" disabled={busy} onClick={onJoin} autoFocus={!isApp}>
        <span>JOIN THE ROAD TRIP</span>
      </button>
    </section>
  );
}

function useCountdown(ms: number) {
  const [end] = useState(() => Date.now() + ms);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, end - now);
  const h = Math.floor(left / 3_600_000);
  const m = Math.floor((left % 3_600_000) / 60_000);
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

const todayLog = (view: TrailView): TrailDayLog | undefined => view.run?.log.find((l) => l.day === view.day && !l.missed && !l.died);

/** What today's finish earned on top of the answers: the streak bonus and a new passport stamp. */
function TodayExtras({ view }: { view: TrailView }) {
  const today = todayLog(view);
  if (!today) return null;
  return (
    <ul className="today-extras">
      {!!today.streakBonus && <li>🔥 Road streak bonus: <b className="money">+{formatMoney(today.streakBonus)}</b></li>}
      {today.newStamp && <li>🛂 New passport stamp: <b>{today.newStamp}</b> <span className="money">+{formatMoney(view.rules.newStampBonus)}</span></li>}
    </ul>
  );
}

function DayDone({ view }: { view: TrailView }) {
  const today = todayLog(view);
  const left = useCountdown(view.msToNextDay);
  const next = view.known[view.known.length - 1];
  return (
    <section className="trail-panel done">
      <h3>🏨 Parked for the night in {next}</h3>
      {today && (
        <p>
          {today.correct}/5 right today{today.food + today.fuel > 0 ? `, bringing in ${today.fuel} ⛽ and ${today.food} 🍔` : ""}.
        </p>
      )}
      <TodayExtras view={view} />
      <p className="muted">
        Tomorrow you explore {next}. The next leg opens in <b>{left}</b> (midnight Central). Skip it and your streak resets, the car burns gas anyway, and you miss {next}'s passport stamp.
      </p>
      <ShareButton view={view} />
    </section>
  );
}

function Stranded({ view, name, balance, busy, onTow }: { view: TrailView; name: string; balance: number; busy: boolean; onTow: () => void }) {
  const run = view.run!;
  const cost = view.rules.towCost;
  return (
    <section className="trail-panel grave">
      <div className="tombstone">
        <span className="rip">STRANDED</span>
        <b>{name}</b>
        <span>Broke down in {run.diedIn}</span>
        <span className="muted small">{DAY_NAMES[run.diedDay ?? 0]} · {run.correct} questions answered right</span>
      </div>
      {run.canTow ? (
        <>
          <p>A tow truck can drop you at today's stop with 7 ⛽ and 7 🍔, so you can still finish the trip and keep your streak going. Once per week.</p>
          <button className="btn play" disabled={busy || balance < cost} onClick={onTow}>
            <span>🛻 CALL A TOW TRUCK · {formatMoney(cost)}</span>
          </button>
          {balance < cost && <p className="muted small">You need {formatMoney(cost)} to call the tow truck.</p>}
        </>
      ) : (
        <p className="muted">You've used this week's tow truck. A new road trip leaves on Monday. You kept the {formatMoney(run.earned)} you earned.</p>
      )}
      <ShareButton view={view} />
    </section>
  );
}

function Arrived({ view }: { view: TrailView }) {
  const run = view.run!;
  return (
    <section className="trail-panel arrived">
      <h3>🏁 You made it to {view.end}!</h3>
      <p>
        {run.correct} questions right this week · <b className="money">{formatMoney(run.earned)}</b> earned{run.joinedDay === 0 ? ", plus a free case" : ""}.
        {run.streak > 1 && <> 🏆 {run.streak} trips finished in a row!</>}
      </p>
      <TodayExtras view={view} />
      <p className="muted">A new road trip leaves on Monday.</p>
      <ShareButton view={view} />
    </section>
  );
}

// ---------------------------------------------------------------- scratch card

function ScratchCard({ view, onGift, onView }: { view: TrailView; onGift: (cases: string[]) => void; onView: (v: TrailView) => void }) {
  const today = todayLog(view);
  const prize = today?.prize;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [revealed, setRevealed] = useState(!!prize?.scratched);
  const claimed = useRef(!!prize?.scratched);
  const big = prize && (prize.kind === "case" || (prize.kind === "cash" && prize.amount >= 50_000));

  useEffect(() => {
    const c = canvas.current;
    if (!c || revealed) return;
    const g = c.getContext("2d")!;
    const grad = g.createLinearGradient(0, 0, c.width, c.height);
    grad.addColorStop(0, "#9aa0b4");
    grad.addColorStop(0.5, "#e2e5ee");
    grad.addColorStop(1, "#8d93a8");
    g.fillStyle = grad;
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "rgba(40, 40, 60, 0.55)";
    g.font = "bold 22px system-ui, sans-serif";
    g.textAlign = "center";
    g.fillText("SCRATCH HERE", c.width / 2, c.height / 2 + 8);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const claim = async () => {
    if (claimed.current) return;
    claimed.current = true;
    setRevealed(true);
    try {
      const r = await api.trailScratch();
      if (r.prize.kind === "case" || (r.prize.kind === "cash" && r.prize.amount >= 50_000)) {
        sfx.fanfare();
        burst(2, true);
      } else {
        sfx.coin();
        burst(1);
      }
      vibrate(40);
      if (r.freeCases.length) setTimeout(() => onGift(r.freeCases), 1400);
      setTimeout(() => onView(r.view), 2200);
    } catch {
      /* already scratched in another tab */
    }
  };

  const scratch = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (revealed || (e.pointerType === "mouse" && e.buttons !== 1)) return;
    const c = canvas.current!;
    const box = c.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * c.width;
    const y = ((e.clientY - box.top) / box.height) * c.height;
    const g = c.getContext("2d")!;
    g.globalCompositeOperation = "destination-out";
    g.beginPath();
    g.arc(x, y, 22, 0, Math.PI * 2);
    g.fill();
    // Once about half the foil is gone, the card counts as scratched.
    const data = g.getImageData(0, 0, c.width, c.height).data;
    let clear = 0;
    let n = 0;
    for (let i = 3; i < data.length; i += 64, n++) if (data[i] === 0) clear++;
    if (clear / n > 0.45) void claim();
  };

  if (!prize) return null;
  return (
    <section className={`scratch ${revealed ? "revealed" : ""} ${big ? "big" : ""}`}>
      <h4>⛽ Gas-station scratch card</h4>
      <div className="scratch-card">
        <div className="scratch-prize">
          <span className="scratch-icon">{prize.kind === "case" ? "🎁" : prize.kind === "food" ? "🍔" : prize.kind === "fuel" ? "⛽" : "💵"}</span>
          <b>{prize.label}</b>
        </div>
        {!revealed && (
          <canvas
            ref={canvas}
            width={320}
            height={120}
            className="scratch-foil"
            onPointerDown={scratch}
            onPointerMove={scratch}
            aria-label="Scratch card: drag to scratch"
          />
        )}
      </div>
      {!revealed ? (
        <button className="btn small ghost" onClick={() => void claim()}>Just reveal it</button>
      ) : (
        <p className="muted small">Claimed. A new card comes with tomorrow's leg.</p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- passport, convoy, rules

function Passport({ view }: { view: TrailView }) {
  const { stamps, total } = view.passport;
  if (!view.run && !stamps.length) return null;
  const fresh = todayLog(view)?.newStamp;
  return (
    <details className="passport" open={!!fresh}>
      <summary>
        <span>🛂 Passport · <b>{stamps.length}</b>/{total} countries stamped</span>
        <span className="passport-bar" aria-hidden>
          <span style={{ width: `${(stamps.length / total) * 100}%` }} />
        </span>
      </summary>
      {stamps.length ? (
        <div className="stamps">
          {stamps.map((s, i) => (
            <span key={s} className={`stamp ${s === fresh ? "fresh" : ""}`} style={{ rotate: `${((i * 37) % 13) - 6}deg` }}>
              {s}
            </span>
          ))}
        </div>
      ) : (
        <p className="muted small">Finish a day's leg to stamp the country you drove through. First-time stamps pay {formatMoney(view.rules.newStampBonus)}.</p>
      )}
    </details>
  );
}

function shareText(view: TrailView) {
  const run = view.run!;
  const squares = DAY_NAMES.map((_, i) => {
    const l = run.log.find((x) => x.day === i && !x.died) ?? run.log.find((x) => x.day === i);
    if (!l) return i < run.joinedDay ? "⬜" : "";
    if (l.died) return "🚧";
    if (l.missed) return "⬛";
    return l.correct === 5 ? "🟩" : l.correct >= 3 ? "🟨" : "🟧";
  }).join("");
  const end = run.status === "arrived" ? "🏁 Made it!" : run.status === "dead" ? `🚧 Broke down in ${run.diedIn}` : `🚗 Still driving (${run.fuel}⛽ ${run.food}🍔)`;
  const streak = view.roadStreak.current ? ` · 🔥${view.roadStreak.current}` : "";
  return `🚗 Mindvault Mystery Road Trip · ${view.start} → ${view.end}\n${squares}\n${end}${streak}`;
}

function ShareButton({ view }: { view: TrailView }) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <pre className="share-grid">{shareText(view)}</pre>
      <button className="btn small" onClick={() => void navigator.clipboard?.writeText(shareText(view)).then(() => setCopied(true), () => {})}>
        {copied ? "✓ Copied" : "Copy result"}
      </button>
    </>
  );
}

function Convoy({ view, you }: { view: TrailView; you: string }) {
  if (!view.wagonTrain.length) return null;
  return (
    <section className="wagon-train">
      <h4>This week's convoy</h4>
      {view.wagonTrain.map((t) => (
        <div key={t.id} className={`wagon-row ${t.status} ${t.id === you ? "me" : ""}`}>
          <Avatar player={t} size={26} />
          <Name name={t.name} style={t.cosmetics.name} id={t.id} />
          {t.roadStreak > 0 && <span className="convoy-streak" title={`${t.roadStreak}-day road streak`}>🔥{t.roadStreak}</span>}
          <span className="wagon-status">
            {t.status === "arrived" ? "🏁 Arrived" : t.status === "dead" ? `🚧 Broke down in ${t.diedIn}` : `🚗 ${t.fuel}⛽ ${t.food}🍔`}
          </span>
          <span className="muted small">{t.correct} right</span>
        </div>
      ))}
    </section>
  );
}

function Rules({ view }: { view: TrailView }) {
  const r = view.rules;
  return (
    <details className="trail-rules">
      <summary>How the road trip works</summary>
      <ul>
        <li>A new route leaves every Monday and ends on Sunday (Central time). Everyone drives the same road, one country a day, capital to capital.</li>
        <li>Each day's drive burns {r.dayCost} ⛽ and {r.dayCost} 🍔. The car holds {r.maxSupply} of each.</li>
        <li>Snack questions bring in +3 🍔, gas questions +3 ⛽, and the road sign +2 of each. You have 20 seconds per question.</li>
        <li>Skipped days still burn supplies. With a full car you can miss one day, but not two. Run dry and you break down; a tow truck ({formatMoney(r.towCost)}, once a week) gets you rolling again.</li>
        <li>Each right answer pays {formatMoney(r.payPerCorrect)}, and a perfect day adds {formatMoney(r.perfectDayBonus)}.</li>
        <li>🔥 Road streak: each day in a row you finish a leg pays {formatMoney(r.streakStep)} more than the day before (up to {formatMoney(r.streakStep * r.streakCap)} a day), and every 7th day in a row gives a free case. Miss a day and it starts over.</li>
        <li>🛂 Every country you drive through gets stamped in your passport. First-time stamps pay {formatMoney(r.newStampBonus)}.</li>
        <li>⛽ Every finished leg comes with a scratch card: cash, supplies, or a free case.</li>
        <li>Reach the destination for {formatMoney(r.arrivalBonus)}, plus {formatMoney(r.payPerSupplyLeft)} for every supply point left, and a free case (only if you joined on Monday).</li>
      </ul>
    </details>
  );
}
