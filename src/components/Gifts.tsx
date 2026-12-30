// The owner's gift box (pick any item for a player) and the popup the player sees.
import { useState } from "react";
import { createPortal } from "react-dom";
import { ADMIN_CLASS, byRarity, CASES, COSMETIC_BY_ID, COSMETICS, RARITIES, type Cosmetic } from "../../shared/cosmetics.ts";
import type { Profile } from "../../shared/types.ts";
import { api } from "../lib/api.ts";
import { sfx } from "../lib/audio.ts";
import { ItemPreview } from "./Cosmetics.tsx";

const TABS = [
  ["frame", "Borders"],
  ["name", "Names"],
  ["title", "Titles"],
  ["icon", "Icons"],
  ["fx", "Win effects"],
  ["answer", "Answer effects"],
  ["drop", "Packs"],
  ["case", "Cases"],
] as const;
type TabId = (typeof TABS)[number][0];

/** A cosmetic, or a free case ("case:<id>"). */
function describe(id: string): { id: string; label: string; item: Cosmetic | null; art: string } | null {
  const item = COSMETIC_BY_ID.get(id);
  if (item) return { id, label: item.label, item, art: "" };
  const box = CASES.find((c) => `case:${c.id}` === id);
  return box ? { id, label: box.label, item: null, art: box.art } : null;
}

const listFor = (tab: TabId) =>
  tab === "case"
    ? CASES.map((c) => describe(`case:${c.id}`)!)
    : COSMETICS.filter((c) => c.slot === tab)
        .sort(byRarity)
        .map((c) => describe(c.id)!);

function Art({ thing, name }: { thing: NonNullable<ReturnType<typeof describe>>; name: string }) {
  return <span className="gift-thumb">{thing.item ? <ItemPreview item={thing.item} name={name} size={44} /> : <span className="preview-icon">{thing.art}</span>}</span>;
}

export function GiftPicker({ to, onClose }: { to: { id: string; name: string }; onClose: () => void }) {
  const [tab, setTab] = useState<TabId>("frame");
  const [pick, setPick] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = pick ? describe(pick) : null;

  const give = async () => {
    if (!chosen) return;
    setBusy(true);
    try {
      await api.gift(to.id, chosen.id);
      sfx.select();
      setNote(`Sent ${chosen.label} to ${to.name}.`);
      setPick(null);
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Couldn't send that.");
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="modal-backdrop gift-backdrop">
      <div className="modal gift-box" role="dialog" aria-label={`Gift for ${to.name}`}>
        <div className="gift-head">
          <h3>🎁 Gift for {to.name}</h3>
          <button className="btn ghost small panel-x" data-close onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="gift-tabs">
          {TABS.filter(([id]) => listFor(id).length).map(([id, label]) => (
            <button key={id} className={`chip ${tab === id ? "on" : ""}`} onClick={() => (setTab(id), setPick(null), setNote(null))}>
              {label}
            </button>
          ))}
        </div>
        <div className="gift-grid">
          {listFor(tab).map((t) => (
            <button key={t.id} className={`gift-item ${pick === t.id ? "on" : ""}`} onClick={() => (setPick(t.id), setNote(null))}>
              <Art thing={t} name={to.name} />
              <span className="gift-label">{t.label}</span>
              {t.item?.exclusive ? (
                <span className="gift-class admin">{ADMIN_CLASS}</span>
              ) : (
                t.item?.rarity && (
                  <span className="gift-class" style={{ color: RARITIES.find((r) => r.id === t.item!.rarity)!.color }}>
                    {t.item.rarity}
                  </span>
                )
              )}
            </button>
          ))}
        </div>
        {note && <p className="gift-note">{note}</p>}
        <button className="btn primary gift-send" disabled={!chosen || busy} onClick={() => void give()}>
          {chosen ? `Give ${chosen.label} to ${to.name}` : "Pick something"}
        </button>
      </div>
    </div>,
    document.body,
  );
}

export function GiftPopup({ profile, onDone }: { profile: Profile; onDone: () => void }) {
  const [done, setDone] = useState<number[]>([]);
  // An item this build doesn't know yet (the server is newer) waits, without holding up the others.
  const gift = profile.gifts?.find((g) => !done.includes(g.id) && describe(g.item));
  const thing = gift && describe(gift.item);
  if (!gift || !thing) return null;
  const wearable = thing.item && thing.item.slot !== "drop";

  const close = async (equip: boolean) => {
    sfx.select();
    setDone((d) => [...d, gift.id]);
    if (equip && wearable) await api.equip(thing.item!.slot, thing.id).catch(() => {});
    await api.giftsSeen([gift.id]).catch(() => {});
    onDone();
  };

  return createPortal(
    <div className="modal-backdrop gift-backdrop">
      <div className="modal gift-popup" role="dialog" aria-label="You got a gift">
        <h3>🎁 You got a gift!</h3>
        <Art thing={thing} name={profile.name} />
        <p className="gift-popup-name">{thing.label}</p>
        <p className="muted small">{wearable ? "It's in your locker." : thing.item ? "Added to your stash." : "A free case is waiting in your locker."}</p>
        {wearable && <button className="btn primary" onClick={() => void close(true)}>Wear it now</button>}
        <button className={`btn ${wearable ? "ghost" : "primary"}`} onClick={() => void close(false)}>Nice!</button>
      </div>
    </div>,
    document.body,
  );
}
