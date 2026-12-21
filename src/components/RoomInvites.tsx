// Cards on the main menu when a friend invites you to their co-op room.
import { useEffect, useState } from "react";
import type { RoomInvite } from "../../shared/coop.ts";
import { api } from "../lib/api.ts";
import { sfx } from "../lib/audio.ts";

export function RoomInvites({ onJoin }: { onJoin: (code: string) => void }) {
  const [invites, setInvites] = useState<RoomInvite[]>([]);
  useEffect(() => {
    let alive = true;
    let seen = 0;
    const load = () =>
      api.invites().then(
        (list) => {
          if (!alive) return;
          if (list.length > seen) sfx.select();
          seen = list.length;
          setInvites(list);
        },
        () => {},
      );
    load();
    const t = setInterval(load, 6000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  if (!invites.length) return null;
  return (
    <div className="room-invites" role="status">
      {invites.map((i) => (
        <div key={i.code} className="room-invite">
          <span>
            🎮 <b>{i.from}</b> invited you to {i.playing ? "their game (mid-run, you'll jump right in)" : "play co-op"}
          </span>
          <button className="btn small play" onClick={() => onJoin(i.code)}>Join</button>
          <button
            className="btn small ghost"
            aria-label="Dismiss"
            onClick={() => {
              void api.dismissInvite(i.code);
              setInvites((xs) => xs.filter((x) => x.code !== i.code));
            }}
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}
