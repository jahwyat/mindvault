// Generate question packs from hand-checked fact tables in content/data/.
//   npm run content:generate   → content/packs/generated/*.json
//
// Facts are written once and checked once; each fact becomes several question types with an
// explanation built in. Distractors come from the same region/era so questions aren't giveaways.
// Output is deterministic (seeded RNG + explicit ids), so regenerating never resets "seen" history.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONTENT_DIR, givesAwayAnswer, hasWords, sharedNameWords } from "../content.ts";

// ---------------------------------------------------------------- helpers

type Q = { id: string; category: string; difficulty: number; question: string; correct: string; incorrect: string[]; explanation: string; status?: string };

function hash(s: string) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
/** Small seeded RNG (mulberry32) so every run produces identical packs. */
function rng(seed: string) {
  let a = hash(seed);
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function pick<T>(pool: T[], n: number, r: () => number, not: (x: T) => boolean = () => false): T[] {
  const copy = pool.filter((x) => !not(x));
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, n);
}
const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** fame 1 = everyone knows it … 3 = specialist. Spread across the 5 difficulty tiers. */
function tier(fame: number, r: () => number, shift = 0) {
  const base = fame === 1 ? (r() < 0.6 ? 1 : 2) : fame === 2 ? (r() < 0.5 ? 2 : 3) : r() < 0.55 ? 4 : r() < 0.7 ? 3 : 5;
  return Math.max(1, Math.min(5, base + shift));
}
function load<T>(file: string): T {
  return JSON.parse(readFileSync(join(CONTENT_DIR, "data", file), "utf8")) as T;
}
function add(out: Q[], q: Q) {
  // "The Persian cat cat breed": names that already end in their kind.
  q.question = q.question.replace(/\b(dog|cat|horse|pony|sheep|cattle|goat|pig|chicken|rabbit) \1\b/gi, "$1");
  if (new Set([q.correct, ...q.incorrect].map((x) => x.toLowerCase())).size !== 4) return; // not enough distinct options
  // No giveaways: the answer can't be in the question, and a name it shares with the question ("…Czech Republic?"
  // → "Czech koruna") must be shared by every wrong answer too.
  if (givesAwayAnswer(q.question, q.correct)) return;
  const shared = sharedNameWords(q.question, q.correct);
  if (shared.length && !q.incorrect.every((i) => hasWords(i, shared))) return;
  out.push(q);
}

// ---------------------------------------------------------------- geography

interface Country {
  name: string;
  /** null when the capital is ambiguous/contested or just the country's own name. */
  capital: string | null;
  continent: string;
  /** null when shared/ambiguous (e.g. US dollar used by others, CFA franc). */
  currency: string | null;
  landlocked?: boolean;
  /** Spans two continents: skip "which continent" questions. */
  transcontinental?: boolean;
  fame: 1 | 2 | 3;
  note?: string;
}
interface Region {
  name: string;
  capital: string;
  nickname?: string;
  largest?: string;
  fame: 1 | 2 | 3;
  note?: string;
}

