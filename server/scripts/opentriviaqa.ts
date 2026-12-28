// Import OpenTriviaQA (https://github.com/uberspot/OpenTriviaQA, CC BY-SA 4.0).
//   npm run content:opentriviaqa   → content/packs/opentriviaqa/*.json
//
// The source is large but loosely categorized and unrated, so this script:
//   - re-sorts each question into our categories by topic keywords (source category breaks ties)
//   - drops true/false, "all/none of these", self-answering and time-sensitive questions
//   - spreads them over ★2–★4 to start; the server then learns real difficulty from play
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONTENT_DIR, normalize } from "../content.ts";

const BASE = "https://raw.githubusercontent.com/uberspot/OpenTriviaQA/master/categories";
const SOURCES = [
  "animals", "celebrities", "entertainment", "for-kids", "general", "geography", "history", "hobbies", "humanities",
  "literature", "movies", "music", "newest", "people", "rated", "religion-faith", "science-technology", "sports",
  "television", "video-games", "world",
];

/** Where a question goes if its keywords don't clearly say otherwise. */
const SOURCE_DEFAULT: Record<string, string> = {
  animals: "animals", geography: "geography", world: "geography", history: "history", literature: "literature",
  humanities: "literature", movies: "movies", music: "music", television: "television", entertainment: "television",
  sports: "sports", "video-games": "gaming", "science-technology": "science", "for-kids": "general", general: "general",
  celebrities: "general", people: "general", hobbies: "general", newest: "general", rated: "general", "religion-faith": "general",
};

/** Strong, unambiguous topic words only (no "star", "god", "city", "show"…). */
const KEYWORDS: Record<string, string[]> = {
  "ancient-history": ["ancient", "pharaoh", "roman empire", "ancient rome", "romans", "sparta", "spartans", "athenians", "babylon", "babylonian", "mesopotamia", "julius caesar", "b c", "gladiator", "gladiators", "carthage", "carthaginian", "hieroglyphs", "hieroglyphics", "pompeii", "alexander the great", "byzantine"],
  history: ["war", "battle", "emperor", "empire", "revolution", "treaty", "dynasty", "colonial", "medieval", "crusade", "crusades", "nazi", "soviet", "invasion", "prime minister", "monarch", "reign", "assassinated", "conquered", "civil war", "world war"],
  geography: ["capital city", "capital of", "river", "mountain", "mountains", "ocean", "island", "islands", "continent", "desert", "borders", "peninsula", "strait", "currency", "official language", "volcano", "waterfall", "landlocked", "province"],
  science: ["chemical", "element", "atom", "atomic number", "molecule", "dna", "gene", "genes", "physics", "chemistry", "biology", "bacteria", "virus", "vitamin", "protein", "organ", "bones", "blood cells", "periodic table", "scientist"],
  astronomy: ["planet", "planets", "galaxy", "solar system", "comet", "asteroid", "astronaut", "astronauts", "nasa", "orbit", "orbits", "telescope", "constellation", "light year", "spacecraft", "space shuttle", "astronomer"],
  technology: ["computer", "computers", "software", "internet", "website", "programming", "microsoft", "google", "processor", "byte", "bytes", "html", "web browser", "operating system", "silicon"],
  mythology: ["myth", "myths", "mythology", "mythological", "zeus", "odin", "hercules", "heracles", "norse", "greek god", "greek goddess", "roman god", "nymph", "olympian gods", "minotaur", "medusa", "valhalla"],
  animals: ["animal", "animals", "species", "mammal", "mammals", "reptile", "reptiles", "insect", "insects", "amphibian", "breed of dog", "dog breed", "predator"],
  "food-drink": ["recipe", "cuisine", "dish", "cocktail", "wine", "cheese", "pasta", "dessert", "spice", "chef", "beer", "liqueur", "sauce"],
};
/** Words that mean "this is about entertainment", which block a move into an academic category. */
const ENTERTAINMENT = ["film", "films", "movie", "movies", "starred", "starring", "stars", "actor", "actress", "tv", "television", "series", "episode", "episodes", "sitcom", "song", "songs", "band", "album", "sang", "singer", "novel", "character", "characters", "cast", "show", "soap", "video game", "lyrics", "hit"];
const ACADEMIC = new Set(["ancient-history", "history", "geography", "science", "astronomy", "mythology", "technology"]);
/** Specific sources stay put, apart from these safe splits. */
const SPLITS: Record<string, string[]> = {
  history: ["ancient-history"],
  "science-technology": ["technology", "astronomy", "animals"],
  world: ["history", "ancient-history", "food-drink", "mythology"],
};
const MIXED = new Set(["general", "people", "celebrities", "hobbies", "newest", "rated", "humanities", "religion-faith", "for-kids", "entertainment"]);
/** Refers to something we can't show, or to a previous question. */
const NEEDS_CONTEXT = /sound clip|audio clip|pictured|picture|this photo|shown (here|below|above)|in the image|this image|again\.|see the|listen to/i;

// Questions that age badly or don't fit a 4-option ladder.
const STALE = /\b(currently|current|as of|this year|last year|recent(ly)?|latest|today|nowadays|newest|upcoming|so far|to date)\b/i;
const BAD_ANSWER = /^(all|none|both|neither)( of)?( (these|them|the above|the following))?$/i;

interface Raw {
  question: string;
  correct: string;
  options: string[];
  source: string;
}

