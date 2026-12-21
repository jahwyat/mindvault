// Build fact tables from Wikidata (CC0) for the question generator.
//
//   npm run content:wikidata                 fetch every spec (cached in .cache/wikidata) and write tables
//   npm run content:wikidata -- films books  only these specs
//   npm run content:wikidata -- --refresh    ignore the cache
//
// Each spec is a SPARQL query plus question templates. Rows become content/data/tables/wd-*.json, and
// `npm run content:generate` turns those into questions. Difficulty comes from how many Wikipedias cover
// the subject (sitelinks): famous things are easy, obscure ones hard, and the very obscure are dropped.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { CONTENT_DIR } from "../content.ts";
import { SPECS, type Spec } from "./wikidata-specs.ts";

const CACHE = resolve(".cache/wikidata");
const OUT = join(CONTENT_DIR, "data", "tables");
const ENDPOINT = "https://query.wikidata.org/sparql";
const UA = "MindvaultTrivia/0.1 (private trivia game; content build script)";

type Binding = Record<string, { type: string; value: string; datatype?: string }>;
type Row = Record<string, string | number>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function sparql(name: string, query: string, refresh: boolean): Promise<Binding[]> {
  const file = join(CACHE, `${name}.json`);
  if (!refresh && existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "user-agent": UA, accept: "application/sparql-results+json", "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ query }),
    }).catch((e: Error) => ({ ok: false, status: 0, statusText: e.message, text: async () => "" }) as unknown as Response);
    await sleep(1200); // be polite: the query service rate-limits bursts
    if (res.ok) {
      const data = (await res.json()) as { results: { bindings: Binding[] } };
      mkdirSync(CACHE, { recursive: true });
      writeFileSync(file, JSON.stringify(data.results.bindings));
      return data.results.bindings;
    }
    const body = (await res.text()).slice(0, 300).replace(/\s+/g, " ");
    if (attempt >= 3 || (res.status >= 400 && res.status < 500 && res.status !== 429)) throw new Error(`${res.status} ${res.statusText} ${body}`);
    await sleep(res.status === 429 ? 30000 : 5000 * attempt);
  }
}

/** Wikidata's RDF uses XSD 1.1 years: 0000 is 1 BC, -0330 is 331 BC. */
export function yearOf(v: string): number | null {
  const m = /^(-?)(\d+)-/.exec(v);
  if (!m) return null;
  const y = Number(m[2]);
  return m[1] ? -y : y;
}
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const JULIAN_MODEL = "Q1985786";

/** Gregorian date → Julian calendar date, via the Julian Day Number. */
function gregorianToJulian(y: number, m: number, d: number): [number, number, number] {
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  const jdn = d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
  const c = jdn + 32082;
  const dd = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * dd) / 4);
  const mo = Math.floor((5 * e + 2) / 153);
  return [dd - 4800 + Math.floor(mo / 10), mo + 3 - 12 * Math.floor(mo / 10), e - Math.floor((153 * mo + 2) / 5) + 1];
}

/**
 * "1743-04-13T00:00:00Z|…/Q1985727" → "April 13, 1743", always New Style (Gregorian), which is how the query
 * service stores dates. With `oldStyle`, returns the Julian date instead, but only for dates Wikidata says were
 * recorded in the Julian calendar (Newton: January 4, 1643 New Style = December 25, 1642 Old Style).
 */
export function dayOf(v: string, oldStyle = false): string | null {
  const [time, model = "", prec = "11"] = v.split("|");
  if (Number(prec) < 11) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T/.exec(time);
  if (!m) return null;
  let [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 100 || mo < 1 || d < 1) return null;
  if (oldStyle) {
    if (!model.endsWith(JULIAN_MODEL)) return null;
    [y, mo, d] = gregorianToJulian(y, mo, d);
  }
  return `${MONTHS[mo - 1]} ${d}, ${y}`;
}

export const formatYear = (y: number) => (y <= 0 ? `${1 - y} BC` : String(y));

const BAD_LABEL = /^Q\d+$|^L\d+|https?:|\(|\)|\b(list of|disambiguation)\b/i;
const clean = (s: string) => s.replace(/\s+/g, " ").trim();

function fameFor(sl: number, [easy, mid]: [number, number]): 1 | 2 | 3 {
  return sl >= easy ? 1 : sl >= mid ? 2 : 3;
}

