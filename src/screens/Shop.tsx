import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ADMIN_CLASS, byRarity, classOf, CASES, COSMETIC_BY_ID, RARITIES, caseItems, type CaseResult, type Cosmetic, type Rarity, type ShopState, type Slot } from "../../shared/cosmetics.ts";
import { formatMoney, formatMoneyShort } from "../../shared/ladder.ts";
import type { Profile } from "../../shared/types.ts";
import type { Equipped } from "../../shared/cosmetics.ts";

export type Me = { id: string; name: string; cosmetics: Equipped };
import { api } from "../lib/api.ts";
import { sfx } from "../lib/audio.ts";
import { burst } from "../lib/confetti.ts";
import { useKeys } from "../lib/hooks.ts";
import { Avatar, ItemPreview, Name, Title } from "../components/Cosmetics.tsx";
import { kindOf } from "../../shared/cosmetics.ts";
import { playWinEffect } from "../lib/confetti.ts";
import { LIFELINES, type LifelineId } from "../../shared/lifelines.ts";

export type Tab = "cases" | "lifelines" | "locker";

interface Props {
  profile: Profile;
  onBack: () => void;
  initialTab?: Tab;
  /** "locker" = the player's own stuff (from the main menu); "shop" = buying things. */
  mode?: "shop" | "locker";
  /** From the locker's empty state: go buy cases. */
  onShop?: () => void;
  /** Opened over another screen (the Play page, a co-op lobby): Cases, Lifelines and Locker as tabs, keys stay here. */
  overlay?: boolean;
}

const RARITY = Object.fromEntries(RARITIES.map((r, i) => [r.id, { ...r, tier: i }])) as Record<Rarity, (typeof RARITIES)[number] & { tier: number }>;

const LOCKER_SLOTS: [Slot, string, string][] = [
  ["frame", "⭕", "Borders"],
  ["name", "🔤", "Names"],
  ["title", "🏷️", "Titles"],
  ["fx", "🎆", "Win"],
  ["answer", "⚡", "Answer"],
  ["icon", "🙂", "Icons"],
];
/** The tab last looked at, so coming back lands on it. */
let lockerSlot: Slot = "frame";

/** The last shop seen, per player: shown at once while the fresh one loads. */
const lastShop = new Map<string, ShopState>();

