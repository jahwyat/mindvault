// Mystery Road Trip (the "trail" in code): a weekly drive across countries, capital to capital. Everyone
// shares the same route. Each day's leg burns gas and snacks; five questions about where you are earn them
// back. Run dry and you're stranded. Reach the destination by Sunday for a payout and a free case.
// Daily hooks: a road streak that pays more every day, passport stamps for every country you drive
// through, and a gas-station scratch card for every finished leg.
import type {
  TrailAnswerResult, TrailDayLog, TrailEvent, TrailPrize, TrailQuestion, TrailScratchResult, TrailStreak, TrailView,
} from "../shared/trail.ts";
import { tx, type DB } from "./db.ts";
import { GameError } from "./engine.ts";
import { TIME_ZONE } from "./mystery.ts";
import { getProfile } from "./profiles.ts";
import { equippedFor, grantFreeCase } from "./shop.ts";
import { inName, TRIP_COUNTRIES, type TripCountry, type TripPerson } from "./trail-world.ts";

export const DAYS = 7;
export const MAX_SUPPLY = 10;
/** What each day's leg costs, in snacks and in gas. */
export const DAY_COST = 5;
export const QUESTIONS_PER_DAY = 5;
export const QUESTION_MS = 20_000;
const LATE_GRACE_MS = 2_500;
const PAY_PER_CORRECT = 5_000;
const PERFECT_DAY_BONUS = 10_000;
const ARRIVAL_BONUS = 100_000;
const PAY_PER_SUPPLY_LEFT = 5_000;
/** The road streak pays this much per day of streak, up to the cap. */
const STREAK_STEP = 2_000;
const STREAK_CAP = 15;
/** Every this-many days of streak, a free case. */
const STREAK_CASE_EVERY = 7;
const NEW_STAMP_BONUS = 10_000;
const TOW_COST = 150_000;
const TOW_SUPPLY = 7;
/** Trail weeks are numbered from the Monday the game launched. */
const EPOCH_MONDAY = "2026-10-12";

// ---------------------------------------------------------------- calendar

const dayKey = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const DAY_MS = 86_400_000;

/** Which trail week and day (0 = Monday … 6 = Sunday) it is. */
export function calendar(now = new Date()) {
  const key = dayKey(now);
  const t = Date.parse(key);
  const day = (new Date(t).getUTCDay() + 6) % 7;
  const week = Math.round((t - day * DAY_MS - Date.parse(EPOCH_MONDAY)) / (7 * DAY_MS));
  // Milliseconds until midnight Central, give or take an hour across DST changes.
  const tomorrow = dayKey(new Date(now.getTime() + DAY_MS));
  let lo = now.getTime();
  let hi = now.getTime() + DAY_MS;
  while (hi - lo > 1000) {
    const mid = Math.floor((lo + hi) / 2);
    if (dayKey(new Date(mid)) === tomorrow) hi = mid;
    else lo = mid;
  }
  return { week, day, msToNextDay: hi - now.getTime() };
}
const weekStart = (week: number) => new Date(Date.parse(EPOCH_MONDAY) + week * 7 * DAY_MS);
/** A running day number, so streaks carry across weeks. */
const dayNumber = (week: number, day: number) => week * DAYS + day;

// ---------------------------------------------------------------- seeded randomness

function rng(seed: string) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  let s = h >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
function shuffle<T>(xs: T[], r: () => number): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------------------------------------------------------------- route

const COUNTRY = new Map(TRIP_COUNTRIES.map((c) => [c.name, c]));

function bfs(from: string): Map<string, number> {
  const dist = new Map([[from, 0]]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const n of COUNTRY.get(cur)!.borders) {
      if (!dist.has(n)) {
        dist.set(n, dist.get(cur)! + 1);
        queue.push(n);
      }
    }
  }
  return dist;
}

/** Every (start, end) pair exactly a week's drive apart. */
const PAIRS = TRIP_COUNTRIES.flatMap((a) => [...bfs(a.name)].filter(([, d]) => d === DAYS).map(([b]) => [a.name, b] as const));

