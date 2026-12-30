// Cosmetics catalog: everything comes from cases opened with in-game money (or free ones). No real money, ever.

import type { LifelineCounts } from "./lifelines.ts";
import { RANKS, rankTitleId } from "./ranks.ts";

/**
 * "fx" = win effect (plays when you win the run). "answer" = answer effect (red & gold: plays on every answer you
 * lock in, and big on every right one). "drop" = a consumable (lifelines or cash), used up on the spot.
 */
export type Slot = "name" | "title" | "frame" | "icon" | "fx" | "answer" | "drop";
export type Rarity = "blue" | "purple" | "pink" | "red" | "gold";

export interface Cosmetic {
  id: string;
  slot: Slot;
  label: string;
  /** For icons: the emoji. For titles: the title text. Name styles and frames are CSS classes keyed by id. */
  value?: string;
  /** Only obtainable from cases, at this rarity. */
  rarity?: Rarity;
  /** Which case it drops from (default: the Vault Case). */
  case?: string;
  /** Consumable drops: lifelines and/or cash, granted immediately and never a duplicate. */
  grant?: { lifelines?: LifelineCounts; cash?: number };
  /** One-of-a-kind: not sold and not in any case; given out by hand (npm run admin -- give). */
  exclusive?: boolean;
  /** The owner's own set: the owner can gift these to players from their profile card. */
  custom?: boolean;
  /** Earned by reaching this rank (index into RANKS). */
  rankTier?: number;
  /** Answer effect (slot "answer"): goes off when you click an answer, and much bigger if it was right. */
  answerFx?: boolean;
}

export const RARITIES: { id: Rarity; label: string; color: string; odds: number; duplicateRefund: number }[] = [
  // Same split as CS2 cases: Mil-Spec, Restricted, Classified, Covert, Exceedingly Rare.
  { id: "blue", label: "Blue", color: "#4b69ff", odds: 79.92, duplicateRefund: 10_000 },
  { id: "purple", label: "Purple", color: "#8847ff", odds: 15.98, duplicateRefund: 40_000 },
  { id: "pink", label: "Pink", color: "#d32ce6", odds: 3.2, duplicateRefund: 150_000 },
  { id: "red", label: "Red", color: "#eb4b4b", odds: 0.64, duplicateRefund: 600_000 },
  { id: "gold", label: "Gold", color: "#ffd700", odds: 0.26, duplicateRefund: 2_500_000 },
];

// Every case has the same shape: 7 blue, 5 purple, 3 pink, 2 red and 1-3 gold (the gold ones stay hidden behind
// "Exceedingly rare special item"), and like a CS2 case each one mixes every kind of item. Lifeline packs are
// never rarer than purple. Moving an item between cases never takes it off anyone who owns it.
const IN = (caseId: string, items: Cosmetic[]) => items.map((c) => ({ ...c, case: caseId }));

