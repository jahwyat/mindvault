// Lifeline inventory (bought in the shop) plus the hint and crowd-vote logic the run engines use.
import { LIFELINES, LIFELINE_BY_ID, type LifelineCounts, type LifelineId } from "../shared/lifelines.ts";
import { tx, type DB } from "./db.ts";
import { GameError } from "./engine.ts";
import type { StoredQuestion } from "./questions.ts";

export const MAX_STACK = 99;

export function lifelineCounts(db: DB, profileId: string): LifelineCounts {
  const rows = db.prepare("SELECT kind, count FROM lifelines WHERE profile_id = ?").all(profileId) as { kind: LifelineId; count: number }[];
  const out: LifelineCounts = {};
  for (const l of LIFELINES) out[l.id] = 0;
  for (const r of rows) if (LIFELINE_BY_ID.has(r.kind)) out[r.kind] = r.count;
  return out;
}

export function buyLifeline(db: DB, profileId: string, kind: LifelineId, qty: number) {
  const def = LIFELINE_BY_ID.get(kind);
  if (!def) throw new GameError("No such lifeline.", 404);
  if (!Number.isInteger(qty) || qty < 1 || qty > 10) throw new GameError("Buy between 1 and 10 at a time.");
  tx(db, () => {
    const have = lifelineCounts(db, profileId)[kind] ?? 0;
    if (have + qty > MAX_STACK) throw new GameError(`You can hold up to ${MAX_STACK} of each.`);
    const { balance } = db.prepare("SELECT balance FROM profiles WHERE id = ?").get(profileId) as { balance: number };
    if (balance < def.price * qty) throw new GameError("Not enough money for that yet.", 402, "insufficient_funds");
    db.prepare("UPDATE profiles SET balance = balance - ? WHERE id = ?").run(def.price * qty, profileId);
    db.prepare(
      `INSERT INTO lifelines (profile_id, kind, count) VALUES (?, ?, ?)
       ON CONFLICT(profile_id, kind) DO UPDATE SET count = count + excluded.count`,
    ).run(profileId, kind, qty);
  });
}

/** Take one lifeline out of the player's inventory, or throw if they have none. */
export function spendLifeline(db: DB, profileId: string, kind: LifelineId) {
  const r = db.prepare("UPDATE lifelines SET count = count - 1 WHERE profile_id = ? AND kind = ? AND count > 0").run(profileId, kind);
  if (r.changes === 0) throw new GameError(`You don't have a ${LIFELINE_BY_ID.get(kind)?.label ?? "lifeline"} left. Grab more in the shop.`, 402);
}

// ---------------------------------------------------------------- hint

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SEASON = ["winter", "winter", "spring", "spring", "spring", "summer", "summer", "summer", "autumn", "autumn", "autumn", "winter"];

/** A true statement about the answer, and a test of which options it also fits. */
export interface Clue {
  text: string;
  fits: (option: string) => boolean;
}

/**
 * A clue that's true of the answer but also fits at least one wrong option, so it narrows things down
 * without settling it: "starts with C" when only one option does would be a freebie. Best is a clue that
 * leaves two options standing; failing that, three. If nothing fits a wrong option too, it rules one out.
 */
export function makeHint(q: StoredQuestion, rand = Math.random): string {
  return pickClue(q, rand).text;
}

export function pickClue(q: StoredQuestion, rand = Math.random): Clue {
  const options = [q.correct, ...q.incorrect].map((o) => o.trim());
  const answer = options[0];
  const clues = cluesFor(answer, q.text).filter((c) => c.fits(answer));
  const leaves = (c: Clue) => options.filter((o) => c.fits(o)).length;
  for (const want of [2, 3]) {
    const pool = clues.filter((c) => leaves(c) === want);
    if (pool.length) return pool[Math.floor(rand() * pool.length)];
  }
  const wrong = q.incorrect[Math.floor(rand() * q.incorrect.length)]?.trim();
  if (!wrong) return { text: "Trust your gut on this one.", fits: () => true };
  return { text: `It's not "${wrong}".`, fits: (o) => o.trim() !== wrong };
}

