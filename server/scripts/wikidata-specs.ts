import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CONTENT_DIR } from "../content.ts";
// Wikidata queries behind `npm run content:wikidata`. Each spec: a SPARQL query that returns ?item, ?sl
// (sitelinks = how many Wikipedias cover it) and the fields, plus question templates for those fields.
// `fame: [easy, mid]` are sitelink cut-offs for the difficulty tiers; `min` drops anything more obscure.

export interface Field {
  /** SPARQL variable (without ?). */
  v: string;
  /** label (default): must be unambiguous per item · year: earliest year · multi: one row per value. */
  kind?: "label" | "year" | "multi" | "number" | "day" | "dayOS" | "set";
  /** Rewrite raw values (e.g. a Qid → "Mammal"); unmapped values are dropped. */
  map?: Record<string, string>;
  strip?: RegExp;
}
export interface Spec {
  name: string;
  category: string | ((row: Record<string, string | number>) => string | null);
  /** Cheap queries returning ?item; when set, `query` runs in batches with {{ITEMS}} replaced by their ids. */
  seeds?: string[];
  /** Several queries are concatenated (handy for splitting one that would time out). */
  query: string | string[];
  subject: string;
  fields: Record<string, Field>;
  templates: { key: string; q: string; answer: string; explain: string; shift?: number; needs?: string[]; group?: string }[];
  group?: string;
  fame: [number, number];
  min: number;
  derive?: (row: Record<string, string | number>) => Record<string, string | number> | null | void;
}

/** Present-day countries, by our own list plus Wikidata's spellings of a few. */
const TODAY = new Set<string>([
  ...(JSON.parse(readFileSync(join(CONTENT_DIR, "data", "countries.json"), "utf8")) as { name: string }[]).map((c) => c.name),
  "People's Republic of China", "United States", "United Kingdom", "Kingdom of the Netherlands", "Republic of Ireland", "State of Palestine",
  "Democratic Republic of the Congo", "Republic of the Congo", "Russia", "Czech Republic", "Turkey", "Georgia", "Greece", "Italy", "Iran", "Iraq",
]);

// "mul" covers names Wikidata now stores once for every language (Einstein, Shakespeare…).
/** Ancient sites nearly everyone has heard of (easy), and ones history fans know (medium). */
const HOUSEHOLD = new Set(["Colosseum", "Great Pyramid of Giza", "The Great Sphinx", "Great Sphinx of Giza", "Egyptian pyramids", "Giza pyramid complex", "Machu Picchu", "Stonehenge", "Pompeii", "Angkor Wat", "Chichen Itza", "Acropolis of Athens", "Parthenon", "Terracotta Army", "Great Wall of China", "Roman Forum", "Pantheon", "Moai", "Hadrian's Wall"]);
const WELL_KNOWN = new Set(["Babylon", "Troy", "Sparta", "Petra", "Carthage", "Persepolis", "Mycenae", "Delphi", "Olympia", "Ephesus", "Knossos", "Teotihuacan", "Mohenjo-daro", "Valley of the Kings", "Abu Simbel", "Ur", "Nineveh", "Thebes", "Memphis", "Borobudur Temple", "Herculaneum", "Masada", "Tikal", "Angkor", "Karnak", "Luxor Temple", "Ostia Antica", "Constantinople", "Jericho", "Göbekli Tepe", "Western Wall", "Lascaux"]);
/** Living cities and later buildings that the "ancient site" query picks up. */
const NOT_ANCIENT = new Set(["Cairo", "Damascus", "Xi'an", "Trier", "Kremlin", "Moscow Kremlin", "Tower of London", "Sistine Chapel", "David", "Cusco", "Samarra", "Sidon", "Tyre", "Byblos", "Jerusalem", "Rome", "Athens", "Istanbul", "Alexandria"]);

/** Leader is still in the office by their own record too (a position-held statement with no end date). */
const STILL_HOLDS = `?leader p:P39 ?pst. ?pst ps:P39 ?office. FILTER NOT EXISTS { ?pst pq:P582 [] }`;
const LABELS = `SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }`;
/** Year of a dated statement, only when Wikidata knows it to the year (precision ≥ 9). */
const dated = (prop: string, v: string) =>
  `OPTIONAL { ?item p:${prop} [ psv:${prop} [ wikibase:timeValue ?${v}; wikibase:timePrecision ?${v}P ] ]. FILTER(?${v}P >= 9) }`;
const ancientOr = (other: string) => (r: Record<string, string | number>) => (Number(r.yearN) <= 500 ? "ancient-history" : other);