export function Shop({ profile, onBack, initialTab = "cases", mode = "shop", onShop, overlay = false }: Props) {
  const [tab, setTab] = useState<Tab>(mode === "locker" ? "locker" : initialTab);
  const [shop, setShop] = useState<ShopState | null>(() => lastShop.get(profile.id) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState<CaseResult | null>(null);
  const [inspecting, setInspecting] = useState<Cosmetic | null>(null);
  const [viewingCase, setViewingCase] = useState<string | null>(null);

  useEffect(() => {
    api.shop().then(setShop, (e) => setError((e as Error).message));
  }, []);
  useEffect(() => {
    if (shop) lastShop.set(profile.id, shop);
  }, [shop, profile.id]);
  useKeys((k) => {
    if (k !== "escape" || opening || inspecting) return;
    if (viewingCase) return setViewingCase(null), true; // step out of a case first
    return onBack(), true;
  }, [opening, inspecting, viewingCase], overlay);

  const run = async (fn: () => Promise<ShopState>) => {
    setBusy(true);
    setError(null);
    try {
      setShop(await fn());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const equip = (item: Cosmetic, on: boolean) => {
    sfx.click();
    void run(() => api.equip(item.slot, on ? item.id : null));
  };
  const openCase = async (caseId: string, free = false) => {
    sfx.select();
    setBusy(true);
    setError(null);
    try {
      const r = await api.openCase(caseId, free);
      // The reel shows the money leaving first; the prize (or refund) lands when it stops.
      if (!free) setShop((s) => s && { ...s, balance: s.balance - CASES.find((c) => c.id === caseId)!.price });
      setOpening(r);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const me = { id: profile.id, name: profile.name, cosmetics: shop?.equipped ?? profile.cosmetics };
  const freeLeft = shop ? Object.values(shop.freeCases).reduce((s, n) => s + (n ?? 0), 0) : profile.freeCases;

  return (
    <div className="screen shop">
      <header className={`shop-head ${tab === "locker" ? "locker-head" : ""}`}>
        <button className={`btn ghost ${overlay ? "small shop-close" : ""}`} data-back onClick={onBack} aria-label={overlay ? "Close" : undefined}>{overlay ? "✕" : "← Back"}</button>
        {tab === "locker" ? (
          <div className="shop-me">{mode === "locker" && <h2 className="locker-title">🎒 Locker</h2>}</div>
        ) : (
          <div className="shop-me">
            <Avatar player={me} size={40} />
            <div>
              <div className="shop-me-name"><Name name={profile.name} style={me.cosmetics.name} /> <Title id={me.cosmetics.title} /></div>
              <div className="muted small">How everyone sees you</div>
            </div>
          </div>
        )}
        <div className="balance" title="Spendable balance. Lifetime earnings never go down when you spend.">
          <span className="balance-label">Balance</span>
          <span className="money">{shop ? formatMoney(shop.balance) : "…"}</span>
        </div>
      </header>

      {mode !== "locker" && (
        <nav className="tabs" role="tablist">
          {(overlay ? ["cases", "lifelines", "locker"] : ["cases", "lifelines"] as Tab[]).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={`tab ${tab === t ? "on" : ""}`} onClick={() => { sfx.click(); setTab(t as Tab); }}>
              {t === "cases" ? "🧰 Cases" : t === "lifelines" ? "🛟 Lifelines" : "🎒 Locker"}
              {t === "locker" && freeLeft > 0 && <span className="badge">{freeLeft}</span>}
            </button>
          ))}
        </nav>
      )}

      {error && <p className="shop-error" role="alert">{error}</p>}

      {!shop ? (
        <div className="spinner" />
      ) : tab === "lifelines" ? (
        <LifelinesTab
          shop={shop}
          busy={busy}
          onBuy={(kind, qty) => {
            sfx.select();
            void run(async () => {
              const s = await api.buyLifeline(kind, qty);
              sfx.coin();
              return s;
            });
          }}
        />
      ) : tab === "cases" ? (
        <CasesTab shop={shop} me={me} busy={busy} onOpen={openCase} onInspect={setInspecting} viewing={viewingCase} setViewing={setViewingCase} />
      ) : (
        <>
          <Locker onInspect={setInspecting} shop={shop} me={me} name={profile.name} busy={busy} onEquip={equip} onOpenFree={(id) => void openCase(id, true)} onShop={onShop ?? (() => setTab("cases"))} />
        </>
      )}

      {inspecting &&
        createPortal(
          <Inspect
            item={inspecting}
            me={me}
            owned={!!shop?.owned.includes(inspecting.id)}
            equipped={shop?.equipped[inspecting.slot] === inspecting.id}
            onEquip={() => void run(() => api.equip(inspecting.slot, inspecting.id))}
            onClose={() => setInspecting(null)}
          />,
          document.body,
        )}
      {opening &&
        createPortal(
          <CaseOpening
            result={opening}
            onInspect={setInspecting}
            me={me}
            name={profile.name}
            onDone={() => setShop(opening.shop)}
            onEquip={() => void run(() => api.equip(opening.item.slot, opening.item.id))}
            onAgain={(id, free) => {
              setOpening(null);
              void openCase(id, free);
            }}
            freeLeft={opening.shop.freeCases[opening.caseId] ?? 0}
            canAfford={opening.shop.balance >= CASES.find((c) => c.id === opening.caseId)!.price}
            onClose={() => setOpening(null)}
          />,
          document.body,
        )}
    </div>
  );
}

/** Hash a string to a number, for a shuffle that comes out the same on every visit. */
const seed = (id: string) => [...id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);

/**
 * A case's contents as the shelf shows them: lowest tier first, and within a tier the items shuffled so the same kind
 * never sits side by side where it can be avoided (no row of outlines, then a row of titles). Golds stay hidden.
 */
function showcase(items: Cosmetic[]): Cosmetic[] {
  const out: Cosmetic[] = [];
  for (const r of RARITIES) {
    if (r.id === "gold") continue;
    const groups = new Map<string, Cosmetic[]>();
    for (const i of items.filter((x) => x.rarity === r.id).sort((a, b) => seed(a.id) - seed(b.id))) {
      const k = kindOf(i);
      groups.set(k, [...(groups.get(k) ?? []), i]);
    }
    let last = "";
    while (groups.size) {
      // take from the biggest pile that isn't the kind we just placed
      const [k, pile] = [...groups].filter(([k]) => k !== last).sort((a, b) => b[1].length - a[1].length || seed(a[0]) - seed(b[0]))[0] ?? [...groups][0];
      out.push(pile.shift()!);
      if (!pile.length) groups.delete(k);
      last = k;
    }
  }
  return out;
}

function CasesTab({ shop, me, busy, onOpen, onInspect, viewing, setViewing }: { shop: ShopState; me: Me; busy: boolean; onInspect: (i: Cosmetic) => void; onOpen: (id: string, free?: boolean) => void; viewing: string | null; setViewing: (id: string | null) => void }) {
  // Like CS2: the shelf shows just the cases; click one to see what's inside and open it.
  const c = CASES.find((x) => x.id === viewing);

  if (!c)
    return (
      <div className="shop-body">
        <div className="case-shelf">
          {CASES.map((x) => {
            const free = shop.freeCases[x.id] ?? 0;
            return (
              <button key={x.id} className={`case-tile case-${x.id}`} onClick={() => { sfx.click(); setViewing(x.id); }}>
                {free > 0 && <span className="badge">+{free} free</span>}
                <span className="case-tile-art" aria-hidden>{x.art}</span>
                <span className="case-tile-name">{x.label}</span>
                <span className="case-tile-price money">{formatMoney(x.price)}</span>
              </button>
            );
          })}
        </div>
      </div>
    );

  const short = c.price - shop.balance;
  const free = shop.freeCases[c.id] ?? 0;
  const items = showcase(caseItems(c.id));
  return (
    <div className="shop-body">
      <button className="btn ghost small case-back" data-back onClick={() => setViewing(null)}>← All cases</button>
      <section className={`case-card case-${c.id}`}>
        <div className="case-art" aria-hidden>{c.art}</div>
        <div className="case-info">
          <h3>{c.label}</h3>
          <p className="muted small">{c.blurb} Duplicates pay cash back.</p>
          <div className="case-buttons">
            {free > 0 && (
              <button className="btn play free-btn" disabled={busy} onClick={() => onOpen(c.id, true)}>
                🎁 Open free ({free})
              </button>
            )}
            <button className="btn primary open-btn" disabled={busy || short > 0} onClick={() => onOpen(c.id)}>
              {short > 0 ? `${formatMoney(short)} more to open` : `Open for ${formatMoney(c.price)}`}
            </button>
          </div>
        </div>
      </section>
      <section className="case-contents">
        <h3>Contains one of these items</h3>
        <div className="contents-grid">
          {items.map((i) => (
            <button
              key={i.id}
              className={`content-card ${shop.owned.includes(i.id) ? "owned" : ""}`}
              style={{ "--r": RARITY[i.rarity!].color } as React.CSSProperties}
              title={`${kindOf(i)}: ${i.label}. Tap to inspect.`}
              onClick={() => onInspect(i)}
            >
              <span className="content-preview"><ItemPreview item={i} name={i.label} player={me} size={46} /></span>
              <span className="content-kind">{kindOf(i)}</span>
              <span className="content-label">{i.label}</span>
            </button>
          ))}
          <div className="content-card mystery" style={{ "--r": RARITY.gold.color } as React.CSSProperties} title="Something exceedingly rare. You won't know until you pull one.">
            <span className="content-preview mystery-star">★</span>
            <span className="content-kind">???</span>
            <span className="content-label">Exceedingly rare special item</span>
          </div>
        </div>
        <p className="muted small">Odds: {RARITIES.map((r) => `${r.label} ${r.odds}%`).join(" · ")}. Cases cost in-game money only; nothing here can be bought with real money.</p>
        <p className="muted small">Pulled a duplicate? You get cash back, more the rarer it is. Lifeline packs and cash never count as duplicates. Every roll happens on the server, so nobody can rig it.</p>
      </section>
    </div>
  );
}

function Locker({ shop, me, name, busy, onEquip, onShop, onInspect, onOpenFree }: { shop: ShopState; me: Me; name: string; onInspect: (i: Cosmetic) => void; busy: boolean; onEquip: (i: Cosmetic, on: boolean) => void; onShop: () => void; onOpenFree: (caseId: string) => void }) {
  const [picked, setPicked] = useState<Slot>(lockerSlot);
  const owned = shop.owned.map((id) => COSMETIC_BY_ID.get(id)).filter((c): c is Cosmetic => !!c).sort(byRarity);
  const anything = owned.length || Object.values(shop.freeCases).some((n) => n > 0) || Object.values(shop.lifelines).some((n) => (n ?? 0) > 0);
  if (!anything)
    return (
      <div className="shop-body center-text">
        <div className="broke">
          <div className="broke-emoji" aria-hidden>🪹</div>
          <h3>You don't have shit to your name!</h3>
          <p className="muted">Try your luck on some cases.</p>
          <button className="btn primary" onClick={onShop}>🧰 Go open a case</button>
        </div>
      </div>
    );
  if (!owned.length)
    return (
      <div className="shop-body">
        <FreeCases shop={shop} busy={busy} onOpen={onOpenFree} />
        <OwnedLifelines shop={shop} />
        <p className="muted small">No cosmetics yet. Cases have them.</p>
      </div>
    );

  const slots = LOCKER_SLOTS.filter(([s]) => owned.some((c) => c.slot === s));
  const slot = slots.some(([s]) => s === picked) ? picked : slots[0][0];
  const banner = slots.find(([s]) => s === slot)!;
  const list = owned.filter((c) => c.slot === slot);
  const equippedIn = (s: Slot) => owned.find((c) => c.slot === s && shop.equipped[s] === c.id);
  const worn = equippedIn(slot);
  const gift = CASES.find((c) => (shop.freeCases[c.id] ?? 0) > 0);
  const gifts = Object.values(shop.freeCases).reduce((sum, n) => sum + (n ?? 0), 0);
  const open = (s: Slot) => {
    sfx.click();
    lockerSlot = s;
    setPicked(s);
  };

  return (
    <div className="shop-body locker">
      <section className="look" aria-label="What you're wearing">
        <div className="look-me">
          <Avatar player={me} size={78} />
          <div className="look-id">
            <span className="look-kicker">Your look</span>
            <span className={`look-name ${name.length > 14 ? "xlong" : name.length > 7 ? "long" : ""}`}><Name name={name} style={me.cosmetics.name} /></span>
            <Title id={me.cosmetics.title} />
          </div>
          {gift && (
            <button className="look-gift" disabled={busy} onClick={() => onOpenFree(gift.id)} aria-label={`Open a free ${gift.label}, ${gifts} waiting`}>
              <span aria-hidden>{gift.art}</span>
              <b>Open</b>
              <i>{gifts}</i>
            </button>
          )}
        </div>
        {LIFELINES.some((l) => (shop.lifelines[l.id] ?? 0) > 0) && (
          <ul className="look-lifelines" aria-label="Your lifelines">
            {LIFELINES.map((l) => (
              <li key={l.id} className={shop.lifelines[l.id] ? "" : "none"} title={`${l.label}: ${l.blurb}`} aria-label={`${l.label}: ${shop.lifelines[l.id] ?? 0}`}>
                <span aria-hidden>{l.icon}</span>
                {shop.lifelines[l.id] ?? 0}
              </li>
            ))}
          </ul>
        )}
        <div className="look-slots" role="tablist" style={{ "--n": slots.length } as React.CSSProperties}>
          {slots.map(([s, icon, label]) => {
            const item = equippedIn(s);
            const k = item && classOf(item);
            return (
              <button key={s} role="tab" aria-selected={s === slot} aria-label={`${label}: ${item?.label ?? "nothing"}`} className={`look-slot ${s === slot ? "on" : ""}`} style={{ "--r": k?.color ?? "#6b6890" } as React.CSSProperties} onClick={() => open(s)}>
                <span className="look-slot-art">
                  {!item ? <i aria-hidden>{icon}</i> : s === "name" ? <Name name="Aa" style={item.id} /> : s === "title" ? <i aria-hidden>{icon}</i> : <ItemPreview item={item} name={name} player={me} size={34} />}
                </span>
                <span className="look-slot-label">{label}</span>
              </button>
            );
          })}
        </div>
      </section>

      <header className={`locker-banner ${worn && classOf(worn)?.id === "admin" ? "admin" : ""}`} style={{ "--r": (worn && classOf(worn)?.color) ?? "#8b5cf6" } as React.CSSProperties}>
        <div className="locker-banner-text">
          <h3>{banner[2]}</h3>
          <p>{worn ? <>Active: <b>{worn.label}</b></> : "Active: none. Tap one to wear it."}</p>
        </div>
        {worn && (slot === "fx" || slot === "answer") && (
          <button className="btn small" onClick={() => playWinEffect(worn.id, null, 1.2)} aria-label={`Play ${worn.label}`}>▶ Play</button>
        )}
        <span className="locker-banner-count">{list.length}<small>owned</small></span>
      </header>

      <div className={`locker-grid slot-${slot}`}>
        {list.map((item) => {
          const on = worn?.id === item.id;
          const k = classOf(item);
          return (
            <div key={item.id} className={`locker-tile ${on ? "is-on" : ""} ${k ? `r-${k.id}` : ""}`} style={{ "--r": k?.color ?? "#6b6890" } as React.CSSProperties}>
              <button className="locker-wear" disabled={busy} aria-pressed={on} aria-label={`${on ? "Take off" : "Wear"} ${item.label}`} onClick={() => onEquip(item, !on)}>
                <span className="locker-art">
                  <ItemPreview item={item} name={name} player={me} />
                </span>
                <span className="locker-label">{item.label}</span>
                {k && <span className="locker-class">{k.label}</span>}
              </button>
              <button className="locker-look" onClick={() => onInspect(item)} aria-label={`Look closer at ${item.label}`}>🔍</button>
              {on && <span className="locker-on" aria-hidden>✓</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the spin

const CELL = 132; // item width + gap, must match .reel-item in CSS
const SPIN_MS = 6200;

export function CaseOpening({
  result,
  me,
  name,
  canAfford,
  freeLeft,
  onInspect,
  onDone,
  onEquip,
  onAgain,
  onClose,
}: {
  result: CaseResult;
  onInspect: (i: Cosmetic) => void;
  me: Me;
  name: string;
  canAfford: boolean;
  /** Free ones of this case still in the locker: "Open another" uses those first. */
  freeLeft: number;
  onDone: () => void;
  onEquip: () => void;
  onAgain: (caseId: string, free: boolean) => void;
  onClose: () => void;
}) {
  const windowRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const [done, setDone] = useState(false);
  const [equipped, setEquipped] = useState(false);
  const r = RARITY[result.rarity];

  useLayoutEffect(() => {
    const win = windowRef.current!;
    const strip = stripRef.current!;
    // Land somewhere inside the prize cell, not dead centre, like the real thing.
    const jitter = (Math.random() - 0.5) * (CELL - 30);
    const target = result.prizeIndex * CELL + CELL / 2 - win.clientWidth / 2 + jitter;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = reduced ? 400 : SPIN_MS;
    const start = performance.now();
    let lastCell = 0;
    let raf = 0;
    const ease = (t: number) => 1 - Math.pow(1 - t, 4);
    const frame = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const x = target * ease(t);
      strip.style.transform = `translateX(${-x}px)`;
      const cell = Math.floor((x + win.clientWidth / 2) / CELL);
      if (cell !== lastCell) {
        lastCell = cell;
        sfx.reelTick(1 - t);
      }
      if (t < 1) raf = requestAnimationFrame(frame);
      else {
        setDone(true);
        sfx.unbox(r.tier);
        if (result.item.slot === "fx" || result.item.slot === "answer") setTimeout(() => playWinEffect(result.item.id, null, 1.2), 300);
        if (r.tier >= 3) burst(r.tier === 4 ? 3 : 1.5, r.tier === 4);
        onDone();
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useKeys((k) => {
    if (!done) return;
    if (k === "enter" && freeLeft > 0) return onAgain(result.caseId, true), true;
    if (k === "escape" || k === "enter") return onClose(), true;
  }, [done, freeLeft], true);

  return (
    <div className="case-modal" role="dialog" aria-label="Opening case">
      <div className="case-panel">
        <div className="reel-window" ref={windowRef}>
          <div className="reel-strip" ref={stripRef}>
            {result.reel.map((id, i) => {
              const item = COSMETIC_BY_ID.get(id)!;
              const rr = RARITY[item.rarity!];
              return (
                <div key={i} title={`${kindOf(item)}: ${item.label}`} className={`reel-item ${done && i === result.prizeIndex ? "won" : ""}`} style={{ "--r": rr.color } as React.CSSProperties}>
                  <div className="reel-preview"><ItemPreview item={item} name={item.slot === "name" ? item.label : name} player={me} size={64} /></div>
                  <div className="reel-label">{item.label}</div>
                </div>
              );
            })}
          </div>
          <div className="reel-marker" aria-hidden />
        </div>

        <div className={`unbox ${done ? "show" : ""}`} style={{ "--r": r.color } as React.CSSProperties}>
          {done && (
            <>
              <div className="unbox-rarity">{r.label}{r.id === "gold" ? " ★ Exceedingly rare" : ""}</div>
              <div className="unbox-item">
                <ItemPreview item={result.item} name={result.item.slot === "name" ? name : result.item.label} player={me} size={96} />
              </div>
              <div className="unbox-name">{result.item.label}</div>
              <div className="content-kind">{kindOf(result.item)}</div>
              {result.item.grant?.cash ? (
                <p className="muted"><b className="money">+{formatMoney(result.item.grant.cash)}</b> added to your balance!</p>
              ) : result.item.grant ? (
                <p className="muted">Added to your lifelines. Use them in your next run.</p>
              ) : result.duplicate ? (
                <p className="muted">Already had it: <b className="money">+{formatMoney(result.refund)}</b> back.</p>
              ) : (
                <p className="muted">New! It's in your locker.</p>
              )}
              <div className="unbox-actions">
                <button className="btn ghost" onClick={() => onInspect(result.item)}>🔍 Inspect</button>
                {!result.duplicate && !result.item.grant && (
                  <button className="btn" disabled={equipped} onClick={() => { onEquip(); setEquipped(true); sfx.select(); }}>
                    {equipped ? "✓ Equipped" : "Equip"}
                  </button>
                )}
                {freeLeft > 0 ? (
                  <button className="btn play free-btn" onClick={() => onAgain(result.caseId, true)} autoFocus>
                    🎁 Open another · free ({freeLeft} left)
                  </button>
                ) : (
                  <button className="btn primary" disabled={!canAfford} onClick={() => onAgain(result.caseId, false)}>
                    Open another · {formatMoneyShort(CASES.find((c) => c.id === result.caseId)!.price)}
                  </button>
                )}
                <button className="btn ghost" onClick={onClose}>Close</button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- inspect

const SLOT_BLURB: Record<Slot, string> = {
  name: "Changes how your name looks everywhere",
  title: "Shows next to your name",
  frame: "Wraps around your picture",
  icon: "Icon",
  fx: "Goes off when you win the run",
  answer: "Goes off on every answer you lock in, and big when it's right",
  drop: "Added to your stash the moment you pull it",
};
const caseName = (item: Cosmetic) => CASES.find((c) => c.id === (item.case ?? "vault"))?.label ?? "a case";

export function Inspect({ item, me, owned, equipped, onEquip, onClose }: { item: Cosmetic; me: Me; owned: boolean; equipped: boolean; onEquip: () => void; onClose: () => void }) {
  const r = item.rarity ? RARITY[item.rarity] : null;
  useKeys((k) => {
    if (k === "escape" || k === "enter") return onClose(), true;
  }, [], true);
  // How it looks on you, with just this item swapped in.
  const worn = { ...me, cosmetics: { ...me.cosmetics, [item.slot]: item.id } };
  return (
    <div className="case-modal inspect-modal" role="dialog" aria-label={`Inspect ${item.label}`} onClick={onClose}>
      <div className="inspect-panel" style={{ "--r": r?.color ?? "#ffd166" } as React.CSSProperties} onClick={(e) => e.stopPropagation()}>
        <div className="inspect-stage">
          <div className="inspect-spin">
            <ItemPreview item={item} name={item.slot === "name" ? me.name : item.label} player={me} size={180} />
          </div>
        </div>
        <div className="inspect-rarity">{r ? `${r.label}${r.id === "gold" ? " ★ Exceedingly rare" : ""}` : item.exclusive ? `✦ ${ADMIN_CLASS}` : item.rankTier !== undefined ? "Rank title" : "Shop item"}</div>
        <h3 className="inspect-name">{item.label}</h3>
        <div className="content-kind">{kindOf(item)}</div>
        <p className="muted small">{SLOT_BLURB[item.slot]}{item.rarity ? ` · ${caseName(item)}` : item.exclusive ? " · Exclusive, not in any case or shop" : item.rankTier !== undefined ? " · Earned by reaching this rank" : ""}</p>
        {(item.slot === "fx" || item.slot === "answer") && (
          <button className="btn small" onClick={() => playWinEffect(item.id, null, 1.2)}>▶ Preview effect</button>
        )}
        <div className="inspect-worn">
          <Avatar player={worn} size={44} />
          <Name name={me.name} style={worn.cosmetics.name} />
          <Title id={worn.cosmetics.title} />
        </div>
        <div className="unbox-actions">
          {item.slot === "drop" ? (
            <span className="muted small">Used up on the spot when you pull it</span>
          ) : owned ? (
            <button className={`btn ${equipped ? "equipped" : "primary"}`} disabled={equipped} onClick={onEquip}>{equipped ? "✓ Equipped" : "Equip"}</button>
          ) : (
            <span className="muted small">{item.rarity ? "Not in your locker yet" : "Not owned yet"}</span>
          )}
          <button className="btn ghost" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- lifelines

function LifelinesTab({ shop, busy, onBuy }: { shop: ShopState; busy: boolean; onBuy: (kind: LifelineId, qty: number) => void }) {
  return (
    <div className="shop-body">
      <p className="muted small">Use them during a run, solo or co-op: one per question, three per run. The ladder is still all or nothing; these just help you climb it.</p>
      <div className="lifeline-grid">
        {LIFELINES.map((l) => {
          const have = shop.lifelines[l.id] ?? 0;
          return (
            <div key={l.id} className="lifeline-card">
              <div className="lifeline-card-icon" aria-hidden>{l.icon}</div>
              <div className="lifeline-card-body">
                <div className="lifeline-card-head">
                  <b>{l.label}</b>
                  <span className={`lifeline-have ${have ? "" : "none"}`}>{have ? `×${have} owned` : "none owned"}</span>
                </div>
                <p className="muted small">{l.blurb}</p>
                <div className="lifeline-card-buy">
                  {[1, 5].map((qty) => (
                    <button key={qty} className={`btn small ${qty === 1 ? "primary" : ""}`} disabled={busy || shop.balance < l.price * qty} onClick={() => onBuy(l.id, qty)}>
                      {qty === 1 ? "Buy" : "Buy 5"} · {formatMoneyShort(l.price * qty)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}


/** Unopened free cases, front and centre in the locker. */
export function FreeCases({ shop, busy, onOpen }: { shop: ShopState; busy: boolean; onOpen: (caseId: string) => void }) {
  const waiting = CASES.filter((c) => (shop.freeCases[c.id] ?? 0) > 0);
  if (!waiting.length) return null;
  return (
    <section className="free-cases">
      <h3>🎁 Free cases to open</h3>
      <div className="free-case-row">
        {waiting.map((c) => (
          <button key={c.id} className="free-case" disabled={busy} onClick={() => onOpen(c.id)}>
            <span className="free-case-art" aria-hidden>{c.art}</span>
            <span className="free-case-label">{c.label}{shop.freeCases[c.id] > 1 ? ` ×${shop.freeCases[c.id]}` : ""}</span>
            <span className="btn small play">Open</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function OwnedLifelines({ shop }: { shop: ShopState }) {
  const have = LIFELINES.filter((l) => (shop.lifelines[l.id] ?? 0) > 0);
  if (!have.length) return null;
  return (
    <section className="shop-tier">
      <h3>Lifelines</h3>
      <div className="owned-lifelines">
        {have.map((l) => (
          <span key={l.id} className="lifeline used-not" title={l.blurb}>
            <span className="lifeline-icon" aria-hidden>{l.icon}</span>
            <span className="lifeline-label">{l.label}</span>
            <span className="lifeline-count">×{shop.lifelines[l.id]}</span>
          </span>
        ))}
      </div>
    </section>
  );
}
