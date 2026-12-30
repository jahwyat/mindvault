// Daily Mystery: one puzzle a day (president, country, state or influential person, in rotation),
// six clues from hard to easy, six guesses.
// Everyone gets the same puzzle; finishing pays a little money (more for fewer clues).
import type { MysteryDay, MysteryFeedback, MysteryGuess, MysteryKind } from "../shared/mystery.ts";
import { tx, type DB } from "./db.ts";
import { GameError } from "./engine.ts";
import { PRESIDENTS, STATES, type MysteryPresident, type MysteryState } from "./mystery-data.ts";
import { BIRTHDAYS, COUNTRIES, PEOPLE, type MysteryCountry, type MysteryPerson } from "./mystery-world.ts";
import { equippedFor, grantFreeCase } from "./shop.ts";
import { getProfile } from "./profiles.ts";

export const TIME_ZONE = "America/Chicago";
/** Day 1 of the Daily Mystery. */
const EPOCH = "2026-10-08";
const MAX_GUESSES = 6;
/** Prize by number of guesses used (1st guess right = $50K). */
const REWARD = [50_000, 40_000, 30_000, 20_000, 15_000, 10_000];
/** How many past days you can still play (for fun, no prize). */
const ARCHIVE_DAYS = 7;

const dayKey = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const dayIndex = (key: string) => Math.round((Date.parse(key) - Date.parse(EPOCH)) / 86_400_000);
const keyForIndex = (i: number) => new Date(Date.parse(EPOCH) + i * 86_400_000).toISOString().slice(0, 10);

/** Before this day presidents and states alternated; from it on, four kinds rotate. Past days never change. */
const ROTATION_START = 6; // 2026-10-14
const ROTATION: MysteryKind[] = ["president", "country", "state", "person"];
/** Puzzles of each kind already used before the rotation started (presidents and states, three each). */
const USED_BEFORE: Record<MysteryKind, number> = { president: 3, state: 3, country: 0, person: 0 };

/** Which kind a day is, and how many puzzles of that kind came before it. */
function slot(i: number): { kind: MysteryKind; k: number } {
  if (i < ROTATION_START) return { kind: i % 2 === 0 ? "president" : "state", k: Math.floor(i / 2) };
  const kind = ROTATION[(i - ROTATION_START) % ROTATION.length];
  return { kind, k: USED_BEFORE[kind] + Math.floor((i - ROTATION_START) / ROTATION.length) };
}

export const kindFor = (key: string): MysteryKind => slot(dayIndex(key)).kind;

type Answer = MysteryPresident | MysteryState | MysteryCountry | MysteryPerson;
const LISTS: Record<MysteryKind, Answer[]> = { president: PRESIDENTS, state: STATES, country: COUNTRIES, person: PEOPLE };
const SEED: Record<MysteryKind, number> = { president: 1, state: 2, country: 3, person: 4 };