export const COSMETICS: Cosmetic[] = [
  // ================================================================ Midnight Heist Case
  ...IN("heist", [
    { id: "name-ocean", slot: "name", label: "Ocean", rarity: "blue" },
    { id: "frame-tripwire", slot: "frame", label: "Tripwire", rarity: "blue" },
    { id: "frame-blueprint", slot: "frame", label: "Blueprint", rarity: "blue" },
    { id: "fx-smoke-bomb", slot: "fx", label: "Smoke Bomb", value: "💨", rarity: "blue" },
    { id: "fx-safecracker", slot: "fx", label: "Safecracker", value: "🔓", rarity: "blue" },
    { id: "fx-slapshot", slot: "fx", label: "Slapshot", value: "🏒", rarity: "blue" },
    { id: "pack-heist-hint", slot: "drop", label: "2× Hint", value: "🔦", rarity: "blue", grant: { lifelines: { hint: 2 } } },
    { id: "title-inside-man", slot: "title", label: "The Inside Man", value: "The Inside Man", rarity: "purple" },
    { id: "title-getaway-driver", slot: "title", label: "Getaway Driver", value: "Getaway Driver", rarity: "purple" },
    { id: "title-cat-burglar", slot: "title", label: "Cat Burglar", value: "Cat Burglar", rarity: "purple" },
    { id: "title-smooth-operator", slot: "title", label: "Smooth Operator", value: "Smooth Operator", rarity: "purple" },
    { id: "pack-double-1", slot: "drop", label: "1× Double Dip", value: "🎯", rarity: "purple", grant: { lifelines: { double: 1 } } },
    { id: "name-noir", slot: "name", label: "Film Noir", rarity: "pink" },
    { id: "frame-combination", slot: "frame", label: "Combination Lock", rarity: "pink" },
    { id: "fx-hot-ice", slot: "fx", label: "Hot Ice", value: "💎", rarity: "pink" },
    { id: "fx-alarm", slot: "fx", label: "Alarm Tripped", value: "🚨", rarity: "red" },
    { id: "fx-vault-buster", slot: "fx", label: "Vault Buster", value: "🧨", rarity: "red" },
    { id: "fx-big-score", slot: "fx", label: "The Big Score", value: "💎", rarity: "gold" },
    { id: "title-most-wanted", slot: "title", label: "Most Wanted", value: "Most Wanted", rarity: "gold" },
    { id: "cash-duffel", slot: "drop", label: "Duffel Bag", value: "👜", rarity: "gold", grant: { cash: 1_000_000 } },
  ]),

  // ================================================================ Mad Science Case
  ...IN("showstopper", [
    { id: "name-violet", slot: "name", label: "Violet", rarity: "blue" },
    { id: "name-ice", slot: "name", label: "Ice", rarity: "blue" },
    { id: "frame-sapphire", slot: "frame", label: "Sapphire", rarity: "blue" },
    { id: "frame-mint", slot: "frame", label: "Mint", rarity: "blue" },
    { id: "fx-brainwave", slot: "fx", label: "Brainwave", value: "🧠", rarity: "blue" },
    { id: "fx-atom", slot: "fx", label: "Atom Splitter", value: "⚛️", rarity: "blue" },
    { id: "pack-skip-1", slot: "drop", label: "1× Skip", value: "⏭️", rarity: "blue", grant: { lifelines: { skip: 1 } } },
    { id: "name-galaxy", slot: "name", label: "Galaxy", rarity: "purple" },
    { id: "title-speed-demon", slot: "title", label: "Speed Demon", value: "Speed Demon", rarity: "purple" },
    { id: "title-stat-nerd", slot: "title", label: "Stat Nerd", value: "Stat Nerd", rarity: "purple" },
    { id: "fx-galaxy-brain", slot: "fx", label: "Galaxy Brain", value: "🌌", rarity: "purple" },
    { id: "pack-crowd-2", slot: "drop", label: "2× Ask the Crowd", value: "📊", rarity: "purple", grant: { lifelines: { crowd: 2 } } },
    { id: "name-chrome", slot: "name", label: "Chrome", rarity: "pink" },
    { id: "frame-neon", slot: "frame", label: "Neon", rarity: "pink" },
    { id: "fx-warp", slot: "fx", label: "Warp Speed", value: "🚀", rarity: "pink" },
    { id: "name-neon", slot: "name", label: "Neon Sign", rarity: "red" },
    { id: "fx-lightning", slot: "answer", label: "Lightning Strike", value: "⚡", rarity: "red", answerFx: true },
    { id: "name-supernova", slot: "name", label: "Supernova", rarity: "gold" },
    { id: "fx-golden", slot: "answer", label: "Golden Answer", value: "🏆", rarity: "gold", answerFx: true },
    { id: "frame-plasma", slot: "frame", label: "Plasma", rarity: "gold" },
  ]),

  // ================================================================ Starlight Case
  ...IN("names", [
    { id: "name-crimson", slot: "name", label: "Crimson", rarity: "blue" },
    { id: "name-rose", slot: "name", label: "Rose", rarity: "blue" },
    { id: "frame-sunrise", slot: "frame", label: "Sunrise", rarity: "blue" },
    { id: "frame-lagoon", slot: "frame", label: "Lagoon", rarity: "blue" },
    { id: "fx-stardust", slot: "fx", label: "Stardust", value: "✨", rarity: "blue" },
    { id: "fx-moon", slot: "fx", label: "Moon Phases", value: "🌕", rarity: "blue" },
    { id: "pack-hint-1", slot: "drop", label: "1× Hint", value: "💡", rarity: "blue", grant: { lifelines: { hint: 1 } } },
    { id: "name-sunset", slot: "name", label: "Sunset", rarity: "purple" },
    { id: "name-aurora", slot: "name", label: "Aurora", rarity: "purple" },
    { id: "title-walking-wiki", slot: "title", label: "Walking Wiki", value: "Walking Wiki", rarity: "purple" },
    { id: "title-armchair-gm", slot: "title", label: "Armchair GM", value: "Armchair GM", rarity: "purple" },
    { id: "pack-fifty-3", slot: "drop", label: "3× 50/50", value: "🌗", rarity: "purple", grant: { lifelines: { fifty: 3 } } },
    { id: "name-gold", slot: "name", label: "Solid Gold", rarity: "pink" },
    { id: "frame-vaporwave", slot: "frame", label: "Vaporwave", rarity: "pink" },
    { id: "fx-constellation", slot: "fx", label: "Constellation", value: "⭐", rarity: "pink" },
    { id: "name-lava", slot: "name", label: "Lava Flow", rarity: "red" },
    { id: "fx-black-hole", slot: "fx", label: "Black Hole", value: "🕳️", rarity: "red" },
    { id: "name-rainbow", slot: "name", label: "Rainbow", rarity: "gold" },
    { id: "frame-celestial", slot: "frame", label: "Celestial", rarity: "gold" },
    { id: "fx-fireworks", slot: "answer", label: "Fireworks", value: "🎆", rarity: "gold", answerFx: true },
  ]),

  // ================================================================ Cheat Code Case
  ...IN("cheatcode", [
    { id: "name-emerald", slot: "name", label: "Emerald", rarity: "blue" },
    { id: "frame-pixel", slot: "frame", label: "8-Bit", rarity: "blue" },
    { id: "frame-dashed", slot: "frame", label: "Stitched", rarity: "blue" },
    { id: "frame-camo", slot: "frame", label: "Camo", rarity: "blue" },
    { id: "fx-extra-life", slot: "fx", label: "Extra Life", value: "❤️", rarity: "blue" },
    { id: "fx-helix", slot: "fx", label: "Double Helix", value: "🧬", rarity: "blue" },
    { id: "pack-heist-time", slot: "drop", label: "2× Extra Time", value: "⏱️", rarity: "blue", grant: { lifelines: { time: 2 } } },
    { id: "name-cotton-candy", slot: "name", label: "Cotton Candy", rarity: "purple" },
    { id: "title-speedrunner", slot: "title", label: "Speedrunner", value: "Speedrunner", rarity: "purple" },
    { id: "title-button-masher", slot: "title", label: "Button Masher", value: "Button Masher", rarity: "purple" },
    { id: "title-lucky-guesser", slot: "title", label: "Lucky Guesser", value: "Lucky Guesser", rarity: "purple" },
    { id: "fx-pixel-burst", slot: "fx", label: "Pixel Burst", value: "👾", rarity: "purple" },
    { id: "frame-toxic", slot: "frame", label: "Toxic", rarity: "pink" },
    { id: "fx-money-rain", slot: "fx", label: "Make It Rain", value: "💸", rarity: "pink" },
    { id: "fx-laser-grid", slot: "answer", label: "Laser Grid", value: "🔴", rarity: "pink", answerFx: true },
    { id: "name-electric", slot: "name", label: "Electric", rarity: "red" },
    { id: "frame-laser-cage", slot: "frame", label: "Laser Cage", rarity: "red" },
    { id: "name-glitch", slot: "name", label: "Glitch", rarity: "gold" },
    { id: "fx-cannon", slot: "answer", label: "Confetti Cannon", value: "🎉", rarity: "gold", answerFx: true },
    { id: "cash-payday", slot: "drop", label: "Big Payday", value: "💰", rarity: "gold", grant: { cash: 1_000_000 } },
  ]),

  // ================================================================ Vault Case
  ...IN("vault", [
    { id: "name-sunflower", slot: "name", label: "Sunflower", rarity: "blue" },
    { id: "frame-bronze", slot: "frame", label: "Bronze", rarity: "blue" },
    { id: "frame-silver", slot: "frame", label: "Silver", rarity: "blue" },
    { id: "frame-double", slot: "frame", label: "Double Line", rarity: "blue" },
    { id: "fx-mathwiz", slot: "fx", label: "Math Wiz", value: "∑", rarity: "blue" },
    { id: "fx-bookworm", slot: "fx", label: "Bookworm", value: "📚", rarity: "blue" },
    { id: "pack-remove-2", slot: "drop", label: "2× Remove One", value: "✂️", rarity: "blue", grant: { lifelines: { remove: 2 } } },
    { id: "name-ember", slot: "name", label: "Ember", rarity: "purple" },
    { id: "title-professor", slot: "title", label: "The Professor", value: "The Professor", rarity: "purple" },
    { id: "title-know-it-all", slot: "title", label: "Know-It-All", value: "Know-It-All", rarity: "purple" },
    { id: "title-trivia-nerd", slot: "title", label: "Trivia Nerd", value: "Trivia Nerd", rarity: "purple" },
    { id: "pack-locker", slot: "drop", label: "Lifeline Locker", value: "🧳", rarity: "purple", grant: { lifelines: { remove: 1, time: 1, skip: 1, hint: 1, crowd: 1, fifty: 1, double: 1 } } },
    { id: "frame-molten", slot: "frame", label: "Molten", rarity: "pink" },
    { id: "fx-code-rain", slot: "fx", label: "Code Rain", value: "💻", rarity: "pink" },
    { id: "fx-eureka", slot: "fx", label: "Eureka", value: "💡", rarity: "pink" },
    { id: "name-fire", slot: "name", label: "Fire", rarity: "red" },
    { id: "fx-kaboom", slot: "answer", label: "Kaboom", value: "💥", rarity: "red", answerFx: true },
    { id: "name-northern", slot: "name", label: "Northern Lights", rarity: "gold" },
    { id: "frame-crown", slot: "frame", label: "Golden Crown", rarity: "gold" },
    { id: "title-mastermind", slot: "title", label: "The Mastermind", value: "The Mastermind", rarity: "gold" },
  ]),

  // ================================================================ Ball Knower Case
  ...IN("ballknower", [
    { id: "name-tangerine", slot: "name", label: "Tangerine", rarity: "blue" },
    { id: "frame-cherry", slot: "frame", label: "Cherry", rarity: "blue" },
    { id: "frame-night-vision", slot: "frame", label: "Night Vision", rarity: "blue" },
    { id: "fx-swish", slot: "fx", label: "Swish", value: "🏀", rarity: "blue" },
    { id: "fx-touchdown", slot: "fx", label: "Touchdown", value: "🏈", rarity: "blue" },
    { id: "fx-homerun", slot: "fx", label: "Home Run", value: "⚾", rarity: "blue" },
    { id: "pack-time-2", slot: "drop", label: "2× Extra Time", value: "⏳", rarity: "blue", grant: { lifelines: { time: 2 } } },
    { id: "title-ball-knower", slot: "title", label: "Ball Knower", value: "Ball Knower", rarity: "purple" },
    { id: "title-clutch-gene", slot: "title", label: "Clutch Gene", value: "Clutch Gene", rarity: "purple" },
    { id: "frame-hardwood", slot: "frame", label: "Hardwood", rarity: "purple" },
    { id: "frame-turf", slot: "frame", label: "Turf", rarity: "purple" },
    { id: "fx-comet", slot: "fx", label: "Comet Trail", value: "☄️", rarity: "purple" },
    { id: "name-scoreboard", slot: "name", label: "Scoreboard", rarity: "pink" },
    { id: "frame-spotlight", slot: "frame", label: "Spotlight", rarity: "pink" },
    { id: "fx-orbit", slot: "fx", label: "Orbit", value: "🪐", rarity: "pink" },
    { id: "name-buzzer", slot: "name", label: "Buzzer Beater", rarity: "red" },
    { id: "frame-stadium", slot: "frame", label: "Stadium Lights", rarity: "red" },
    { id: "frame-ring", slot: "frame", label: "Championship Ring", rarity: "gold" },
    { id: "title-hall-of-famer", slot: "title", label: "Hall of Famer", value: "Hall of Famer", rarity: "gold" },
    { id: "fx-champagne", slot: "answer", label: "Champagne Shower", value: "🍾", rarity: "gold", answerFx: true },
  ]),
];

