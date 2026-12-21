// Top-right ⚙ panel: sound, account (change PIN, sign out), about/credits.
import { useEffect, useState } from "react";
import type { Profile } from "../../shared/types.ts";
import { api } from "../lib/api.ts";
import { sfx } from "../lib/audio.ts";
import { PinSetup } from "./Pin.tsx";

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
        <button className="icon-btn" onClick={() => { sfx.click(); setOpen(true); }} aria-label="Settings" title="Settings">⚙</button>
      </div>
      {open && <SettingsPanel {...props} onClose={() => setOpen(false)} />}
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
  const [view, setView] = useState<"main" | "pin" | "signout">("main");
  const [done, setDone] = useState<string | null>(null);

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
          <h3>{view === "pin" ? "Change PIN" : view === "signout" ? "Sign out" : "Settings"}</h3>
          <button className="btn ghost small" onClick={onClose} aria-label="Close">✕</button>
        </header>

        {view === "main" && (
          <>
            <section className="setting-col">
              <b>Sound</b>
              <p className="muted small">Sound effects and tension music</p>
              <VolumeSlider muted={muted} onMuted={onMuted} />
            </section>

            {profile && (
              <section className="setting-group">
                <h4>Account</h4>
                <p className="muted small">
                  Signed in as <b>{profile.name}</b>. On another device, sign in with your name and PIN.
                </p>
                {done && <p className="ok-note small">{done}</p>}
                <button className="setting-action" onClick={() => { setDone(null); setView("pin"); }}>
                  <span>🔑 {profile.hasPin ? "Change PIN" : "Create a PIN"}</span>
                </button>
                <button className="setting-action" onClick={() => setView("signout")}>
                  <span>↩ Sign out of this device</span>
                </button>
              </section>
            )}

            <section className="setting-group about">
              <h4>About</h4>
              <p className="muted small">
                Mindvault, an all-or-nothing trivia ladder. Some questions come from the{" "}
                <a href="https://opentdb.com" target="_blank" rel="noreferrer">Open Trivia Database</a>, used under{" "}
                <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>.
              </p>
            </section>
          </>
        )}

        {view === "pin" && (
          <PinSetup
            createTitle="Choose a new PIN"
            createHint="Your other devices stay signed in."
            onDone={async (pin) => {
              onProfile(await api.setPin(pin));
              sfx.select();
              setDone("PIN updated.");
              setView("main");
            }}
          />
        )}

        {view === "signout" && profile && (
          <div className="signout">
            <p>Sign out of <b>{profile.name}</b> on this device?</p>
            <p className="muted small">Your progress stays saved. Sign back in any time with your name and PIN.</p>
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