const routes = new Map<number, string[]>();
/** The week's route: 8 countries, each bordering the next. Day d drives from route[d] to route[d + 1]. */
export function routeFor(week: number): string[] {
  const cached = routes.get(week);
  if (cached) return cached;
  const r = rng(`trip-route:${week}`);
  // Keep it fresh: no start or finish from the last month, and not much of last week's road again.
  const recent = week > 0 ? Array.from({ length: Math.min(4, week) }, (_, i) => routeFor(week - 1 - i)) : [];
  const endpoints = new Set(recent.flatMap((p) => [p[0], p[DAYS]]));
  const lastWeek = new Set(recent[0] ?? []);
  let path: string[] = [];
  for (let tries = 0; tries < 300; tries++) {
    // The destination is exactly 7 countries away, so the week's legs get there with no backtracking.
    const [start, end] = PAIRS[Math.floor(r() * PAIRS.length)];
    const toEnd = bfs(end);
    // Drive a random shortest path, so the road never doubles back.
    path = [start];
    while (path.length <= DAYS) {
      const here = path[path.length - 1];
      const steps = COUNTRY.get(here)!.borders.filter((n) => toEnd.get(n) === DAYS - path.length);
      path.push(steps[Math.floor(r() * steps.length)]);
    }
    if (!endpoints.has(start) && !endpoints.has(end) && path.filter((n) => lastWeek.has(n)).length <= 2) break;
  }
  routes.set(week, path);
  return path;
}

/** The map's window: the week's whole region, padded and stretched to the map's 600×340 shape. */
function boundsFor(route: string[]) {
  const cs = route.map((n) => COUNTRY.get(n)!);
  let minLat = Math.min(...cs.map((c) => c.lat)) - 4;
  let maxLat = Math.max(...cs.map((c) => c.lat)) + 4;
  let minLon = Math.min(...cs.map((c) => c.lon)) - 6;
  let maxLon = Math.max(...cs.map((c) => c.lon)) + 6;
  const cos = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const want = 600 / 340;
  const x = (maxLon - minLon) * cos;
  const y = maxLat - minLat;
  if (x / y < want) {
    const grow = (y * want) / cos - (maxLon - minLon);
    minLon -= grow / 2;
    maxLon += grow / 2;
  } else {
    const grow = x / want - y;
    minLat -= grow / 2;
    maxLat += grow / 2;
  }
  return { minLat, maxLat, minLon, maxLon };
}

// ---------------------------------------------------------------- events

const EVENTS: TrailEvent[] = [
  { text: "A roadside fruit stand waves you over with free samples.", food: 2, fuel: 0 },
  { text: "The gas station is running a fill-up special.", food: 0, fuel: 2 },
  { text: "A friendly local invites you to dinner and tops up your tank.", food: 1, fuel: 1 },
  { text: "A long downhill stretch: you coast for miles and barely touch the gas.", food: 0, fuel: 2 },
  { text: "A market vendor slips an extra bag of snacks into your car.", food: 2, fuel: 0 },
  { text: "A flat tire. You trade snacks for a patch-up at the garage.", food: -2, fuel: 0 },
  { text: "A wrong turn adds an hour of driving.", food: 0, fuel: -2 },
  { text: "A long line at the border crossing: the engine idles and everyone gets hungry.", food: -1, fuel: -1 },
  { text: "Birds raided your snacks at a rest stop.", food: -2, fuel: 0 },
  { text: "A leaky fuel line drips away part of your tank.", food: 0, fuel: -2 },
];
/** The day's event, shared by everyone on the road (about 60% of days have one). */
export function eventFor(week: number, day: number): TrailEvent | null {
  const r = rng(`trip-event:${week}:${day}`);
  return r() < 0.6 ? EVENTS[Math.floor(r() * EVENTS.length)] : null;
}

// ---------------------------------------------------------------- questions

interface Built {
  tag: TrailQuestion["tag"];
  text: string;
  answers: string[];
  correct: number;
  explain: string;
}

/** Other countries, nearest capital first. */
const near = (c: TripCountry) =>
  TRIP_COUNTRIES.filter((x) => x !== c)
    .map((x) => ({ x, d: (x.lat - c.lat) ** 2 + ((x.lon - c.lon) * Math.cos((c.lat * Math.PI) / 180)) ** 2 }))
    .sort((a, b) => a.d - b.d)
    .map((e) => e.x);
const PEOPLE_FROM = new Map<string, string>(TRIP_COUNTRIES.flatMap((c) => c.people.map((p) => [p.name, c.name] as [string, string])));

/** The words in "Swahili and English" or "German, French, Italian and Romansh". */
const tokens = (s: string) => s.toLowerCase().split(/,\s*|\s+and\s+|\s+/).filter((w) => w.length > 2 && w !== "more");

/** Three wrong answers plus the right one, shuffled. With `clash`, wrong answers can't share a word with the right one. */
function options(correct: string, wrong: (string | null)[], r: () => number, clash = false): { answers: string[]; correct: number } {
  const right = new Set(tokens(correct));
  const pool = [...new Set(wrong.filter((w): w is string => !!w && w !== correct && (!clash || !tokens(w).some((t) => right.has(t)))))];
  const answers = shuffle([correct, ...shuffle(pool, r).slice(0, 3)], r);
  return { answers, correct: answers.indexOf(correct) };
}