// ================================================================ Rank titles (earned by climbing the ranks)
RANKS.forEach((r, i) => COSMETICS.push({ id: rankTitleId(r), slot: "title", label: r.title, value: `${r.icon} ${r.title}`, rankTier: i }));

// ================================================================ Exclusives (hand-given, one owner)
COSMETICS.push({ id: "title-primary-source", slot: "title", label: "Primary Source", value: "Primary Source", exclusive: true });
/** "Admin" is the class only the owner has: their custom set and one-off items. */
export const ADMIN_CLASS = "Admin";
/** The rarity to show for an item: its class name and color. Rank titles and packs have their own. */
export function classOf(c: Cosmetic): { id: string; label: string; color: string } | null {
  if (c.exclusive) return { id: "admin", label: ADMIN_CLASS, color: "#ffe08a" };
  if (c.rankTier !== undefined) return { id: "rank", label: "Rank", color: "#9fb4d8" };
  const r = RARITIES.find((x) => x.id === c.rarity);
  return r ? { id: r.id, label: r.id, color: r.color } : null;
}
/** Best first: Admin, then gold down to blue, then rank titles from the top, then the rest. */
export function byRarity(a: Cosmetic, b: Cosmetic): number {
  const order = (c: Cosmetic) =>
    c.exclusive ? 0 : c.rarity ? 5 - ["blue", "purple", "pink", "red", "gold"].indexOf(c.rarity) : c.rankTier !== undefined ? 7 - c.rankTier / 100 : 8;
  return order(a) - order(b) || a.label.localeCompare(b.label);
}

