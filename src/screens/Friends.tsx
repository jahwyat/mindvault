import { useEffect, useRef, useState } from "react";
import { LADDER, formatMoneyShort } from "../../shared/ladder.ts";
import type { RoomListing } from "../../shared/coop.ts";
import { api } from "../lib/api.ts";
import { Avatar, Name } from "../components/Cosmetics.tsx";
import { sfx } from "../lib/audio.ts";
import { useKeys } from "../lib/hooks.ts";

interface Props {
  selected: string[];
  onEnterRoom: (code: string) => void;
  onBack: () => void;
}

export function Friends({ selected, onEnterRoom, onBack, embedded = false }: Props & { embedded?: boolean }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useKeys((k) => (k === "escape" && !embedded ? (onBack(), true) : undefined), [embedded]);

  const create = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await api.createRoom(selected);
      sfx.select();
      onEnterRoom(r.code);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const join = async (e: React.FormEvent) => {
    e.preventDefault();
    const c = code.trim().toUpperCase();
    if (c.length !== 4 || busy) return;
    setBusy(true);
    try {
      await api.roomExists(c);
      sfx.select();
      onEnterRoom(c);
    } catch {
      setError(`No room called ${c}. Check the code with your host.`);
      setBusy(false);
    }
  };

  // Inside "Play with friends": just the controls, laid out to fit its co-op card.
  if (embedded)
    return (
      <div className="coop-body">
        <button className="btn play coop-create" onClick={create} disabled={busy}>
          CREATE A ROOM
        </button>
        <p className="muted small coop-note">You'll get a code and a link to send your friends.</p>
        <form onSubmit={join} className="join-form">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4))}
            placeholder="CODE"
            aria-label="Room code"
            autoCapitalize="characters"
          />
          <button className="btn primary" disabled={code.length !== 4 || busy}>Join</button>
        </form>
        {error && <p className="error">{error}</p>}
        <OpenRooms onEnterRoom={onEnterRoom} />
      </div>
    );

  return (
    <div className="screen center friends">
      {!embedded && (
        <header className="screen-head wide">
          <button className="btn ghost" data-back onClick={onBack}>← Back</button>
          <h2>Play with friends</h2>
          <span />
        </header>
      )}
      <p className="muted friends-blurb">One ladder, one team, one shared clock. The first person to click answers for everybody. One wrong answer and nobody gets the ladder money.</p>

      <div className="friends-options">
        <section className="friends-card">
          <h3>Host a room</h3>
          <p className="muted small">You'll get a code and an invite link to send your friends.</p>
          <button className="btn play" onClick={create} disabled={busy}>
            <span>CREATE ROOM</span>
          </button>
        </section>
        <div className="friends-or">or</div>
        <section className="friends-card">
          <h3>Join a room</h3>
          <form onSubmit={join} className="join-form">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4))}
              placeholder="ABCD"
              aria-label="Room code"
              autoCapitalize="characters"
            />
            <button className="btn primary" disabled={code.length !== 4 || busy}>Join</button>
          </form>
        </section>
      </div>
      {error && <p className="error">{error}</p>}

      <OpenRooms onEnterRoom={onEnterRoom} />
    </div>
  );
}

// ---------------------------------------------------------------- open rooms

function OpenRooms({ onEnterRoom }: { onEnterRoom: (code: string) => void }) {
  const [rooms, setRooms] = useState<RoomListing[] | null>(null);
  const [asking, setAsking] = useState<{ code: string; host: string; status: "pending" | "denied" | "gone" } | null>(null);
  const askingRef = useRef(asking);
  askingRef.current = asking;

  // Refresh the list every few seconds while it's on screen.
  useEffect(() => {
    let alive = true;
    const load = () => api.openRooms().then((r) => alive && setRooms(r), () => alive && setRooms((x) => x ?? []));
    load();
    const t = setInterval(load, 3000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  // While a request is pending, check whether someone let us in.
  useEffect(() => {
    if (asking?.status !== "pending") return;
    const t = setInterval(async () => {
      const a = askingRef.current;
      if (!a) return;
      const { status } = await api.joinStatus(a.code).catch(() => ({ status: "gone" as const }));
      if (status === "accepted") {
        sfx.select();
        onEnterRoom(a.code);
      } else if (status !== "pending") setAsking({ ...a, status });
    }, 1200);
    return () => clearInterval(t);
  }, [asking?.status, onEnterRoom]);

  // Leaving the screen withdraws a pending request.
  useEffect(() => () => void (askingRef.current?.status === "pending" && api.cancelJoin(askingRef.current.code).catch(() => {})), []);

  const ask = async (r: RoomListing) => {
    if (r.youreIn) return onEnterRoom(r.code);
    sfx.click();
    try {
      const { status } = await api.requestJoin(r.code);
      if (status === "accepted") return onEnterRoom(r.code);
      setAsking({ code: r.code, host: r.host.name, status: "pending" });
    } catch (e) {
      setAsking({ code: r.code, host: r.host.name, status: "gone" });
      void e;
    }
  };
  const cancel = () => {
    if (asking?.status === "pending") void api.cancelJoin(asking.code).catch(() => {});
    setAsking(null);
  };

  return (
    <section className="open-rooms">
      <h3>Open rooms</h3>
      {asking && (
        <div className={`asking ${asking.status}`} role="status">
          {asking.status === "pending" ? (
            <>
              <span className="spinner small" /> Asking to join {asking.host}'s room. Waiting for someone to let you in…
            </>
          ) : asking.status === "denied" ? (
            <>They didn't let you in this time.</>
          ) : (
            <>That request expired or the room closed.</>
          )}
          <button className="btn small ghost" onClick={cancel}>{asking.status === "pending" ? "Cancel" : "OK"}</button>
        </div>
      )}
      {!rooms ? (
        <div className="spinner" />
      ) : rooms.length === 0 ? (
        <p className="muted small">No rooms open right now. Host one and it'll show up here for others.</p>
      ) : (
        <ul className="room-list">
          {rooms.map((r) => (
            <li key={r.code} className={`room-row ${r.phase}`}>
              <div className="room-row-who">
                <Avatar player={r.host} size={36} />
                <div>
                  <div className="room-row-host"><Name name={r.host.name} style={r.host.cosmetics.name} id={r.host.id} />'s room</div>
                  <div className="room-row-status">
                    {r.phase === "lobby" ? "Waiting for players" : r.phase === "playing" ? `Mid-run · Q${r.cleared + 1} for ${formatMoneyShort(LADDER[Math.min(r.cleared, LADDER.length - 1)].prize)}` : "Between runs"}
                    {" · "}
                    {r.players.length}/{r.max} players
                  </div>
                </div>
              </div>
              <div className="room-row-players" aria-label="Players">
                {r.players.slice(0, 6).map((p) => <Avatar key={p.id} player={p} size={26} />)}
              </div>
              <button className={`btn small ${r.youreIn ? "" : "primary"}`} disabled={asking?.status === "pending"} onClick={() => void ask(r)}>
                {r.youreIn ? "Rejoin" : "Ask to join"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