/** Same order for everyone; each cycle through the list is reshuffled, and nothing repeats within a cycle. */
function seededOrder(n: number, seed: number): number[] {
  let s = (seed * 2654435761) >>> 0 || 1;
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

function answerFor(key: string): Answer {
  const { kind, k } = slot(dayIndex(key)); // k = n-th puzzle of this kind
  const list = LISTS[kind];
  const cycle = Math.floor(k / list.length);
  return list[seededOrder(list.length, cycle * 7 + SEED[kind])[k % list.length]];
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
const initials = (name: string) =>
  name
    .replace(/\b(Jr|Sr)\.?/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => `${w[0]}.`)
    .join("")
    .replace(/(\w\.)\1+/g, "$1");

const year = (y: number) => (y < 0 ? `${-y} BC` : y < 1000 ? `AD ${y}` : String(y));
function lived(p: MysteryPerson): string {
  if (p.lived) return p.lived;
  const birthday = BIRTHDAYS[p.name];
  const born = birthday ? `Born ${birthday}, ${year(p.born)}` : `Born ${p.circa ? "around " : "in "}${year(p.born)}`;
  return `${born}; ${p.died == null ? "still living" : `died ${p.circa && !birthday ? "around " : "in "}${year(p.died)}`}.`;
}
function people(n: number) {
  if (n >= 1) return `about ${n >= 100 ? Math.round(n).toLocaleString("en-US") : n >= 10 ? Math.round(n) : n.toFixed(1)} million`;
  return `about ${Math.round(n * 1000)},000`;
}

function clues(kind: MysteryKind, a: Answer): string[] {
  if (kind === "country") {
    const c = a as MysteryCountry;
    return [
      c.fact,
      `Population ${people(c.pop)}. Continent: ${c.continent}.`,
      `Its flag: ${c.flag}.`,
      `Famous for ${c.landmark}.`,
      `Language${/,| and /.test(c.languages) ? "s" : ""}: ${c.languages}.`,
      `Capital: ${c.capital}.`,
    ];
  }
  if (kind === "person") {
    const p = a as MysteryPerson;
    return [
      p.fact,
      lived(p),
      `Field: ${p.field}. Part of the world: ${p.region}.`,
      `From: ${p.from}.`,
      p.known,
      `${p.big} Initials: ${initials(p.name)}`,
    ];
  }
  if (kind === "president") {
    const p = a as MysteryPresident;
    return [
      p.fact,
      `Before becoming president: ${p.before}.`,
      `Born in ${p.birthState} in ${p.born}.`,
      `Party: ${p.party}. Vice president${p.vp.includes(",") ? "s" : ""}: ${p.vp === "none" ? "none (he had no VP)" : p.vp}.`,
      `In office: ${p.terms.join(" and ")}.`,
      `The ${p.numbers.map(ordinal).join(" and ")} president. Initials: ${initials(p.name)}`,
    ];
  }
  const s = a as MysteryState;
  const original = s.order <= 13;
  return [
    s.fact,
    `Population about ${(s.pop / 1_000_000).toFixed(s.pop < 1_000_000 ? 2 : 1)} million, the ${ordinal(s.popRank)} most populous state.`,
    original
      ? `One of the original 13: it was the ${ordinal(s.order)} to ratify the Constitution, in ${s.admitted.slice(0, 4)}.`
      : `It became the ${ordinal(s.order)} state in ${s.admitted.slice(0, 4)}.`,
    `It's in the ${s.region} and borders ${s.borders.length === 0 ? "no other states" : `${s.borders.length} other state${s.borders.length === 1 ? "" : "s"}`}.`,
    `Nickname: the ${s.nickname}.`,
    `Its capital is ${s.capital}.`,
  ];
}

// ---------------------------------------------------------------- feedback

const toRad = (d: number) => (d * Math.PI) / 180;
type Place = { lat: number; lon: number };
function milesBetween(a: Place, b: Place) {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return Math.round(3958.8 * 2 * Math.asin(Math.sqrt(h)));
}
function arrow(from: Place, to: Place) {
  const y = Math.sin(toRad(to.lon - from.lon)) * Math.cos(toRad(to.lat));
  const x = Math.cos(toRad(from.lat)) * Math.sin(toRad(to.lat)) - Math.sin(toRad(from.lat)) * Math.cos(toRad(to.lat)) * Math.cos(toRad(to.lon - from.lon));
  const bearing = (Math.atan2(y, x) * 180) / Math.PI;
  return ["⬆️", "↗️", "➡️", "↘️", "⬇️", "↙️", "⬅️", "↖️"][Math.round(((bearing + 360) % 360) / 45) % 8];
}

function feedback(kind: MysteryKind, guess: Answer, answer: Answer): MysteryFeedback {
  if (guess.name === answer.name) return { correct: true };
  if (kind === "country") {
    const g = guess as MysteryCountry;
    const a = answer as MysteryCountry;
    return { correct: false, miles: milesBetween(g, a), direction: arrow(g, a), region: g.continent === a.continent, population: a.pop > g.pop ? "more" : "fewer" };
  }
  if (kind === "person") {
    const g = guess as MysteryPerson;
    const a = answer as MysteryPerson;
    return { correct: false, born: a.born > g.born ? "later" : "earlier", field: g.field === a.field, region: g.region === a.region };
  }
  if (kind === "president") {
    const g = guess as MysteryPresident;
    const a = answer as MysteryPresident;
    return {
      correct: false,
      era: a.numbers[0] > g.numbers[0] ? "later" : "earlier",
      party: g.party === a.party,
      home: g.homeState === a.homeState,
    };
  }
  const g = guess as MysteryState;
  const a = answer as MysteryState;
  return { correct: false, miles: milesBetween(g, a), direction: arrow(g, a), region: g.region === a.region, population: a.pop > g.pop ? "more" : "fewer" };
}

// ---------------------------------------------------------------- plays

interface PlayRow {
  guesses: string;
  solved: number;
  reward: number;
  finished_at: number | null;
}

const find = (kind: MysteryKind, name: string) => LISTS[kind].find((x) => x.name.toLowerCase() === name.trim().toLowerCase());

function validDay(key: string | undefined): string {
  const today = dayKey();
  if (!key) return today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) throw new GameError("Bad date.");
  const back = dayIndex(today) - dayIndex(key);
  // Dates like "2026-11-31" roll over into a real day; only the real spelling counts.
  if (Number.isNaN(back) || keyForIndex(dayIndex(key)) !== key || dayIndex(key) < 0 || back < 0 || back > ARCHIVE_DAYS) throw new GameError("That puzzle isn't available.", 404);
  return key;
}

export function mysteryDay(db: DB, profileId: string, key?: string): MysteryDay {
  const day = validDay(key);
  const kind = kindFor(day);
  const answer = answerFor(day);
  const row = db.prepare("SELECT guesses, solved, reward, finished_at FROM mystery_plays WHERE profile_id = ? AND day = ?").get(profileId, day) as PlayRow | undefined;
  const names: string[] = row ? JSON.parse(row.guesses) : [];
  const guesses: MysteryGuess[] = names.map((n) => ({ name: n, ...feedback(kind, find(kind, n)!, answer) }));
  const finished = !!row?.finished_at;
  const all = clues(kind, answer);
  const today = dayKey();
  return {
    day,
    number: dayIndex(day) + 1,
    kind,
    isToday: day === today,
    clues: all.slice(0, finished ? all.length : Math.min(all.length, guesses.length + 1)),
    totalClues: all.length,
    maxGuesses: MAX_GUESSES,
    guesses,
    status: !finished ? "playing" : row!.solved ? "solved" : "failed",
    answer: finished ? answer.name : null,
    reward: row?.reward ?? 0,
    options: LISTS[kind].map((x) => x.name).sort((x, y) => x.replace(/^the /, "").localeCompare(y.replace(/^the /, ""))),
    next: kindFor(keyForIndex(dayIndex(day) + 1)),
    others: finished ? othersFor(db, profileId, day) : [],
    archive: Array.from({ length: ARCHIVE_DAYS + 1 }, (_, i) => keyForIndex(dayIndex(today) - i))
      .filter((k) => dayIndex(k) >= 0)
      .map((k) => {
        const r = db.prepare("SELECT solved, finished_at FROM mystery_plays WHERE profile_id = ? AND day = ?").get(profileId, k) as { solved: number; finished_at: number | null } | undefined;
        return { day: k, number: dayIndex(k) + 1, kind: kindFor(k), status: !r?.finished_at ? "open" : r.solved ? "solved" : "failed" } as const;
      }),
  };
}

function othersFor(db: DB, profileId: string, day: string) {
  const rows = db.prepare("SELECT profile_id, guesses, solved FROM mystery_plays WHERE day = ? AND profile_id != ? AND finished_at IS NOT NULL ORDER BY finished_at").all(day, profileId) as {
    profile_id: string;
    guesses: string;
    solved: number;
  }[];
  return rows.map((r) => {
    const p = getProfile(db, r.profile_id);
    return { id: r.profile_id, name: p?.name ?? "?", cosmetics: equippedFor(db, r.profile_id), guesses: (JSON.parse(r.guesses) as string[]).length, solved: !!r.solved };
  });
}

export function mysteryGuess(db: DB, profileId: string, name: string, key?: string): { day: MysteryDay; freeCases: string[] } {
  const day = validDay(key);
  const kind = kindFor(day);
  const answer = answerFor(day);
  const pick = find(kind, String(name ?? ""));
  if (!pick) throw new GameError(`Pick a ${{ president: "president", state: "state", country: "country", person: "person" }[kind]} from the list.`);
  const freeCases: string[] = [];
  tx(db, () => {
    const row = db.prepare("SELECT guesses, finished_at FROM mystery_plays WHERE profile_id = ? AND day = ?").get(profileId, day) as PlayRow | undefined;
    if (row?.finished_at) throw new GameError("You've already finished this one.");
    const names: string[] = row ? JSON.parse(row.guesses) : [];
    if (names.includes(pick.name)) throw new GameError("You already guessed that.");
    names.push(pick.name);
    const solved = pick.name === answer.name;
    const done = solved || names.length >= MAX_GUESSES;
    // Only today's puzzle pays; the archive is just for fun.
    const reward = solved && day === dayKey() ? REWARD[names.length - 1] : 0;
    db.prepare(
      `INSERT INTO mystery_plays (profile_id, day, guesses, solved, reward, finished_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(profile_id, day) DO UPDATE SET guesses = excluded.guesses, solved = excluded.solved, reward = excluded.reward, finished_at = excluded.finished_at`,
    ).run(profileId, day, JSON.stringify(names), solved ? 1 : 0, reward, done ? Date.now() : null);
    if (reward) db.prepare("UPDATE profiles SET balance = balance + ? WHERE id = ?").run(reward, profileId);
    // Nailing it on the very first clue is worth a free Starlight Case too.
    if (solved && names.length === 1 && day === dayKey()) freeCases.push(grantFreeCase(db, profileId, "names"));
  });
  return { day: mysteryDay(db, profileId, day), freeCases };
}

/** For the menu badge: has this player finished today's puzzle? */
export function playedToday(db: DB, profileId: string): boolean {
  return !!db.prepare("SELECT 1 FROM mystery_plays WHERE profile_id = ? AND day = ? AND finished_at IS NOT NULL").get(profileId, dayKey());
}

/** The answer and clues for a day, e.g. for checking upcoming puzzles (npm run admin -- mystery). */
export function mysteryPreview(key: string) {
  const kind = kindFor(key);
  const a = answerFor(key);
  return { day: key, kind, answer: a.name, clues: clues(kind, a) };
}
