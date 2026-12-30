// Hover (or tap) someone's name or picture to see their card: a bigger look, rank, lifetime earnings,
// a few stats, and a button to add them as a friend. One card at a time, rendered by <PlayerCardHost>.
// A screen can add its own buttons for the card (the room host's "Remove from room") with useCardActions.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatMoney, formatMoneyShort, LADDER } from "../../shared/ladder.ts";
import type { PlayerCard as Card } from "../../shared/types.ts";
import { api } from "../lib/api.ts";
import { Avatar, Name, Title } from "./Cosmetics.tsx";
import { GiftPicker } from "./Gifts.tsx";
import { RankBadge } from "./RankBadge.tsx";

type Open = { id: string; anchor: DOMRect } | null;
let setOpenCard: ((o: Open) => void) | null = null;
let myId: string | null = null;
let openTimer = 0;
let closeTimer = 0;

/** An extra button a screen puts on player cards, e.g. the room host's kick. */
export interface CardAction {
  label: string;
  danger?: boolean;
  run: (id: string) => void;
}
let actionsFor: ((id: string) => CardAction[]) | null = null;

/** While mounted, cards get the buttons `fn` returns for that player. Pass a stable (memoized) function. */
export function useCardActions(fn: (id: string) => CardAction[]) {
  useEffect(() => {
    actionsFor = fn;
    return () => {
      if (actionsFor === fn) actionsFor = null;
    };
  }, [fn]);
}

const cancelClose = () => window.clearTimeout(closeTimer);
const scheduleClose = () => {
  window.clearTimeout(openTimer);
  cancelClose();
  closeTimer = window.setTimeout(() => setOpenCard?.(null), 220);
};
const show = (id: string, el: Element) => {
  if (!setOpenCard || id === myId) return;
  cancelClose();
  setOpenCard({ id, anchor: el.getBoundingClientRect() });
};

/** Props that make an element open `id`'s card: hover with a mouse, tap on touch (unless it's inside a button). */
export function cardTrigger(id: string | undefined) {
  if (!id) return {};
  return {
    onPointerEnter: (e: React.PointerEvent) => {
      if (e.pointerType !== "mouse" || !matchMedia("(hover: hover)").matches) return;
      const el = e.currentTarget;
      cancelClose();
      window.clearTimeout(openTimer);
      openTimer = window.setTimeout(() => show(id, el), 350);
    },
    onPointerLeave: (e: React.PointerEvent) => {
      if (e.pointerType === "mouse") scheduleClose();
    },
    onClick: (e: React.MouseEvent) => {
      if (matchMedia("(hover: hover)").matches && (e.nativeEvent as PointerEvent).pointerType === "mouse") return;
      if (e.currentTarget.parentElement?.closest("button, a, .clickable")) return; // taps there keep their own job
      e.stopPropagation();
      show(id, e.currentTarget);
    },
  };
}

const cache = new Map<string, { at: number; card: Card }>();

