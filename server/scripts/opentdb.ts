// Import verified multiple-choice questions from Open Trivia DB (https://opentdb.com).
// Questions are licensed CC BY-SA 4.0: keep the attribution in README and in-game credits.
//
//   npm run content:opentdb            fetch everything mapped below into content/packs/opentdb/
//
// The API allows one request every 5 seconds, so a full pull takes a few minutes.
// Output packs are plain JSON like any other pack: re-running refreshes them,
// and the normal content check / dedupe / report flow applies.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONTENT_DIR } from "../content.ts";

/** Open Trivia DB category id → our category id. */
const CATEGORY_MAP: Record<number, string> = {
  9: "general",
  10: "literature",
  11: "movies",
  12: "music",
  14: "television",
  15: "gaming",
  17: "science",
  18: "technology",
  20: "mythology",
  21: "sports",
  22: "geography",
  23: "history",
  27: "animals",
  30: "technology",
  32: "television",
};

/** Their 3 tiers spread over our 5: easy → ★1/★2, medium → ★3, hard → ★4/★5 (stable per question). */
function difficulty(level: string, question: string): number {
  let h = 2166136261;
  for (const c of question) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const coin = (h >>> 0) % 100;
  if (level === "easy") return coin < 55 ? 1 : 2;
  if (level === "hard") return coin < 65 ? 4 : 5;
  return 3;
}

const API = "https://opentdb.com";
const DELAY_MS = 5_200;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface OtdbQuestion {
  type: string;
  difficulty: string;
  category: string;
  question: string;
  correct_answer: string;
  incorrect_answers: string[];
}

async function getJson<T>(url: string): Promise<T> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(url);
    if (res.status === 429) {
      await sleep(DELAY_MS * 2);
      continue;
    }
    const body = (await res.json()) as T & { response_code?: number };
    if (body.response_code === 5) {
      await sleep(DELAY_MS * 2); // rate limited
      continue;
    }
    return body;
  }
  throw new Error(`gave up on ${url}`);
}

const decode = (s: string) => decodeURIComponent(s).trim();

async function fetchCategory(token: string, otdbId: number): Promise<OtdbQuestion[]> {
  const all: OtdbQuestion[] = [];
  // The API returns nothing (code 1 or 4) when fewer questions remain than requested,
  // so step the batch size down to collect the tail instead of dropping it.
  for (const amount of [50, 25, 10, 5, 1]) {
    for (;;) {
      await sleep(DELAY_MS);
      const r = await getJson<{ response_code: number; results: OtdbQuestion[] }>(
        `${API}/api.php?amount=${amount}&category=${otdbId}&type=multiple&encode=url3986&token=${token}`,
      );
      if (!r.results.length) break;
      all.push(...r.results);
    }
  }
  return all;
}

async function main() {
  const { token } = await getJson<{ token: string }>(`${API}/api_token.php?command=request`);
  const outDir = join(CONTENT_DIR, "packs", "opentdb");
  mkdirSync(outDir, { recursive: true });
  const byCategory = new Map<string, unknown[]>();

  for (const [idStr, ourCat] of Object.entries(CATEGORY_MAP)) {
    const otdbId = Number(idStr);
    // Each category needs a fresh token, or the "seen" set spans categories.
    await sleep(DELAY_MS);
    await getJson(`${API}/api_token.php?command=reset&token=${token}`);
    const raw = await fetchCategory(token, otdbId);
    const items = raw.map((q) => ({
      category: ourCat,
      difficulty: difficulty(q.difficulty, decode(q.question)),
      question: decode(q.question),
      correct: decode(q.correct_answer),
      incorrect: q.incorrect_answers.map(decode),
    }));
    byCategory.set(ourCat, [...(byCategory.get(ourCat) ?? []), ...items]);
    console.log(`  ${decode(raw[0]?.category ?? String(otdbId)).padEnd(40)} → ${ourCat.padEnd(12)} ${items.length}`);
  }

  for (const [cat, questions] of byCategory) {
    const pack = {
      pack: "opentdb",
      category: cat,
      status: "approved",
      attribution: "Open Trivia Database (opentdb.com), CC BY-SA 4.0",
      questions,
    };
    writeFileSync(join(outDir, `${cat}.json`), JSON.stringify(pack, null, 1) + "\n");
  }
  console.log(`\nWrote ${[...byCategory.values()].reduce((n, q) => n + q.length, 0)} questions to ${outDir}`);
  console.log("Next: npm run content:check");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