export const CUSTOM_ITEMS: Cosmetic[] = (
  [
    ["name-gilded", "name", "Gilded Rainbow"],
    ["name-imperator", "name", "Imperator"],
    ["name-nebula", "name", "Nebula"],
    ["name-dragonfire", "name", "Dragonfire"],
    ["frame-archivist", "frame", "The Archivist"],
    ["frame-illuminated", "frame", "Illuminated"],
    ["frame-imperator", "frame", "Imperator Laurel"],
    ["frame-horizon", "frame", "Event Horizon"],
    ["frame-dragonfire", "frame", "Dragonfire"],
    ["fx-primary-source", "fx", "The Primary Source"],
    ["fx-sealed", "answer", "Sealed as Fact"],
  ] as const
).map(([id, slot, label]) => ({ id, slot, label, exclusive: true, custom: true, answerFx: slot === "answer" || undefined }));
COSMETICS.push(...CUSTOM_ITEMS);

/** Emoji each win effect throws on a correct answer. */
export const FX_EMOJI: Record<string, string[]> = {
  "fx-primary-source": ["📜", "🖋️", "📜"],
  "fx-sealed": ["🔏", "📜", "✨"],
  "fx-stardust": ["✨", "⭐", "💫"],
  "fx-brainwave": ["🧠", "💭", "💡"],
  "fx-moon": ["🌑", "🌓", "🌕", "🌗"],
  "fx-atom": ["⚛️", "🔬", "✨"],
  "fx-mathwiz": ["➗", "📐", "🧮"],
  "fx-bookworm": ["📚", "📖", "🐛"],
  "fx-galaxy-brain": ["🧠", "🌌", "🪐", "✨"],
  "fx-eureka": ["💡", "✨", "💡"],
  "fx-code-rain": ["💻", "🟩", "0️⃣", "1️⃣"],
  "fx-orbit": ["🪐", "🌍", "🌙", "☀️"],
  "fx-money-rain": ["💸", "💵", "💰", "🤑"],
  "fx-warp": ["🚀", "🌠", "✨"],
  "fx-constellation": ["⭐", "✨", "🌟"],
  "fx-black-hole": ["🕳️", "🌀", "🌌"],
  "fx-lightning": ["⚡", "🌩️", "⚡"],
  "fx-kaboom": ["💥", "🔥", "💣"],
  "fx-golden": ["🏆", "✨", "🪙"],
  "fx-cannon": ["🎉", "🎊", "🎉"],
  "fx-swish": ["🏀", "🏀", "🔥"],
  "fx-touchdown": ["🏈", "🏈", "🙌"],
  "fx-homerun": ["⚾", "⚾", "💥"],
  "fx-slapshot": ["🏒", "🥅", "❄️"],
  "fx-fireworks": ["🎆", "🎇", "✨", "💥"],
  "fx-champagne": ["🍾", "🥂", "✨", "🏆", "💛"],
  "fx-smoke-bomb": ["💨", "💨", "🥷"],
  "fx-safecracker": ["🔐", "🔓", "🗝️"],
  "fx-laser-grid": ["🔴", "🚨", "🔴"],
  "fx-hot-ice": ["💎", "💍", "✨"],
  "fx-alarm": ["🚨", "🚔", "🚨"],
  "fx-vault-buster": ["🧨", "💥", "💵", "🪙"],
  "fx-big-score": ["💎", "👑", "💰", "🪙"],
  "fx-helix": ["🧬", "🔬", "✨"],
  "fx-comet": ["☄️", "🌠", "✨"],
  "fx-extra-life": ["❤️", "💚", "🎮"],
  "fx-pixel-burst": ["👾", "🕹️", "⭐"],
};