function geography(): Q[] {
  const out: Q[] = [];
  const countries = load<Country[]>("countries.json");
  const withCapital = countries.filter((c) => c.capital);
  const continents = ["Africa", "Asia", "Europe", "North America", "South America", "Oceania"];

  for (const c of withCapital) {
    const r = rng("cap:" + c.name);
    const near = withCapital.filter((x) => x.continent === c.continent && x.name !== c.name);
    const pool = near.length >= 3 ? near : withCapital.filter((x) => x.name !== c.name);
    const extra = c.note ? ` ${c.note}` : "";
    add(out, {
      id: `gen-geo-capital-${slug(c.name)}`,
      category: "geography",
      difficulty: tier(c.fame, r),
      question: `What is the capital of ${c.name}?`,
      correct: c.capital!,
      incorrect: pick(pool, 3, r).map((x) => x.capital!),
      explanation: `${c.capital} is the capital of ${c.name}.${extra}`,
    });
    add(out, {
      id: `gen-geo-capital-of-${slug(c.capital!)}`,
      category: "geography",
      difficulty: tier(c.fame, r),
      question: `${c.capital} is the capital of which country?`,
      correct: c.name,
      incorrect: pick(pool, 3, r).map((x) => x.name),
      explanation: `${c.capital} is the capital of ${c.name}, in ${c.continent}.${extra}`,
    });
  }

  for (const c of countries.filter((c) => !c.transcontinental && c.fame >= 2)) {
    const r = rng("cont:" + c.name);
    add(out, {
      id: `gen-geo-continent-${slug(c.name)}`,
      category: "geography",
      difficulty: c.fame === 2 ? 1 : 2,
      // Oceania isn't a continent to everyone, so don't call it one.
      question: c.continent === "Oceania" ? `Which part of the world is ${c.name} in?` : `On which continent is ${c.name}?`,
      correct: c.continent,
      incorrect: pick(continents, 3, r, (x) => x === c.continent),
      explanation: `${c.name} is in ${c.continent}${c.capital ? `; its capital is ${c.capital}` : ""}.`,
    });
  }

  const withCurrency = countries.filter((c) => c.currency);
  for (const c of withCurrency) {
    const r = rng("cur:" + c.name);
    const near = withCurrency.filter((x) => x.continent === c.continent && x.currency !== c.currency);
    const pool = near.length >= 3 ? near : withCurrency.filter((x) => x.currency !== c.currency);
    add(out, {
      id: `gen-geo-currency-${slug(c.name)}`,
      category: "geography",
      difficulty: tier(c.fame, r, 1),
      question: `What is the currency of ${c.name}?`,
      correct: c.currency!,
      incorrect: [...new Set(pick(pool, 6, r).map((x) => x.currency!))].slice(0, 3),
      explanation: `${c.name} uses the ${c.currency}.`,
    });
  }

  const coastal = countries.filter((c) => !c.landlocked);
  for (const c of countries.filter((c) => c.landlocked)) {
    const r = rng("land:" + c.name);
    const near = coastal.filter((x) => x.continent === c.continent);
    add(out, {
      id: `gen-geo-landlocked-${slug(c.name)}`,
      category: "geography",
      difficulty: tier(c.fame, r),
      question: "Which of these countries is landlocked?",
      correct: c.name,
      incorrect: pick(near.length >= 3 ? near : coastal, 3, r).map((x) => x.name),
      explanation: `${c.name} has no coastline: it's completely surrounded by other countries.`,
    });
  }

  const regionSets: { file: string; kind: string; country: string }[] = [
    { file: "us-states.json", kind: "U.S. state", country: "us" },
    { file: "canada-provinces.json", kind: "Canadian province or territory", country: "ca" },
    { file: "australia-states.json", kind: "Australian state or territory", country: "au" },
  ];
  for (const set of regionSets) {
    const regions = load<Region[]>(set.file);
    for (const s of regions) {
      const r = rng(`${set.country}:${s.name}`);
      const others = regions.filter((x) => x.name !== s.name);
      const largestNote = s.largest ? ` Its largest city is ${s.largest}.` : "";
      const note = s.note ? ` ${s.note}` : "";
      add(out, {
        id: `gen-geo-${set.country}-capital-${slug(s.name)}`,
        category: "geography",
        difficulty: tier(s.fame, r),
        question: `What is the capital of ${s.name}?`,
        correct: s.capital,
        incorrect: pick(others, 3, r).map((x) => x.capital),
        explanation: `${s.capital} is the capital of ${s.name}.${largestNote}${note}`,
      });
      if (!s.name.toLowerCase().includes(s.capital.toLowerCase()) && !s.capital.toLowerCase().includes(s.name.toLowerCase())) {
        add(out, {
          id: `gen-geo-${set.country}-capital-of-${slug(s.capital)}`,
          category: "geography",
          difficulty: tier(s.fame, r),
          question: `${s.capital} is the capital of which ${set.kind}?`,
          correct: s.name,
          incorrect: pick(others, 3, r).map((x) => x.name),
          explanation: `${s.capital} is the capital of ${s.name}.${largestNote}`,
        });
      }
      if (s.nickname) {
        add(out, {
          id: `gen-geo-${set.country}-nickname-${slug(s.name)}`,
          category: "geography",
          difficulty: tier(s.fame, r, 1),
          question: `Which ${set.kind} is nicknamed "the ${s.nickname}"?`,
          correct: s.name,
          incorrect: pick(others, 3, r).map((x) => x.name),
          explanation: `${s.name} is known as the ${s.nickname}.${note}`,
        });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- history

interface HistEvent {
  event: string;
  /** Phrasing for "In what year …?" questions, e.g. "did the Berlin Wall fall". */
  ask: string;
  year: number;
  fame: 1 | 2 | 3;
  note: string;
  category?: "history" | "ancient-history";
}
interface President {
  n: number;
  name: string;
  start: number;
  /** null while in office */
  end: number | null;
  party: string;
  note: string;
  born: string | null;
  /** vice presidents in order; empty when the office was vacant the whole time */
  vps: string[];
  firstLady: string | null;
}
interface Invention {
  invention: string;
  inventor: string;
  year: number;
  fame: 1 | 2 | 3;
  note: string;
}

interface War {
  name: string;
  start: number;
  end: number;
  treaty?: string;
  fame: 1 | 2 | 3;
  note: string;
  category?: "history" | "ancient-history";
}
interface Battle {
  battle: string;
  war: string;
  year: number;
  commander: string;
  fame: 1 | 2 | 3;
  note: string;
  category?: "history" | "ancient-history";
}

const fmtYear = (y: number) => (y < 0 ? `${-y} BC` : y < 1000 ? `AD ${y}` : String(y));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function history(): Q[] {
  const out: Q[] = [];
  const events = load<HistEvent[]>("history-events.json");

  for (const e of events) {
    const r = rng("year:" + e.event);
    const span = e.year < 0 ? 100 : e.year < 1500 ? 40 : e.year < 1900 ? 15 : 6;
    const offsets = new Set<number>();
    while (offsets.size < 3) {
      const o = Math.round((r() * 2 - 1) * span) || 1;
      if (o !== 0 && e.year + o !== 0) offsets.add(o);
    }
    add(out, {
      id: `gen-hist-year-${slug(e.event)}`,
      category: e.category ?? "history",
      difficulty: tier(e.fame, r),
      question: `In what year ${e.ask}?`,
      correct: fmtYear(e.year),
      incorrect: [...offsets].map((o) => fmtYear(e.year + o)),
      explanation: e.note,
    });
  }

  // "Which happened first?" from well-separated, well-known events of the same broad era.
  const modern = events.filter((e) => e.year >= 1000 && (e.category ?? "history") === "history");
  const r = rng("which-first");
  const made = new Set<string>();
  for (let i = 0; i < 260 && modern.length >= 4; i++) {
    const anchor = modern[Math.floor(r() * modern.length)];
    const window = anchor.year < 1700 ? 400 : anchor.year < 1900 ? 120 : 60;
    const near = modern.filter((e) => Math.abs(e.year - anchor.year) <= window && e !== anchor);
    const set = [anchor, ...pick(near, 3, r)];
    if (set.length < 4) continue;
    const years = set.map((e) => e.year).sort((a, b) => a - b);
    if (years.some((y, k) => k > 0 && y - years[k - 1] < 3)) continue; // too close to call fairly
    const key = set.map((e) => e.event).sort().join("|");
    if (made.has(key)) continue;
    made.add(key);
    const sorted = [...set].sort((a, b) => a.year - b.year);
    const first = sorted[0];
    // How hard is it really? Mostly the gap between the earliest and the runner-up, plus obscurity.
    const gap = sorted[1].year - first.year;
    const fame = Math.max(...set.map((e) => e.fame));
    const byGap = gap >= 40 ? 1 : gap >= 20 ? 2 : gap >= 10 ? 3 : gap >= 5 ? 4 : 5;
    add(out, {
      id: `gen-hist-first-${hash(key).toString(36)}`,
      category: "history",
      difficulty: Math.min(5, byGap + (fame === 3 ? 1 : 0)),
      question: "Which of these happened first?",
      correct: first.event,
      incorrect: sorted.slice(1).map((e) => e.event),
      explanation: sorted.map((e) => `${e.event}: ${fmtYear(e.year)}`).join(" · "),
    });
  }

  const presidents = load<President[]>("us-presidents.json");
  const ord = (n: number) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th"}`;
  for (const p of presidents) {
    const rp = rng("pres:" + p.n);
    const near = presidents.filter((x) => x.name !== p.name && Math.abs(x.n - p.n) <= 8);
    const fame = p.n <= 3 || p.n === 16 || p.n >= 40 ? 1 : p.n >= 30 || [26, 28].includes(p.n) ? 2 : 3;
    add(out, {
      id: `gen-hist-president-${p.n}`,
      category: "history",
      difficulty: tier(fame, rp, 1),
      question: `Who was the ${ord(p.n)} President of the United States?`,
      correct: p.name,
      incorrect: pick(near, 3, rp).map((x) => x.name),
      explanation: `${p.name} served as the ${ord(p.n)} president (${p.start}–${p.end ?? "present"}). ${p.note}`,
    });
    if (p.end !== null && p.end - p.start >= 2) {
      const year = p.start + 1 + Math.floor(rp() * Math.max(1, p.end - p.start - 1));
      add(out, {
        id: `gen-hist-president-in-${p.n}`,
        category: "history",
        difficulty: tier(fame, rp, 1),
        question: `Who was President of the United States in ${year}?`,
        correct: p.name,
        incorrect: pick(near, 3, rp).map((x) => x.name),
        explanation: `${p.name} was president from ${p.start} to ${p.end}. ${p.note}`,
      });
    }
    const next = presidents.find((x) => x.n === p.n + 1 && x.name !== p.name);
    if (next) {
      add(out, {
        id: `gen-hist-president-after-${p.n}`,
        category: "history",
        difficulty: Math.min(5, tier(fame, rp, 1) + 1),
        question: presidents.filter((x) => x.name === p.name).length > 1
          ? `Who succeeded ${p.name} after his ${presidents.find((x) => x.name === p.name)!.n === p.n ? "first" : "second"} term as president?`
          : `Who succeeded ${p.name} as President of the United States?`,
        correct: next.name,
        incorrect: pick(near, 3, rp, (x) => x.name === next.name).map((x) => x.name),
        explanation: `${next.name} followed ${p.name} in ${next.start}. ${next.note}`,
      });
    }

    // Grover Cleveland (22nd, 24th) and Donald Trump (45th, 47th) appear twice: one question per person,
    // and term-specific wording where the two terms differ.
    const terms = presidents.filter((x) => x.name === p.name);
    const firstTerm = terms[0].n === p.n;
    const termWord = terms.length > 1 ? (firstTerm ? " first" : " second") : "";
    const others = presidents.filter((x) => x.name !== p.name);
    const uniq = <T,>(xs: T[]) => [...new Set(xs)];

    if (firstTerm) {
      const nums = terms.map((t) => t.n);
      const label = (ns: number[]) => ns.map(ord).join(" and ");
      const shifts = pick([-3, -2, -1, 1, 2, 3].filter((s) => nums.every((n) => n + s >= 1 && n + s <= presidents.length)), 3, rp);
      add(out, {
        id: `gen-hist-president-number-${p.n}`,
        category: "history",
        difficulty: tier(fame, rp, 1),
        question: terms.length > 1 ? `${p.name} served as which numbers of president?` : `${p.name} was which number President of the United States?`,
        correct: label(nums),
        incorrect: shifts.map((s) => label(nums.map((n) => n + s))),
        explanation: `${p.name} was the ${label(nums)} president. ${p.note}`,
      });
    }

    if (p.vps.length) {
      const vp = p.vps[0];
      const mine = new Set(terms.flatMap((t) => t.vps));
      const pool = uniq(others.filter((x) => Math.abs(x.n - p.n) <= 12).flatMap((x) => x.vps)).filter((v) => !mine.has(v));
      add(out, {
        id: `gen-hist-president-vp-${p.n}`,
        category: "history",
        difficulty: tier(fame, rp, 1),
        question: termWord ? `Who was vice president during ${p.name}'s${termWord} term?`
          : p.vps.length > 1 ? `Who was ${p.name}'s first vice president?` : `Who was ${p.name}'s vice president?`,
        correct: vp,
        incorrect: pick(pool, 3, rp),
        explanation: p.vps.length > 1 && !termWord
          ? `${p.name}'s vice presidents were ${p.vps.join(", then ")}.`
          : `${vp} served as vice president under ${p.name}.`,
      });
    }

    if (firstTerm && p.born) {
      const states = uniq(others.map((x) => x.born).filter((s): s is string => !!s && s !== p.born));
      add(out, {
        id: `gen-hist-president-born-${p.n}`,
        category: "history",
        difficulty: tier(fame, rp, 1),
        question: `In which state was ${p.name} born?`,
        correct: p.born,
        incorrect: pick(states, 3, rp),
        explanation: `${p.name} was born in ${p.born}. ${p.note}`,
      });
    }

    // Asked by first name: the full name shares the president's surname, which gives the answer away.
    if (firstTerm && p.firstLady) {
      const given = (full: string) => full.split(" ").slice(0, -1).join(" "); // "Mary Todd Lincoln" → "Mary Todd"
      const mine = given(p.firstLady);
      const ladies = uniq(others.filter((x) => Math.abs(x.n - p.n) <= 15).map((x) => x.firstLady).filter((l): l is string => !!l).map(given))
        .filter((g) => g !== mine);
      add(out, {
        id: `gen-hist-president-lady-${p.n}`,
        category: "history",
        difficulty: tier(fame, rp, 0),
        question: `What was the first name of ${p.name}'s wife, the first lady?`,
        correct: mine,
        incorrect: pick(ladies, 3, rp),
        explanation: `${p.firstLady} was first lady during ${p.name}'s presidency.`,
      });
    }

    // Washington had no party; Tyler was thrown out of the Whigs and Andrew Johnson ran on the National
    // Union ticket, so "which party" would be arguable for them.
    if (firstTerm && ![1, 10, 17].includes(p.n)) {
      const parties = p.start < 1854 ? ["Federalist", "Democratic-Republican", "Whig", "Democratic"] : ["Republican", "Democratic", "Whig", "Federalist"];
      add(out, {
        id: `gen-hist-president-party-${p.n}`,
        category: "history",
        difficulty: tier(fame, rp, 0),
        question: `Which political party did ${p.name} belong to as president?`,
        correct: p.party,
        incorrect: parties.filter((x) => x !== p.party).slice(0, 3),
        explanation: `${p.name} was a ${p.party} president. ${p.note}`,
      });
    }
  }

  // ---- wars & battles
  const wars = load<War[]>("wars.json");
  const treaties = wars.filter((w) => w.treaty);
  for (const w of wars) {
    const rw = rng("war:" + w.name);
    const cat = w.category ?? "history";
    const span = w.start < 0 ? 60 : w.start < 1800 ? 25 : 8;
    const yearOpts = (y: number) => {
      const s = new Set<number>();
      while (s.size < 3) {
        const o = Math.round((rw() * 2 - 1) * span) || 1;
        if (y + o !== 0) s.add(y + o);
      }
      return [...s].map(fmtYear);
    };
    const Name = w.name.charAt(0).toUpperCase() + w.name.slice(1);
    add(out, {
      id: `gen-war-start-${slug(w.name)}`,
      category: cat,
      difficulty: tier(w.fame, rw),
      question: `In what year did ${w.name} begin?`,
      correct: fmtYear(w.start),
      incorrect: yearOpts(w.start),
      explanation: `${Name} lasted from ${fmtYear(w.start)} to ${fmtYear(w.end)}. ${w.note}`,
    });
    if (w.end !== w.start) {
      add(out, {
        id: `gen-war-end-${slug(w.name)}`,
        category: cat,
        difficulty: tier(w.fame, rw),
        question: `In what year did ${w.name} end?`,
        correct: fmtYear(w.end),
        incorrect: yearOpts(w.end),
        explanation: `${Name} ran from ${fmtYear(w.start)} to ${fmtYear(w.end)}. ${w.note}`,
      });
    }
    if (w.treaty) {
      add(out, {
        id: `gen-war-treaty-${slug(w.name)}`,
        category: cat,
        difficulty: tier(w.fame, rw, 1),
        question: `Which treaty ended ${w.name}?`,
        correct: cap(w.treaty),
        incorrect: pick(treaties, 3, rw, (x) => x.treaty === w.treaty).map((x) => cap(x.treaty!)),
        explanation: `${cap(w.treaty)} ended ${w.name} in ${fmtYear(w.end)}. ${w.note}`,
      });
      add(out, {
        id: `gen-war-of-treaty-${slug(w.treaty)}`,
        category: cat,
        difficulty: tier(w.fame, rw, 1),
        question: `${cap(w.treaty)} ended which war?`,
        correct: cap(w.name),
        incorrect: pick(wars, 3, rw, (x) => x.name === w.name || Math.abs(x.start - w.start) > 250).map((x) => cap(x.name)),
        explanation: `${cap(w.treaty)} ended ${w.name} (${fmtYear(w.start)}–${fmtYear(w.end)}).`,
      });
    }
    if (w.end - w.start >= 2) {
      // "How long did it last?" catches people out (the Hundred Years' War wasn't 100 years).
      const years = w.end - w.start;
      const opts = new Set<number>([years]);
      while (opts.size < 4) opts.add(Math.max(1, years + Math.round((rw() * 2 - 1) * Math.max(3, years * 0.4))));
      add(out, {
        id: `gen-war-length-${slug(w.name)}`,
        category: cat,
        difficulty: Math.min(5, tier(w.fame, rw) + 1),
        question: `Roughly how many years did ${w.name} last?`,
        correct: `${years} years`,
        incorrect: [...opts].filter((y) => y !== years).slice(0, 3).map((y) => `${y} years`),
        explanation: `${Name} ran from ${fmtYear(w.start)} to ${fmtYear(w.end)}. ${w.note}`,
      });
    }
  }

  const battles = load<Battle[]>("battles.json");
  const warNames = [...new Set([...battles.map((b) => b.war), ...wars.map((w) => w.name)])];
  for (const b of battles) {
    const rb = rng("battle:" + b.battle);
    const cat = b.category ?? "history";
    const Battle = cap(b.battle);
    const sameEra = battles.filter((x) => x.commander !== b.commander && Math.abs(x.year - b.year) <= (b.year < 1500 ? 600 : 150));
    add(out, {
      id: `gen-battle-war-${slug(b.battle)}`,
      category: cat,
      difficulty: tier(b.fame, rb),
      question: `${Battle} was part of which conflict?`,
      correct: cap(b.war),
      incorrect: pick(warNames, 3, rb, (x) => x === b.war || x.includes(b.war) || b.war.includes(x)).map(cap),
      explanation: `${Battle} (${fmtYear(b.year)}) was part of ${b.war}. ${b.note}`,
    });
    add(out, {
      id: `gen-battle-commander-${slug(b.battle)}`,
      category: cat,
      difficulty: tier(b.fame, rb, 1),
      question: `Who commanded the winning side at ${b.battle}?`,
      correct: cap(b.commander),
      incorrect: [...new Set(pick(sameEra.length >= 3 ? sameEra : battles.filter((x) => x.commander !== b.commander), 8, rb).map((x) => cap(x.commander)))].slice(0, 3),
      explanation: `${cap(b.commander)} led the winners at ${b.battle} in ${fmtYear(b.year)}. ${b.note}`,
    });
    const span = b.year < 0 ? 60 : b.year < 1800 ? 30 : 6;
    const ys = new Set<number>();
    while (ys.size < 3) {
      const o = Math.round((rb() * 2 - 1) * span) || 1;
      if (b.year + o !== 0) ys.add(b.year + o);
    }
    add(out, {
      id: `gen-battle-year-${slug(b.battle)}`,
      category: cat,
      difficulty: tier(b.fame, rb),
      question: `In what year was ${b.battle} fought?`,
      correct: fmtYear(b.year),
      incorrect: [...ys].map(fmtYear),
      explanation: `${Battle} took place in ${fmtYear(b.year)}, during ${b.war}. ${b.note}`,
    });
  }

  const inventions = load<Invention[]>("inventions.json");
  for (const inv of inventions) {
    const ri = rng("inv:" + inv.invention);
    const era = inventions.filter((x) => x.inventor !== inv.inventor && Math.abs(x.year - inv.year) <= 120);
    add(out, {
      id: `gen-hist-inventor-${slug(inv.invention)}`,
      category: "history",
      difficulty: tier(inv.fame, ri),
      question: `Who is credited with inventing ${inv.invention}?`,
      correct: inv.inventor,
      incorrect: [...new Set(pick(era.length >= 3 ? era : inventions.filter((x) => x.inventor !== inv.inventor), 6, ri).map((x) => x.inventor))].slice(0, 3),
      explanation: `${inv.inventor}, ${fmtYear(inv.year)}. ${inv.note}`,
    });
  }

  // Easy versions of the same facts (2026-12-12: the player plays mostly History and ran out of ★1-2s).
  // Ask for the century (or, from 1800 on, the decade) with options far apart, so you need to know roughly
  // when, not the exact year. These are the ★1-2s; the exact-year questions above stay the hard ones.
  const easyTier = (fame: number) => (fame === 1 ? 1 : fame === 2 ? 2 : 3);
  const when = (y: number, r: () => number) => {
    if (y >= 1800) {
      const dec = Math.floor(y / 10) * 10;
      const opts = new Set<number>();
      for (let i = 0; i < 50 && opts.size < 3; i++) {
        const o = dec + (r() < 0.5 ? -1 : 1) * (20 + 10 * Math.floor(r() * 5));
        if (o >= 1700 && o <= 2020) opts.add(o);
      }
      return { unit: "decade", correct: `The ${dec}s`, incorrect: [...opts].map((o) => `The ${o}s`) };
    }
    const c = (yr: number) => (yr > 0 ? Math.floor((yr - 1) / 100) + 1 : -(Math.floor((-yr - 1) / 100) + 1));
    const label = (n: number) => {
      const a = Math.abs(n), suf = a % 100 >= 11 && a % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][a % 10] ?? "th";
      return `The ${a}${suf} century${n < 0 ? " BC" : ""}`;
    };
    const mine = c(y), opts = new Set<number>();
    for (let i = 0; i < 50 && opts.size < 3; i++) {
      const o = mine + (r() < 0.5 ? -1 : 1) * (2 + Math.floor(r() * 4));
      if (o !== 0 && o <= 20 && o >= -30) opts.add(o);
    }
    return { unit: "century", correct: label(mine), incorrect: [...opts].map(label) };
  };
  for (const e of events) {
    const r = rng("when:" + e.event), w = when(e.year, r);
    add(out, {
      id: `gen-hist-when-${slug(e.event)}`,
      category: e.category ?? "history",
      difficulty: easyTier(e.fame),
      question: `In which ${w.unit} ${e.ask}?`,
      correct: w.correct,
      incorrect: w.incorrect,
      explanation: `It was ${fmtYear(e.year)}. ${e.note}`,
    });
  }
  for (const b of battles) {
    const r = rng("when:" + b.battle), w = when(b.year, r);
    add(out, {
      id: `gen-battle-when-${slug(b.battle)}`,
      category: b.category ?? "history",
      difficulty: easyTier(b.fame),
      question: `In which ${w.unit} was ${b.battle} fought?`,
      correct: w.correct,
      incorrect: w.incorrect,
      explanation: `${cap(b.battle)} was fought in ${fmtYear(b.year)}, during ${b.war}. ${b.note}`,
    });
  }
  for (const inv of inventions) {
    const r = rng("when:" + inv.invention), w = when(inv.year, r);
    add(out, {
      id: `gen-hist-invented-when-${slug(inv.invention)}`,
      category: "history",
      difficulty: easyTier(inv.fame),
      question: `In which ${w.unit} did ${inv.inventor} come up with ${inv.invention}?`,
      correct: w.correct,
      incorrect: w.incorrect,
      explanation: `${inv.inventor}, ${fmtYear(inv.year)}. ${inv.note}`,
    });
    if (inventions.filter((x) => x.inventor === inv.inventor).length === 1) {
      add(out, {
        id: `gen-hist-invented-what-${slug(inv.invention)}`,
        category: "history",
        difficulty: easyTier(inv.fame),
        question: `What is ${inv.inventor} best known for inventing?`,
        correct: cap(inv.invention),
        incorrect: pick(inventions, 3, r, (x) => x.inventor === inv.inventor).map((x) => cap(x.invention)),
        explanation: `${inv.inventor}, ${fmtYear(inv.year)}. ${inv.note}`,
      });
    }
  }
  for (const w of wars) {
    const r = rng("which-war:" + w.name);
    const mid = (x: War) => (x.start + x.end) / 2;
    const far = wars.filter((x) => x !== w && (x.end < w.start || x.start > w.end) && Math.abs(mid(x) - mid(w)) >= (w.start >= 1700 ? 30 : 150));
    if (far.length < 3) continue;
    add(out, {
      id: `gen-war-which-${slug(w.name)}`,
      category: w.category ?? "history",
      difficulty: easyTier(w.fame),
      question: w.start === w.end ? `Which war was fought in ${fmtYear(w.start)}?` : `Which war lasted from ${fmtYear(w.start)} to ${fmtYear(w.end)}?`,
      correct: cap(w.name),
      incorrect: pick(far, 3, r).map((x) => cap(x.name)),
      explanation: `${cap(w.name)}: ${fmtYear(w.start)}–${fmtYear(w.end)}. ${w.note}`,
    });
  }
  return out;
}

// ---------------------------------------------------------------- mythology

interface God {
  greek: string;
  roman?: string;
  domain: string;
  note: string;
  fame: 1 | 2 | 3;
}
interface Deity {
  name: string;
  domain: string;
  note: string;
  fame: 1 | 2 | 3;
}

/** "goddess of the rainbow" shouldn't offer Zeus and Apollo as the alternatives. */
const isFemale = (domain: string) => /goddess|giantess|queen/i.test(domain);
function sameGender<T>(pool: T[], domainOf: (x: T) => string, domain: string): T[] {
  const same = pool.filter((x) => isFemale(domainOf(x)) === isFemale(domain));
  return same.length >= 3 ? same : pool;
}

function mythology(): Q[] {
  const out: Q[] = [];
  const allGods = load<God[]>("greek-gods.json");
  for (const g of allGods) {
    const r = rng("myth:" + g.greek);
    const gods = sameGender(allGods, (x) => x.domain, g.domain);
    add(out, {
      id: `gen-myth-greek-${slug(g.greek)}`,
      category: "mythology",
      difficulty: tier(g.fame, r),
      question: `In Greek mythology, who is the ${g.domain}?`,
      correct: g.greek,
      incorrect: pick(gods, 3, r, (x) => x.greek === g.greek).map((x) => x.greek),
      explanation: `${g.greek} is the Greek ${g.domain}${g.roman ? `, known to the Romans as ${g.roman}` : ""}. ${g.note}`,
    });
    if (g.roman) {
      const romans = gods.filter((x) => x.roman && x.roman !== g.roman);
      add(out, {
        id: `gen-myth-roman-of-${slug(g.greek)}`,
        category: "mythology",
        difficulty: tier(g.fame, r, 1),
        question: `What is the Roman name for the Greek god ${g.greek}?`,
        correct: g.roman,
        incorrect: pick(romans, 3, r).map((x) => x.roman!),
        explanation: `The Romans identified ${g.greek} with ${g.roman}. ${g.note}`,
      });
      add(out, {
        id: `gen-myth-roman-${slug(g.roman)}`,
        category: "mythology",
        difficulty: tier(g.fame, r),
        question: `In Roman mythology, who is the ${g.domain}?`,
        correct: g.roman,
        incorrect: pick(romans, 3, r).map((x) => x.roman!),
        explanation: `${g.roman} is the Roman ${g.domain}, equivalent to the Greek ${g.greek}.`,
      });
    }
  }
  for (const [file, culture] of [
    ["norse-gods.json", "Norse"],
    ["egyptian-gods.json", "Egyptian"],
  ] as const) {
    const allDeities = load<Deity[]>(file);
    for (const d of allDeities) {
      const r = rng(culture + d.name);
      const deities = sameGender(allDeities, (x) => x.domain, d.domain);
      add(out, {
        id: `gen-myth-${slug(culture)}-${slug(d.name)}`,
        category: "mythology",
        difficulty: tier(d.fame, r),
        question: `In ${culture} mythology, who is the ${d.domain}?`,
        correct: d.name,
        incorrect: pick(deities, 3, r, (x) => x.name === d.name).map((x) => x.name),
        explanation: `${d.name} is the ${culture} ${d.domain}. ${d.note}`,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- generic fact tables
//
// content/data/tables/*.json — rows of facts plus question templates, e.g.
//   { "category": "food-drink", "name": "dishes", "group": "region",
//     "templates": [{ "key": "country", "q": "{Dish} is a traditional dish from which country?",
//                     "answer": "country", "explain": "{Dish} comes from {country}." }],
//     "rows": [{ "dish": "paella", "country": "Spain", "region": "Europe", "fame": 1, "note": "…" }] }
// Wrong options are the same field from other rows (same group first), never one that would also be right.

interface Template {
  key: string;
  q: string;
  answer: string;
  explain: string;
  /** Added to the row's difficulty tier (e.g. reverse questions are a bit harder). */
  shift?: number;
  /** Only rows that have all of these fields. */
  needs?: string[];
  /** Prefer wrong answers from rows sharing this field (overrides the table's group), e.g. the same century. */
  group?: string;
}
interface Table {
  category: string;
  name: string;
  group?: string;
  templates: Template[];
  rows: (Record<string, string | number> & { fame: 1 | 2 | 3 })[];
}

const fill = (tpl: string, row: Record<string, string | number>) =>
  tpl.replace(/\{(\w+)\}/g, (_, f: string) => {
    const lower = f.charAt(0).toLowerCase() + f.slice(1);
    const v = String(row[f] ?? row[lower] ?? "");
    return f !== lower ? cap(v) : v;
  });
const fieldsIn = (tpl: string) => [...tpl.matchAll(/\{(\w+)\}/g)].map((m) => m[1].charAt(0).toLowerCase() + m[1].slice(1));

/** Template questions that are hard however famous the subject is (spec:template key -> minimum stars). */
const TEMPLATE_MIN: Record<string, number> = {
  "people:place": 3, "people:born": 4, "people:year": 3, "people:died": 3,
  "films:director": 2, "films:year": 3,
  "games:dev": 3, "games:pub": 3, "games:year": 3,
  "books:year": 3, "writers:lang": 2,
  "tv:network": 2, "tv:year": 3,
  "parents:father": 3, "parents:mother": 4,
  "myth-figures:father": 3, "myth-figures:mother": 3, "myth-figures:spouse": 3, "myth-children:child": 3,
  "species:status": 3, "species:endemic": 3, "breeds:country": 2,
  "spacecraft:crew": 4, "spacecraft:op": 2, "spacecraft:year": 3, "exoplanets:star": 4, "lunar-craters:who": 4, "moons:disc": 4,
  "elements:disc": 3, "elements:number": 2, "elements:year": 4, "discoveries:who": 3, "nobel:year": 4,
  "tech-companies:founder": 2, "software:year": 3, "languages:designer": 3, "aircraft:year": 4,
  "battles:year": 3, "battles:war": 2, "wars:start": 3, "wars:end": 3, "treaties:year": 3,
  "succession:succ": 2, "succession:pred": 3, "succession:year": 3, "leaders:year": 3, "leaders:country": 2,
  "athletes:team": 3, "football-clubs:country": 2, "us-teams:venue": 2,
  "foods:ing": 2, "foods:country": 2, "restaurant-chains:founder": 3, "restaurant-chains:year": 3, "drinks:maker": 3,
};

/**
 * In these categories, link counts overrate subjects for an average American player (an Ottoman sultan's father
 * or a Napoleonic battle's campaign is famous on Wikipedia, not at the dinner table). Starter tiers here come from
 * hand-written questions, so Wikidata questions only get ★1-2 for household-famous subjects on simple templates.
 */
const STRICT_CATEGORIES = new Set(["history", "ancient-history", "geography", "astronomy"]);
/** Templates that can be ★1 in strict categories (household subject, obvious question). */
const STRICT_EASY = new Set(["ancient-places:country", "leaders:country"]);
/** Templates that are never starter questions in strict categories. */
const STRICT_HARD = new Set(["battles:war", "succession:succ", "succession:pred", "parents:father", "parents:mother", "asteroids-comets:disc", "observatories:country", "books:author"]);
/** Templates whose fame is hand-sorted (household / well known / obscure lists), so the tier stands as is. */
const STRICT_CURATED = new Set(["ancient-places:country"]);
function strictDifficulty(key: string, fame: number, d: number): number {
  if (STRICT_CURATED.has(key)) return d;
  if (STRICT_HARD.has(key)) return Math.max(d, 3);
  if (fame !== 1) return Math.max(d, 3);
  return STRICT_EASY.has(key) ? d : Math.max(d, 2);
}

function difficultyFor(t: Table, tplKey: string, fame: number, d: number): number {
  const key = `${t.name.replace(/^wd-/, "").slice(0, -(t.category.length + 1))}:${tplKey}`;
  d = Math.max(TEMPLATE_MIN[key] ?? 1, d);
  return t.name.startsWith("wd-") && STRICT_CATEGORIES.has(t.category) ? strictDifficulty(key, fame, d) : d;
}

/** The question's own fact, then whatever else the table knows about the same row, so a blurb teaches something. */
function fuller(t: Table, tpl: Template, row: Record<string, string | number>, note: string): string {
  let text = (fill(tpl.explain, row) + note).trim();
  for (const other of t.templates) {
    const has = [other.answer, ...fieldsIn(other.explain)].every((f) => row[f] !== undefined && row[f] !== "");
    // Developer and publisher in the source data are too often wrong to volunteer as extra facts.
    if (other === tpl || !has || other.answer === "developer" || other.answer === "publisher") continue;
    const fact = fill(other.explain, row).trim();
    if (!text.includes(fact) && text.length + fact.length + 1 <= 400) text += ` ${fact}`;
  }
  return text;
}

function tables(): Record<string, Q[]> {
  const out: Record<string, Q[]> = {};
  let files: string[] = [];
  try {
    files = readdirSync(join(CONTENT_DIR, "data", "tables")).filter((f) => f.endsWith(".json"));
  } catch {
    return out;
  }
  for (const file of files.sort()) {
    const t = load<Table>(`tables/${file}`);
    const list = (out[t.category] ??= []);
    for (const tpl of t.templates) {
      const subject = fieldsIn(tpl.q);
      const rows = t.rows.filter((r) => [tpl.answer, ...subject, ...(tpl.needs ?? [])].every((f) => r[f] !== undefined && r[f] !== ""));
      const keyOf = (row: Record<string, string | number>) => subject.map((f) => String(row[f])).join("\u0000");
      const ans = (row: Record<string, string | number>) => String(row[tpl.answer]);
      // Every answer that's right for a subject (a film with two directors has two), so none becomes a wrong option.
      const rightFor = new Map<string, Set<string>>();
      for (const row of rows) (rightFor.get(keyOf(row)) ?? rightFor.set(keyOf(row), new Set()).get(keyOf(row))!).add(ans(row).toLowerCase());
      const group = tpl.group ?? t.group;
      const allAnswers = [...new Set(rows.map(ans))];
      const byGroup = new Map<string, string[]>();
      if (group) for (const row of rows) (byGroup.get(String(row[group])) ?? byGroup.set(String(row[group]), []).get(String(row[group]))!).push(ans(row));
      for (const [g, list] of byGroup) byGroup.set(g, [...new Set(list)]);
      const asked = new Set<string>();
      for (const row of rows) {
        // One question per subject; extra rows only exist to mark other right answers.
        if (asked.has(keyOf(row))) continue;
        asked.add(keyOf(row));
        const r = rng(`${t.name}:${tpl.key}:${subject.map((f) => row[f]).join("|")}`);
        const correct = ans(row);
        // Skip questions that give themselves away ("Moscow Kremlin is in which city?", "…Gothic War of 376–382 end?").
        if (givesAwayAnswer(fill(tpl.q, row), correct)) continue;
        const right = rightFor.get(keyOf(row))!;
        const own = new Set(subject.map((f) => String(row[f]).toLowerCase()));
        const ok = (a: string) => !right.has(a.toLowerCase()) && !own.has(a.toLowerCase());
        const grouped = group ? (byGroup.get(String(row[group])) ?? []).filter(ok) : [];
        let from = grouped.length >= 3 ? grouped : allAnswers.filter(ok);
        // If the answer shares a name with the question ("…Frederik IX of Denmark?" → "Christian X of Denmark"),
        // the wrong answers must share it too (other Danish kings), or the question gives itself away.
        const shared = sharedNameWords(fill(tpl.q, row), correct);
        if (shared.length) {
          from = allAnswers.filter((a) => ok(a) && hasWords(a, shared));
          if (from.length < 3) continue;
        }
        const incorrect = [...new Set(pick(from, 8, r))].slice(0, 3);
        const note = row.note ? ` ${row.note}` : "";
        add(list, {
          id: `gen-${t.name}-${tpl.key}-${slug([...subject.map((f) => row[f]), correct].join("-"))}`,
          category: t.category,
          difficulty: difficultyFor(t, tpl.key, row.fame, tier(row.fame, r, tpl.shift ?? 0)),
          question: fill(tpl.q, row),
          correct,
          incorrect,
          explanation: fuller(t, tpl, row, note),
        });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- current events

/**
 * Famous people who died since 2020 (from the Wikidata people tables). Every wrong option also died recently,
 * just in a different year, so the question tests knowing when, not who's still alive.
 */
function recentDeaths(): Q[] {
  const people = new Map<string, Record<string, string | number>>();
  let files: string[] = [];
  try {
    files = readdirSync(join(CONTENT_DIR, "data", "tables")).filter((f) => f.startsWith("wd-people-"));
  } catch {
    return [];
  }
  for (const f of files.sort())
    for (const row of load<Table>(`tables/${f}`).rows)
      if (Number(row.diedN) >= 2020 && !people.has(String(row.person))) people.set(String(row.person), row);
  const all = [...people.values()];
  const out: Q[] = [];
  for (const p of all) {
    const r = rng(`recent-death:${p.person}`);
    const others = all.filter((o) => o.died !== p.died && Number(o.fame) <= Math.max(2, Number(p.fame)));
    const incorrect = pick(others.length >= 3 ? others : all.filter((o) => o.died !== p.died), 3, r).map((o) => String(o.person));
    add(out, {
      id: `gen-ce-died-${slug(String(p.person))}`,
      category: "current-events",
      difficulty: Math.max(2, tier(Number(p.fame), r)),
      question: `Which of these famous people died in ${p.died}?`,
      correct: String(p.person),
      incorrect,
      explanation: `${p.person}${p.bornY ? ` (born ${p.bornY})` : ""} died in ${p.died}.`,
    });
  }
  return out;
}

// ---------------------------------------------------------------- write

/** Found by fact-checking: the source data's answer is wrong or a second option is also right. */
const WRONG_KEY = new Set([
  "gen-wd-games-gaming-pub-surgeon-simulator-valve-corporation",
  "gen-wd-moons-astronomy-planet-salyut-5-earth",
  "gen-wd-people-history-born-philip-iii-of-spain-april-24-1578",
  "gen-wd-games-gaming-year-lords-of-the-fallen-2023",
  "gen-wd-people-general-place-amenhotep-iii-egypt",
  "gen-wd-people-literature-place-rahul-bose-kolkata",
  "gen-wd-writers-literature-country-leon-battista-alberti-republic-of-genoa",
  "gen-wd-languages-technology-year-blitz-basic-2000",
  "gen-wd-myth-figures-mythology-father-sigyn-ivaldi",
  "gen-wd-athletes-sports-sport-bill-o-reilly-baseball",
]);
/** Questions whose marked answer the subject's Wikipedia article disagrees with. */
const DISPUTED = new Set<string>(JSON.parse(readFileSync(join(CONTENT_DIR, "data", "wrong-keys.json"), "utf8")));
const outDir = join(CONTENT_DIR, "packs", "generated");
mkdirSync(outDir, { recursive: true });
const all: Record<string, Q[]> = { geography: geography(), history: history(), mythology: mythology(), "current-events": recentDeaths() };
for (const [cat, qs] of Object.entries(tables())) all[cat] = [...(all[cat] ?? []), ...qs];
for (const [name, questions] of Object.entries(all)) {
  for (const q of questions) if (WRONG_KEY.has(q.id!) || DISPUTED.has(q.id!)) q.status = "retired";
  writeFileSync(join(outDir, `${name}.json`), JSON.stringify({ pack: "generated", status: "approved", questions }, null, 1) + "\n");
  const byDiff = [1, 2, 3, 4, 5].map((d) => questions.filter((q) => q.difficulty === d).length);
  console.log(`${name.padEnd(10)} ${String(questions.length).padStart(5)} questions   by difficulty ★1-★5: ${byDiff.join(" / ")}`);
}
console.log("Next: npm run content:check");