type Maker = (c: TripCountry, r: () => number, ctx: { avoid: Set<string>; usedPeople: Set<string> }) => Built | null;

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

const capital: Maker = (c, r) => {
  const o = options(c.capital, near(c).slice(0, 8).map((x) => x.capital), r);
  return { tag: "food", text: `You've pulled into ${inName(c)}. What's the capital?`, ...o, explain: `${c.capital} is the capital of ${inName(c)}.` };
};
const currency: Maker = (c, r) => {
  if (!c.currency) return null;
  const o = options(c.currency, near(c).slice(0, 25).map((x) => x.currency), r, true);
  return { tag: "fuel", text: `You need cash for the tolls. What's the currency in ${inName(c)}?`, ...o, explain: `${cap(inName(c))} uses the ${c.currency}.` };
};
const language: Maker = (c, r) => {
  if (!c.language) return null;
  const o = options(c.language, near(c).slice(0, 25).map((x) => x.language), r, true);
  return { tag: "fuel", text: `You flip on the car radio. What language are you most likely to hear in ${inName(c)}?`, ...o, explain: `In ${inName(c)}: ${c.language}.` };
};
const neighbor: Maker = (c, r, { avoid }) => {
  const choices = c.borders.filter((b) => !avoid.has(b));
  if (!choices.length) return null;
  const right = choices[Math.floor(r() * choices.length)];
  const wrong = near(c).filter((x) => !c.borders.includes(x.name)).slice(0, 6).map((x) => x.name);
  const o = options(right, wrong, r);
  return { tag: "fuel", text: `Checking the map: which of these countries shares a border with ${inName(c)}?`, ...o, explain: `${cap(inName(c))} borders ${c.borders.join(", ")}.` };
};
const city: Maker = (c, r) => {
  if (!c.city) return null;
  const o = options(c.city, near(c).slice(0, 10).map((x) => x.city), r);
  return { tag: "food", text: `A hitchhiker asks if you're headed their way. Which of these cities is in ${inName(c)}?`, ...o, explain: `${c.city} is in ${inName(c)}.` };
};
const dish: Maker = (c, r) => {
  if (!c.dish) return null;
  const o = options(c.dish, near(c).slice(0, 14).map((x) => x.dish), r);
  return { tag: "food", text: `Lunch stop! Which of these is a local specialty in ${inName(c)}?`, ...o, explain: `${cap(c.dish)}: a classic of ${inName(c)}.` };
};
const landmark: Maker = (c, r) => {
  if (!c.landmark) return null;
  const o = options(c.landmark, near(c).slice(0, 12).map((x) => x.landmark), r);
  return { tag: "fuel", text: `Worth a detour: which of these sights is in ${inName(c)}?`, ...o, explain: `${cap(c.landmark)} is in ${inName(c)}.` };
};
const unusedPerson = (c: TripCountry, r: () => number, used: Set<string>): TripPerson | null => {
  const left = c.people.filter((p) => !used.has(p.name));
  return left.length ? left[Math.floor(r() * left.length)] : null;
};
/** Someone else's famous people, from nearby first so it isn't a giveaway. */
const otherPeople = (c: TripCountry, r: () => number) =>
  near(c).slice(0, 30).flatMap((x) => shuffle(x.people, r).slice(0, 1)).map((p) => p.name);
const bornHere: Maker = (c, r, { usedPeople }) => {
  const p = unusedPerson(c, r, usedPeople);
  if (!p) return null;
  usedPeople.add(p.name);
  const o = options(p.name, otherPeople(c, r), r);
  return {
    tag: "food",
    text: `A statue in the town square honors someone born in what is now ${inName(c)}. Who is it?`,
    ...o,
    explain: `${p.name}, who ${p.did}, was born in what is now ${inName(c)}.${wrongOrigins(o, p.name)}`,
  };
};
const whoDid: Maker = (c, r, { usedPeople }) => {
  const p = unusedPerson(c, r, usedPeople);
  if (!p) return null;
  usedPeople.add(p.name);
  const o = options(p.name, shuffle(TRIP_COUNTRIES.flatMap((x) => x.people), r).filter((x) => x.name !== p.name).map((x) => x.name), r);
  return {
    tag: "fuel",
    text: `A museum here in ${inName(c)} celebrates a local who ${p.did}. Who was it?`,
    ...o,
    explain: `${p.name} ${p.did}, and was born in what is now ${inName(c)}.${wrongOrigins(o, p.name)}`,
  };
};
/** " (The others: Kafka was born in the Czech Republic, …)" so a people question teaches all four. */
function wrongOrigins(o: { answers: string[] }, right: string) {
  const others = o.answers.filter((a) => a !== right).map((a) => `${a}, ${inName(COUNTRY.get(PEOPLE_FROM.get(a)!)!)}`);
  return others.length ? ` The others: ${others.join("; ")}.` : "";
}

