// Asked once on the iPhone, after signing in: invites and daily reminders, yes or no.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Profile } from "../../shared/types.ts";
import { sfx } from "../lib/audio.ts";
import { keep, kept, setReminder } from "../lib/native.ts";
import { registerPush } from "../lib/push.ts";

export function NotifyPrompt({ profile }: { profile: Profile }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    void kept("notify").then((v) => setShow(v === null));
  }, []);
  if (!show) return null;

  const answer = async (yes: boolean) => {
    sfx.click();
    setShow(false);
    keep("notify", yes ? "yes" : "no");
    // Apple's own prompt follows a yes. If they turn that down there's nothing more to do.
    await setReminder(yes, profile).catch(() => {});
    await registerPush(yes);
  };

  return createPortal(
    <div className="modal-backdrop">
      <div className="modal notify-prompt" role="dialog" aria-label="Turn on notifications">
        <div className="notify-bell" aria-hidden>🔔</div>
        <h3>Turn on notifications?</h3>
        <p>
          <b>You'll see when friends invite you to play.</b> You'll also get a nudge to keep your daily streaks going.
        </p>
        <button className="btn play" onClick={() => void answer(true)}>TURN ON</button>
        <button className="btn ghost" onClick={() => void answer(false)}>No thanks</button>
      </div>
    </div>,
    document.body,
  );
}
