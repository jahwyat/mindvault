// Question pack loading, quality control, duplicate detection and import.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, existsSync, renameSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { z } from "zod";
import { tx, type DB } from "./db.ts";
import { americanize } from "./americanize.ts";

export const CONTENT_DIR = resolve("content");

const CategorySchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  icon: z.string().min(1),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});

const QuestionSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/).optional(),
  category: z.string().optional(),
  difficulty: z.number().int().min(1).max(5),
  question: z.string().trim().min(10).max(300),
  correct: z.string().trim().min(1).max(90),
  incorrect: z.array(z.string().trim().min(1).max(90)).length(3),
  explanation: z.string().trim().min(10).max(400).optional(),
  status: z.enum(["approved", "draft", "retired"]).optional(),
});

const PackSchema = z.object({
  pack: z.string().min(1),
  category: z.string().optional(),
  status: z.enum(["approved", "draft", "retired"]).default("approved"),
  /** Credit line for third-party content (e.g. a CC BY-SA source). */
  attribution: z.string().optional(),
  questions: z.array(z.unknown()),
});

export type CategoryDef = z.infer<typeof CategorySchema>;

export interface QuestionRecord {
  id: string;
  category: string;
  difficulty: number;
  question: string;
  correct: string;
  incorrect: string[];
  explanation: string;
  wrongNotes: string;
  status: "approved" | "draft" | "retired";
  pack: string;
  normKey: string;
  contentHash: string;
  source: string; // file:index, for error messages
}

export interface Issue {
  level: "error" | "warning";
  source: string;
  message: string;
}

export interface LoadedContent {
  categories: CategoryDef[];
  questions: QuestionRecord[];
  issues: Issue[];
}

const BANNED_ANSWERS = /^(all|none|both|neither) of (the )?(above|these)$/i;

const STOPWORDS = new Set(
  "a an the of in on at to for by with from and or is was were are be been which what who whom whose when where why how this that these those it its as into than then".split(" "),
);

/**
 * Star ratings, corrected. Measured on real play: hand-written (core) questions were answered right 96% of
 * the time, so they drop a star; OpenTriviaQA only 48%, so it gains one. And some answers are hard however
 * famous the subject is: an exact date is at least 4 stars, a year or a number at least 3.
 */
/** Categories whose OpenTriviaQA "easy" questions measured far too hard for starter rungs. */
const STRICT = new Set(["history", "ancient-history", "geography", "astronomy", "science", "music"]);
export function calibrateDifficulty(difficulty: number, pack: string, question: string, correct: string, category?: string): number {
  let d = difficulty;
  if (pack === "core") d -= 1;
  if (pack === "opentriviaqa") d = STRICT.has(category ?? "") ? Math.max(3, d + 1) : d + 1;
  // Hand-picked starter questions: a famous year (1776, 1945) is fair game at ★1-2.
  if (pack === "core-easy") return Math.min(5, Math.max(1, d));
  const a = correct.trim();
  if (/^[A-Z][a-z]+ \d{1,2}, \d{3,4}$/.test(a)) d = Math.max(d, 4);
  else if (/^\d{3,4}( BC)?$/.test(a) && /\b(year|when|century|decade)\b/i.test(question)) d = Math.max(d, 3);
  else if (/^-?[\d,.]+( ?[a-z%°]+)?$/i.test(a) && /\b(how many|how much|how long|how tall|how far|how old|what percentage|atomic number)\b/i.test(question)) d = Math.max(d, 3);
  return Math.min(5, Math.max(1, d));
}

/** Lowercase words only, accents and punctuation stripped, so "376–382" and "Gothic War of 376" compare cleanly. */
const words = (s: string) =>
  ` ${s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[–—-]/g, " ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim()} `;

/**
 * True when the question spells out its own answer ("In what year did the Gothic War of 376–382 end?" → 382).
 */
export function givesAwayAnswer(question: string, correct: string): boolean {
  const a = words(correct).trim();
  if (!a || (a.length < 3 && !/^\d+$/.test(a))) return false;
  return words(question).includes(` ${a} `);
}

