// Name → (new) create a PIN, or (existing) enter your PIN. That's the whole account system.
import { AppleLogo } from "../components/AppleLogo.tsx";
import { useEffect, useState } from "react";
import type { Profile } from "../../shared/types.ts";
import { ApiError, api } from "../lib/api.ts";
import { sfx } from "../lib/audio.ts";
import { Logo } from "../components/Logo.tsx";
import { PinInput, PinSetup } from "../components/Pin.tsx";
import { PASSKEY_NAME, enrollPasskey, passkeysHere, signInWithPasskey } from "../lib/passkey.ts";
import { askApple, isApp, page } from "../lib/native.ts";

interface Props {
  /** Signed in (new account or existing one) on this device. */
  onSignedIn: (p: Profile) => void;
}

type Step = { kind: "name" } | { kind: "create"; name: string } | { kind: "login"; name: string } | { kind: "nopin"; name: string } | { kind: "passkey"; profile: Profile }
  /** Apple signed in, but that Apple ID has no account yet. */
  | { kind: "apple"; ticket: string; mine: boolean | null }
  | { kind: "link"; profile: Profile; pin: string };

export function Welcome({ onSignedIn }: Props) {
  const [step, setStep] = useState<Step>({ kind: "name" });
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [passkeys, setPasskeys] = useState(false);
  const [apple, setApple] = useState(false);
  useEffect(() => {
    passkeysHere().then(setPasskeys);
    if (isApp) api.config().then((c) => setApple(c.apple)).catch(() => {});
  }, []);

  const useApple = async () => {
    setBusy(true);
    setError(null);
    try {
      const got = await askApple((await api.appleNonce()).nonce);
      if (got) {
        const r = await api.appleSignIn(got.token);
        if ("profile" in r) return onSignedIn(r.profile);
        setStep({ kind: "apple", ticket: r.ticket, mine: null });
      }
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  /** After a PIN sign-in in the app: offer to make Apple the way in from now on. */
  const signedInByPin = (profile: Profile, pin: string) => (apple && !profile.hasApple ? (setBusy(false), setStep({ kind: "link", profile, pin })) : onSignedIn(profile));

  const linkNow = async (pin: string) => {
    setBusy(true);
    setError(null);
    try {
      const got = await askApple((await api.appleNonce()).nonce);
      if (got) return onSignedIn(await api.appleLink(got.token, pin));
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  const usePasskey = async () => {
    setBusy(true);
    setError(null);
    try {
      const p = await signInWithPasskey();
      if (p) {
        sfx.correct();
        return onSignedIn(p);
      }
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  const turnOn = async (profile: Profile) => {
    setBusy(true);
    setError(null);
    try {
      if (await enrollPasskey()) {
        sfx.correct();
        return onSignedIn(profile);
      }
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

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
            {apple && <button type="button" className="btn apple big" disabled={busy} onClick={useApple}><AppleLogo />Sign in with Apple</button>}
            <label htmlFor="name">What's your name?</label>
            <input id="name" autoFocus={!isApp} autoComplete="username" maxLength={20} placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn primary big" disabled={!name.trim() || busy}>{busy ? "…" : "Continue"}</button>
            {passkeys && <button type="button" className="btn" disabled={busy} onClick={usePasskey}>Sign in with {PASSKEY_NAME}</button>}
            {error && <p className="error">{error}</p>}
            <p className="fine">New here? Pick any name. Played before? Use the same one. By playing you agree to the <a href={page("/terms.html")} target="_blank" rel="noreferrer">Terms</a> and <a href={page("/privacy.html")} target="_blank" rel="noreferrer">Privacy</a> pages.</p>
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
                  if (passkeys) setStep({ kind: "passkey", profile: p });
                  else signedInByPin(p, pin);
                } catch (err) {
                  // Someone grabbed the name a moment ago.
                  if (err instanceof ApiError && err.code === "name_taken") return setStep({ kind: "login", name: step.name });
                  throw err;
                }
              }}
            />
          </>
        )}

        {step.kind === "passkey" && (
          <>
            <div className="welcome-hello">You're in, <b>{step.profile.name}</b>!</div>
            <p className="muted small">Want to sign in with {PASSKEY_NAME} next time? Your PIN keeps working too.</p>
            <button className="btn primary big" disabled={busy} onClick={() => turnOn(step.profile)}>Turn on {PASSKEY_NAME}</button>
            {error && <p className="error">{error}</p>}
            <button className="btn ghost" onClick={() => onSignedIn(step.profile)}>Not now</button>
          </>
        )}

        {step.kind === "login" && <Login name={step.name} onBack={back} onSignedIn={signedInByPin} />}

        {step.kind === "apple" && (
          <>
            <BackButton onClick={back} />
            {step.mine === null && (
              <>
                <div className="welcome-hello">Already play Mindvault?</div>
                <p className="muted small">Link your account and keep your money, items and friends.</p>
                <button className="btn primary big" onClick={() => setStep({ ...step, mine: true })}>Yes, link my account</button>
                <button className="btn" onClick={() => setStep({ ...step, mine: false })}>No, I'm new</button>
              </>
            )}
            {step.mine === false && <NewName ticket={step.ticket} onSignedIn={onSignedIn} />}
            {step.mine === true && <LinkExisting ticket={step.ticket} onSignedIn={onSignedIn} />}
          </>
        )}

        {step.kind === "link" && (
          <>
            <div className="welcome-hello">You're in, <b>{step.profile.name}</b>!</div>
            <p className="muted small">Sign in with Apple next time? It uses Face ID, and your PIN keeps working.</p>
            <button className="btn apple big" disabled={busy} onClick={() => linkNow(step.pin)}><AppleLogo />Link my Apple ID</button>
            {error && <p className="error">{error}</p>}
            <button className="btn ghost" onClick={() => onSignedIn(step.profile)}>Not now</button>
          </>
        )}

        {step.kind === "nopin" && (
          <>
            <BackButton onClick={back} />
            <Avatar name={step.name} />
            <label>{step.name} doesn't have a PIN</label>
            <p className="muted small">
              If it's yours and you use Sign in with Apple, use that in the iPhone app. To play elsewhere too, create a PIN under Settings there first. Older accounts without a PIN: open Mindvault on the device you played on before.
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

function NewName({ ticket, onSignedIn }: { ticket: string; onSignedIn: (p: Profile) => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="welcome-form"
      onSubmit={(e) => {
        e.preventDefault();
        api.appleCreate(ticket, name.trim()).then(onSignedIn, (err: Error) => setError(err.message));
      }}
    >
      <label htmlFor="newname">Pick your player name</label>
      <input id="newname" autoFocus={!isApp} maxLength={20} placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
      <button className="btn primary big" disabled={!name.trim()}>Start playing</button>
      {error && <p className="error">{error}</p>}
    </form>
  );
}

function LinkExisting({ ticket, onSignedIn }: { ticket: string; onSignedIn: (p: Profile) => void }) {
  const [name, setName] = useState("");
  const [errorKey, setErrorKey] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div className="welcome-form">
      <label htmlFor="oldname">Your player name, then your PIN</label>
      <input id="oldname" autoFocus={!isApp} maxLength={20} placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
      <PinInput
        errorKey={errorKey}
        disabled={!name.trim()}
        onComplete={(pin) =>
          api.appleLinkExisting(ticket, name.trim(), pin).then(onSignedIn, (err: Error) => {
            setMessage(err.message);
            setErrorKey((k) => k + 1);
          })
        }
      />
      <p className={`pin-message ${message ? "show" : ""}`} role="alert">{message ?? " "}</p>
    </div>
  );
}

function Login({ name, onBack, onSignedIn }: { name: string; onBack: () => void; onSignedIn: (p: Profile, pin: string) => void }) {
  const [errorKey, setErrorKey] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);

  const tryPin = async (pin: string) => {
    setBusy(true);
    try {
      const p = await api.login(name, pin);
      sfx.correct();
      onSignedIn(p, pin);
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