function cluesFor(answer: string, text: string): Clue[] {
  const date = parseDate(answer);
  if (date) return dateClues(date);
  const year = parseYear(answer);
  if (year !== null && /\byear\b|\bwhen\b|\bcentury\b/i.test(text)) return yearClues(year);
  const num = parseNum(answer);
  if (num !== null) return numberClues(num);
  return wordClues(answer);
}

type Day = { month: number; day: number; year: number };

function parseDate(s: string): Day | null {
  const m = /^([A-Z][a-z]+) (\d{1,2}), (\d{3,4})$/.exec(s.trim());
  if (!m || !MONTHS.includes(m[1])) return null;
  return { month: MONTHS.indexOf(m[1]), day: Number(m[2]), year: Number(m[3]) };
}

function parseNum(s: string): number | null {
  if (!/^-?[\d,.]+$/.test(s.trim())) return null;
  const n = Number(s.trim().replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

/** A year as a signed number (BC is negative), or null. */
function parseYear(s: string): number | null {
  const m = /^(\d{1,4})( BC)?$/.exec(s.trim());
  return m ? (m[2] ? -Number(m[1]) : Number(m[1])) : null;
}

const centuryOf = (y: number) => Math.floor((y - 1) / 100) + 1;

function dateClues(d: Day): Clue[] {
  const on = (test: (x: Day) => boolean) => (o: string) => {
    const x = parseDate(o);
    return !!x && test(x);
  };
  return [
    { text: `It's ${SEASON[d.month] === "autumn" ? "an" : "a"} ${SEASON[d.month]} date.`, fits: on((x) => SEASON[x.month] === SEASON[d.month]) },
    { text: d.month < 6 ? "It's in the first half of the year." : "It's in the second half of the year.", fits: on((x) => x.month < 6 === d.month < 6) },
    { text: d.day <= 15 ? "It's in the first half of the month." : "It's in the second half of the month.", fits: on((x) => x.day <= 15 === d.day <= 15) },
    ...yearClues(d.year).map((c) => ({ text: c.text, fits: on((x) => c.fits(String(x.year))) })),
  ];
}

function yearClues(y: number): Clue[] {
  const on = (test: (x: number) => boolean) => (o: string) => {
    const x = parseYear(o);
    return x !== null && test(x);
  };
  const out: Clue[] = [];
  if (y < 0) out.push({ text: "It's BC.", fits: on((x) => x < 0) });
  else {
    out.push({ text: `It's in the ${ordinal(centuryOf(y))} century.`, fits: on((x) => x > 0 && centuryOf(x) === centuryOf(y)) });
    if (y >= 1000) out.push({ text: `It's in the ${Math.floor(y / 10) * 10}s.`, fits: on((x) => Math.floor(x / 10) === Math.floor(y / 10)) });
  }
  out.push({ text: y % 2 === 0 ? "It's an even-numbered year." : "It's an odd-numbered year.", fits: on((x) => Math.abs(x % 2) === Math.abs(y % 2)) });
  // Before/after round years near the answer.
  for (const step of [10, 25, 50, 100]) {
    const below = Math.floor(y / step) * step;
    const above = below + step;
    if (below !== y && below !== 0) out.push({ text: `It's after ${yearName(below)}.`, fits: on((x) => x > below) });
    if (above !== 0) out.push({ text: `It's before ${yearName(above)}.`, fits: on((x) => x < above) });
  }
  return out;
}

function numberClues(n: number): Clue[] {
  const on = (test: (x: number) => boolean) => (o: string) => {
    const x = parseNum(o);
    return x !== null && test(x);
  };
  const out: Clue[] = [];
  if (Number.isInteger(n)) out.push({ text: n % 2 === 0 ? "It's an even number." : "It's an odd number.", fits: on((x) => Number.isInteger(x) && Math.abs(x % 2) === Math.abs(n % 2)) });
  // More/less than round numbers near the answer.
  const mag = Math.pow(10, Math.max(0, Math.floor(Math.log10(Math.abs(n) || 1))));
  for (const step of [mag / 2, mag, mag * 5].filter((s) => s >= 1)) {
    const below = Math.floor(n / step) * step;
    const above = below + step;
    if (below !== n) out.push({ text: `It's more than ${below.toLocaleString("en-US")}.`, fits: on((x) => x > below) });
    out.push({ text: `It's less than ${above.toLocaleString("en-US")}.`, fits: on((x) => x < above) });
  }
  return out;
}

function wordClues(a: string): Clue[] {
  const core = (s: string) => s.trim().replace(/^(the|a|an) /i, "");
  const letters = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
  const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
  const initial = (s: string) => core(s).charAt(0).toUpperCase();
  const first = initial(a);
  const last = letters(a).slice(-1);
  const len = letters(a).length;
  const n = words(a);
  const vowel = (c: string) => /^[AEIOU]$/.test(c);
  const out: Clue[] = [
    { text: `It starts with "${first}".`, fits: (o) => initial(o) === first },
    { text: n === 1 ? "It's a single word." : `It's ${n} words.`, fits: (o) => words(o) === n },
    { text: `It ends in "${last}".`, fits: (o) => letters(o).slice(-1) === last },
    { text: vowel(first) ? "It starts with a vowel." : "It starts with a consonant.", fits: (o) => vowel(initial(o)) === vowel(first) },
    { text: first <= "M" ? "It starts with a letter from A to M." : "It starts with a letter from N to Z.", fits: (o) => initial(o) <= "M" === first <= "M" },
    { text: len <= 8 ? "It's 8 letters or fewer." : "It's longer than 8 letters.", fits: (o) => letters(o).length <= 8 === len <= 8 },
    { text: len % 2 === 0 ? "It has an even number of letters." : "It has an odd number of letters.", fits: (o) => letters(o).length % 2 === len % 2 },
  ];
  if (n === 1) out.push({ text: `It's ${len} letters long.`, fits: (o) => letters(o).length === len });
  if (/(\p{L})\1/u.test(a.toLowerCase())) out.push({ text: 'It has a double letter in it (like "ll" or "ee").', fits: (o) => /(\p{L})\1/u.test(o.toLowerCase()) });
  // A letter it contains, skipping the commonest ones since nearly every option has them.
  for (const ch of new Set(letters(a).replace(/[^a-z]/g, "").replace(/[aeinorst]/g, ""))) {
    out.push({ text: `It has the letter "${ch.toUpperCase()}" in it.`, fits: (o) => letters(o).includes(ch) });
  }
  return out;
}

function yearName(y: number): string {
  return y < 0 ? `${-y} BC` : String(y);
}

function ordinal(c: number): string {
  const suffix = c % 10 === 1 && c !== 11 ? "st" : c % 10 === 2 && c !== 12 ? "nd" : c % 10 === 3 && c !== 13 ? "rd" : "th";
  return `${c}${suffix}`;
}

// ---------------------------------------------------------------- crowd

/** How often a crowd gets a question right, by difficulty. Hard questions can fool the crowd. */
const CROWD_ACCURACY = [0, 0.82, 0.68, 0.55, 0.45, 0.36];

export function crowdPoll(difficulty: number, correctIndex: number, removed: Set<number>, rand = Math.random): number[] {
  const live = [0, 1, 2, 3].filter((i) => !removed.has(i));
  const base = CROWD_ACCURACY[Math.max(1, Math.min(5, difficulty))];
  // With fewer options left the crowd does better, as people would.
  const share = Math.min(0.95, Math.max(0.15, base + (4 - live.length) * 0.1 + (rand() - 0.5) * 0.2));
  const wrong = live.filter((i) => i !== correctIndex);
  const weights = wrong.map(() => 0.3 + rand());
  const total = weights.reduce((s, w) => s + w, 0);
  const raw = [0, 0, 0, 0];
  raw[correctIndex] = share * 100;
  wrong.forEach((i, k) => (raw[i] = ((1 - share) * 100 * weights[k]) / total));
  // Round to whole percents that still add up to 100.
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((s, v) => s + v, 0);
  const order = live.slice().sort((x, y) => raw[y] - Math.floor(raw[y]) - (raw[x] - Math.floor(raw[x])));
  for (const i of order) if (left-- > 0) out[i]++;
  return out;
}

/** Lifelines handed out rather than bought (the owner's gifts). */
export function addLifelines(db: DB, profileId: string, kind: string, n: number) {
  db.prepare(
    `INSERT INTO lifelines (profile_id, kind, count) VALUES (?, ?, ?)
     ON CONFLICT(profile_id, kind) DO UPDATE SET count = count + excluded.count`,
  ).run(profileId, kind, n);
}