/** The day's five questions, the same for everyone. Q5 is the road sign for the next country. */
export function questionsFor(week: number, day: number): Built[] {
  const route = routeFor(week);
  const here = COUNTRY.get(route[day])!;
  const next = COUNTRY.get(route[day + 1])!;
  const r = rng(`trip-q:${week}:${day}`);
  const ctx = { avoid: new Set([next.name, route[day - 1] ?? ""]), usedPeople: new Set<string>() };
  const used = new Set<Maker>([capital]);
  const pick = (makers: Maker[], tag: "food" | "fuel", fallback: Maker[]): Built => {
    for (const m of [...shuffle(makers, r), ...shuffle(fallback, r)]) {
      if (used.has(m)) continue;
      const q = m(here, r, ctx);
      if (q && q.answers.length === 4) {
        used.add(m);
        return { ...q, tag };
      }
    }
    return { ...capital(here, r, ctx)!, tag };
  };
  const facts = [currency, language, neighbor, city, dish, landmark];
  const q1 = { ...capital(here, r, ctx)!, tag: "food" as const };
  const q2 = pick([currency, language, neighbor], "fuel", facts);
  // Every day has a famous local if the country has one, often two.
  const q3 = pick([bornHere, whoDid], "food", facts);
  const q4 = pick(r() < 0.5 ? [whoDid, bornHere] : [dish, landmark, city], "fuel", facts);

  // The road sign: where does the road go next? Other neighbors make the wrong answers.
  const others = here.borders.filter((b) => b !== next.name && b !== route[day - 1]);
  const filler = near(here).filter((x) => x.name !== next.name && !others.includes(x.name) && x.name !== route[day - 1]).map((x) => x.name);
  const o = options(next.name, [...shuffle(others, r), ...filler].slice(0, 3), r);
  const last = day === DAYS - 1;
  const q5: Built = {
    tag: "both",
    text: last
      ? `The final stretch! A billboard about your destination reads: "${next.fact}" Where does the road trip end?`
      : `A sign at the border reads: "${next.fact}" Which country are you driving into?`,
    ...o,
    explain: `The road crosses into ${inName(next)}.`,
  };
  return [q1, q2, q3, q4, q5];
}

// ---------------------------------------------------------------- scratch cards

const PRIZES: { w: number; prize: Omit<TrailPrize, "scratched"> }[] = [
  { w: 30, prize: { kind: "cash", amount: 5_000, label: "$5,000" } },
  { w: 24, prize: { kind: "cash", amount: 10_000, label: "$10,000" } },
  { w: 14, prize: { kind: "cash", amount: 25_000, label: "$25,000" } },
  { w: 10, prize: { kind: "food", amount: 3, label: "+3 🍔 snacks" } },
  { w: 10, prize: { kind: "fuel", amount: 3, label: "+3 ⛽ gas" } },
  { w: 6, prize: { kind: "cash", amount: 50_000, label: "$50,000" } },
  { w: 3, prize: { kind: "cash", amount: 100_000, label: "$100,000 JACKPOT" } },
  { w: 3, prize: { kind: "case", amount: 1, label: "A FREE CASE" } },
];
/** Seeded per player and day, so reloading can't reroll it. */
function rollPrize(id: string, week: number, day: number): TrailPrize {
  const total = PRIZES.reduce((a, p) => a + p.w, 0);
  let x = rng(`trip-prize:${id}:${week}:${day}`)() * total;
  for (const p of PRIZES) if ((x -= p.w) < 0) return { ...p.prize, scratched: false };
  return { ...PRIZES[0].prize, scratched: false };
}

// ---------------------------------------------------------------- players

interface RunRow {
  profile_id: string;
  week: number;
  joined_day: number;
  /** Last day whose leg has been paid for (set out on, or missed). */
  paid_day: number;
  food: number;
  fuel: number;
  status: "alive" | "dead" | "arrived";
  died_day: number | null;
  correct: number;
  earned: number;
  log: string;
  /** Today's progress: which question, when it was served, and how each went. */
  cur: string | null;
  towed: number;
}
interface Cur {
  day: number;
  q: number;
  servedAt: number;
  results: boolean[];
}

const getRun = (db: DB, id: string, week: number) =>
  db.prepare("SELECT * FROM trail_runs WHERE profile_id = ? AND week = ?").get(id, week) as RunRow | undefined;