function parse(text: string, source: string): Raw[] {
  const out: Raw[] = [];
  for (const block of text.split(/\n(?=#Q )/)) {
    const lines = block.split("\n").map((l) => l.trim());
    const qLines: string[] = [];
    let correct = "";
    const options: string[] = [];
    let inQ = false;
    for (const line of lines) {
      if (line.startsWith("#Q ")) {
        inQ = true;
        qLines.push(line.slice(3));
      } else if (line.startsWith("^ ")) {
        inQ = false;
        correct = line.slice(2).trim();
      } else if (/^[A-H] /.test(line)) {
        inQ = false;
        options.push(line.slice(2).trim());
      } else if (inQ && line) qLines.push(line);
    }
    const question = qLines.join(" ").replace(/\s+/g, " ").trim();
    if (question && correct && options.length) out.push({ question, correct, options, source });
  }
  return out;
}

function score(text: string, words: string[]) {
  let n = 0;
  for (const w of words) if (new RegExp(`(^| )${w}( |$)`).test(text)) n++;
  return n;
}

function classify(r: Raw): string {
  const text = " " + normalize(`${r.question} ${r.correct}`) + " ";
  const def = SOURCE_DEFAULT[r.source] ?? "general";
  const showbiz = score(text, ENTERTAINMENT) > 0;
  const candidates = MIXED.has(r.source) ? Object.keys(KEYWORDS) : SPLITS[r.source] ?? [];
  const needed = MIXED.has(r.source) ? 2 : 1;
  let best = def;
  let bestScore = 0;
  for (const cat of candidates) {
    if (showbiz && ACADEMIC.has(cat)) continue;
    const s = score(text, KEYWORDS[cat]);
    if (s >= needed && s > bestScore) {
      bestScore = s;
      best = cat;
    }
  }
  // The source's own labels are noisy too (pop songs filed under history): showbiz never sits in an academic category.
  if (showbiz && ACADEMIC.has(best)) best = "general";
  // Unsorted questions with entertainment words go to the matching entertainment category if obvious.
  if (best === "general") {
    if (score(text, ["film", "films", "movie", "movies", "starred", "actor", "actress", "oscar"]) >= 2) return "movies";
    if (score(text, ["tv", "television", "sitcom", "episode", "episodes", "series"]) >= 2) return "television";
    if (score(text, ["song", "songs", "band", "album", "sang", "singer", "lyrics"]) >= 2) return "music";
  }
  return best;
}

function hash(s: string) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

const tidy = (s: string) => s.replace(/\s+/g, " ").replace(/\s+([?.!,])/g, "$1").trim();

async function main() {
  const kept = new Map<string, unknown[]>();
  const dropped: Record<string, number> = {};
  const drop = (why: string) => (dropped[why] = (dropped[why] ?? 0) + 1);

  for (const src of SOURCES) {
    const res = await fetch(`${BASE}/${src}`);
    if (!res.ok) {
      console.warn(`  ${src}: HTTP ${res.status}, skipped`);
      continue;
    }
    const raws = parse(await res.text(), src);
    let n = 0;
    for (const r of raws) {
      const question = tidy(r.question);
      const correct = tidy(r.correct);
      const options = [...new Set(r.options.map(tidy))];
      if (options.length < 4) { drop("fewer than 4 options (e.g. true/false)"); continue; }
      if (!options.some((o) => normalize(o) === normalize(correct))) { drop("answer not among options"); continue; }
      if ([correct, ...options].some((o) => BAD_ANSWER.test(o) || o.length > 90 || !o)) { drop("all/none-style or overlong answer"); continue; }
      if (question.length < 12 || question.length > 300) { drop("question too short/long"); continue; }
      if (STALE.test(question)) { drop("time-sensitive wording"); continue; }
      if (NEEDS_CONTEXT.test(question)) { drop("needs a picture/sound or a previous question"); continue; }
      const nc = normalize(correct);
      if (nc.length >= 4 && ` ${normalize(question)} `.includes(` ${nc} `)) { drop("answer appears in question"); continue; }
      const wrong = options.filter((o) => normalize(o) !== nc);
      // Keep 3 wrong options deterministically if the source has more.
      const h = hash(question);
      const incorrect = wrong.length > 3 ? [...wrong].sort((a, b) => (hash(a + h) % 997) - (hash(b + h) % 997)).slice(0, 3) : wrong;
      if (incorrect.length !== 3) { drop("couldn't form 3 wrong options"); continue; }
      const category = classify({ ...r, question, correct });
      const difficulty = src === "for-kids" ? 1 : [2, 3, 3, 4][h % 4];
      const q = { category, difficulty, question: /[?.!:]$/.test(question) ? question : question + "?", correct, incorrect };
      kept.set(category, [...(kept.get(category) ?? []), q]);
      n++;
    }
    console.log(`  ${src.padEnd(20)} ${String(raws.length).padStart(6)} parsed → ${n} kept`);
  }

  const outDir = join(CONTENT_DIR, "packs", "opentriviaqa");
  mkdirSync(outDir, { recursive: true });
  let total = 0;
  for (const [cat, questions] of [...kept].sort()) {
    writeFileSync(
      join(outDir, `${cat}.json`),
      JSON.stringify({ pack: "opentriviaqa", category: cat, status: "approved", attribution: "OpenTriviaQA (github.com/uberspot/OpenTriviaQA), CC BY-SA 4.0", questions }, null, 1) + "\n",
    );
    total += questions.length;
    console.log(`  → ${cat.padEnd(16)} ${questions.length}`);
  }
  console.log(`\nKept ${total}. Dropped:`, dropped);
  console.log("Next: npm run content:check (duplicates against existing packs are removed there)");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