function buildRows(spec: Spec, bindings: Binding[]): Row[] {
  // Collapse the result to one record per item: single-valued fields must agree, years take the earliest,
  // and the one `multi` field (e.g. several directors) keeps every value.
  const items = new Map<string, { sl: number; desc: string; vals: Map<string, Set<string>> }>();
  for (const b of bindings) {
    const id = b.item?.value;
    if (!id) continue;
    let it = items.get(id);
    if (!it) items.set(id, (it = { sl: Number(b.sl?.value ?? 0), desc: b.itemDescription?.value ?? "", vals: new Map() }));
    for (const [field, def] of Object.entries(spec.fields)) {
      const raw = b[def.v]?.value;
      if (!raw) continue;
      let val: string;
      if (def.kind === "year") {
        const y = yearOf(raw);
        if (y === null) continue;
        val = String(y);
      } else if (def.kind === "day" || def.kind === "dayOS") {
        const d = dayOf(raw, def.kind === "dayOS");
        if (!d) continue;
        val = d;
      } else val = def.map ? (def.map[raw] ?? def.map[raw.replace(/^.*\//, "")] ?? "") : clean(def.strip ? raw.replace(def.strip, "") : raw);
      if (!val || (def.kind !== "year" && def.kind !== "number" && def.kind !== "day" && def.kind !== "dayOS" && BAD_LABEL.test(val))) continue;
      let set = it.vals.get(field);
      if (!set) it.vals.set(field, (set = new Set()));
      set.add(val);
    }
  }

  const rows: Row[] = [];
  for (const it of items.values()) {
    if (it.sl < spec.min) continue;
    const base: Row = { fame: fameFor(it.sl, spec.fame), sl: it.sl };
    let multi: string[] = [""];
    let ok = true;
    for (const [field, def] of Object.entries(spec.fields)) {
      const set = it.vals.get(field);
      if (!set) continue;
      if (def.kind === "year") {
        const y = Math.min(...[...set].map(Number));
        base[field] = formatYear(y);
        base[`${field}N`] = y;
        base[`${field}Century`] = Math.floor((y - 1) / 100);
        base[`${field}Decade`] = Math.floor(y / 10);
      } else if (def.kind === "multi") multi = [...set];
      else if (def.kind === "set") base[field] = [...set].sort().join("|");
      else if (def.kind === "day" || def.kind === "dayOS") {
        if (set.size === 1) base[field] = [...set][0];
      }
      else if (set.size === 1) base[field] = [...set][0];
      else if (field === spec.subject) ok = false; // the subject itself is ambiguous
    }
    if (!ok || base[spec.subject] === undefined) continue;
    const s = String(base[spec.subject]);
    if (s.length > 70) continue;
    if (it.desc && !/wikimedia|disambiguation/i.test(it.desc)) base.note = describe(s, it.desc);
    const multiField = Object.entries(spec.fields).find(([, d]) => d.kind === "multi")?.[0];
    for (const m of multi) {
      const row = { ...base };
      if (multiField && m) row[multiField] = m;
      const extra = spec.derive?.(row);
      if (extra === null) continue;
      rows.push({ ...row, ...(extra ?? {}) });
    }
  }
  return rows;
}

const describe = (label: string, desc: string) => `${label}: ${desc.charAt(0).toLowerCase() === desc.charAt(0) ? desc : desc}.`;

async function main() {
  const args = process.argv.slice(2);
  const refresh = args.includes("--refresh");
  const only = args.filter((a) => !a.startsWith("--"));
  const specs = only.length ? SPECS.filter((s) => only.includes(s.name)) : SPECS;
  if (!only.length) for (const f of readdirSync(OUT).filter((f) => f.startsWith("wd-"))) rmSync(join(OUT, f));

  for (const spec of specs) {
    const t0 = Date.now();
    let bindings: Binding[] = [];
    try {
      if (spec.seeds) {
        // Two steps for big sets: cheap seed queries find the items, then details come in batches.
        const ids = new Set<string>();
        for (const [i, q] of spec.seeds.entries())
          for (const b of await sparql(`${spec.name}-seed-${i}`, q, refresh).catch((e: Error) => (console.log(`  ! ${spec.name} seed ${i}: ${e.message.slice(0, 80)}`), [] as Binding[])))
            if (b.item) ids.add(b.item.value.replace(/^.*\//, ""));
        const list = [...ids].sort();
        for (let i = 0; i < list.length; i += 300) {
          const values = list.slice(i, i + 300).map((id) => `wd:${id}`).join(" ");
          const q = (spec.query as string).replace("{{ITEMS}}", values);
          bindings.push(...(await sparql(`${spec.name}-batch-${i / 300}-${list.length}`, q, refresh).catch((e: Error) => (console.log(`  ! ${spec.name} batch ${i / 300}: ${e.message.slice(0, 80)}`), [] as Binding[]))));
        }
      } else {
      const queries = Array.isArray(spec.query) ? spec.query : [spec.query];
      if (queries.length === 1) bindings = await sparql(spec.name, queries[0], refresh);
      // Split specs keep whatever slices succeed; a failed slice can be retried on the next run.
      else
        for (const [i, q] of queries.entries())
          bindings.push(...(await sparql(`${spec.name}-${i}`, q, refresh).catch((e: Error) => (console.log(`  ! ${spec.name} slice ${i}: ${e.message.slice(0, 80)}`), []))));
      }
    } catch (e) {
      console.log(`✗ ${spec.name.padEnd(22)} ${(e as Error).message.slice(0, 160)}`);
      continue;
    }
    const rows = buildRows(spec, bindings);
    // A spec can feed several categories (e.g. battles before 500 AD go to Ancient History).
    const byCat = new Map<string, Row[]>();
    for (const r of rows) {
      const cat = typeof spec.category === "string" ? spec.category : spec.category(r);
      if (!cat) continue;
      (byCat.get(cat) ?? byCat.set(cat, []).get(cat)!).push(r);
    }
    for (const f of readdirSync(OUT).filter((f) => f.startsWith(`wd-${spec.name}-`) || f === `wd-${spec.name}.json`)) rmSync(join(OUT, f));
    for (const [cat, list] of byCat) {
      writeFileSync(
        join(OUT, `wd-${spec.name}-${cat}.json`),
        JSON.stringify({ category: cat, name: `wd-${spec.name}-${cat}`, group: spec.group, templates: spec.templates, rows: list }, null, 0) + "\n",
      );
    }
    const counts = [...byCat].map(([c, l]) => `${c} ${l.length}`).join(", ");
    console.log(`✓ ${spec.name.padEnd(22)} ${String(bindings.length).padStart(6)} results → ${counts || "0 rows"}  (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    if (refresh) await sleep(1500);
  }
  console.log("Next: npm run content:generate && npm run content:check");
}

await main();