const clamp = (n: number) => Math.max(0, Math.min(MAX_SUPPLY, n));
const balance = (db: DB, id: string) => (db.prepare("SELECT balance FROM profiles WHERE id = ?").get(id) as { balance: number } | undefined)?.balance ?? 0;
const pay = (db: DB, id: string, cash: number) => cash && db.prepare("UPDATE profiles SET balance = balance + ? WHERE id = ?").run(cash, id);

/** Pay for every leg up to and including `upTo` that hasn't been paid. Missed days just cost; can't pay = stranded. */
function payThrough(run: RunRow, upTo: number, today: number) {
  const log: TrailDayLog[] = JSON.parse(run.log);
  for (let d = run.paid_day + 1; d <= upTo && run.status === "alive"; d++) {
    run.food -= DAY_COST;
    run.fuel -= DAY_COST;
    run.paid_day = d;
    const missed = d < today;
    if (run.food < 0 || run.fuel < 0) {
      run.status = "dead";
      run.died_day = d;
      run.food = Math.max(0, run.food);
      run.fuel = Math.max(0, run.fuel);
      log.push({ day: d, missed, correct: 0, food: 0, fuel: 0, died: true });
      break;
    }
    const ev = eventFor(run.week, d);
    if (ev) {
      run.food = clamp(run.food + ev.food);
      run.fuel = clamp(run.fuel + ev.fuel);
    }
    if (missed) log.push({ day: d, missed: true, correct: 0, food: 0, fuel: 0 });
  }
  run.log = JSON.stringify(log);
}

/** Catch a run up on days the player skipped (and, after Sunday, on the end of the week). In memory only. */
function settle(run: RunRow, week: number, today: number) {
  if (run.status !== "alive") return;
  const throughDay = run.week < week ? DAYS : today; // a past week: everything up to Sunday is over
  // An unfinished day that has ended counts as done, with whatever was answered.
  const cur: Cur | null = run.cur ? JSON.parse(run.cur) : null;
  if (cur && (run.week < week || cur.day < today)) closeDay(run, cur);
  payThrough(run, throughDay - 1, throughDay);
}

/** Finish a day's leg: log it, and if it was the last one, the car arrives. */
function closeDay(run: RunRow, cur: Cur) {
  const log: TrailDayLog[] = JSON.parse(run.log);
  const right = cur.results.filter(Boolean).length;
  if (!log.some((l) => l.day === cur.day)) {
    const gained = gains(cur.results);
    log.push({ day: cur.day, missed: false, correct: right, food: gained.food, fuel: gained.fuel, results: cur.results });
  }
  run.log = JSON.stringify(log);
  run.cur = null;
  if (cur.day === DAYS - 1 && run.status === "alive" && cur.results.length >= QUESTIONS_PER_DAY) run.status = "arrived";
}

const TAG_REWARD: Record<TrailQuestion["tag"], { food: number; fuel: number }> = {
  food: { food: 3, fuel: 0 },
  fuel: { food: 0, fuel: 3 },
  both: { food: 2, fuel: 2 },
};
const TAGS: TrailQuestion["tag"][] = ["food", "fuel", "food", "fuel", "both"];
function gains(results: boolean[]) {
  return results.reduce(
    (a, ok, i) => (ok ? { food: a.food + TAG_REWARD[TAGS[i]].food, fuel: a.fuel + TAG_REWARD[TAGS[i]].fuel } : a),
    { food: 0, fuel: 0 },
  );
}

function save(db: DB, run: RunRow) {
  db.prepare(
    `UPDATE trail_runs SET paid_day = ?, food = ?, fuel = ?, status = ?, died_day = ?, correct = ?, earned = ?, log = ?, cur = ?, towed = ?
     WHERE profile_id = ? AND week = ?`,
  ).run(run.paid_day, run.food, run.fuel, run.status, run.died_day, run.correct, run.earned, run.log, run.cur, run.towed, run.profile_id, run.week);
}

/** Weeks in a row this player reached the destination (counting this week if they already have). */
function arrivalStreak(db: DB, id: string, week: number): number {
  const rows = db.prepare("SELECT week, status FROM trail_runs WHERE profile_id = ? AND week <= ? ORDER BY week DESC").all(id, week) as { week: number; status: string }[];
  let n = 0;
  let expect = rows[0]?.week === week && rows[0].status !== "arrived" ? week - 1 : week;
  for (const r of rows) {
    if (r.week > expect) continue;
    if (r.week !== expect || r.status !== "arrived") break;
    n++;
    expect--;
  }
  return n;
}

// ---------------------------------------------------------------- road streak & passport

interface StreakRow {
  streak: number;
  best: number;
  last_day: number;
}
const getStreakRow = (db: DB, id: string) =>
  db.prepare("SELECT streak, best, last_day FROM trail_streaks WHERE profile_id = ?").get(id) as StreakRow | undefined;
