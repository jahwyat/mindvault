import { useEffect, useMemo, useRef, useState } from "react";
import { formatMoney } from "../../shared/ladder.ts";
import type { MysteryDay, MysteryGuess } from "../../shared/mystery.ts";
import { api } from "../lib/api.ts";
import { sfx } from "../lib/audio.ts";
import { burst } from "../lib/confetti.ts";
import { shake } from "../lib/fx.ts";
import { useKeys } from "../lib/hooks.ts";
import { isApp } from "../lib/native.ts";
import { Avatar, Name } from "../components/Cosmetics.tsx";

interface Props {
  onBack: () => void;
  onGift: (cases: string[]) => void;
}

const KIND = {
  president: { icon: "🏛️", label: "President day", noun: "president" },
  state: { icon: "🗺️", label: "State day", noun: "state" },
  country: { icon: "🌍", label: "Country day", noun: "country" },
  person: { icon: "🧑‍🎓", label: "Influential Person day", noun: "influential person" },
};
const article = (noun: string) => (/^[aeiou]/.test(noun) ? "an" : "a");
/** "the Netherlands" → "The Netherlands" at the start of a line. */
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function Mystery({ onBack, onGift }: Props) {
  const [day, setDay] = useState<MysteryDay | null>(null);
  const [which, setWhich] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDay(null);
    api.mystery(which).then(setDay, (e) => setError((e as Error).message));
  }, [which]);
  useKeys((k) => (k === "escape" ? (onBack(), true) : undefined), []);

  if (!day)
    return (
      <div className="screen center">
        {error ? <p className="error">{error}</p> : <div className="spinner" />}
      </div>
    );
  const k = KIND[day.kind];

  return (
    <div className="screen mystery">
      <header className="mystery-head">
        <button className="btn ghost" data-back onClick={onBack} aria-label="Back">← Back</button>
        <div className="mystery-title">
          <h2>🕵️ Daily Mystery <span className="muted">#{day.number}</span></h2>
          <div className="mystery-sub">
            {k.icon} {k.label} · {day.isToday ? "today" : new Date(day.day + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" })}
            {!day.isToday && <span className="muted"> · just for fun, no prize</span>}
          </div>
        </div>
      </header>

      {day.status !== "playing" && <Finished day={day} />}
      <Clues day={day} />
      {day.status === "playing" && (
        <GuessBox
          day={day}
          onResult={(next, freeCases) => {
            setDay(next);
            // The result is at the top; the guess box it was typed in may be further down.
            if (next.status !== "playing") scrollTo({ top: 0, behavior: "smooth" });
            if (freeCases.length) setTimeout(() => onGift(freeCases), 1600);
          }}
        />
      )}
      <Guesses day={day} />
      <Archive day={day} onPick={(d) => setWhich(d === day.archive[0]?.day ? undefined : d)} />
    </div>
  );
}

function Clues({ day }: { day: MysteryDay }) {
  return (
    <ol className="clues">
      {day.clues.map((text, i) => (
        <li key={i} className="clue open" style={{ animationDelay: `${i * 40}ms` }}>
          <span className="clue-n">{i + 1}</span>
          <span className="clue-text">{text}</span>
        </li>
      ))}
      {day.totalClues > day.clues.length && (
        <li className="clue locked">
          <span className="clue-n">🔒</span>
          <span className="clue-text">
            {day.totalClues - day.clues.length} more {day.totalClues - day.clues.length === 1 ? "clue" : "clues"}. Each wrong guess reveals one.
          </span>
        </li>
      )}
    </ol>
  );
}

function GuessBox({ day, onResult }: { day: MysteryDay; onResult: (d: MysteryDay, freeCases: string[]) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hi, setHi] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const tried = new Set(day.guesses.map((g) => g.name));
  const matches = useMemo(() => {
    const q = text.trim().toLowerCase();
    if (!q) return [];
    const left = day.options.filter((o) => !tried.has(o));
    const starts = left.filter((o) => o.toLowerCase().startsWith(q) || o.toLowerCase().split(" ").some((w) => w.startsWith(q)));
    const inside = left.filter((o) => !starts.includes(o) && o.toLowerCase().includes(q));
    return [...starts, ...inside].slice(0, matchMedia("(max-width: 560px)").matches ? 4 : 6);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, day.guesses.length, day.options]);

  const guess = async (name: string) => {
    if (busy) return;
    // A tapped suggestion is a sent answer: put the keyboard away so the result shows.
    if (isApp) (document.activeElement as HTMLElement | null)?.blur();
    setBusy(true);
    setError(null);
    try {
      const r = await api.mysteryGuess(name, day.isToday ? undefined : day.day);
      const last = r.day.guesses.at(-1)!;
      if (last.correct) {
        sfx.correct(4);
        sfx.fanfare();
        burst(r.day.guesses.length <= 2 ? 2 : 1);
      } else {
        sfx.wrong();
        shake(boxRef.current, 0.4);
      }
      setText("");
      setHi(0);
      onResult(r.day, r.freeCases);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="guess-box" ref={boxRef}>
      <div className="guess-row">
        <input
          autoFocus={!isApp}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          value={text}
          onChange={(e) => (setText(e.target.value), setHi(0))}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") (e.preventDefault(), setHi((h) => Math.min(h + 1, matches.length - 1)));
            else if (e.key === "ArrowUp") (e.preventDefault(), setHi((h) => Math.max(h - 1, 0)));
            else if (e.key === "Enter" && matches[hi]) (e.preventDefault(), void guess(matches[hi]));
          }}
          placeholder={`Guess the ${KIND[day.kind].noun}…`}
          aria-label="Your guess"
          disabled={busy}
        />
        <span className="guess-count">Guess {day.guesses.length + 1} of {day.maxGuesses}</span>
      </div>
      {matches.length > 0 && (
        <ul className="suggestions" role="listbox">
          {matches.map((m, i) => (
            <li key={m}>
              <button className={i === hi ? "on" : ""} onMouseEnter={() => setHi(i)} onClick={() => void guess(m)}>{cap(m)}</button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="error small">{error}</p>}
    </div>
  );
}

function Chip({ ok, children }: { ok?: boolean; children: React.ReactNode }) {
  return <span className={`fb ${ok === undefined ? "" : ok ? "yes" : "no"}`}>{children}</span>;
}

function GuessRow({ g, kind }: { g: MysteryGuess; kind: MysteryDay["kind"] }) {
  return (
    <li className={`guess ${g.correct ? "right" : ""}`}>
      <span className="guess-name">{g.correct ? "✅" : "❌"} {cap(g.name)}</span>
      {!g.correct && (
        <span className="guess-fb">
          {kind === "president" ? (
            <>
              <Chip>{g.era === "later" ? "⬆️ Served later" : "⬇️ Served earlier"}</Chip>
              <Chip ok={g.party}>{g.party ? "✓" : "✗"} Party</Chip>
              <Chip ok={g.home}>{g.home ? "✓" : "✗"} Home state</Chip>
            </>
          ) : kind === "person" ? (
            <>
              <Chip>{g.born === "later" ? "⬆️ Born later" : "⬇️ Born earlier"}</Chip>
              <Chip ok={g.field}>{g.field ? "✓" : "✗"} Field</Chip>
              <Chip ok={g.region}>{g.region ? "✓" : "✗"} Part of the world</Chip>
            </>
          ) : (
            <>
              <Chip>{g.miles?.toLocaleString()} mi {g.direction}</Chip>
              <Chip ok={g.region}>{g.region ? "✓" : "✗"} {kind === "country" ? "Continent" : "Region"}</Chip>
              <Chip>👥 {g.population === "more" ? "More people" : "Fewer people"}</Chip>
            </>
          )}
        </span>
      )}
    </li>
  );
}

function Guesses({ day }: { day: MysteryDay }) {
  if (!day.guesses.length) return null;
  return (
    <ul className="guesses">
      {day.guesses.map((g) => <GuessRow key={g.name} g={g} kind={day.kind} />)}
    </ul>
  );
}

function shareText(day: MysteryDay) {
  const squares = day.guesses.map((g) => (g.correct ? "🟩" : "🟥")).join("");
  const score = day.status === "solved" ? `${day.guesses.length}/${day.maxGuesses}` : `X/${day.maxGuesses}`;
  return `🕵️ Mindvault Daily Mystery #${day.number} ${KIND[day.kind].icon} ${score}\n${squares}`;
}

function Finished({ day }: { day: MysteryDay }) {
  const [copied, setCopied] = useState(false);
  const solved = day.status === "solved";
  return (
    <section className={`mystery-done ${solved ? "won" : "lost"}`}>
      <div className="mystery-done-head">
        {solved ? `🎉 Solved in ${day.guesses.length}!` : "😵 Out of guesses"} It was <b>{day.answer}</b>.
      </div>
      {day.reward > 0 && <div className="mystery-reward">+{formatMoney(day.reward)} added to your balance{day.guesses.length === 1 ? " · plus a free Starlight Case!" : ""}</div>}
      <pre className="share-grid">{shareText(day)}</pre>
      <button
        className="btn small"
        onClick={() => {
          void navigator.clipboard?.writeText(shareText(day)).then(() => setCopied(true), () => {});
        }}
      >
        {copied ? "✓ Copied" : "Copy result"}
      </button>
      {day.others.length > 0 && (
        <div className="mystery-others">
          <h4>How everyone else did</h4>
          {day.others.map((o) => (
            <div key={o.id} className="mystery-other">
              <Avatar player={o} size={26} />
              <Name name={o.name} style={o.cosmetics.name} id={o.id} />
              <span className="muted">{o.solved ? `solved in ${o.guesses}` : "didn't get it"}</span>
            </div>
          ))}
        </div>
      )}
      {day.isToday && <p className="muted small">A new mystery unlocks at midnight (Central). Tomorrow is {article(KIND[day.next].noun)} {KIND[day.next].noun}.</p>}
    </section>
  );
}

function Archive({ day, onPick }: { day: MysteryDay; onPick: (d: string) => void }) {
  if (day.archive.length < 2) return null;
  return (
    <section className="mystery-archive">
      <h4>This week</h4>
      <div className="archive-row">
        {day.archive.map((a) => (
          <button key={a.day} className={`archive-chip ${a.status} ${a.day === day.day ? "on" : ""}`} onClick={() => onPick(a.day)} title={a.day}>
            #{a.number} {KIND[a.kind].icon} {a.status === "solved" ? "✓" : a.status === "failed" ? "✗" : "•"}
          </button>
        ))}
      </div>
    </section>
  );
}
