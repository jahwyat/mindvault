// Pull player-written questions ("Write a question" box) off the Pi into inbox/questions/, one file each.
//   npm run inbox
// Safe to run any time: it only reads from the Pi, and re-running refreshes each file's status.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const PI = process.env.PI ?? "jahwyat@192.168.1.162";
const OUT = resolve("inbox/questions");

interface Row {
  id: number;
  category_id: string;
  text: string;
  correct: string;
  incorrect: string;
  explanation: string;
  difficulty: number;
  status: "pending" | "approved" | "rejected";
  created_at: number;
  author: string;
}

const json = execFileSync("ssh", [PI, "cd ~/mindvault/app && MINDVAULT_DB=/home/jahwyat/mindvault/data/mindvault.db node --import tsx server/scripts/admin.ts export-submissions"], { encoding: "utf8" });
const rows = JSON.parse(json) as Row[];
mkdirSync(OUT, { recursive: true });

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
for (const r of rows) {
  const wrong = JSON.parse(r.incorrect) as string[];
  const lines = [
    `# #${r.id}: ${r.text}`,
    "",
    `- **Status:** ${r.status}`,
    `- **From:** ${r.author}, ${new Date(r.created_at).toLocaleString()}`,
    `- **Category:** ${r.category_id} · difficulty ${"★".repeat(r.difficulty)}${"☆".repeat(5 - r.difficulty)}`,
    "",
    `✓ ${r.correct}`,
    ...wrong.map((w) => `✗ ${w}`),
    ...(r.explanation ? ["", `> ${r.explanation}`] : []),
    "",
    r.status === "pending" ? `On the Pi: \`npm run admin -- approve ${r.id}\` or \`reject ${r.id}\`` : "",
  ];
  writeFileSync(resolve(OUT, `${day(r.created_at)}-q${r.id}.md`), lines.join("\n").trimEnd() + "\n");
}

const pending = rows.filter((r) => r.status === "pending").length;
console.log(rows.length ? `${rows.length} question(s) in ${OUT} (${pending} waiting for review).` : "No player-written questions yet.");