const bonusFor = (streak: number) => STREAK_STEP * Math.min(streak, STREAK_CAP);

export function roadStreak(db: DB, id: string, now = new Date()): TrailStreak {
  const { week, day } = calendar(now);
  const today = dayNumber(week, day);
  const row = getStreakRow(db, id);
  const current = row && row.last_day >= today - 1 ? row.streak : 0;
  const doneToday = row?.last_day === today;
  return { current, best: row?.best ?? 0, atRisk: current > 0 && !doneToday, nextBonus: bonusFor(current + 1) };
}

/** A leg was finished today: extend the streak and pay for it. Returns the bonus and any milestone case. */
function extendStreak(db: DB, id: string, week: number, day: number) {
  const today = dayNumber(week, day);
  const row = getStreakRow(db, id);
  if (row?.last_day === today) return { streak: row.streak, bonus: 0, freeCase: null };
  const streak = row && row.last_day === today - 1 ? row.streak + 1 : 1;
  db.prepare(
    `INSERT INTO trail_streaks (profile_id, streak, best, last_day) VALUES (?, ?, ?, ?)
     ON CONFLICT(profile_id) DO UPDATE SET streak = excluded.streak, best = MAX(best, excluded.best), last_day = excluded.last_day`,
  ).run(id, streak, streak, today);
  return { streak, bonus: bonusFor(streak), freeCase: streak % STREAK_CASE_EVERY === 0 ? grantFreeCase(db, id) : null };
}

/** Stamp a country into the passport. True if it's the first time. */
function stamp(db: DB, id: string, country: string): boolean {
  const had = db.prepare("SELECT 1 FROM trail_stamps WHERE profile_id = ? AND country = ?").get(id, country);
  if (had) db.prepare("UPDATE trail_stamps SET visits = visits + 1 WHERE profile_id = ? AND country = ?").run(id, country);
  else db.prepare("INSERT INTO trail_stamps (profile_id, country, first_at) VALUES (?, ?, ?)").run(id, country, Date.now());
  return !had;
}
const stamps = (db: DB, id: string) =>
  (db.prepare("SELECT country FROM trail_stamps WHERE profile_id = ? ORDER BY first_at").all(id) as { country: string }[]).map((r) => r.country);

// ---------------------------------------------------------------- API

export function trailView(db: DB, id: string, now = new Date()): TrailView {
  const { week, day, msToNextDay } = calendar(now);
  const route = routeFor(week);
  let run = getRun(db, id, week);
  if (run) {
    settle(run, week, day);
    save(db, run);
    run = getRun(db, id, week)!;
  }
  const cur: Cur | null = run?.cur ? JSON.parse(run.cur) : null;
  const log: TrailDayLog[] = run ? JSON.parse(run.log) : [];
  const playedToday = log.some((l) => l.day === day && !l.missed && !l.died);
  const qs = cur ? questionsFor(week, cur.day) : null;
  const question: TrailQuestion | null =
    cur && qs && cur.q < QUESTIONS_PER_DAY
      ? { index: cur.q, tag: qs[cur.q].tag, text: qs[cur.q].text, answers: qs[cur.q].answers, timeLimitMs: QUESTION_MS, elapsedMs: Math.max(0, Date.now() - cur.servedAt) }
      : null;
  // You know where you've been (and today's country); the rest of the road is a mystery until you cross into it.
  const reached = run ? (run.status === "dead" ? run.died_day! : playedToday || run.status === "arrived" ? day + 1 : day) : day;
  const known = route.slice(0, Math.min(reached, DAYS) + 1);
  const start = weekStart(week);
  const fmt = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const bounds = boundsFor(route);
  const endC = COUNTRY.get(route[DAYS])!;

  return {
    week,
    weekLabel: `${fmt(start)} – ${fmt(new Date(start.getTime() + 6 * DAY_MS))}`,
    day,
    msToNextDay,
    start: route[0],
    end: route[DAYS],
    known,
    map: TRIP_COUNTRIES.filter((c) => c.lat >= bounds.minLat && c.lat <= bounds.maxLat && c.lon >= bounds.minLon && c.lon <= bounds.maxLon).map((c) => ({ name: c.name, lat: c.lat, lon: c.lon })),
    bounds,
    endPoint: { lat: endC.lat, lon: endC.lon },
    event: run && run.status === "alive" && (cur || playedToday) ? eventFor(week, day) : null,
    run: run
      ? {
          food: run.food,
          fuel: run.fuel,
          status: run.status,
          joinedDay: run.joined_day,
          diedDay: run.died_day,
          diedIn: run.died_day != null ? route[run.died_day] : null,
          correct: run.correct,
          earned: run.earned,
          log,
          today: cur ? "playing" : playedToday || run.status === "arrived" ? "done" : run.status === "alive" ? "ready" : "over",
          results: cur?.results ?? log.find((l) => l.day === day && !l.missed)?.results ?? [],
          question,
          streak: arrivalStreak(db, id, week),
          canTow: run.status === "dead" && !run.towed,
        }
      : null,
    canJoin: !run,
    wagonTrain: convoy(db, week, day),
    roadStreak: roadStreak(db, id, now),
    passport: { stamps: stamps(db, id), total: TRIP_COUNTRIES.length },
    rules: {
      maxSupply: MAX_SUPPLY, dayCost: DAY_COST, payPerCorrect: PAY_PER_CORRECT, perfectDayBonus: PERFECT_DAY_BONUS, arrivalBonus: ARRIVAL_BONUS,
      payPerSupplyLeft: PAY_PER_SUPPLY_LEFT, streakStep: STREAK_STEP, streakCap: STREAK_CAP, newStampBonus: NEW_STAMP_BONUS, towCost: TOW_COST,
    },
  };
}

