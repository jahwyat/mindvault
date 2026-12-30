// How a player looks everywhere: avatar (icon + frame), name style and title.
import { COSMETIC_BY_ID, FX_EMOJI, NO_COSMETICS, type Cosmetic, type Equipped } from "../../shared/cosmetics.ts";
import { cardTrigger } from "./PlayerCard.tsx";
import { SERVER } from "../lib/native.ts";

export function hue(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

export interface Who {
  id: string;
  name: string;
  cosmetics?: Equipped;
}

export function Avatar({ player, size = 28 }: { player: Who; size?: number }) {
  const c = player.cosmetics ?? NO_COSMETICS;
  const icon = c.icon ? COSMETIC_BY_ID.get(c.icon)?.value : null;
  // An equipped case icon wins over a picture (equipping is a deliberate choice); a picture wins over the initial.
  const picture = !icon && c.picture ? `${SERVER}/api/avatars/${encodeURIComponent(player.id)}?v=${c.picture}` : null;
  return (
    <span
      className={`avatar ${icon ? "has-icon" : ""} ${picture ? "has-pic" : ""} ${c.frame ? `fr ${c.frame}` : ""}`}
      style={{ "--h": hue(player.id), "--s": `${size}px`, width: size, height: size, fontSize: size * (icon ? 0.6 : 0.45) } as React.CSSProperties}
      title={player.name}
      {...cardTrigger(player.id)}
    >
      {picture ? <img src={picture} alt="" draggable={false} /> : icon ?? (player.name.trim().charAt(0).toUpperCase() || "?")}
    </span>
  );
}

/** A player's name in their equipped style. */
export function Name({ name, style, id, children }: { name: string; style?: string | null; id?: string; children?: React.ReactNode }) {
  return (
    <span className={`nm ${style ?? ""} ${id ? "has-card" : ""}`} data-text={name} {...cardTrigger(id)}>
      {style === "name-gilded" ? <i>{children ?? name}</i> : (children ?? name)}
    </span>
  );
}

export function Title({ id }: { id: string | null | undefined }) {
  const t = id ? COSMETIC_BY_ID.get(id) : null;
  if (!t) return null;
  const rank = t.rankTier !== undefined ? `rank-title rt${t.rankTier}` : "";
  return <span className={`title-pill ${t.rarity ?? ""} ${t.exclusive ? `exclusive ${t.id}` : ""} ${rank}`}>{t.value}</span>;
}

const SAMPLE: Who = { id: "sample", name: "?", cosmetics: NO_COSMETICS };

/** Preview of any single item, as it shows in the shop and on the case reel. Frames go around `player`'s own avatar. */
export function ItemPreview({ item, name = "Name", player = SAMPLE, size = 44 }: { item: Cosmetic; name?: string; player?: Who; size?: number }) {
  switch (item.slot) {
    case "name":
      return <Name name={name} style={item.id} />;
    case "icon":
      return <span className="preview-icon">{item.value}</span>;
    case "title":
      return <Title id={item.id} />;
    case "fx":
    case "answer":
      return (
        <span className="preview-fx" aria-label={item.label}>
          {(FX_EMOJI[item.id] ?? [item.value ?? "✨"]).slice(0, 3).map((e, i) => (
            <span key={i} style={{ animationDelay: `${i * 0.25}s` }}>{e}</span>
          ))}
        </span>
      );
    case "drop":
      return <span className="preview-icon">{item.value}</span>;
    case "frame":
      return <Avatar player={{ ...player, cosmetics: { ...(player.cosmetics ?? NO_COSMETICS), frame: item.id, icon: null } }} size={size} />;
  }
}