export const SPECS: Spec[] = [
  // ------------------------------------------------------------------ Movies / TV / Games / Books
  {
    name: "films",
    category: "movies",
    query: `SELECT ?item ?itemLabel ?sl ?dirLabel ?date WHERE {
      { SELECT ?item ?sl (MIN(?d) AS ?date) WHERE { ?item wdt:P31 wd:Q11424; wikibase:sitelinks ?sl; wdt:P577 ?d. FILTER(?sl >= 30) } GROUP BY ?item ?sl }
      OPTIONAL { ?item wdt:P57 ?dir. } ${LABELS} }`,
    subject: "film",
    fields: { film: { v: "itemLabel" }, director: { v: "dirLabel", kind: "multi" }, year: { v: "date", kind: "year" } },
    templates: [
      { key: "director", q: "Who directed the film {film} ({year})?", answer: "director", explain: "{Film} ({year}) was directed by {director}.", needs: ["year"] },
      { key: "year", q: "In what year was the film {film} released?", answer: "year", explain: "{Film} came out in {year}.", group: "yearDecade", shift: 1 },
    ],
    fame: [90, 55],
    min: 30,
  },
  {
    name: "tv",
    category: "television",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?netLabel ?countryLabel ?date WHERE {
      ?item wdt:P31 wd:Q5398426; wikibase:sitelinks ?sl. FILTER(?sl >= 20)
      OPTIONAL { ?item wdt:P449 ?net. } OPTIONAL { ?item wdt:P495 ?country. } ${dated("P580", "date")} ${LABELS} }`,
    subject: "show",
    fields: { show: { v: "itemLabel" }, network: { v: "netLabel" }, country: { v: "countryLabel" }, year: { v: "date", kind: "year" } },
    templates: [
      { key: "network", q: "{Show} originally aired on which network?", answer: "network", explain: "{Show} first aired on {network}.", group: "country" },
      { key: "year", q: "In what year did {show} first air?", answer: "year", explain: "{Show} premiered in {year}.", group: "yearDecade", shift: 1 },
      { key: "country", q: "{Show} is a TV series from which country?", answer: "country", explain: "{Show} comes from {country}." },
    ],
    fame: [60, 35],
    min: 20,
  },
  {
    name: "games",
    category: "gaming",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?devLabel ?pubLabel ?date WHERE {
      ?item wdt:P31 wd:Q7889; wikibase:sitelinks ?sl. FILTER(?sl >= 15)
      OPTIONAL { ?item wdt:P178 ?dev. } OPTIONAL { ?item wdt:P123 ?pub. } ${dated("P577", "date")} ${LABELS} }`,
    subject: "game",
    fields: { game: { v: "itemLabel" }, developer: { v: "devLabel", kind: "multi" }, publisher: { v: "pubLabel" }, year: { v: "date", kind: "year" } },
    templates: [
      { key: "dev", q: "Which studio developed the video game {game}?", answer: "developer", explain: "{Game} was developed by {developer}." },
      { key: "pub", q: "Which company published {game}?", answer: "publisher", explain: "{Game} was published by {publisher}.", shift: 1 },
      { key: "year", q: "In what year was {game} first released?", answer: "year", explain: "{Game} came out in {year}.", group: "yearDecade", shift: 1 },
    ],
    fame: [50, 30],
    min: 15,
  },
  {
    name: "books",
    category: (r) => (Number(r.bornN) <= 500 ? "ancient-history" : "literature"),
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?authorLabel ?date ?born WHERE {
      VALUES ?type { wd:Q7725634 wd:Q8261 wd:Q25379 wd:Q5185279 wd:Q49084 }
      ?item wdt:P31 ?type; wikibase:sitelinks ?sl; wdt:P50 ?author. ?author wdt:P31 wd:Q5. FILTER(?sl >= 20)
      OPTIONAL { ?author wdt:P569 ?born. } ${dated("P577", "date")} ${LABELS} }`,
    subject: "book",
    fields: { book: { v: "itemLabel" }, author: { v: "authorLabel", kind: "multi" }, year: { v: "date", kind: "year" }, born: { v: "born", kind: "year" } },
    templates: [
      { key: "author", q: "Who wrote {book}?", answer: "author", explain: "{Book} was written by {author}." },
      { key: "year", q: "{Book} by {author} was first published in what year?", answer: "year", explain: "{Book} was published in {year}.", group: "yearCentury", shift: 1, needs: ["year"] },
    ],
    fame: [70, 40],
    min: 20,
  },
  {
    name: "writers",
    category: "literature",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?cLabel ?langLabel WHERE {
      ?item wdt:P106 wd:Q36180; wdt:P31 wd:Q5; wikibase:sitelinks ?sl. FILTER(?sl >= 60)
      OPTIONAL { ?item wdt:P27 ?c. } OPTIONAL { ?item wdt:P6886 ?lang. } ${LABELS} }`,
    subject: "writer",
    fields: { writer: { v: "itemLabel" }, country: { v: "cLabel" }, language: { v: "langLabel", strip: /^(British|American|Modern|Early Modern) / } },
    templates: [
      { key: "country", q: "The writer {writer} was a citizen of which country?", answer: "country", explain: "{Writer} was a citizen of {country}." },
      { key: "lang", q: "In which language did {writer} mainly write?", answer: "language", explain: "{Writer} wrote in {language}." },
    ],
    fame: [130, 80],
    min: 60,
  },

  // ------------------------------------------------------------------ Sports
  {
    name: "football-clubs",
    category: "sports",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?countryLabel WHERE {
      ?item wdt:P31 wd:Q476028; wikibase:sitelinks ?sl. FILTER(?sl >= 70)
      OPTIONAL { ?item wdt:P17 ?country. } ${LABELS} }`,
    subject: "club",
    fields: { club: { v: "itemLabel" }, country: { v: "countryLabel" } },
    templates: [{ key: "country", q: "{Club} is a soccer club from which country?", answer: "country", explain: "{Club} is based in {country}." }],
    fame: [110, 85],
    min: 70,
  },
  {
    name: "us-teams",
    category: "sports",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?leagueLabel ?cityLabel ?venueLabel WHERE {
      VALUES ?league { wd:Q155223 wd:Q1215884 wd:Q1215892 wd:Q265538 wd:Q18543 }
      VALUES ?type { wd:Q13393265 wd:Q17156793 wd:Q4498974 wd:Q13027888 wd:Q476028 wd:Q12973014 }
      ?item wdt:P118 ?league; wdt:P31 ?type; wikibase:sitelinks ?sl. FILTER(?sl >= 10)
      OPTIONAL { ?item wdt:P159 ?city. } OPTIONAL { ?item wdt:P115 ?venue. } ${LABELS} }`,
    subject: "team",
    fields: { team: { v: "itemLabel" }, league: { v: "leagueLabel" }, city: { v: "cityLabel" }, venue: { v: "venueLabel" } },
    templates: [
      { key: "league", q: "The {team} play in which league?", answer: "league", explain: "The {team} are in the {league}." },
      { key: "venue", q: "What is the home venue of the {team}?", answer: "venue", explain: "The {team} play at {venue}.", group: "league", shift: 1 },
      { key: "city", q: "The {team} are based in which city?", answer: "city", explain: "The {team} are based in {city}.", group: "league" },
    ],
    fame: [50, 30],
    min: 10,
  },
  {
    name: "athletes",
    category: "sports",
    query: [
      `SELECT ?item ?itemLabel ?sl ?occ ?teamLabel WHERE { BIND(wd:Q3665646 AS ?occ)
        ?item wdt:P106 wd:Q3665646; wdt:P27 wd:Q30; wikibase:sitelinks ?sl. FILTER(?sl >= 25) FILTER NOT EXISTS { ?item wdt:P106 ?other. VALUES ?other { wd:Q33999 wd:Q10800557 wd:Q10798782 wd:Q82955 wd:Q177220 wd:Q2252262 wd:Q2405480 } }
        OPTIONAL { ?item wdt:P54 ?team. ?team wdt:P118 ?league. VALUES ?league { wd:Q155223 wd:Q1215884 wd:Q1215892 wd:Q265538 wd:Q18543 } } ${LABELS} }`,
      `SELECT ?item ?itemLabel ?sl ?occ ?teamLabel WHERE { BIND(wd:Q19204627 AS ?occ)
        ?item wdt:P106 wd:Q19204627; wdt:P27 wd:Q30; wikibase:sitelinks ?sl. FILTER(?sl >= 25) FILTER NOT EXISTS { ?item wdt:P106 ?other. VALUES ?other { wd:Q33999 wd:Q10800557 wd:Q10798782 wd:Q82955 wd:Q177220 wd:Q2252262 wd:Q2405480 } }
        OPTIONAL { ?item wdt:P54 ?team. ?team wdt:P118 ?league. VALUES ?league { wd:Q155223 wd:Q1215884 wd:Q1215892 wd:Q265538 wd:Q18543 } } ${LABELS} }`,
      `SELECT ?item ?itemLabel ?sl ?occ ?teamLabel WHERE { BIND(wd:Q10871364 AS ?occ)
        ?item wdt:P106 wd:Q10871364; wdt:P27 wd:Q30; wikibase:sitelinks ?sl. FILTER(?sl >= 25) FILTER NOT EXISTS { ?item wdt:P106 ?other. VALUES ?other { wd:Q33999 wd:Q10800557 wd:Q10798782 wd:Q82955 wd:Q177220 wd:Q2252262 wd:Q2405480 } }
        OPTIONAL { ?item wdt:P54 ?team. ?team wdt:P118 ?league. VALUES ?league { wd:Q155223 wd:Q1215884 wd:Q1215892 wd:Q265538 wd:Q18543 } } ${LABELS} }`,
      `SELECT ?item ?itemLabel ?sl ?occ ?teamLabel WHERE { BIND(wd:Q11774891 AS ?occ)
        ?item wdt:P106 wd:Q11774891; wdt:P27 wd:Q30; wikibase:sitelinks ?sl. FILTER(?sl >= 25) FILTER NOT EXISTS { ?item wdt:P106 ?other. VALUES ?other { wd:Q33999 wd:Q10800557 wd:Q10798782 wd:Q82955 wd:Q177220 wd:Q2252262 wd:Q2405480 } }
        OPTIONAL { ?item wdt:P54 ?team. ?team wdt:P118 ?league. VALUES ?league { wd:Q155223 wd:Q1215884 wd:Q1215892 wd:Q265538 wd:Q18543 } } ${LABELS} }`,
      `SELECT ?item ?itemLabel ?sl ?occ ?teamLabel WHERE { BIND(wd:Q11303721 AS ?occ)
        ?item wdt:P106 wd:Q11303721; wdt:P27 wd:Q30; wikibase:sitelinks ?sl. FILTER(?sl >= 25) FILTER NOT EXISTS { ?item wdt:P106 ?other. VALUES ?other { wd:Q33999 wd:Q10800557 wd:Q10798782 wd:Q82955 wd:Q177220 wd:Q2252262 wd:Q2405480 } }
        OPTIONAL { ?item wdt:P54 ?team. ?team wdt:P118 ?league. VALUES ?league { wd:Q155223 wd:Q1215884 wd:Q1215892 wd:Q265538 wd:Q18543 } } ${LABELS} }`,
      `SELECT ?item ?itemLabel ?sl ?occ ?teamLabel WHERE { BIND(wd:Q10833314 AS ?occ)
        ?item wdt:P106 wd:Q10833314; wdt:P27 wd:Q30; wikibase:sitelinks ?sl. FILTER(?sl >= 25) FILTER NOT EXISTS { ?item wdt:P106 ?other. VALUES ?other { wd:Q33999 wd:Q10800557 wd:Q10798782 wd:Q82955 wd:Q177220 wd:Q2252262 wd:Q2405480 } }
        OPTIONAL { ?item wdt:P54 ?team. ?team wdt:P118 ?league. VALUES ?league { wd:Q155223 wd:Q1215884 wd:Q1215892 wd:Q265538 wd:Q18543 } } ${LABELS} }`,
      `SELECT ?item ?itemLabel ?sl ?occ ?teamLabel WHERE { BIND(wd:Q11338576 AS ?occ)
        ?item wdt:P106 wd:Q11338576; wdt:P27 wd:Q30; wikibase:sitelinks ?sl. FILTER(?sl >= 25) FILTER NOT EXISTS { ?item wdt:P106 ?other. VALUES ?other { wd:Q33999 wd:Q10800557 wd:Q10798782 wd:Q82955 wd:Q177220 wd:Q2252262 wd:Q2405480 } }
        OPTIONAL { ?item wdt:P54 ?team. ?team wdt:P118 ?league. VALUES ?league { wd:Q155223 wd:Q1215884 wd:Q1215892 wd:Q265538 wd:Q18543 } } ${LABELS} }`,
      `SELECT ?item ?itemLabel ?sl ?occ ?teamLabel WHERE { BIND(wd:Q10843402 AS ?occ)
        ?item wdt:P106 wd:Q10843402; wdt:P27 wd:Q30; wikibase:sitelinks ?sl. FILTER(?sl >= 25) FILTER NOT EXISTS { ?item wdt:P106 ?other. VALUES ?other { wd:Q33999 wd:Q10800557 wd:Q10798782 wd:Q82955 wd:Q177220 wd:Q2252262 wd:Q2405480 } }
        OPTIONAL { ?item wdt:P54 ?team. ?team wdt:P118 ?league. VALUES ?league { wd:Q155223 wd:Q1215884 wd:Q1215892 wd:Q265538 wd:Q18543 } } ${LABELS} }`,
      `SELECT ?item ?itemLabel ?sl ?occ ?teamLabel WHERE { BIND(wd:Q11513337 AS ?occ)
        ?item wdt:P106 wd:Q11513337; wdt:P27 wd:Q30; wikibase:sitelinks ?sl. FILTER(?sl >= 25) FILTER NOT EXISTS { ?item wdt:P106 ?other. VALUES ?other { wd:Q33999 wd:Q10800557 wd:Q10798782 wd:Q82955 wd:Q177220 wd:Q2252262 wd:Q2405480 } }
        OPTIONAL { ?item wdt:P54 ?team. ?team wdt:P118 ?league. VALUES ?league { wd:Q155223 wd:Q1215884 wd:Q1215892 wd:Q265538 wd:Q18543 } } ${LABELS} }`,
      `SELECT ?item ?itemLabel ?sl ?occ ?teamLabel WHERE { BIND(wd:Q11607585 AS ?occ)
        ?item wdt:P106 wd:Q11607585; wdt:P27 wd:Q30; wikibase:sitelinks ?sl. FILTER(?sl >= 25) FILTER NOT EXISTS { ?item wdt:P106 ?other. VALUES ?other { wd:Q33999 wd:Q10800557 wd:Q10798782 wd:Q82955 wd:Q177220 wd:Q2252262 wd:Q2405480 } }
        OPTIONAL { ?item wdt:P54 ?team. ?team wdt:P118 ?league. VALUES ?league { wd:Q155223 wd:Q1215884 wd:Q1215892 wd:Q265538 wd:Q18543 } } ${LABELS} }`,
      `SELECT ?item ?itemLabel ?sl ?occ ?teamLabel WHERE { BIND(wd:Q378622 AS ?occ)
        ?item wdt:P106 wd:Q378622; wdt:P27 wd:Q30; wikibase:sitelinks ?sl. FILTER(?sl >= 25) FILTER NOT EXISTS { ?item wdt:P106 ?other. VALUES ?other { wd:Q33999 wd:Q10800557 wd:Q10798782 wd:Q82955 wd:Q177220 wd:Q2252262 wd:Q2405480 } }
        OPTIONAL { ?item wdt:P54 ?team. ?team wdt:P118 ?league. VALUES ?league { wd:Q155223 wd:Q1215884 wd:Q1215892 wd:Q265538 wd:Q18543 } } ${LABELS} }`,
      `SELECT ?item ?itemLabel ?sl ?occ ?teamLabel WHERE { BIND(wd:Q13474373 AS ?occ)
        ?item wdt:P106 wd:Q13474373; wdt:P27 wd:Q30; wikibase:sitelinks ?sl. FILTER(?sl >= 25) FILTER NOT EXISTS { ?item wdt:P106 ?other. VALUES ?other { wd:Q33999 wd:Q10800557 wd:Q10798782 wd:Q82955 wd:Q177220 wd:Q2252262 wd:Q2405480 } }
        OPTIONAL { ?item wdt:P54 ?team. ?team wdt:P118 ?league. VALUES ?league { wd:Q155223 wd:Q1215884 wd:Q1215892 wd:Q265538 wd:Q18543 } } ${LABELS} }`,
    ],
    subject: "athlete",
    fields: { athlete: { v: "itemLabel" }, sport: { v: "occ", map: { Q3665646: "Basketball", Q19204627: "American football", Q10871364: "Baseball", Q11774891: "Ice hockey", Q11303721: "Golf", Q10833314: "Tennis", Q11338576: "Boxing", Q10843402: "Swimming", Q11513337: "Track and field", Q11607585: "Mixed martial arts", Q378622: "Auto racing", Q13381753: "Wrestling", Q13474373: "Professional wrestling", Q2066131: "Athletics" } }, team: { v: "teamLabel", kind: "multi" } },
    templates: [
      { key: "sport", q: "Which sport is {athlete} known for?", answer: "sport", explain: "{Athlete} is known for {sport}." },
      { key: "team", q: "Which of these teams has {athlete} played for?", answer: "team", explain: "{Athlete} played for the {team}.", group: "sport", shift: 1 },
    ],
    fame: [80, 45],
    min: 25,
  },
  {
    name: "championships",
    category: (r) => (Number(r.yearN) >= 2020 ? "current-events" : "sports"),
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?champ ?winnerLabel ?loserLabel ?date ?mvpLabel WHERE {
      VALUES ?champ { wd:Q32096 wd:Q265538 wd:Q842375 wd:Q7599548 }
      ?item wdt:P31 ?champ; wdt:P1346 ?winner; wikibase:sitelinks ?sl. FILTER NOT EXISTS { ?winner wdt:P31 wd:Q5. }
      OPTIONAL { ?item wdt:P1923 ?loser. FILTER NOT EXISTS { ?loser wdt:P31 wd:Q5. } FILTER(?loser != ?winner) }
      ${dated("P585", "date")} ${LABELS} }`,
    subject: "event",
    fields: {
      event: { v: "itemLabel" },
      kind: { v: "champ", map: { Q32096: "Super Bowl", Q265538: "World Series", Q842375: "NBA Finals", Q7599548: "Stanley Cup Final" } },
      winner: { v: "winnerLabel" },
      year: { v: "date", kind: "year" },
    },
    templates: [
      { key: "winner", q: "Which team won {eventQ}?", answer: "winner", explain: "{EventQ} was won by the {winner}.", group: "kind" },
    ],
    fame: [40, 15],
    min: 3,
    derive: (r) => ({ eventQ: /^\d/.test(String(r.event)) ? `the ${r.event}` : String(r.event) }),
  },
  // ------------------------------------------------------------------ Science / Technology
  {
    name: "nobel",
    category: (r) => ({ Physics: "science", Chemistry: "science", "Physiology or Medicine": "science", Literature: "literature" } as Record<string, string>)[String(r.field)] ?? "history",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?prize ?date WHERE {
      VALUES ?prize { wd:Q38104 wd:Q44585 wd:Q80061 wd:Q37922 wd:Q35637 wd:Q47170 }
      ?item p:P166 ?st; wikibase:sitelinks ?sl. ?st ps:P166 ?prize. OPTIONAL { ?st pq:P585 ?date. } FILTER(?sl >= 20) ${LABELS} }`,
    subject: "person",
    fields: {
      person: { v: "itemLabel" },
      field: { v: "prize", map: { Q38104: "Physics", Q44585: "Chemistry", Q80061: "Physiology or Medicine", Q37922: "Literature", Q35637: "Peace", Q47170: "Economics" } },
      year: { v: "date", kind: "year" },
    },
    templates: [
      { key: "field", q: "{Person} won a Nobel Prize in which field?", answer: "field", explain: "{Person} won the Nobel Prize in {field}." },
      { key: "year", q: "In what year did {person} win the Nobel Prize in {field}?", answer: "year", explain: "{Person} won it in {year}.", group: "yearCentury", shift: 2, needs: ["field"] },
    ],
    fame: [90, 50],
    min: 20,
  },
  {
    name: "elements",
    category: "science",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?sym ?num ?discLabel ?date WHERE {
      ?item wdt:P31 wd:Q11344; wdt:P246 ?sym; wdt:P1086 ?num; wikibase:sitelinks ?sl.
      OPTIONAL { ?item wdt:P61 ?disc. } ${dated("P575", "date")} ${LABELS} }`,
    subject: "element",
    fields: { element: { v: "itemLabel" }, symbol: { v: "sym" }, number: { v: "num", kind: "number" }, discoverer: { v: "discLabel", kind: "multi" }, year: { v: "date", kind: "year" } },
    templates: [
      { key: "symbol", q: "What is the chemical symbol for {element}?", answer: "symbol", explain: "{Element}'s symbol is {symbol}." },
      { key: "from-symbol", q: "Which element has the chemical symbol {symbol}?", answer: "element", explain: "{Symbol} is {element}." },
      { key: "number", q: "What is the atomic number of {element}?", answer: "number", explain: "{Element} has atomic number {number}.", shift: 1 },
      { key: "disc", q: "Who is credited with discovering {element}?", answer: "discoverer", explain: "{Element} was discovered by {discoverer}.", shift: 1 },
      { key: "year", q: "In what year was {element} discovered?", answer: "year", explain: "{Element} was discovered in {year}.", group: "yearCentury", shift: 2 },
    ],
    fame: [200, 160],
    min: 100,
    derive: (r) => (Number(r.number) > 0 && Number(r.number) <= 118 ? {} : null),
  },
  {
    name: "discoveries",
    category: "science",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?whoLabel WHERE {
      ?item wdt:P61 ?who; wikibase:sitelinks ?sl. ?who wdt:P31 wd:Q5. FILTER(?sl >= 35)
      FILTER NOT EXISTS { ?item wdt:P59 ?c. } FILTER NOT EXISTS { ?item wdt:P397 ?p. } FILTER NOT EXISTS { ?item wdt:P31 wd:Q11344. } ${LABELS} }`,
    subject: "thing",
    fields: { thing: { v: "itemLabel" }, who: { v: "whoLabel", kind: "multi" } },
    templates: [{ key: "who", q: "Who is credited with discovering or inventing {thing}?", answer: "who", explain: "{Thing} is credited to {who}." }],
    fame: [100, 60],
    min: 35,
  },
  {
    name: "languages",
    category: "technology",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?byLabel ?devLabel ?date WHERE {
      ?item wdt:P31 wd:Q9143; wikibase:sitelinks ?sl. FILTER(?sl >= 12)
      OPTIONAL { ?item wdt:P287 ?by. } OPTIONAL { ?item wdt:P178 ?dev. } ${dated("P571", "date")} ${LABELS} }`,
    subject: "lang",
    fields: { lang: { v: "itemLabel" }, designer: { v: "byLabel", kind: "multi" }, developer: { v: "devLabel" }, year: { v: "date", kind: "year" } },
    templates: [
      { key: "designer", q: "Who designed the programming language {lang}?", answer: "designer", explain: "{Lang} was designed by {designer}." },
      { key: "year", q: "In what year did the programming language {lang} first appear?", answer: "year", explain: "{Lang} appeared in {year}.", group: "yearDecade", shift: 1 },
      { key: "dev", q: "Which organization developed the programming language {lang}?", answer: "developer", explain: "{Lang} was developed by {developer}.", shift: 1 },
    ],
    fame: [60, 35],
    min: 12,
  },
  {
    name: "software",
    category: "technology",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?devLabel ?date WHERE {
      ?item wdt:P178 ?dev; wikibase:sitelinks ?sl. FILTER(?sl >= 25)
      FILTER NOT EXISTS { ?item wdt:P31 wd:Q7889. } FILTER NOT EXISTS { ?item wdt:P31 wd:Q9143. } FILTER NOT EXISTS { ?item wdt:P31 wd:Q5. }
      ${dated("P571", "date")} ${LABELS} }`,
    subject: "software",
    fields: { software: { v: "itemLabel" }, developer: { v: "devLabel", kind: "multi" }, year: { v: "date", kind: "year" } },
    templates: [
      { key: "dev", q: "Who develops or developed {software}?", answer: "developer", explain: "{Software} is developed by {developer}." },
      { key: "year", q: "In what year was {software} first released?", answer: "year", explain: "{Software} first appeared in {year}.", group: "yearDecade", shift: 1 },
    ],
    fame: [70, 40],
    min: 25,
  },
  {
    name: "tech-companies",
    category: "technology",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?founderLabel ?countryLabel ?date WHERE {
      VALUES ?type { wd:Q1058914 wd:Q18388277 wd:Q210167 wd:Q1137109 wd:Q4830453 wd:Q891723 wd:Q6881511 }
      VALUES ?ind { wd:Q880371 wd:Q638608 wd:Q11661 wd:Q21198 wd:Q1415395 wd:Q581105 wd:Q941594 wd:Q8148 }
      ?item wdt:P31 ?type; wdt:P452 ?ind; wikibase:sitelinks ?sl. FILTER(?sl >= 25)
      OPTIONAL { ?item wdt:P112 ?founder. } OPTIONAL { ?item wdt:P17 ?country. } ${dated("P571", "date")} ${LABELS} }`,
    subject: "company",
    fields: { company: { v: "itemLabel" }, founder: { v: "founderLabel", kind: "multi" }, country: { v: "countryLabel" }, year: { v: "date", kind: "year" } },
    templates: [
      { key: "founder", q: "Who founded or co-founded {company}?", answer: "founder", explain: "{Company} was founded by {founder}." },
      { key: "country", q: "{Company} is headquartered in which country?", answer: "country", explain: "{Company} is from {country}." },
      { key: "year", q: "In what year was {company} founded?", answer: "year", explain: "{Company} was founded in {year}.", group: "yearDecade", shift: 1 },
    ],
    fame: [80, 45],
    min: 25,
  },
  {
    name: "websites",
    category: "technology",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?founderLabel ?date WHERE {
      ?item wdt:P31 wd:Q35127; wikibase:sitelinks ?sl. FILTER(?sl >= 25)
      OPTIONAL { ?item wdt:P112 ?founder. } ${dated("P571", "date")} ${LABELS} }`,
    subject: "site",
    fields: { site: { v: "itemLabel" }, founder: { v: "founderLabel", kind: "multi" }, year: { v: "date", kind: "year" } },
    templates: [
      { key: "founder", q: "Who founded or co-founded the website {site}?", answer: "founder", explain: "{Site} was founded by {founder}." },
      { key: "year", q: "In what year did {site} launch?", answer: "year", explain: "{Site} launched in {year}.", group: "yearDecade", shift: 1 },
    ],
    fame: [80, 45],
    min: 25,
  },
  {
    name: "cars",
    category: "technology",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?makerLabel ?date WHERE {
      ?item wdt:P31 wd:Q3231690; wdt:P176 ?maker; wikibase:sitelinks ?sl. FILTER(?sl >= 15) ${dated("P571", "date")} ${LABELS} }`,
    subject: "car",
    fields: { car: { v: "itemLabel" }, maker: { v: "makerLabel" }, year: { v: "date", kind: "year" } },
    templates: [{ key: "maker", q: "Which company makes or made the {car}?", answer: "maker", explain: "The {car} is made by {maker}." }],
    fame: [45, 25],
    min: 15,
  },
  {
    name: "aircraft",
    category: "technology",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?makerLabel ?date WHERE {
      VALUES ?type { wd:Q15056993 wd:Q15056995 }
      ?item wdt:P31 ?type; wdt:P176 ?maker; wikibase:sitelinks ?sl. FILTER(?sl >= 15) ${dated("P606", "date")} ${LABELS} }`,
    subject: "plane",
    fields: { plane: { v: "itemLabel" }, maker: { v: "makerLabel" }, year: { v: "date", kind: "year" } },
    templates: [
      { key: "maker", q: "Which company built the {plane} aircraft?", answer: "maker", explain: "The {plane} was built by {maker}." },
      { key: "year", q: "In what year did the {plane} first fly?", answer: "year", explain: "The {plane} first flew in {year}.", group: "yearDecade", shift: 2 },
    ],
    fame: [45, 25],
    min: 15,
  },
  {
    name: "turing",
    category: "technology",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?date WHERE {
      ?item p:P166 ?st; wikibase:sitelinks ?sl. ?st ps:P166 wd:Q185667; pq:P585 ?date. ${LABELS} }`,
    subject: "person",
    fields: { person: { v: "itemLabel" }, year: { v: "date", kind: "year" } },
    templates: [
      { key: "year", q: "In what year did {person} receive the Turing Award?", answer: "year", explain: "{Person} won the Turing Award in {year}.", group: "yearDecade", shift: 1 },
      { key: "who", q: "Who received the Turing Award in {year}?", answer: "person", explain: "The {year} Turing Award went to {person}.", shift: 1 },
    ],
    fame: [80, 40],
    min: 5,
  },

  // ------------------------------------------------------------------ Astronomy
  {
    name: "moons",
    category: "astronomy",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?planetLabel ?discLabel ?date WHERE {
      VALUES ?planet { wd:Q111 wd:Q319 wd:Q193 wd:Q324 wd:Q332 wd:Q2 wd:Q339 }
      ?item wdt:P397 ?planet; wikibase:sitelinks ?sl. FILTER(?sl >= 8)
      OPTIONAL { ?item wdt:P61 ?disc. } ${dated("P575", "date")} ${LABELS} }`,
    subject: "moon",
    fields: { moon: { v: "itemLabel" }, planet: { v: "planetLabel" }, discoverer: { v: "discLabel", kind: "multi" }, year: { v: "date", kind: "year" } },
    templates: [
      { key: "planet", q: "{Moon} is a moon of which planet?", answer: "planet", explain: "{Moon} orbits {planet}." },
      { key: "disc", q: "Who discovered {planet}'s moon {moon}?", answer: "discoverer", explain: "{Moon} was discovered by {discoverer}.", shift: 1, needs: ["planet"] },
      { key: "year", q: "In what year was {planet}'s moon {moon} discovered?", answer: "year", explain: "{Moon} was discovered in {year}.", group: "yearCentury", shift: 1, needs: ["planet"] },
    ],
    fame: [70, 35],
    min: 8,
    derive: (r) => (/^S\/\d|^\d/.test(String(r.moon)) ? null : {}),
  },
  {
    name: "sky-objects",
    category: "astronomy",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?conLabel ?discLabel ?date WHERE {
      ?con wdt:P31 wd:Q8928. ?item wdt:P59 ?con; wikibase:sitelinks ?sl. FILTER(?sl >= 30) ${LABELS} }`,
    subject: "object",
    fields: { object: { v: "itemLabel" }, constellation: { v: "conLabel" }, discoverer: { v: "discLabel", kind: "multi" } },
    templates: [
      { key: "con", q: "In which constellation is {object} found?", answer: "constellation", explain: "{Object} is in {constellation}." },
      { key: "disc", q: "Who discovered {object}?", answer: "discoverer", explain: "{Object} was discovered by {discoverer}.", shift: 1 },
    ],
    fame: [70, 40],
    min: 25,
    derive: (r) => (/^(HD|HR|HIP|NGC|IC|GJ|Gliese|Kepler-|TOI|WASP|HAT|PSR|2MASS|SDSS|COROT|LHS|Wolf|Ross|LP|BD|CD|UGC|PGC|ESO|Abell|M\d)/.test(String(r.object)) ? {} : {}),
  },
  {
    name: "asteroids-comets",
    category: "astronomy",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?discLabel ?date WHERE {
      VALUES ?type { wd:Q3863 wd:Q3559 wd:Q1153690 wd:Q217526 wd:Q2537 }
      ?item wdt:P31 ?type; wdt:P61 ?disc; wikibase:sitelinks ?sl. FILTER(?sl >= 30) ${dated("P575", "date")} ${LABELS} }`,
    subject: "body",
    fields: { body: { v: "itemLabel" }, discoverer: { v: "discLabel", kind: "multi" }, year: { v: "date", kind: "year" } },
    templates: [
      { key: "disc", q: "Who discovered {body}?", answer: "discoverer", explain: "{Body} was discovered by {discoverer}." },
      { key: "year", q: "In what year was {body} discovered?", answer: "year", explain: "{Body} was discovered in {year}.", group: "yearCentury", shift: 1 },
    ],
    fame: [70, 45],
    min: 30,
    // "7131 Longtom" and "C/2023 A3" make for miserable trivia.
    derive: (r) => (/^[\dCPSA]\/|^\(?\d/.test(String(r.body)) ? null : {}),
  },
  {
    name: "spacecraft",
    category: "astronomy",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?opLabel ?date ?crewLabel WHERE {
      VALUES ?type { wd:Q26529 wd:Q148578 wd:Q752783 wd:Q2133344 wd:Q1144918 wd:Q5916 }
      ?item wdt:P31 ?type; wikibase:sitelinks ?sl. FILTER(?sl >= 15)
      OPTIONAL { ?item wdt:P137 ?op. } OPTIONAL { ?item wdt:P1029 ?crew. } ${dated("P619", "date")} ${LABELS} }`,
    subject: "craft",
    fields: { craft: { v: "itemLabel" }, operator: { v: "opLabel" }, year: { v: "date", kind: "year" }, crew: { v: "crewLabel", kind: "multi" } },
    templates: [
      { key: "op", q: "Which space agency operated {craft}?", answer: "operator", explain: "{Craft} was operated by {operator}." },
      { key: "year", q: "In what year was {craft} launched?", answer: "year", explain: "{Craft} launched in {year}.", group: "yearDecade", shift: 1 },
      { key: "crew", q: "Which of these astronauts flew on {craft}?", answer: "crew", explain: "{Crew} was part of the {craft} crew.", shift: 1 },
    ],
    fame: [60, 30],
    min: 15,
  },
  {
    name: "astronauts",
    category: "astronomy",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?cLabel WHERE {
      ?item wdt:P106 wd:Q11631; wdt:P31 wd:Q5; wikibase:sitelinks ?sl. FILTER(?sl >= 20)
      OPTIONAL { ?item wdt:P27 ?c. } ${LABELS} }`,
    subject: "astronaut",
    fields: { astronaut: { v: "itemLabel" }, country: { v: "cLabel" } },
    templates: [{ key: "country", q: "The astronaut {astronaut} was a citizen of which country?", answer: "country", explain: "{Astronaut} was from {country}." }],
    fame: [60, 35],
    min: 20,
  },
  {
    name: "observatories",
    category: "astronomy",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?cLabel WHERE {
      VALUES ?type { wd:Q62832 }
      ?item wdt:P31 ?type; wdt:P17 ?c; wikibase:sitelinks ?sl. FILTER(?sl >= 10) ${LABELS} }`,
    subject: "place",
    fields: { place: { v: "itemLabel" }, country: { v: "cLabel" } },
    templates: [{ key: "country", q: "{Place} is located in which country?", answer: "country", explain: "{Place} is in {country}." }],
    fame: [40, 20],
    min: 10,
    derive: (r) => (/observatory|telescope|array/i.test(String(r.place)) ? {} : null),
  },

  {
    name: "lunar-craters",
    category: "astronomy",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?whoLabel WHERE {
      ?item wdt:P31 wd:Q1348589; wdt:P138 ?who; wikibase:sitelinks ?sl. ?who wdt:P31 wd:Q5. FILTER(?sl >= 8) ${LABELS} }`,
    subject: "crater",
    fields: { crater: { v: "itemLabel" }, who: { v: "whoLabel", kind: "multi" } },
    templates: [{ key: "who", q: "Who is the Moon's {crater} crater named after?", answer: "who", explain: "The {crater} crater honors {who}." }],
    fame: [30, 16],
    min: 8,
    derive: (r) => ({ crater: String(r.crater).replace(/ \(crater\)$/i, "").replace(/ crater$/i, "") }),
  },
  {
    name: "deep-sky",
    category: "astronomy",
    query: [
      `SELECT ?item ?itemLabel ?sl ?t ?conLabel WHERE { BIND(wd:Q523 AS ?t) ?item wdt:P31 wd:Q523; wdt:P59 ?con; wikibase:sitelinks ?sl. FILTER(?sl >= 12) ${LABELS} }`,
      `SELECT ?item ?itemLabel ?sl ?t ?conLabel WHERE { BIND(wd:Q318 AS ?t) ?item wdt:P31 wd:Q318; wdt:P59 ?con; wikibase:sitelinks ?sl. FILTER(?sl >= 12) ${LABELS} }`,
      `SELECT ?item ?itemLabel ?sl ?t ?conLabel WHERE { BIND(wd:Q168845 AS ?t) ?item wdt:P31 wd:Q168845; wdt:P59 ?con; wikibase:sitelinks ?sl. FILTER(?sl >= 12) ${LABELS} }`,
      `SELECT ?item ?itemLabel ?sl ?t ?conLabel WHERE { BIND(wd:Q42372 AS ?t) ?item wdt:P31 wd:Q42372; wdt:P59 ?con; wikibase:sitelinks ?sl. FILTER(?sl >= 12) ${LABELS} }`
    ],
    subject: "object",
    fields: { object: { v: "itemLabel" }, constellation: { v: "conLabel" }, kind: { v: "t", map: { Q523: "star", Q318: "galaxy", Q168845: "star cluster", Q42372: "nebula" } } },
    templates: [{ key: "con", q: "In which constellation is the {kind} {object} found?", answer: "constellation", explain: "{Object} is in {constellation}.", needs: ["kind"] }],
    fame: [70, 35],
    min: 12,
  },
  {
    name: "exoplanets",
    category: "astronomy",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?starLabel ?date WHERE {
      ?item wdt:P31 wd:Q44559; wdt:P397 ?star; wikibase:sitelinks ?sl. FILTER(?sl >= 12) ${dated("P575", "date")} ${LABELS} }`,
    subject: "planet",
    fields: { planet: { v: "itemLabel" }, star: { v: "starLabel" }, year: { v: "date", kind: "year" } },
    templates: [
      { key: "star", q: "The exoplanet {planet} orbits which star?", answer: "star", explain: "{Planet} orbits {star}." },
      { key: "year", q: "In what year was the exoplanet {planet} discovered?", answer: "year", explain: "{Planet} was found in {year}.", group: "yearDecade", shift: 1 },
    ],
    fame: [50, 25],
    min: 12,
  },
  {
    name: "meteorites",
    category: "astronomy",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?cLabel WHERE {
      ?item wdt:P31 wd:Q60186; wdt:P17 ?c; wikibase:sitelinks ?sl. FILTER(?sl >= 4) ${LABELS} }`,
    subject: "rock",
    fields: { rock: { v: "itemLabel" }, country: { v: "cLabel" } },
    templates: [{ key: "country", q: "The {rock} meteorite was found in which country?", answer: "country", explain: "The {rock} meteorite fell in {country}." }],
    fame: [25, 12],
    min: 4,
    derive: (r) => ({ rock: String(r.rock).replace(/ meteorite$/i, "") }),
  },

  // ------------------------------------------------------------------ History & Ancient History
  {
    name: "battles",
    category: ancientOr("history"),
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?warLabel ?countryLabel ?date WHERE {
      VALUES ?type { wd:Q178561 wd:Q188055 wd:Q1261499 wd:Q650711 }
      ?item wdt:P31 ?type; wikibase:sitelinks ?sl. FILTER(?sl >= 10)
      OPTIONAL { ?item wdt:P361 ?war. } OPTIONAL { ?item wdt:P17 ?country. ?country wdt:P31 wd:Q3624078. FILTER NOT EXISTS { ?country wdt:P576 ?gone. } } ${dated("P585", "date")} ${LABELS} }`,
    subject: "battle",
    fields: { battle: { v: "itemLabel" }, war: { v: "warLabel" }, country: { v: "countryLabel" }, year: { v: "date", kind: "year" } },
    templates: [
      { key: "year", q: "In what year was the {battle} fought?", answer: "year", explain: "The {battle} took place in {year}.", group: "yearCentury" },
      { key: "war", q: "The {battle} was part of which war or campaign?", answer: "war", explain: "The {battle} was part of the {war}.", group: "yearCentury" },
      { key: "country", q: "The {battle} was fought in what is now which country?", answer: "country", explain: "The {battle} was fought in present-day {country}.", shift: 1 },
    ],
    fame: [45, 22],
    min: 10,
    derive: (r) => ({ battle: String(r.battle).replace(/^the /i, "") }),
  },
  {
    name: "wars",
    category: (r) => (Number(r.yearN) <= 500 ? "ancient-history" : "history"),
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?start ?end WHERE {
      VALUES ?type { wd:Q198 wd:Q8465 wd:Q10931 wd:Q467011 wd:Q124734 wd:Q1323212 }
      ?item wdt:P31 ?type; wikibase:sitelinks ?sl. FILTER(?sl >= 15) ${dated("P580", "start")} ${dated("P582", "end")} ${LABELS} }`,
    subject: "war",
    fields: { war: { v: "itemLabel" }, year: { v: "start", kind: "year" }, end: { v: "end", kind: "year" } },
    templates: [
      { key: "start", q: "In what year did the {war} begin?", answer: "year", explain: "The {war} began in {year}.", group: "yearCentury" },
      { key: "end", q: "In what year did the {war} end?", answer: "end", explain: "The {war} ended in {end}.", group: "endCentury", shift: 1 },
    ],
    fame: [55, 30],
    min: 15,
    derive: (r) => ({ war: String(r.war).replace(/^the /i, "") }),
  },
  {
    name: "treaties",
    category: (r) => (Number(r.yearN) <= 500 ? "ancient-history" : "history"),
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?date ?date2 WHERE {
      ?item wdt:P31 wd:Q131569; wikibase:sitelinks ?sl. FILTER(?sl >= 10) ${dated("P585", "date")} ${dated("P571", "date2")} ${LABELS} }`,
    subject: "treaty",
    fields: { treaty: { v: "itemLabel" }, year: { v: "date", kind: "year" }, y2: { v: "date2", kind: "year" } },
    templates: [{ key: "year", q: "In what year was the {treaty} signed?", answer: "year", explain: "The {treaty} was signed in {year}.", group: "yearCentury" }],
    fame: [45, 22],
    min: 10,
    derive: (r): Record<string, string | number> => {
      const treaty = String(r.treaty).replace(/^the /i, "");
      if (r.year === undefined && r.y2 !== undefined) return { year: r.y2, yearN: r.y2N, yearCentury: r.y2Century, treaty };
      return { treaty };
    },
  },
  {
    name: "leaders",
    category: (r) => (Number(r.yearN) <= 500 ? "ancient-history" : "history"),
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?countryLabel ?start WHERE {
      { ?country wdt:P1313 ?office. } UNION { ?country wdt:P1906 ?office. }
      ?country wdt:P31 wd:Q6256. FILTER(?country != wd:Q237)
      ?item p:P39 ?st; wikibase:sitelinks ?sl. ?st ps:P39 ?office. FILTER(?sl >= 40)
      OPTIONAL { ?st pq:P580 ?start. } ${LABELS} }`,
    subject: "leader",
    fields: { leader: { v: "itemLabel" }, country: { v: "countryLabel" }, year: { v: "start", kind: "year" } },
    templates: [
      { key: "country", q: "Which country did {leader} lead?", answer: "country", explain: "{Leader} led {country}." },
      { key: "year", q: "In what year did {leader} first take office as leader of {country}?", answer: "year", explain: "{Leader} took office in {year}.", group: "yearCentury", shift: 1, needs: ["country"] },
    ],
    fame: [110, 70],
    min: 40,
    // Andorra's head of state is its co-princes: every French president and king holds the title ex officio,
    // so "Which country did Napoleon lead?" would have the answer Andorra. True, but a gotcha (user, 2026-12-12).
    // US presidents are left out too: the answer is a giveaway, and the us-presidents pack asks about them
    // as presidents ("Who was President of the United States in 1998?").
    derive: (r) => (r.country === "Andorra" || r.country === "United States" ? null : {}),
  },
  {
    name: "succession",
    category: (r) => (Number(r.yearN) <= 500 ? "ancient-history" : "history"),
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?officeLabel ?succLabel ?predLabel ?start WHERE {
      VALUES ?office { wd:Q842606 wd:Q37110 wd:Q14211 wd:Q11696 wd:Q18810062 wd:Q3439798 wd:Q18809931 wd:Q16024225 wd:Q12097 wd:Q191954 wd:Q2566409 wd:Q1059381 wd:Q11081 wd:Q19546 wd:Q4886 }
      ?item p:P39 ?st; wikibase:sitelinks ?sl. ?st ps:P39 ?office. FILTER(?sl >= 15)
      OPTIONAL { ?st pq:P1366 ?succ. } OPTIONAL { ?st pq:P1365 ?pred. } OPTIONAL { ?st pq:P580 ?start. } ${LABELS} }`,
    subject: "ruler",
    fields: { ruler: { v: "itemLabel" }, office: { v: "officeLabel" }, successor: { v: "succLabel" }, predecessor: { v: "predLabel" }, year: { v: "start", kind: "year" } },
    templates: [
      { key: "succ", q: "Who succeeded {ruler} as {office}?", answer: "successor", explain: "{Ruler} was succeeded by {successor}.", group: "office" },
      { key: "pred", q: "Who did {ruler} succeed as {office}?", answer: "predecessor", explain: "{Ruler} succeeded {predecessor}.", group: "office", shift: 1 },
      { key: "year", q: "In what year did {ruler} become {office}?", answer: "year", explain: "{Ruler} became {office} in {year}.", group: "yearCentury", shift: 1 },
    ],
    fame: [70, 35],
    min: 15,
    // There have been 266 popes; only the famous ones make fair (and not endlessly repeated) questions.
    // (Even obscure early popes have ~70 Wikipedias, so the bar is much higher than for other offices.)
    // "king" alone is too vague (king of where?) and even includes legends like King Arthur.
    derive: (r) => {
      if (r.office === "king") return null;
      if (r.office === "Pope" && Number(r.sl) < 100) return null;
      if (r.office === "pharaoh" && Number(r.sl) < 50) return null;
      return {};
    },
  },
  {
    name: "parents",
    category: (r) => (Number(r.bornN) <= 500 ? "ancient-history" : "history"),
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?fatherLabel ?motherLabel ?born WHERE {
      ?item wdt:P31 wd:Q5; wdt:P22 ?father; wikibase:sitelinks ?sl; wdt:P569 ?born. ?father wikibase:sitelinks ?fsl.
      FILTER(?sl >= 35 && ?fsl >= 20 && YEAR(?born) < 1900)
      OPTIONAL { ?item wdt:P25 ?mother. } ${LABELS} }`,
    subject: "person",
    fields: { person: { v: "itemLabel" }, father: { v: "fatherLabel" }, mother: { v: "motherLabel" }, born: { v: "born", kind: "year" } },
    templates: [
      { key: "father", q: "Who was the father of {person}?", answer: "father", explain: "{Person}'s father was {father}.", group: "bornCentury" },
      { key: "mother", q: "Who was the mother of {person}?", answer: "mother", explain: "{Person}'s mother was {mother}.", group: "bornCentury", shift: 1 },
    ],
    fame: [100, 55],
    min: 35,
  },
  {
    name: "ancient-places",
    category: "ancient-history",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?cLabel WHERE {
      VALUES ?type { wd:Q15661340 wd:Q839954 wd:Q1307276 wd:Q2065736 wd:Q15243209 }
      ?item wdt:P31 ?type; wdt:P17 ?c; wikibase:sitelinks ?sl. FILTER(?sl >= 15) ${LABELS} }`,
    subject: "place",
    fields: { place: { v: "itemLabel" }, country: { v: "cLabel" } },
    templates: [{ key: "country", q: "The ancient site of {place} is in which modern country?", answer: "country", explain: "{Place} is in present-day {country}." }],
    // How many Wikipedias cover a site says little about whether players have heard of it (Palmyra
    // rivals Pompeii there), so the easy tiers are hand-picked and everything else starts at three stars.
    derive: (r): Record<string, number> | null => {
      const place = String(r.place);
      if (!TODAY.has(String(r.country)) || NOT_ANCIENT.has(place)) return null;
      return { fame: HOUSEHOLD.has(place) ? 1 : WELL_KNOWN.has(place) ? 2 : 3 };
    },
    fame: [60, 30],
    min: 15,
  },

  // ------------------------------------------------------------------ Famous people: birthdays and birthplaces
  {
    name: "people",
    // Politicians and rulers count as history even if they also wrote or invented things (Jefferson, Lincoln).
    category: (r) => {
      const c = String(r.field ?? "");
      for (const k of ["history", "science", "literature", "music", "movies", "sports"]) if (c.includes(k)) return k;
      return c.includes("philosophy") ? "history" : "general";
    },
    seeds: [
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q82955; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q189290; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q116; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q372436; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q30461; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q47064; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q1097498; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q11774202; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q193391; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q169470; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q593644; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q864503; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q170790; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q11063; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q205375; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q81096; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q18805; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q39631; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q212980; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q211346; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q901; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q1622272; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q36180; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q49757; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q6625963; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q214917; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q1930187; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q36834; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q177220; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q639669; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q2252262; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q488205; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q753110; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q855091; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q158852; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q33999; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q10800557; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q2526255; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q3282637; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q28389; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q3665646; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q19204627; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q10871364; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q11774891; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q11303721; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q10833314; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q11338576; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q937857; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q4964182; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q1028181; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q1281618; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q42973; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
      `SELECT ?item WHERE { ?item wdt:P106 wd:Q11569986; wikibase:sitelinks ?sl. FILTER(?sl >= 45) }`,
    ],
    query: `SELECT ?item ?itemLabel ?sl ?bd ?dd ?placeLabel ?pcLabel ?occ WHERE {
      VALUES ?item { {{ITEMS}} }
      ?item wdt:P31 wd:Q5; wikibase:sitelinks ?sl.
      OPTIONAL { ?item p:P569/psv:P569 [ wikibase:timeValue ?b; wikibase:timePrecision ?bp; wikibase:timeCalendarModel ?cal ]. FILTER(?bp >= 9)
        BIND(CONCAT(STR(?b), "|", STR(?cal), "|", STR(?bp)) AS ?bd) }
      OPTIONAL { ?item p:P570/psv:P570 [ wikibase:timeValue ?dd; wikibase:timePrecision ?dp ]. FILTER(?dp >= 9) }
      OPTIONAL { ?item wdt:P19 ?place. ?place wdt:P1082 ?pop. OPTIONAL { ?place wdt:P17 ?pc. } }
      OPTIONAL { ?item wdt:P106 ?occ. VALUES ?occ { wd:Q82955 wd:Q189290 wd:Q116 wd:Q372436 wd:Q30461 wd:Q47064 wd:Q1097498 wd:Q11774202 wd:Q193391 wd:Q169470 wd:Q593644 wd:Q864503 wd:Q170790 wd:Q11063 wd:Q205375 wd:Q81096 wd:Q18805 wd:Q39631 wd:Q212980 wd:Q211346 wd:Q901 wd:Q1622272 wd:Q36180 wd:Q49757 wd:Q6625963 wd:Q214917 wd:Q1930187 wd:Q36834 wd:Q177220 wd:Q639669 wd:Q2252262 wd:Q488205 wd:Q753110 wd:Q855091 wd:Q158852 wd:Q33999 wd:Q10800557 wd:Q2526255 wd:Q3282637 wd:Q28389 wd:Q3665646 wd:Q19204627 wd:Q10871364 wd:Q11774891 wd:Q11303721 wd:Q10833314 wd:Q11338576 wd:Q937857 wd:Q4964182 wd:Q1028181 wd:Q1281618 wd:Q42973 wd:Q11569986 } }
      ${LABELS} }`,
    subject: "person",
    fields: {
      person: { v: "itemLabel" },
      born: { v: "bd", kind: "day" },
      bornOS: { v: "bd", kind: "dayOS" },
      bornY: { v: "bd", kind: "year" },
      died: { v: "dd", kind: "year" },
      place: { v: "placeLabel" },
      placeCountry: { v: "pcLabel" },
      field: { v: "occ", kind: "set", map: { Q82955: "history", Q189290: "history", Q116: "history", Q372436: "history", Q30461: "history", Q47064: "history", Q1097498: "history", Q11774202: "history", Q193391: "history", Q169470: "science", Q593644: "science", Q864503: "science", Q170790: "science", Q11063: "science", Q205375: "science", Q81096: "science", Q18805: "science", Q39631: "science", Q212980: "science", Q211346: "science", Q901: "science", Q1622272: "science", Q36180: "literature", Q49757: "literature", Q6625963: "literature", Q214917: "literature", Q1930187: "literature", Q36834: "music", Q177220: "music", Q639669: "music", Q2252262: "music", Q488205: "music", Q753110: "music", Q855091: "music", Q158852: "music", Q33999: "movies", Q10800557: "movies", Q2526255: "movies", Q3282637: "movies", Q28389: "movies", Q3665646: "sports", Q19204627: "sports", Q10871364: "sports", Q11774891: "sports", Q11303721: "sports", Q10833314: "sports", Q11338576: "sports", Q937857: "sports", Q4964182: "philosophy", Q1028181: "art", Q1281618: "art", Q42973: "art", Q11569986: "art" } },
    },
    templates: [
      { key: "born", q: "On what date was {person} born?", answer: "born", explain: "{Person} was born on {born}{bornNote}.", group: "bornYearDecade", shift: 1 },
      { key: "year", q: "In what year was {person} born?", answer: "bornYear", explain: "{Person} was born {bornWhen}{bornNote}.", group: "bornYearCentury" },
      { key: "died", q: "In what year did {person} die?", answer: "died", explain: "{Person} died in {died}.", group: "diedCentury", shift: 1 },
      { key: "place", q: "In which town or city was {person} born?", answer: "place", explain: "{Person} was born in {place}{placeIn}.", group: "placeCountry", shift: 1 },
    ],
    fame: [160, 90],
    min: 45,
    // New Style dates throughout; when the original record was Old Style (Julian), the explanation says so.
    derive: (r): Record<string, string | number> => {
      const y = Number(/(\d+)$/.exec(String(r.born ?? ""))?.[1]) || Number(r.bornYN) || 0;
      const bornNote = r.bornOS ? ` (New Style; ${r.bornOS} Old Style)` : "";
      const placeIn = r.placeCountry && r.placeCountry !== r.place ? `, ${r.placeCountry}` : "";
      if (!y || y < 1) return { bornNote, placeIn };
      return { bornNote, placeIn, bornWhen: r.born ? `on ${r.born}` : `in ${y}`, bornYear: String(y), bornYearN: y, bornYearCentury: Math.floor((y - 1) / 100), bornYearDecade: Math.floor(y / 10) };
    },
  },

  // ------------------------------------------------------------------ Mythology
  {
    name: "myth-figures",
    category: "mythology",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?t ?fatherLabel ?motherLabel ?spouseLabel WHERE {
      VALUES ?t { wd:Q22988604 wd:Q22989102 wd:Q3346693 wd:Q3059255 wd:Q182406 wd:Q182037 wd:Q3027575 wd:Q45713 wd:Q878099 wd:Q122966107 wd:Q113103481 wd:Q191192 wd:Q11688446 wd:Q38618822 wd:Q119840097 wd:Q146083 wd:Q979507 wd:Q494511 wd:Q19896979 wd:Q67200784 wd:Q624083 wd:Q4089509 wd:Q16513904 wd:Q16513881 wd:Q24267081 wd:Q465434 wd:Q27973511 wd:Q32066628 wd:Q42594143 wd:Q503186 wd:Q524158 wd:Q60994492 wd:Q60995523 wd:Q42593818 wd:Q4436935 wd:Q3027597 wd:Q61961377 wd:Q290460 }
      ?item wdt:P31 ?t; wikibase:sitelinks ?sl. FILTER(?sl >= 6)
      OPTIONAL { ?item wdt:P22 ?father. } OPTIONAL { ?item wdt:P25 ?mother. } OPTIONAL { ?item wdt:P26 ?spouse. } ${LABELS} }`,
    subject: "figure",
    fields: {
      figure: { v: "itemLabel" },
      myth: { v: "t", kind: "multi", map: { Q22988604: "Greek mythology", Q22989102: "Greek mythology", Q3346693: "Greek mythology", Q3059255: "Greek mythology", Q182406: "Greek mythology", Q182037: "Greek mythology", Q3027575: "Greek mythology", Q45713: "Greek mythology", Q878099: "Greek mythology", Q122966107: "Greek mythology", Q113103481: "Greek mythology", Q191192: "Greek mythology", Q11688446: "Roman mythology", Q38618822: "Roman mythology", Q119840097: "Roman mythology", Q146083: "Egyptian mythology", Q979507: "Hindu mythology", Q494511: "Hindu mythology", Q19896979: "Hindu mythology", Q67200784: "Hindu mythology", Q624083: "Hindu mythology", Q4089509: "Hindu mythology", Q16513904: "Norse mythology", Q16513881: "Norse mythology", Q24267081: "Norse mythology", Q465434: "Celtic mythology", Q27973511: "Celtic mythology", Q32066628: "Aztec mythology", Q42594143: "Maya mythology", Q503186: "Japanese mythology", Q524158: "Japanese mythology", Q60994492: "Japanese mythology", Q60995523: "Japanese mythology", Q42593818: "Etruscan mythology", Q4436935: "Slavic mythology", Q3027597: "Chinese mythology", Q61961377: "Mesopotamian mythology", Q290460: "Yoruba mythology" } },
      father: { v: "fatherLabel" },
      mother: { v: "motherLabel" },
      spouse: { v: "spouseLabel" },
    },
    templates: [
      { key: "myth", q: "{Figure} is a figure from which mythology?", answer: "myth", explain: "{Figure} comes from {myth}.", needs: ["askMyth"] },
      { key: "father", q: "In mythology, who is the father of {figure}?", answer: "father", explain: "{Figure}'s father is {father}.", group: "myth" },
      { key: "mother", q: "In mythology, who is the mother of {figure}?", answer: "mother", explain: "{Figure}'s mother is {mother}.", group: "myth", shift: 1 },
      { key: "spouse", q: "In mythology, who is the spouse or consort of {figure}?", answer: "spouse", explain: "{Figure}'s partner is {spouse}.", group: "myth", shift: 1 },
    ],
    fame: [60, 30],
    min: 6,
    derive: (r): Record<string, number> => (r.myth !== "Greek mythology" || Number(r.fame) <= 2 ? { askMyth: 1 } : {}),
  },
  {
    name: "myth-children",
    category: "mythology",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?childLabel WHERE {
      VALUES ?t { wd:Q22988604 wd:Q22989102 wd:Q3346693 wd:Q3059255 wd:Q182406 wd:Q182037 wd:Q3027575 wd:Q45713 wd:Q878099 wd:Q122966107 wd:Q113103481 wd:Q191192 wd:Q11688446 wd:Q38618822 wd:Q119840097 wd:Q146083 wd:Q979507 wd:Q494511 wd:Q19896979 wd:Q67200784 wd:Q624083 wd:Q4089509 wd:Q16513904 wd:Q16513881 wd:Q24267081 wd:Q465434 wd:Q27973511 wd:Q32066628 wd:Q42594143 wd:Q503186 wd:Q524158 wd:Q60994492 wd:Q60995523 wd:Q42593818 wd:Q4436935 wd:Q3027597 wd:Q61961377 wd:Q290460 }
      ?item wdt:P31 ?t; wdt:P40 ?child; wikibase:sitelinks ?sl. FILTER(?sl >= 10) ${LABELS} }`,
    subject: "figure",
    fields: { figure: { v: "itemLabel" }, child: { v: "childLabel", kind: "multi" } },
    templates: [{ key: "child", q: "In mythology, which of these is a child of {figure}?", answer: "child", explain: "{Child} is a child of {figure}.", shift: 1 }],
    fame: [70, 35],
    min: 10,
  },
  {
    name: "myth-equivalents",
    category: "mythology",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?eqLabel WHERE {
      ?item wdt:P31 wd:Q22989102; wdt:P460 ?eq; wikibase:sitelinks ?sl. ?eq wdt:P31 wd:Q11688446. ${LABELS} }`,
    subject: "god",
    fields: { god: { v: "itemLabel" }, roman: { v: "eqLabel", kind: "multi" } },
    templates: [
      { key: "roman", q: "Who is the Roman counterpart of the Greek deity {god}?", answer: "roman", explain: "{God}'s Roman counterpart is {roman}." },
      { key: "greek", q: "Who is the Greek counterpart of the Roman deity {roman}?", answer: "god", explain: "{Roman} matches the Greek {god}." },
    ],
    fame: [60, 30],
    min: 5,
  },

  // ------------------------------------------------------------------ Food & Drink
  {
    name: "foods",
    category: "food-drink",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?cLabel ?ingLabel WHERE {
      VALUES ?type { wd:Q746549 wd:Q2095 wd:Q40050 wd:Q44 wd:Q154 wd:Q10943 wd:Q3314483 wd:Q178 wd:Q13266 wd:Q1778821 wd:Q8495 wd:Q182940 wd:Q1311064 wd:Q3245108 }
      ?item wdt:P31 ?type; wikibase:sitelinks ?sl. FILTER(?sl >= 10)
      OPTIONAL { ?item wdt:P495 ?c. } OPTIONAL { ?item wdt:P527|wdt:P186 ?ing. } ${LABELS} }`,
    subject: "food",
    fields: { food: { v: "itemLabel" }, country: { v: "cLabel" }, ingredient: { v: "ingLabel", kind: "multi" } },
    templates: [
      { key: "country", q: "{Food} originally comes from which country?", answer: "country", explain: "{Food} comes from {country}." },
      { key: "ing", q: "Which of these is a key ingredient of {food}?", answer: "ingredient", explain: "{Food} is made with {ingredient}.", shift: 1 },
    ],
    fame: [50, 25],
    min: 10,
  },
  {
    name: "restaurant-chains",
    category: "food-drink",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?cLabel ?founderLabel ?date WHERE {
      VALUES ?type { wd:Q18534542 wd:Q18509232 }
      ?item wdt:P31 ?type; wikibase:sitelinks ?sl. FILTER(?sl >= 6)
      OPTIONAL { ?item wdt:P17 ?c. } OPTIONAL { ?item wdt:P112 ?founder. ?founder wdt:P31 wd:Q5. } ${dated("P571", "date")} ${LABELS} }`,
    subject: "chain",
    fields: { chain: { v: "itemLabel" }, country: { v: "cLabel" }, founder: { v: "founderLabel", kind: "multi" }, year: { v: "date", kind: "year" } },
    templates: [
      { key: "country", q: "The restaurant chain {chain} started in which country?", answer: "country", explain: "{Chain} comes from {country}." },
      { key: "founder", q: "Who founded the restaurant chain {chain}?", answer: "founder", explain: "{Chain} was founded by {founder}.", shift: 1 },
      { key: "year", q: "In what year was {chain} founded?", answer: "year", explain: "{Chain} was founded in {year}.", group: "yearDecade", shift: 1 },
    ],
    fame: [40, 20],
    min: 6,
  },
  {
    name: "drinks",
    category: "food-drink",
    query: [
      `SELECT ?item ?itemLabel ?itemDescription ?sl ?cLabel ?makerLabel WHERE {
        ?item wdt:P31 ?t; wikibase:sitelinks ?sl. ?t wdt:P279* wd:Q154. FILTER(?sl >= 6)
        OPTIONAL { ?item wdt:P495 ?c. } OPTIONAL { ?item wdt:P176|wdt:P127 ?maker. } ${LABELS} }`,
      `SELECT ?item ?itemLabel ?itemDescription ?sl ?cLabel ?makerLabel WHERE {
        ?item wdt:P31 wd:Q80359036; wikibase:sitelinks ?sl. FILTER(?sl >= 5)
        OPTIONAL { ?item wdt:P495|wdt:P17 ?c. } OPTIONAL { ?item wdt:P176|wdt:P127 ?maker. } ${LABELS} }`,
    ],
    subject: "drink",
    fields: { drink: { v: "itemLabel" }, country: { v: "cLabel" }, maker: { v: "makerLabel" } },
    templates: [
      { key: "country", q: "{Drink} comes from which country?", answer: "country", explain: "{Drink} is from {country}." },
      { key: "maker", q: "Which company makes or owns {drink}?", answer: "maker", explain: "{Drink} is made by {maker}.", shift: 1 },
    ],
    fame: [40, 20],
    min: 5,
  },
  {
    name: "food-brands",
    category: "food-drink",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?ownerLabel ?cLabel WHERE {
      VALUES ?type { wd:Q431289 wd:Q167270 }
      VALUES ?ind { wd:Q1622444 wd:Q1131305 wd:Q869095 wd:Q11621 wd:Q8148 wd:Q21075 }
      ?item wdt:P31 ?type; wikibase:sitelinks ?sl. FILTER(?sl >= 12)
      { ?item wdt:P452 ?ind. } UNION { ?item wdt:P1056 ?p. ?p wdt:P279* wd:Q2095. }
      OPTIONAL { ?item wdt:P127|wdt:P176 ?owner. } OPTIONAL { ?item wdt:P495 ?c. } ${LABELS} }`,
    subject: "brand",
    fields: { brand: { v: "itemLabel" }, owner: { v: "ownerLabel" }, country: { v: "cLabel" } },
    templates: [
      { key: "owner", q: "Which company owns or makes {brand}?", answer: "owner", explain: "{Brand} belongs to {owner}." },
      { key: "country", q: "The {brand} brand comes from which country?", answer: "country", explain: "{Brand} is from {country}." },
    ],
    fame: [40, 20],
    min: 12,
  },

  // ------------------------------------------------------------------ Animals
  {
    name: "species",
    category: "animals",
    query: [
      `SELECT ?item ?itemLabel ?itemDescription ?sl ?class ?status ?endLabel WHERE { BIND(wd:Q7377 AS ?class)
        ?item wdt:P171+ wd:Q7377; wdt:P105 wd:Q7432; wikibase:sitelinks ?sl. FILTER(?sl >= 30)
        OPTIONAL { ?item wdt:P141 ?status. } OPTIONAL { ?item wdt:P183 ?end. } ${LABELS} }`,
      `SELECT ?item ?itemLabel ?itemDescription ?sl ?class ?status ?endLabel WHERE { BIND(wd:Q5113 AS ?class)
        ?item wdt:P171+ wd:Q5113; wdt:P105 wd:Q7432; wikibase:sitelinks ?sl. FILTER(?sl >= 30)
        OPTIONAL { ?item wdt:P141 ?status. } OPTIONAL { ?item wdt:P183 ?end. } ${LABELS} }`,
      `SELECT ?item ?itemLabel ?itemDescription ?sl ?class ?status ?endLabel WHERE { BIND(wd:Q10811 AS ?class)
        ?item wdt:P171+ wd:Q10811; wdt:P105 wd:Q7432; wikibase:sitelinks ?sl. FILTER(?sl >= 30)
        OPTIONAL { ?item wdt:P141 ?status. } OPTIONAL { ?item wdt:P183 ?end. } ${LABELS} }`,
      `SELECT ?item ?itemLabel ?itemDescription ?sl ?class ?status ?endLabel WHERE { BIND(wd:Q10908 AS ?class)
        ?item wdt:P171+ wd:Q10908; wdt:P105 wd:Q7432; wikibase:sitelinks ?sl. FILTER(?sl >= 30)
        OPTIONAL { ?item wdt:P141 ?status. } OPTIONAL { ?item wdt:P183 ?end. } ${LABELS} }`,
      `SELECT ?item ?itemLabel ?itemDescription ?sl ?class ?status ?endLabel WHERE { BIND(wd:Q127282 AS ?class)
        ?item wdt:P171+ wd:Q127282; wdt:P105 wd:Q7432; wikibase:sitelinks ?sl. FILTER(?sl >= 30)
        OPTIONAL { ?item wdt:P141 ?status. } OPTIONAL { ?item wdt:P183 ?end. } ${LABELS} }`,
      `SELECT ?item ?itemLabel ?itemDescription ?sl ?class ?status ?endLabel WHERE { BIND(wd:Q25371 AS ?class)
        ?item wdt:P171+ wd:Q25371; wdt:P105 wd:Q7432; wikibase:sitelinks ?sl. FILTER(?sl >= 30)
        OPTIONAL { ?item wdt:P141 ?status. } OPTIONAL { ?item wdt:P183 ?end. } ${LABELS} }`,
          ],
    subject: "animal",
    fields: {
      animal: { v: "itemLabel" },
      kind: { v: "class", map: { Q7377: "Mammal", Q5113: "Bird", Q10811: "Reptile", Q10908: "Amphibian", Q127282: "Fish", Q25371: "Fish", Q1390: "Insect", Q25326: "Crustacean", Q25364: "Mollusc" } },
      status: { v: "status", map: { Q211005: "Least Concern", Q719675: "Near Threatened", Q278113: "Vulnerable", Q11394: "Endangered", Q219127: "Critically Endangered", Q239509: "Extinct in the Wild", Q237350: "Extinct" } },
      endemic: { v: "endLabel" },
    },
    templates: [
      { key: "kind", q: "What kind of animal is the {animal}?", answer: "kind", explain: "The {animal} is a {kind}." },
      { key: "status", q: "What is the IUCN conservation status of the {animal}?", answer: "status", explain: "The {animal} is listed as {status}.", shift: 1 },
      { key: "endemic", q: "The {animal} is found naturally only in which country?", answer: "endemic", explain: "The {animal} is native to {endemic}.", shift: 1 },
    ],
    fame: [110, 60],
    min: 30,
    // Skip species whose English label is just the Latin name ("Panthera leo" is no fun to read).
    derive: (r) => (/^[A-Z][a-z]+ [a-z]+$/.test(String(r.animal)) ? null : {}),
  },
  {
    name: "breeds",
    category: "animals",
    query: `SELECT ?item ?itemLabel ?itemDescription ?sl ?type ?cLabel WHERE {
      VALUES ?type { wd:Q39367 wd:Q43577 wd:Q1160573 wd:Q4867740 wd:Q3407862 wd:Q2140419 }
      ?item wdt:P31 ?type; wdt:P495 ?c; wikibase:sitelinks ?sl. FILTER(?sl >= 8) ${LABELS} }`,
    subject: "breed",
    fields: {
      breed: { v: "itemLabel" },
      animal: { v: "type", map: { Q39367: "dog", Q43577: "cat", Q1160573: "horse", Q4867740: "cattle", Q3407862: "chicken", Q2140419: "sheep" } },
      country: { v: "cLabel" },
    },
    templates: [{ key: "country", q: "The {breed} {animal} breed originated in which country?", answer: "country", explain: "The {breed} comes from {country}.", needs: ["animal"] }],
    fame: [45, 22],
    min: 8,
  },
  // ------------------------------------------------------------------ Current events: who holds office right now
  // Wikidata's live values, so these follow real changes (re-run content:wikidata to refresh). Phrased "as of"
  // the build year so an old question is never wrong, just dated.
  {
    name: "ce-hog",
    category: "current-events",
    query: `SELECT ?item ?itemLabel ?sl ?officeLabel ?leaderLabel ?contLabel WHERE {
      ?item wdt:P31 wd:Q3624078; wdt:P6 ?leader; wdt:P1313 ?office. ?leader wdt:P31 wd:Q5; wikibase:sitelinks ?sl.
      ${STILL_HOLDS} FILTER NOT EXISTS { ?item wdt:P576 [] }
      OPTIONAL { ?item wdt:P30 ?cont. } ${LABELS} }`,
    subject: "country",
    fields: { country: { v: "itemLabel" }, leader: { v: "leaderLabel" }, office: { v: "officeLabel" }, continent: { v: "contLabel" } },
    templates: [
      { key: "who", q: "As of {asOf}, who is the {office}?", answer: "leader", explain: "{Leader} is the {office} (as of {asOf}).", needs: ["office"], group: "continent" },
      { key: "where", q: "As of {asOf}, {leader} leads the government of which country?", answer: "country", explain: "{Leader} heads the government of {country} (as of {asOf}).", group: "continent", shift: 1 },
    ],
    fame: [140, 70],
    min: 15,
    derive: () => ({ asOf: String(new Date().getFullYear()) }),
  },
  {
    name: "ce-hos",
    category: "current-events",
    query: `SELECT ?item ?itemLabel ?sl ?officeLabel ?leaderLabel ?contLabel WHERE {
      ?item wdt:P31 wd:Q3624078; wdt:P35 ?leader; wdt:P1906 ?office. ?leader wdt:P31 wd:Q5; wikibase:sitelinks ?sl.
      ${STILL_HOLDS} FILTER NOT EXISTS { ?item wdt:P576 [] }
      OPTIONAL { ?item wdt:P30 ?cont. } ${LABELS} }`,
    subject: "country",
    fields: { country: { v: "itemLabel" }, leader: { v: "leaderLabel" }, office: { v: "officeLabel" }, continent: { v: "contLabel" } },
    templates: [
      { key: "who", q: "As of {asOf}, who is the {office}?", answer: "leader", explain: "{Leader} is the {office} (as of {asOf}).", needs: ["office"], group: "continent" },
      { key: "where", q: "As of {asOf}, {leader} leads which country?", answer: "country", explain: "{Leader} leads {country} (as of {asOf}).", group: "continent", shift: 1 },
    ],
    fame: [140, 70],
    min: 15,
    derive: () => ({ asOf: String(new Date().getFullYear()) }),
  },
  {
    name: "ce-governors",
    category: "current-events",
    query: `SELECT ?item ?itemLabel ?sl ?govLabel WHERE {
      ?item wdt:P31 wd:Q35657; wdt:P6 ?gov; wdt:P1313 ?office. ?gov wdt:P31 wd:Q5; wikibase:sitelinks ?sl.
      ?gov p:P39 ?pst. ?pst ps:P39 ?office. FILTER NOT EXISTS { ?pst pq:P582 [] } ${LABELS} }`,
    subject: "state",
    fields: { state: { v: "itemLabel" }, governor: { v: "govLabel" } },
    templates: [
      { key: "who", q: "As of {asOf}, who is the governor of {state}?", answer: "governor", explain: "{Governor} is the governor of {state} (as of {asOf})." },
      { key: "where", q: "As of {asOf}, {governor} is the governor of which state?", answer: "state", explain: "{Governor} governs {state} (as of {asOf}).", shift: -1 },
    ],
    fame: [60, 30],
    min: 0,
    derive: () => ({ asOf: String(new Date().getFullYear()) }),
  },
  {
    name: "ce-mayors",
    category: "current-events",
    query: `SELECT ?item ?itemLabel ?sl ?mayorLabel WHERE {
      ?item wdt:P31 wd:Q1093829; wdt:P1082 ?pop; wdt:P6 ?mayor. ?mayor wdt:P31 wd:Q5; wikibase:sitelinks ?sl. FILTER(?pop > 500000)
      OPTIONAL { ?item wdt:P1313 ?office. ?mayor p:P39 ?pst. ?pst ps:P39 ?office. OPTIONAL { ?pst pq:P582 ?ended. } }
      FILTER(!BOUND(?ended)) ${LABELS} }`,
    subject: "city",
    fields: { city: { v: "itemLabel" }, mayor: { v: "mayorLabel" } },
    templates: [{ key: "who", q: "As of {asOf}, who is the mayor of {city}?", answer: "mayor", explain: "{Mayor} is the mayor of {city} (as of {asOf}).", shift: 1 }],
    fame: [50, 25],
    min: 0,
    derive: () => ({ asOf: String(new Date().getFullYear()) }),
  },
];