function convoy(db: DB, week: number, day: number) {
  const rows = db.prepare("SELECT * FROM trail_runs WHERE week = ?").all(week) as unknown as RunRow[];
  const route = routeFor(week);
  return rows
    .map((r) => {
      settle(r, week, day); // in-memory catch-up so the standings are honest about who has run dry
      const p = getProfile(db, r.profile_id);
      const done = (JSON.parse(r.log) as TrailDayLog[]).some((l) => l.day === day && !l.missed && !l.died);
      return {
        id: r.profile_id,
        name: p?.name ?? "?",
        cosmetics: equippedFor(db, r.profile_id),
        status: r.status,
        diedIn: r.died_day != null ? route[r.died_day] : null,
        at: r.died_day != null ? route[r.died_day] : route[Math.min(DAYS, r.status === "arrived" || done ? day + 1 : day)],
        correct: r.correct,
        food: r.food,
        fuel: r.fuel,
        roadStreak: roadStreak(db, r.profile_id).current,
      };
    })
    .sort((a, b) => rank(b.status) - rank(a.status) || b.correct - a.correct);
}
const rank = (s: string) => (s === "arrived" ? 2 : s === "alive" ? 1 : 0);

export function joinTrail(db: DB, id: string, now = new Date()): TrailView {
  const { week, day } = calendar(now);
  db.prepare(
    `INSERT OR IGNORE INTO trail_runs (profile_id, week, joined_day, paid_day, food, fuel, status, correct, earned, log, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'alive', 0, 0, '[]', ?)`,
  ).run(id, week, day, day - 1, MAX_SUPPLY, MAX_SUPPLY, Date.now());
  return trailView(db, id, now);
}

/** Set out on today's leg: pay for it, meet the day's event, and get the first question. */
export function setOut(db: DB, id: string, now = new Date()): TrailView {
  const { week, day } = calendar(now);
  tx(db, () => {
    const run = getRun(db, id, week);
    if (!run) throw new GameError("Join the road trip first.");
    settle(run, week, day);
    if (run.status !== "alive") return save(db, run);
    const log: TrailDayLog[] = JSON.parse(run.log);
    if (run.cur || log.some((l) => l.day === day)) return save(db, run);
    payThrough(run, day, day);
    if (run.status === "alive") run.cur = JSON.stringify({ day, q: 0, servedAt: Date.now(), results: [] } satisfies Cur);
    save(db, run);
  });
  return trailView(db, id, now);
}