let common: Set<string> | null = null;
/** Everyday words (content/common-words.txt) that don't count as a giveaway when shared. */
function commonWords(): Set<string> {
  if (!common) {
    const text = existsSync(join(CONTENT_DIR, "common-words.txt")) ? readFileSync(join(CONTENT_DIR, "common-words.txt"), "utf8") : "";
    common = new Set(text.split(/\r?\n/).filter((l) => !l.startsWith("#")).join(" ").split(/\s+/).filter(Boolean));
  }
  return common;
}

/**
 * Distinctive words the answer shares with the question ("Who was the father of Frederik IX of Denmark?" →
 * "Christian X of Denmark" shares "denmark"). A fair question needs wrong answers that share them too.
 */
export function sharedNameWords(question: string, correct: string): string[] {
  const q = new Set(words(question).trim().split(" "));
  const skip = commonWords();
  return [...new Set(words(correct).trim().split(" "))].filter((w) => w.length >= 4 && !/^\d+$/.test(w) && !skip.has(w) && q.has(w));
}

/** Does this option contain all of the given words? */
export const hasWords = (option: string, ws: string[]) => {
  const o = new Set(words(option).trim().split(" "));
  return ws.every((w) => o.has(w));
};

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(s: string): Set<string> {
  return new Set(normalize(s).split(" ").filter((t) => t && !STOPWORDS.has(t)));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

const sha = (s: string) => createHash("sha1").update(s).digest("hex");

function listJson(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith(".json"))
    .map((e) => join(e.parentPath, e.name))
    .sort();
}

/**
 * content/explanations/*.json: { "<question id>": "why it's right" } or
 * { "<question id>": { "why": "…", "wrong": { "<wrong answer>": "why not" } } }. These win over a pack's own text.
 */
type Written = { why: string; wrong: Record<string, string> };
function loadExplanations(dir: string, issues: Issue[]): Map<string, Written> {
  const map = new Map<string, Written>();
  for (const file of listJson(join(dir, "explanations"))) {
    const rel = relative(dir, file).replaceAll("\\", "/");
    try {
      const data = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
      for (const [id, entry] of Object.entries(data)) {
        const { why: text, wrong = {} } = (typeof entry === "string" ? { why: entry } : (entry ?? {})) as Partial<Written>;
        // An empty string is deliberate: no blurb is better than a bad one.
        if (typeof text === "string" && (text === "" || text.trim().length >= 10)) map.set(id, { why: text.trim(), wrong });
        else issues.push({ level: "warning", source: rel, message: `explanation for ${id} is missing or too short` });
      }
    } catch (e) {
      issues.push({ level: "error", source: rel, message: `invalid explanations file: ${(e as Error).message}` });
    }
  }
  return map;
}

