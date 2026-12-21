// Content CLI.
//   npm run content:check   validate packs, report duplicates and pool depth
//   npm run content:import  validate + sync into the database
import { openDb } from "../db.ts";
import { importContent, loadContent, poolDepth } from "../content.ts";

const cmd = process.argv[2] ?? "check";
const content = loadContent();
const errors = content.issues.filter((i) => i.level === "error");
const warnings = content.issues.filter((i) => i.level === "warning");

// Grouped by kind of problem, so tens of thousands of imported questions stay readable.
const groups = new Map<string, typeof content.issues>();
for (const i of content.issues) {
  const kind = `${i.level}: ${i.message.replace(/ of packs\/\S+| \(.*\)/g, "")}`;
  groups.set(kind, [...(groups.get(kind) ?? []), i]);
}
const verbose = process.argv.includes("--all");
for (const [kind, list] of groups) {
  const color = kind.startsWith("error") ? "\x1b[31m" : "\x1b[33m";
  console.log(`${color}${String(list.length).padStart(6)} × ${kind}\x1b[0m`);
  for (const i of verbose ? list : list.slice(0, 3)) console.log(`         ${i.source}  ${i.message}`);
}
if (!verbose && content.issues.length) console.log("  (add -- --all to list every issue)");

const depth = poolDepth(content);
console.log("\nApproved questions by difficulty (★1–★5):");
console.log("  " + "category".padEnd(16) + ["★1", "★2", "★3", "★4", "★5", "total"].map((h) => h.padStart(6)).join(""));
for (const [cat, counts] of Object.entries(depth)) {
  const total = counts.reduce((a, b) => a + b, 0);
  const cells = counts.map((n) => (n === 0 ? "\x1b[31m" : n < 3 ? "\x1b[33m" : "") + String(n).padStart(6) + "\x1b[0m");
  console.log("  " + cat.padEnd(16) + cells.join("") + String(total).padStart(6));
}
const drafts = content.questions.filter((q) => q.status === "draft").length;
console.log(`\n${content.questions.length} valid questions (${drafts} draft), ${errors.length} errors, ${warnings.length} warnings`);

if (cmd === "import") {
  const report = importContent(openDb(), content);
  console.log("Imported:", report);
}

process.exit(errors.length ? 1 : 0);