export function answerTrail(db: DB, id: string, choice: number | null, now = new Date()): TrailAnswerResult {
  const { week, day } = calendar(now);
  let result: Omit<TrailAnswerResult, "view"> | null = null;
  tx(db, () => {
    const run = getRun(db, id, week);
    if (!run) throw new GameError("Join the road trip first.");
    settle(run, week, day);
    const cur: Cur | null = run.cur ? JSON.parse(run.cur) : null;
    if (!cur || run.status !== "alive") {
      save(db, run);
      throw new GameError("No question is waiting. Hit the road first.");
    }
    const q = questionsFor(week, cur.day)[cur.q];
    const late = Date.now() - cur.servedAt > QUESTION_MS + LATE_GRACE_MS;
    const correct = !late && choice === q.correct;
    cur.results.push(correct);
    const reward = correct ? TAG_REWARD[q.tag] : { food: 0, fuel: 0 };
    run.food = clamp(run.food + reward.food);
    run.fuel = clamp(run.fuel + reward.fuel);
    let cash = 0;
    if (correct) {
      run.correct++;
      cash += PAY_PER_CORRECT;
    }
    const done = cur.results.length >= QUESTIONS_PER_DAY;
    if (done && cur.results.every(Boolean)) cash += PERFECT_DAY_BONUS;
    const freeCases: string[] = [];
    if (done) {
      closeDay(run, cur);
      const log: TrailDayLog[] = JSON.parse(run.log);
      const entry = log.find((l) => l.day === cur.day && !l.died)!;
      entry.results = cur.results;
      // The daily hooks: streak bonus, passport stamp, scratch card.
      const s = extendStreak(db, id, week, day);
      entry.streakBonus = s.bonus;
      cash += s.bonus;
      if (s.freeCase) freeCases.push(s.freeCase);
      const route = routeFor(week);
      if (stamp(db, id, route[cur.day])) {
        entry.newStamp = route[cur.day];
        cash += NEW_STAMP_BONUS;
      }
      entry.prize = rollPrize(id, week, cur.day);
      if ((run.status as RunRow["status"]) === "arrived") stamp(db, id, route[DAYS]);
      // The arrival bundle is for people who drove the whole week.
      if ((run.status as RunRow["status"]) === "arrived" && run.joined_day === 0) {
        cash += ARRIVAL_BONUS + PAY_PER_SUPPLY_LEFT * (run.food + run.fuel);
        freeCases.push(grantFreeCase(db, id));
      }
      run.log = JSON.stringify(log);
    } else {
      cur.q++;
      cur.servedAt = Date.now();
      run.cur = JSON.stringify(cur);
    }
    run.earned += cash;
    pay(db, id, cash);
    save(db, run);
    result = { correct, timedOut: late, correctIndex: q.correct, explain: q.explain, reward, cash, dayDone: done, arrived: (run.status as RunRow["status"]) === "arrived" && done, freeCases };
  });
  return { ...result!, view: trailView(db, id, now) };
}

/** Scratch today's gas-station card. */
export function scratchTrail(db: DB, id: string, now = new Date()): TrailScratchResult {
  const { week, day } = calendar(now);
  let out: Omit<TrailScratchResult, "view"> | null = null;
  tx(db, () => {
    const run = getRun(db, id, week);
    const log: TrailDayLog[] = run ? JSON.parse(run.log) : [];
    const entry = log.find((l) => l.day === day && l.prize && !l.prize.scratched);
    if (!run || !entry?.prize) throw new GameError("No scratch card waiting. Finish today's leg to earn one.");
    const prize = entry.prize;
    prize.scratched = true;
    const freeCases: string[] = [];
    if (prize.kind === "cash") {
      run.earned += prize.amount;
      pay(db, id, prize.amount);
    } else if (prize.kind === "food") run.food = clamp(run.food + prize.amount);
    else if (prize.kind === "fuel") run.fuel = clamp(run.fuel + prize.amount);
    else freeCases.push(grantFreeCase(db, id));
    run.log = JSON.stringify(log);
    save(db, run);
    out = { prize, freeCases };
  });
  return { ...out!, view: trailView(db, id, now) };
}

/** Stranded? Once a week, a tow truck puts you back on the road at today's country, for a price. */
export function towTrail(db: DB, id: string, now = new Date()): TrailView {
  const { week, day } = calendar(now);
  tx(db, () => {
    const run = getRun(db, id, week);
    if (!run) throw new GameError("Join the road trip first.");
    settle(run, week, day);
    if (run.status !== "dead") throw new GameError("You're not stranded.");
    if (run.towed) throw new GameError("The tow truck only comes once a week.");
    if (balance(db, id) < TOW_COST) throw new GameError("You can't afford the tow truck.");
    pay(db, id, -TOW_COST);
    const log: TrailDayLog[] = JSON.parse(run.log);
    // Breaking down today shouldn't use up today's leg.
    const kept = log.filter((l) => !(l.died && l.day === day)).map((l) => (l.died ? { ...l, towed: true } : l));
    run.log = JSON.stringify(kept);
    run.status = "alive";
    run.died_day = null;
    run.food = TOW_SUPPLY;
    run.fuel = TOW_SUPPLY;
    run.paid_day = day - 1; // no charge for the days spent waiting by the road
    run.towed = 1;
    run.earned -= TOW_COST;
    save(db, run);
  });
  return trailView(db, id, now);
}

/** For the Play page badge: has this player done today's leg (or is their trip over)? */
export function trailDoneToday(db: DB, id: string): boolean {
  const { week, day } = calendar();
  const run = getRun(db, id, week);
  if (!run) return false;
  if (run.status === "arrived") return true;
  if (run.status === "dead") return !!run.towed || balance(db, id) < TOW_COST;
  const log: TrailDayLog[] = JSON.parse(run.log);
  return log.some((l) => l.day === day && !l.missed && !l.died);
}