export interface CaseDef {
  id: string;
  label: string;
  price: number;
  art: string;
  blurb: string;
}

export const CASES: CaseDef[] = [
  {
    id: "heist",
    label: "Midnight Heist Case",
    price: 100_000,
    art: "💎",
    blurb: "Lasers, alarms and a safe full of somebody else's money. Two red win effects that bring the whole vault down when you clear the ladder.",
  },
  {
    id: "showstopper",
    label: "Mad Science Case",
    price: 100_000,
    art: "🧪",
    blurb: "Atom splitters, brainwaves, warp drives and a Lightning Strike answer effect. Results not guaranteed.",
  },
  {
    id: "names",
    label: "Starlight Case",
    price: 100_000,
    art: "🌙",
    blurb: "Stardust, moon phases, aurora names, constellations, and a black hole for the lucky.",
  },
  {
    id: "cheatcode",
    label: "Cheat Code Case",
    price: 100_000,
    art: "🎮",
    blurb: "Glitched names, 8-bit outlines, pixel bursts and lifeline power-ups.",
  },
  { id: "vault", label: "Vault Case", price: 100_000, art: "🧰", blurb: "Old money: bronze and silver outlines, professor titles, code rain and a Kaboom answer effect." },
  {
    id: "ballknower",
    label: "Ball Knower Case",
    price: 100_000,
    art: "🏀",
    blurb: "For the sports heads: swishes and touchdowns, court-side outlines, buzzer beaters and stadium lights.",
  },
];

