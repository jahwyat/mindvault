// 4-digit PIN entry and PIN creation (enter + confirm).
import { useEffect, useRef, useState } from "react";
import { sfx } from "../lib/audio.ts";
import { isApp } from "../lib/native.ts";
import { vibrate } from "../lib/fx.ts";

interface PinInputProps {
  onComplete: (pin: string) => void;
  /** Bump to clear the boxes and shake them (wrong PIN, mismatch). */
  errorKey?: number;
  disabled?: boolean;
  label?: string;
  keepOpen?: boolean;
}

/** Four boxes backed by one numeric input, so phones show the number pad and paste just works. */
export function PinInput({ onComplete, errorKey = 0, disabled, label = "4-digit PIN", keepOpen }: PinInputProps) {
  const [value, setValue] = useState("");
  const [focused, setFocused] = useState(false);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setValue("");
    if (errorKey) vibrate([60, 40, 60]);
    if (errorKey) ref.current?.focus();
  }, [errorKey]);

  const change = (raw: string) => {
    const v = raw.replace(/\D/g, "").slice(0, 4);
    if (v.length > value.length) sfx.click();
    setValue(v);
    if (v.length === 4) onComplete(v);
  };

  return (
    <div key={errorKey} className={`pin ${errorKey ? "pin-error" : ""} ${disabled ? "pin-disabled" : ""}`} onClick={() => ref.current?.focus()}>
      <input
        ref={ref}
        className="pin-input"
        value={value}
        onChange={(e) => change(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        maxLength={4}
        disabled={disabled}
        aria-label={label}
        // In the app the number pad waits for a tap, except when typing carries on into the confirm step.
        autoFocus={!isApp || keepOpen}
      />
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={`pin-cell ${i < value.length ? "filled" : ""} ${focused && i === Math.min(value.length, 3) && value.length < 4 ? "active" : ""}`}>
          {i < value.length && <span className="pin-dot" />}
        </span>
      ))}
    </div>
  );
}

interface PinSetupProps {
  /** Save the PIN; throw to show an error. */
  onDone: (pin: string) => Promise<void>;
  createTitle?: string;
  createHint?: string;
}

/** Create a PIN: type it, then type it again to confirm. */
export function PinSetup({ onDone, createTitle = "Create a 4-digit PIN", createHint = "You'll use it with your name to sign in on any device." }: PinSetupProps) {
  const [first, setFirst] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const complete = async (pin: string) => {
    if (first === null) {
      setFirst(pin);
      setMessage(null);
      return;
    }
    if (pin !== first) {
      setFirst(null);
      setMessage("Those didn't match. Let's try again.");
      setErrorKey((k) => k + 1);
      return;
    }
    setBusy(true);
    try {
      await onDone(pin);
    } catch (e) {
      setFirst(null);
      setMessage((e as Error).message);
      setErrorKey((k) => k + 1);
      setBusy(false);
    }
  };

  return (
    <div className="pin-setup">
      <div className="pin-steps" aria-hidden>
        <span className={first === null ? "on" : "done"} />
        <span className={first !== null ? "on" : ""} />
      </div>
      <label className="pin-title">{first === null ? createTitle : "Type it once more"}</label>
      <p className="muted small pin-hint">{first === null ? createHint : "Just to make sure."}</p>
      <PinInput key={first === null ? "create" : "confirm"} onComplete={complete} errorKey={errorKey} disabled={busy} keepOpen={first !== null} />
      <p className={`pin-message ${message ? "show" : ""}`} role="alert">{message ?? " "}</p>
      {first !== null && !busy && (
        <button type="button" className="linklike" onClick={() => setFirst(null)}>Start over</button>
      )}
    </div>
  );
}
