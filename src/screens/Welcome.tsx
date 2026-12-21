// Name → (new) create a PIN, or (existing) enter your PIN. That's the whole account system.
import { useState } from "react";
import type { Profile } from "../../shared/types.ts";
import { ApiError, api } from "../lib/api.ts";
import { sfx } from "../lib/audio.ts";
import { Logo } from "../components/Logo.tsx";
import { PinInput, PinSetup } from "../components/Pin.tsx";

interface Props {
  /** Signed in (new account or existing one) on this device. */
  onSignedIn: (p: Profile) => void;
}

type Step = { kind: "name" } | { kind: "create"; name: string } | { kind: "login"; name: string } | { kind: "nopin"; name: string };

export function Welcome({ onSignedIn }: Props) {
  const [step, setStep] = useState<Step>({ kind: "name" });
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const back = () => {
    setError(null);
    setStep({ kind: "name" });
  };

  const submitName = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n || busy) return;
    setBusy(true);
    setError(null);
    try {
      const p = await api.lookupPlayer(n);
      sfx.select();
      setStep(!p.exists ? { kind: "create", name: n } : p.hasPin ? { kind: "login", name: p.name } : { kind: "nopin", name: p.name });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen menu-v2 welcome">
      <header className="menu-brand">
        <Logo big />
        <p className="menu-tag">Eleven questions. One million dollars. All or nothing.</p>
      </header>

      <aside className="menu-side">
      <div className="welcome-card menu-panel menu-play" key={step.kind}>
        {step.kind === "name" && (
          <form onSubmit={submitName} className="welcome-form">
            <label htmlFor="name">What's your name?</label>
            <input id="name" autoFocus autoComplete="username" maxLength={20} placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn primary big" disabled={!name.trim() || busy}>{busy ? "…" : "Continue"}</button>
            {error && <p className="error">{error}</p>}
            <p className="fine">New here? Pick any name. Played before? Use the same one.</p>
          </form>
        )}

        {step.kind === "create" && (
          <>
            <BackButton onClick={back} />
            <div className="welcome-hello">Nice to meet you, <b>{step.name}</b>!</div>
            <PinSetup
              createHint="You'll use your name and this PIN to sign in on any device."
              onDone={async (pin) => {
                try {
                  const p = await api.createProfile(step.name, pin);
                  sfx.select();
                  onSignedIn(p);
                } catch (err) {
                  // Someone grabbed the name a moment ago.
                  if (err instanceof ApiError && err.code === "name_taken") return setStep({ kind: "login", name: step.name });
                  throw err;
                }
              }}
            />
          </>
        )}

        {step.kind === "login" && <Login name={step.name} onBack={back} onSignedIn={onSignedIn} />}

        {step.kind === "nopin" && (
          <>
            <BackButton onClick={back} />
            <Avatar name={step.name} />
            <label>{step.name} doesn't have a PIN yet</label>
            <p className="muted small">
              This account was made before PINs existed. Open Mindvault on the device you played on before: it'll ask you to create a PIN. Then you can sign in here with it.
            </p>
            <button className="btn ghost" onClick={back}>Not you? Choose another name</button>
          </>
        )}
      </div>

      <section className="menu-panel menu-me welcome-how" aria-label="How it works">
        <h3>How it works</h3>
        <ol>
          <li><b>Pick your topics.</b> History, sports, movies, science and more.</li>
          <li><b>Climb the ladder.</b> 11 questions, from $500 up to $1,000,000.</li>
          <li><b>All or nothing.</b> One wrong answer and you walk away with nothing.</li>
          <li><b>Bring friends.</b> Play as a team, or challenge each other.</li>
        </ol>
      </section>
      </aside>
    </div>
  );
}

function Login({ name, onBack, onSignedIn }: { name: string; onBack: () => void; onSignedIn: (p: Profile) => void }) {
  const [errorKey, setErrorKey] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);

  const tryPin = async (pin: string) => {
    setBusy(true);
    try {
      const p = await api.login(name, pin);
      sfx.correct();
      onSignedIn(p);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : undefined;
      setMessage((err as Error).message);
      if (code === "locked") setLocked(true);
      sfx.wrong();
      setErrorKey((k) => k + 1);
      setBusy(false);
    }
  };

  return (
    <>
      <BackButton onClick={onBack} />
      <Avatar name={name} />
      <label className="pin-title">This account already exists</label>
      <p className="muted small pin-hint">If you're <b>{name}</b>, enter your PIN.</p>
      <PinInput onComplete={tryPin} errorKey={errorKey} disabled={busy || locked} />
      <p className={`pin-message ${message ? "show" : ""}`} role="alert">{message ?? " "}</p>
      <button className="btn ghost" onClick={onBack}>Not you? Choose another name</button>
    </>
  );
}

function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="btn ghost small welcome-back" data-back onClick={onClick} aria-label="Back">
      ← Back
    </button>
  );
}

function Avatar({ name }: { name: string }) {
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return (
    <span className="welcome-avatar" style={{ "--h": h } as React.CSSProperties} aria-hidden>
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}
