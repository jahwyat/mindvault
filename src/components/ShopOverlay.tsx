// Shop and Locker as a pop-over panel on the Play page and in co-op lobbies, so you can buy cases and
// lifelines (or open free cases) without leaving. Never mid-run. Close with ✕, a click outside, or Escape.
import { createContext, useContext } from "react";
import { createPortal } from "react-dom";
import type { Profile } from "../../shared/types.ts";
import { sfx } from "../lib/audio.ts";
import { useKeyTrap } from "../lib/hooks.ts";
import { Shop, type Tab } from "../screens/Shop.tsx";

/** Free cases waiting, and how to open the panel. */
export const ShopContext = createContext<{ freeCases: number; open: (tab?: Tab) => void }>({ freeCases: 0, open: () => {} });

/** The Shop and Locker buttons, side by side. */
export function ShopButtons() {
  const { freeCases, open } = useContext(ShopContext);
  return (
    <div className="shop-btns">
      <button className="btn small ghost" onClick={() => (sfx.select(), open("cases"))}>🛍 Shop</button>
      <button className="btn small ghost" onClick={() => (sfx.select(), open("locker"))}>
        🎒 Locker
        {freeCases > 0 && <span className="badge">{freeCases}</span>}
      </button>
    </div>
  );
}

export function ShopOverlay({ profile, tab, onClose }: { profile: Profile; tab: Tab; onClose: () => void }) {
  useKeyTrap();
  return createPortal(
    <div className="shop-overlay" onClick={onClose}>
      <div className="shop-pop" aria-label="Shop" onClick={(e) => e.stopPropagation()}>
        <Shop profile={profile} initialTab={tab} overlay onBack={onClose} />
      </div>
    </div>,
    document.body,
  );
}