/** Plain-English kind for labels and tooltips. */
export const kindOf = (c: Cosmetic) =>
  c.slot === "name"
    ? "Name color"
    : c.slot === "title"
      ? "Title"
      : c.slot === "frame"
        ? "Picture outline"
        : c.slot === "answer"
          ? "Answer effect"
          : c.slot === "fx"
            ? "Win effect"
          : c.slot === "drop"
            ? c.grant?.cash
              ? "Cash"
              : "Lifeline pack"
            : "Icon";

export const COSMETIC_BY_ID = new Map(COSMETICS.map((c) => [c.id, c]));
export const caseItems = (caseId = "vault") => COSMETICS.filter((c) => c.rarity && (c.case ?? "vault") === caseId);

export interface Equipped {
  name: string | null;
  title: string | null;
  frame: string | null;
  icon: string | null;
  /** Win effect: plays when you win the run. */
  fx: string | null;
  /** Answer effect: plays on every answer you lock in, big when it's right. */
  answer: string | null;
  /** Consumable drops are never equipped. */
  drop?: null;
  /** Uploaded profile picture version (null = none). Served at /api/avatars/:profileId?v=… */
  picture: number | null;
}
export const NO_COSMETICS: Equipped = { name: null, title: null, frame: null, icon: null, fx: null, answer: null, picture: null };

/** A free case is earned for every this many million-dollar wins. */
export const WINS_PER_FREE_CASE = 10;
/** A free random case for every this many runs played, no matter how they went. */
export const RUNS_PER_RANDOM_CASE = 100;
// Reaching a new rank also earns a free case (see server/record.ts).

export interface ShopState {
  /** Unopened free cases, by case id. */
  freeCases: Record<string, number>;
  balance: number;
  owned: string[];
  equipped: Equipped;
  lifelines: import("./lifelines.ts").LifelineCounts;
}

export interface CaseResult {
  caseId: string;
  item: Cosmetic;
  rarity: Rarity;
  duplicate: boolean;
  /** Cash back for a duplicate. */
  refund: number;
  /** Items to show on the spinning reel; the prize sits at `prizeIndex`. */
  reel: string[];
  prizeIndex: number;
  shop: ShopState;
}
