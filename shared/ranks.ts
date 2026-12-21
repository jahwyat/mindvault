// Lifetime-earnings titles: long-term progress with no chores attached.
export interface Rank {
  min: number;
  title: string;
  icon: string;
}

export const RANKS: readonly Rank[] = [
  { min: 0, title: "Novice", icon: "🌱" },
  { min: 500_000, title: "Quick Study", icon: "📖" },
  { min: 1_000_000, title: "Scholar", icon: "🎓" },
  { min: 5_000_000, title: "Savant", icon: "💡" },
  { min: 25_000_000, title: "Polymath", icon: "🧩" },
  { min: 100_000_000, title: "Sage", icon: "🦉" },
  { min: 250_000_000, title: "Genius", icon: "🧠" },
  { min: 500_000_000, title: "Grandmaster", icon: "♟️" },
  { min: 750_000_000, title: "Trivia Champion", icon: "🏆" },
  { min: 1_000_000_000, title: "Mindvault Royalty", icon: "👑" },
];

const ROMAN = ["I", "II", "III"];
const round = (n: number) => (n >= 10_000_000 ? Math.round(n / 1_000_000) * 1_000_000 : Math.round(n / 1_000) * 1_000);

export interface RankStep {
  rank: Rank;
  /** 1-3 within the rank (I, II, III); null at the very top. */
  division: number | null;
  /** e.g. "Scholar II". */
  label: string;
  /** The next step up: the next division, or the next rank's I. */
  next: { label: string; icon: string; min: number } | null;
  /** 0..1 toward `next`. */
  progress: number;
}

/** Your rank, which third of it you're in (I, II, III), and what's next. */
export function rankFor(lifetime: number): RankStep {
  let i = 0;
  while (i + 1 < RANKS.length && lifetime >= RANKS[i + 1].min) i++;
  const rank = RANKS[i];
  const up = RANKS[i + 1];
  if (!up) return { rank, division: null, label: rank.title, next: null, progress: 1 };
  const cut = (k: number) => (k === 0 ? rank.min : k === 3 ? up.min : round(rank.min + ((up.min - rank.min) * k) / 3));
  let d = 1;
  while (d < 3 && lifetime >= cut(d)) d++;
  const from = cut(d - 1);
  const to = cut(d);
  return {
    rank,
    division: d,
    label: `${rank.title} ${ROMAN[d - 1]}`,
    next: d < 3 ? { label: `${rank.title} ${ROMAN[d]}`, icon: rank.icon, min: to } : { label: `${up.title} I`, icon: up.icon, min: up.min },
    progress: Math.min(1, Math.max(0, (lifetime - from) / (to - from))),
  };
}

/** Every rank comes with a matching title cosmetic, given when you reach it. */
export const rankTitleId = (r: Rank) => `title-rank-${r.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