export function loadContent(dir = CONTENT_DIR): LoadedContent {
  const issues: Issue[] = [];
  const categories = z.array(CategorySchema).parse(JSON.parse(readFileSync(join(dir, "categories.json"), "utf8")));
  const catIds = new Set(categories.map((c) => c.id));
  const questions: QuestionRecord[] = [];
  const byNorm = new Map<string, QuestionRecord>();
  const byId = new Map<string, QuestionRecord>();
  const overlay = loadExplanations(dir, issues);

  for (const file of listJson(join(dir, "packs"))) {
    const rel = relative(dir, file).replaceAll("\\", "/");
    let pack: z.infer<typeof PackSchema>;
    try {
      pack = PackSchema.parse(JSON.parse(readFileSync(file, "utf8")));
    } catch (e) {
      issues.push({ level: "error", source: rel, message: `invalid pack: ${(e as Error).message}` });
      continue;
    }
    pack.questions.forEach((raw, i) => {
      const source = `${rel}#${i + 1}`;
      const parsed = QuestionSchema.safeParse(raw);
      if (!parsed.success) {
        const msg = parsed.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`).join("; ");
        issues.push({ level: "error", source, message: msg });
        return;
      }
      const q = parsed.data;
      const category = q.category ?? pack.category;
      const err = (message: string) => issues.push({ level: "error", source, message });
      const warn = (message: string) => issues.push({ level: "warning", source, message });

      if (!category || !catIds.has(category)) return err(`unknown category "${category}"`);
      const answers = [q.correct, ...q.incorrect];
      if (new Set(answers.map(normalize)).size !== 4) return err("answers must be 4 distinct options");
      if (answers.some((a) => BANNED_ANSWERS.test(a.trim()))) return err('"all/none of the above" style answers are not allowed');
      if (givesAwayAnswer(q.question, q.correct)) return err("the question gives away its own answer");
      if (!/[?:.]$/.test(q.question)) warn("question should end with '?'");
      const lens = answers.map((a) => a.length);
      if (Math.max(...lens) > 3 * Math.min(...lens) + 12 && q.correct.length === Math.max(...lens))
        warn("correct answer is much longer than the others (gives it away)");

      const textKey = normalize(q.question);
      // Ids derive from the wording only (stable even if answers get edited)…
      const id = q.id ?? `${category}-${sha(category + "|" + textKey).slice(0, 10)}`;
      // …but a duplicate is the same wording with the same correct answer. Template questions like
      // "Which of these countries is landlocked?" share wording but have different answers.
      const normKey = `${textKey}|${normalize(q.correct)}`;
      const record: QuestionRecord = {
        id,
        category,
        difficulty: calibrateDifficulty(q.difficulty, pack.pack, q.question, q.correct, category),
        // American spelling, applied after the id and dupe key are made so ids never change.
        question: americanize(q.question),
        correct: americanize(q.correct),
        incorrect: q.incorrect.map(americanize),
        // Packs we don't author (e.g. Open Trivia DB) get explanations from content/explanations/,
        // so re-downloading a pack never wipes them.
        explanation: americanize(overlay.get(id)?.why ?? q.explanation ?? ""),
        wrongNotes: overlay.has(id) && Object.keys(overlay.get(id)!.wrong).length
          ? JSON.stringify(Object.fromEntries(Object.entries(overlay.get(id)!.wrong).map(([a, n]) => [americanize(a), americanize(n)])))
          : "",
        status: q.status ?? pack.status,
        pack: pack.pack,
        normKey,
        contentHash: "",
        source,
      };
      record.contentHash = sha(JSON.stringify([id, category, record.difficulty, record.question, record.correct, record.incorrect, record.explanation, record.status, pack.pack, ...(record.wrongNotes ? [record.wrongNotes] : [])]));

      const dupe = byNorm.get(normKey);
      if (dupe) return err(`duplicate of ${dupe.source}`);
      if (byId.has(id)) return err(`duplicate id "${id}" (also ${byId.get(id)!.source})`);
      byNorm.set(normKey, record);
      byId.set(id, record);
      questions.push(record);
    });
  }

  const deduped = dropNearDuplicates(questions);
  issues.push(...deduped.issues);
  return { categories, questions: deduped.kept, issues };
}

/** Changes whenever a content file or any server source does. Paths are relative, so a moved release still matches. */
function contentKey(dir: string): string {
  const hash = createHash("sha1");
  for (const root of [dir, import.meta.dirname]) {
    for (const e of readdirSync(root, { withFileTypes: true, recursive: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name))
      .sort()) {
      hash.update(relative(root, e).replaceAll("\\", "/")).update("\0").update(readFileSync(e));
    }
  }
  return hash.digest("hex");
}

/**
 * loadContent takes most of two minutes on the Pi, so its result is kept in a file and reused until the
 * content or the code changes. The deploy script builds the file before restarting the game.
 */
export function loadContentCached(dir = CONTENT_DIR, file = resolve(".content-cache.json")): LoadedContent {
  const key = contentKey(dir);
  try {
    const saved = readFileSync(file, "utf8");
    if (saved.startsWith(key + "\n")) return JSON.parse(saved.slice(key.length + 1)) as LoadedContent;
  } catch {
    // no cache yet, or a half-written one: build it again
  }
  const content = loadContent(dir);
  try {
    writeFileSync(file + ".tmp", key + "\n" + JSON.stringify(content));
    renameSync(file + ".tmp", file);
  } catch (e) {
    console.warn(`[content] couldn't save the cache: ${(e as Error).message}`);
  }
  return content;
}

/** Near-duplicates: same answer and similar wording, or very similar wording anywhere in a category. */
/**
 * Remove near-duplicates across all packs: same correct answer and similar wording means the same
 * question asked twice (often by two different libraries). Packs load in path order (core, current,
 * generated, opentdb, opentriviaqa), so our own and better-curated packs win.
 * Only questions sharing an answer are compared, which keeps this fast enough to run at boot.
 */
export function dropNearDuplicates(questions: QuestionRecord[]): { kept: QuestionRecord[]; issues: Issue[] } {
  const issues: Issue[] = [];
  const kept: QuestionRecord[] = [];
  const byAnswer = new Map<string, { q: QuestionRecord; toks: Set<string> }[]>();
  for (const q of questions) {
    const key = normalize(q.correct);
    const toks = tokens(q.question);
    const bucket = byAnswer.get(key) ?? [];
    const twin = bucket.find(
      (b) =>
        // Generated questions are distinct by construction ("…the Congo" vs "…the DR Congo").
        !(b.q.id.startsWith("gen-") && q.id.startsWith("gen-")) &&
        normalize(b.q.question) !== normalize(q.question) &&
        jaccard(b.toks, toks) >= 0.6,
    );
    if (twin) {
      issues.push({ level: "warning", source: q.source, message: `dropped as a near-duplicate of ${twin.q.source}` });
      continue;
    }
    bucket.push({ q, toks });
    byAnswer.set(key, bucket);
    kept.push(q);
  }
  return { kept, issues };
}

export interface ImportReport {
  inserted: number;
  updated: number;
  unchanged: number;
  retired: number;
  skipped: number;
}

/** Sync DB with the files on disk. Questions removed from packs are retired, never deleted (history references them). */
export function importContent(db: DB, content: LoadedContent): ImportReport {
  const report: ImportReport = { inserted: 0, updated: 0, unchanged: 0, retired: 0, skipped: 0 };
  const now = Date.now();
  tx(db, () => {
    const upCat = db.prepare(
      `INSERT INTO categories (id, name, icon, color, sort) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, icon = excluded.icon, color = excluded.color, sort = excluded.sort`,
    );
    content.categories.forEach((c, i) => upCat.run(c.id, c.name, c.icon, c.color, i));

    const existing = new Map(
      (db.prepare("SELECT id, content_hash, norm_key FROM questions").all() as { id: string; content_hash: string; norm_key: string }[]).map(
        (r) => [r.id, r],
      ),
    );
    const normOwner = new Map([...existing.values()].map((r) => [r.norm_key, r.id]));
    const insert = db.prepare(
      `INSERT INTO questions (id, category_id, difficulty, text, correct, incorrect, explanation, status, pack, norm_key, content_hash, wrong_notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const update = db.prepare(
      `UPDATE questions SET category_id = ?, difficulty = ?, text = ?, correct = ?, incorrect = ?, explanation = ?, status = ?, pack = ?, norm_key = ?, content_hash = ?, wrong_notes = ?, updated_at = ?
       WHERE id = ?`,
    );
    const seen = new Set<string>();
    for (const q of content.questions) {
      seen.add(q.id);
      const prev = existing.get(q.id);
      const owner = normOwner.get(q.normKey);
      if (owner && owner !== q.id) {
        // Same text under a different id (e.g. id added later) — free the old row's key by retiring it.
        db.prepare("UPDATE questions SET status = 'retired', norm_key = norm_key || ':' || id WHERE id = ?").run(owner);
        normOwner.delete(q.normKey);
      }
      const args = [q.category, q.difficulty, q.question, q.correct, JSON.stringify(q.incorrect), q.explanation, q.status, q.pack, q.normKey, q.contentHash, q.wrongNotes] as const;
      if (!prev) {
        insert.run(q.id, ...args, now, now);
        report.inserted++;
      } else if (prev.content_hash !== q.contentHash) {
        update.run(...args, now, q.id);
        report.updated++;
        if (normOwner.get(prev.norm_key) === q.id) normOwner.delete(prev.norm_key);
      } else report.unchanged++;
      normOwner.set(q.normKey, q.id);
    }
    const retire = db.prepare("UPDATE questions SET status = 'retired', updated_at = ? WHERE id = ? AND status != 'retired'");
    // Player-written questions live only in the DB (approved via npm run admin -- review); leave them be.
    for (const id of existing.keys()) if (!seen.has(id) && !id.startsWith("community-") && Number(retire.run(now, id).changes) > 0) report.retired++;
  });
  return report;
}

/** Pool depth per category × difficulty, for spotting thin spots. */
export function poolDepth(content: LoadedContent) {
  const depth: Record<string, number[]> = {};
  for (const c of content.categories) depth[c.id] = [0, 0, 0, 0, 0];
  for (const q of content.questions) if (q.status === "approved") depth[q.category][q.difficulty - 1]++;
  return depth;
}