export function PlayerCardHost({ me, owner }: { me: string | null; owner?: boolean }) {
  const [giftTo, setGiftTo] = useState<{ id: string; name: string } | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [safety, setSafety] = useState<"closed" | "open" | "reported" | "blocked">("closed");
  const [sure, setSure] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    myId = me;
    setOpenCard = setOpen;
    return () => {
      setOpenCard = null;
    };
  }, [me]);

  // Load the card (a short cache keeps hovering around a list snappy).
  useEffect(() => {
    setError(null);
    setSafety("closed");
    setSure(false);
    if (!open) return setCard(null);
    const hit = cache.get(open.id);
    if (hit && Date.now() - hit.at < 30_000) return setCard(hit.card);
    setCard(null);
    let live = true;
    api
      .playerCard(open.id)
      .then((c) => {
        cache.set(c.id, { at: Date.now(), card: c });
        if (live) setCard(c);
      })
      .catch(() => live && setError("Couldn't load this player. Check your connection."));
    return () => {
      live = false;
    };
  }, [open]);

  // Sit below the name or picture (above if there's no room), kept inside the screen.
  useLayoutEffect(() => {
    if (!open || !ref.current) return setPos(null);
    const { width, height } = ref.current.getBoundingClientRect();
    const a = open.anchor;
    const left = Math.min(Math.max(8, a.left + a.width / 2 - width / 2), window.innerWidth - width - 8);
    const below = a.bottom + 8;
    const top = below + height > window.innerHeight - 8 && a.top - height - 8 > 8 ? a.top - height - 8 : Math.min(below, window.innerHeight - height - 8);
    setPos({ left, top: Math.max(8, top) });
  }, [open, card, safety]);

  // Scrolling, Escape, or tapping elsewhere closes it.
  useEffect(() => {
    if (!open) return;
    const close = (e?: Event) => !(e?.target instanceof Node && ref.current?.contains(e.target)) && setOpen(null);
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    // The dimmed backdrop closes on its own tap, so the tap can't fall through to what is underneath.
    const down = (e: PointerEvent) => !(e.target as HTMLElement).classList.contains("pcard-scrim") && close(e);
    // On touch a backdrop covers the page, and leftover scroll momentum must not shut the card.
    if (!matchMedia("(pointer: coarse)").matches) window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", key);
    window.addEventListener("pointerdown", down);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", key);
      window.removeEventListener("pointerdown", down);
    };
  }, [open]);

  const picker = giftTo && <GiftPicker to={giftTo} onClose={() => setGiftTo(null)} />;
  if (!open) return picker;

  const addFriend = async () => {
    if (!card) return;
    setBusy(true);
    setError(null);
    try {
      await api.friendRequestId(card.id);
      const next: Card = { ...card, relation: card.relation === "received" ? "friend" : "sent" };
      cache.set(card.id, { at: Date.now(), card: next });
      setCard(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send that.");
    } finally {
      setBusy(false);
    }
  };

  const safely = async (fn: () => Promise<unknown>, next: "reported" | "blocked") => {
    setError(null);
    try {
      await fn();
      cache.delete(open.id);
      setSafety(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't do that.");
    }
  };

  const touch = matchMedia("(pointer: coarse)").matches;
  const actions = card && card.relation !== "self" ? (actionsFor?.(card.id) ?? []) : [];
  const accuracy = card?.questionsAnswered ? Math.round((100 * card.questionsCorrect) / card.questionsAnswered) : null;

  return createPortal(
    <>
    {touch && <div className="pcard-scrim" onClick={() => setOpen(null)} />}
    <div
      ref={ref}
      className={`pcard ${touch ? "sheet" : ""}`}
      style={touch ? undefined : pos ? { left: pos.left, top: pos.top } : { visibility: "hidden", left: 0, top: 0 }}
      onPointerEnter={cancelClose}
      onPointerLeave={(e) => e.pointerType === "mouse" && scheduleClose()}
      role="dialog"
      aria-label={card ? `${card.name}'s card` : "Player card"}
    >
      {touch && <button className="btn ghost panel-x pcard-x" data-close onClick={() => setOpen(null)} aria-label="Close">✕</button>}
      {!card ? (
        <div className="pcard-loading">{error ?? "Loading…"}</div>
      ) : (
        <>
          <div className="pcard-head">
            <Avatar player={card} size={72} />
            <div className="pcard-who">
              <span className="pcard-name">
                <Name name={card.name} style={card.cosmetics.name} />
              </span>
              <Title id={card.cosmetics.title} />
            </div>
          </div>
          <RankBadge lifetime={card.lifetimeEarnings} ladder={false} />
          <div className="pcard-money">
            <span className="lifetime-label">Lifetime earnings</span>
            <span className="money">{formatMoney(card.lifetimeEarnings)}</span>
          </div>
          {card.millionaires > 0 && <div className="millionaire-badge">💎 {card.millionaires}× Millionaire</div>}
          <div className="pcard-stats">
            <Stat label="Runs" value={card.runsPlayed.toLocaleString()} />
            <Stat label="Accuracy" value={accuracy === null ? "—" : `${accuracy}%`} />
            <Stat label="Highest rung" value={card.highestRung ? formatMoneyShort(LADDER[card.highestRung - 1].prize) : "—"} />
            <Stat label="Lightning" value={card.bestLightningStreak ? `⚡ ${card.bestLightningStreak}` : "—"} />
            <Stat label="Road streak" value={card.roadStreak ? `🔥 ${card.roadStreak}` : "—"} />
            <Stat label="Passport" value={card.stamps ? `🛂 ${card.stamps}` : "—"} />
          </div>
          <p className="pcard-since">Playing since {new Date(card.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</p>
          {card.relation !== "self" && (
            <button className={`pcard-friend ${card.relation}`} disabled={busy || card.relation === "friend" || card.relation === "sent"} onClick={addFriend}>
              {card.relation === "friend" ? "✓ Friends" : card.relation === "sent" ? "Request sent" : card.relation === "received" ? "✓ Accept friend request" : "➕ Add friend"}
            </button>
          )}
          {owner && card.relation !== "self" && (
            <button
              className="pcard-action"
              onClick={() => {
                setGiftTo({ id: card.id, name: card.name });
                setOpen(null);
              }}
            >
              🎁 Gift
            </button>
          )}
          {actions.map((a) => (
            <button
              key={a.label}
              className={`pcard-action ${a.danger ? "danger" : ""}`}
              onClick={() => {
                a.run(card.id);
                setOpen(null);
              }}
            >
              {a.label}
            </button>
          ))}
          {card.relation !== "self" &&
            (safety === "closed" ? (
              <div className="pcard-safety">
                <button className="pcard-action" onClick={() => setSafety("open")}>⚑ Report</button>
                <button className="pcard-action danger" onClick={() => (sure ? void safely(() => api.block(card.id), "blocked") : setSure(true))}>{sure ? "Tap again to block" : "🚫 Block"}</button>
              </div>
            ) : safety === "blocked" ? (
              <p className="pcard-since">Blocked. Unblock them any time in Settings ⚙.</p>
            ) : (
              <>
                {safety === "reported" ? (
                  <p className="pcard-since">Report sent.</p>
                ) : (
                  ["Name", "Picture", "Behavior"].map((r) => (
                    <button key={r} className="pcard-action" onClick={() => safely(() => api.reportPlayer(card.id, r), "reported")}>
                      Report {r.toLowerCase()}
                    </button>
                  ))
                )}
                <button className="pcard-action danger" onClick={() => (sure ? void safely(() => api.block(card.id), "blocked") : setSure(true))}>{sure ? "Tap again to block" : "Block player"}</button>
              </>
            ))}
          {error && <p className="pcard-error">{error}</p>}
        </>
      )}
    </div>
    </>,
    document.body,
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="pcard-stat">
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}
