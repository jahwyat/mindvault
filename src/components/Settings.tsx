import { createPortal } from "react-dom";
// Top-right ⚙ panel: sound, account (change PIN, sign out), about/credits.
import { AppleLogo } from "./AppleLogo.tsx";
import { useEffect, useState } from "react";
import type { OpenReport, PasskeyInfo, Profile, ReportAction } from "../../shared/types.ts";
import { cardTrigger } from "./PlayerCard.tsx";
import { api } from "../lib/api.ts";
import { sfx } from "../lib/audio.ts";
import { PinInput, PinSetup } from "./Pin.tsx";
import { PASSKEY_NAME, devicePasskey, enrollPasskey, passkeysHere } from "../lib/passkey.ts";
import { askApple, isApp, page, reminderOn, setReminder } from "../lib/native.ts";

interface Props {
  profile: Profile | null;
  muted: boolean;
  onMuted: (muted: boolean) => void;
  onProfile: (p: Profile) => void;
  onSignedOut: () => void;
  /** Shows the friends icon next to settings (signed in, not mid-game). */
  onFriends?: () => void;
  friendRequests?: number;
}

export function SettingsButton(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="top-right">
        {props.onFriends && (
          <button className="icon-btn friends-icon" onClick={() => { sfx.click(); props.onFriends!(); }} aria-label="Friends" title="Friends">
            👥{(props.friendRequests ?? 0) > 0 && <span className="icon-badge">{props.friendRequests}</span>}
          </button>
        )}
        <button className="icon-btn" onClick={() => { sfx.click(); setOpen(true); }} aria-label="Settings" title="Settings">⚙{(props.profile?.reports ?? 0) > 0 && <span className="icon-badge">{props.profile!.reports}</span>}</button>
      </div>
      {open && createPortal(<SettingsPanel {...props} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

const speakerIcon = (muted: boolean, volume: number) => (muted || volume === 0 ? "🔇" : volume < 0.35 ? "🔈" : volume < 0.7 ? "🔉" : "🔊");

/** Mute button + volume slider. Plays a blip on release so you can hear the new level. */
function VolumeSlider({ muted, onMuted }: { muted: boolean; onMuted: (m: boolean) => void }) {
  const [volume, setVolume] = useState(sfx.volume);
  const shown = muted ? 0 : Math.round(volume * 100);
  return (
    <div className="volume">
      <button className="volume-mute" onClick={() => onMuted(!muted)} aria-label={muted ? "Unmute" : "Mute"} title={muted ? "Unmute" : "Mute"}>
        {speakerIcon(muted, volume)}
      </button>
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={shown}
        onChange={(e) => {
          const v = Number(e.target.value) / 100;
          sfx.setVolume(v);
          setVolume(v);
          if (muted !== (v === 0)) onMuted(v === 0);
        }}
        onPointerUp={() => sfx.correct()}
        onKeyUp={() => sfx.coin()}
        aria-label="Sound volume"
        style={{ "--fill": `${shown}%` } as React.CSSProperties}
      />
      <span className="volume-value">{shown}%</span>
    </div>
  );
}

function SettingsPanel({ profile, muted, onMuted, onProfile, onSignedOut, onClose }: Props & { onClose: () => void }) {
  const [view, setView] = useState<"main" | "pin" | "signout" | "delete" | "others" | "apple">("main");
  const [done, setDone] = useState<string | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [appleReady, setAppleReady] = useState(false);
  useEffect(() => {
    if (isApp) api.config().then((c) => setAppleReady(c.apple)).catch(() => {});
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Settings" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          {view !== "main" ? <button className="btn ghost small" onClick={() => setView("main")}>← Back</button> : <span />}
          <h3>{view === "pin" ? "Change PIN" : view === "signout" ? "Sign out" : view === "delete" ? "Delete account" : view === "others" ? "Sign out other devices" : view === "apple" ? "Link Apple" : "Settings"}</h3>
          <button className="btn ghost small panel-x" data-close onClick={onClose} aria-label="Close">✕</button>
        </header>

        {view === "main" && (
          <>
            <section className="setting-col">
              <b>Sound</b>
              <p className="muted small">Sound effects and tension music</p>
              <VolumeSlider muted={muted} onMuted={onMuted} />
            </section>

            {profile?.reports !== undefined && <Reports />}

            {profile && (
              <section className="setting-group">
                <h4>Account</h4>
                <p className="muted small">
                  Signed in as <b>{profile.name}</b>. {profile.hasApple ? "You sign in with Apple in the iPhone app." : "On another device, sign in with your name and PIN."}
                </p>
                {done && <p className="ok-note small">{done}</p>}
                <button className="setting-action" onClick={() => { setDone(null); setCurrent(null); setView("pin"); }}>
                  <span>🔑 {profile.hasPin ? "Change PIN" : "Create a PIN"}</span>
                </button>
                <button className="setting-action" onClick={() => setView("signout")}>
                  <span>↩ Sign out of this device</span>
                </button>
                <Passkeys apple={profile.hasApple} />
                {isApp && appleReady && !profile.hasApple && (
                  <button className="setting-action" onClick={() => { setDone(null); setView("apple"); }}>
                    <span><AppleLogo />Sign in with Apple next time</span>
                  </button>
                )}
                {isApp && profile && <Reminder dailies={profile} />}
                <button className="setting-action" onClick={() => { setDone(null); setView("others"); }}>
                  <span>🛡 Sign out all other devices</span>
                  <span className="muted small">If someone else got in. Change your PIN too.</span>
                </button>
                <button className="setting-action" onClick={() => setView("delete")}>
                  <span>🗑 Delete account</span>
                </button>
              </section>
            )}

            {profile && <Blocked />}

            <section className="setting-group about">
              <h4>About</h4>
              <p className="muted small">
                Help or suggestions: <a href="mailto:mindvaultinquiries@gmail.com">mindvaultinquiries@gmail.com</a>
              </p>
              <p className="muted small">
                Mindvault, an all-or-nothing trivia ladder. Some questions come from the{" "}
                <a href="https://opentdb.com" target="_blank" rel="noreferrer">Open Trivia Database</a>, and{" "}
                <a href="https://github.com/uberspot/OpenTriviaQA" target="_blank" rel="noreferrer">OpenTriviaQA</a>, used under{" "}
                <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>. Many facts come from{" "}
                <a href="https://www.wikidata.org" target="_blank" rel="noreferrer">Wikidata</a>, and many explanations are adapted from{" "}
                <a href="https://en.wikipedia.org" target="_blank" rel="noreferrer">Wikipedia</a> (CC BY-SA 4.0).{" "}
                <a href={page("/privacy.html")} target="_blank" rel="noreferrer">Privacy</a> · <a href={page("/terms.html")} target="_blank" rel="noreferrer">Terms</a>
              </p>
            </section>
          </>
        )}

        {view === "pin" && profile?.hasPin && current === null && <AskPin text="Enter your current PIN." onPin={async (pin) => setCurrent(pin)} />}

        {view === "pin" && (!profile?.hasPin || current !== null) && (
          <PinSetup
            createTitle="Choose a new PIN"
            createHint="Your other devices stay signed in."
            onDone={async (pin) => {
              onProfile(await api.setPin(pin, current ?? undefined));
              sfx.select();
              setDone("PIN updated.");
              setView("main");
            }}
          />
        )}

        {view === "apple" && (
          <AskPin
            text={profile?.hasPin ? "Enter your PIN to link your Apple ID." : "Enter any 4 digits to continue."}
            onPin={async (pin) => {
              const got = await askApple((await api.appleNonce()).nonce);
              if (got) {
                onProfile(await api.appleLink(got.token, pin));
                setDone("Linked. Next time, just use Sign in with Apple.");
              }
              setView("main");
            }}
          />
        )}

        {view === "others" && profile && !profile.hasPin && (
          <button
            className="btn primary"
            onClick={async () => {
              await api.signOutOthers("");
              setDone("Other devices are signed out.");
              setView("main");
            }}
          >
            Sign out every other device
          </button>
        )}

        {view === "others" && profile?.hasPin && (
          <AskPin
            text="Enter your PIN. Every other device and passkey will be signed out."
            onPin={async (pin) => {
              await api.signOutOthers(pin);
              setDone("Other devices are signed out. Change your PIN too.");
              setView("main");
            }}
          />
        )}

        {view === "delete" && profile && <DeleteAccount name={profile.name} apple={profile.hasApple} hasPin={profile.hasPin} onDeleted={() => { onClose(); onSignedOut(); }} />}

        {view === "signout" && profile && (
          <div className="signout">
            <p>Sign out of <b>{profile.name}</b> on this device?</p>
            <p className="muted small">Your progress stays saved. Sign back in any time{profile.hasApple ? " with Apple" : ""}{profile.hasPin ? " with your name and PIN" : ""}.</p>
            <div className="signin-actions">
              <button className="btn ghost" onClick={() => setView("main")}>Cancel</button>
              <button
                className="btn primary"
                onClick={async () => {
                  await api.logout();
                  onClose();
                  onSignedOut();
                }}
              >
                Sign out
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Turn Face ID / Windows Hello on, and remove devices that have it. */
function Passkeys({ apple }: { apple: boolean }) {
  const [here, setHere] = useState(false);
  const [list, setList] = useState<PasskeyInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    passkeysHere().then(setHere);
    api.passkeys().then(setList).catch(() => {});
  }, []);

  const mine = list.find((k) => k.id === devicePasskey());

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setList(await api.passkeys());
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  return (
    <>
      {here && (!apple || mine) && (
        <label className="setting-action setting-toggle">
          <span>🔓 Sign in with {PASSKEY_NAME}</span>
          <input type="checkbox" checked={!!mine} disabled={busy} onChange={() => run(mine ? () => api.removePasskey(mine.id) : enrollPasskey)} />
        </label>
      )}
      {list.filter((k) => k !== mine).map((k) => (
        <button key={k.id} className="setting-action" disabled={busy} onClick={() => run(() => api.removePasskey(k.id))}>
          <span>✕ Remove passkey: {k.label}</span>
          <span className="muted small">Added {new Date(k.createdAt).toLocaleDateString()}</span>
        </button>
      ))}
      {error && <p className="error small">{error}</p>}
    </>
  );
}

/** Owner only: act on reported players. */
function Reports() {
  const [list, setList] = useState<OpenReport[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.openReports().then(setList, (e: Error) => setError(e.message));
  }, []);
  const act = (id: string, action: ReportAction) => api.resolveReport(id, action).then(setList, (e: Error) => setError(e.message));
  return (
    <section className="setting-group">
      <h4>Reported players</h4>
      {error && <p className="error small">{error}</p>}
      {list?.length === 0 && <p className="muted small">Nothing waiting.</p>}
      {list?.map((r) => (
        <div key={r.id} className="report-row">
          <button type="button" className="btn ghost small" {...cardTrigger(r.id)}>{r.name}</button>
          <span className="muted small">{r.reasons} · {r.count} report{r.count === 1 ? "" : "s"}</span>
          <div className="report-actions">
            <button className="btn small" onClick={() => act(r.id, "picture")}>Remove picture</button>
            <button className="btn small" onClick={() => act(r.id, "name")}>Reset name</button>
            <button className="btn small" onClick={() => act(r.id, "ban")}>Ban</button>
            <button className="btn ghost small" onClick={() => act(r.id, "dismiss")}>Dismiss</button>
          </div>
        </div>
      ))}
    </section>
  );
}

function Reminder({ dailies }: { dailies: Profile }) {
  const [on, setOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void reminderOn().then(setOn);
  }, []);
  return (
    <>
      <label className="setting-action setting-toggle">
        <span>🔔 Daily and streak reminders (6pm)</span>
        <input type="checkbox" checked={on} onChange={() => setReminder(!on, dailies).then(setOn, (e: Error) => setError(e.message))} />
      </label>
      {error && <p className="error small">{error}</p>}
    </>
  );
}

function Blocked() {
  const [list, setList] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    api.blocks().then(setList).catch(() => {});
  }, []);
  return (
    <section className="setting-group">
      <h4>Blocked players</h4>
      {!list.length && <p className="muted small">You haven't blocked anyone.</p>}
      {list.map((b) => (
        <button key={b.id} className="setting-action" onClick={() => api.unblock(b.id).then(setList).catch(() => {})}>
          <span>Unblock {b.name}</span>
        </button>
      ))}
    </section>
  );
}

/** A single PIN entry; `onPin` throws to show why it didn't work. */
function AskPin({ text, onPin }: { text: string; onPin: (pin: string) => Promise<void> }) {
  const [errorKey, setErrorKey] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="signout">
      <p className="muted small">{text}</p>
      <PinInput
        errorKey={errorKey}
        disabled={busy}
        onComplete={async (pin) => {
          setBusy(true);
          try {
            await onPin(pin);
          } catch (err) {
            setMessage((err as Error).message);
            setErrorKey((k) => k + 1);
            setBusy(false);
          }
        }}
      />
      <p className={`pin-message ${message ? "show" : ""}`} role="alert">{message ?? " "}</p>
    </div>
  );
}

function DeleteAccount({ name, apple, hasPin, onDeleted }: { name: string; apple: boolean; hasPin: boolean; onDeleted: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const erased = "Your money, items, history, friends and questions are erased. This can't be undone.";
  const withApple = async () => {
    try {
      const got = await askApple((await api.appleNonce()).nonce);
      if (!got) return;
      await api.deleteAccount({ token: got.token, code: got.code });
      onDeleted();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <>
      <p>Delete <b>{name}</b> for good?</p>
      {apple && isApp ? (
        <>
          <p className="muted small">{erased}</p>
          <button className="btn apple" onClick={withApple}><AppleLogo />Confirm with Apple and delete</button>
          {error && <p className="error small">{error}</p>}
        </>
      ) : hasPin ? (
        <AskPin
          text={`${erased} Enter your PIN to delete.`}
          onPin={async (pin) => {
            await api.deleteAccount({ pin });
            onDeleted();
          }}
        />
      ) : (
        <p className="muted small">You sign in with Apple, so delete the account from the iPhone app, or email mindvaultinquiries@gmail.com.</p>
      )}
    </>
  );
}

/** Shown once to players from before PINs existed. */
export function CreatePinPrompt({ profile, onProfile }: { profile: Profile; onProfile: (p: Profile) => void }) {
  return (
    <div className="modal-backdrop">
      <div className="modal pin-prompt" role="dialog" aria-label="Create a PIN">
        <div className="signin-icon" aria-hidden>🔐</div>
        <h3>One quick thing, {profile.name}</h3>
        <p className="muted small">Create a 4-digit PIN so you can sign in as {profile.name} on your phone or any other device. Your progress is safe either way.</p>
        <PinSetup
          createHint="Pick 4 digits you'll remember."
          onDone={async (pin) => {
            onProfile(await api.setPin(pin));
            sfx.select();
          }}
        />
      </div>
    </div>
  );
}
