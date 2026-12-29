// American spelling for question text (user's call, 2026-12-12: "the questions are very british english").
// Much of our text comes from Wikidata descriptions and British-leaning sources. Only all-lowercase words
// are touched, so names keep their own spelling: Lady Jane Grey, Traveller's Tales, "The Favourite",
// the Indian Space Research Organisation, the Greek Theatre of Syracuse, the city of Tyre.

const WORDS: Record<string, string> = {
  whom: "who", whilst: "while", amongst: "among", towards: "toward",
  grey: "gray", greys: "grays", aluminium: "aluminum", jewellery: "jewelry", programme: "program", programmes: "programs",
  defence: "defense", offence: "offense", licence: "license", catalogue: "catalog", catalogues: "catalogs",
  manoeuvre: "maneuver", manoeuvres: "maneuvers", encyclopaedia: "encyclopedia", paediatric: "pediatric",
  storey: "story", storeys: "stories", tyre: "tire", tyres: "tires", plough: "plow", mum: "mom",
  learnt: "learned", spelt: "spelled", burnt: "burned", dreamt: "dreamed", sceptic: "skeptic", sceptical: "skeptical",
  moustache: "mustache", pyjamas: "pajamas", cosy: "cozy", draught: "draft", sulphur: "sulfur", foetus: "fetus",
  oesophagus: "esophagus", haemoglobin: "hemoglobin", anaemia: "anemia", oestrogen: "estrogen", mould: "mold", smoulder: "smolder",
};

// -our → -or (colour, favourite, honourable, neighbouring, labourers, ...).
const OUR = /^(colou?r|favou?r|honou?r|neighbou?r|labou?r|rumou?r|armou?r|harbou?r|behaviou?r|vapou?r|savou?r|flavou?r|endeavou?r|humou?r|odou?r|valou?r|vigou?r|splendou?r|parlou?r|clamou?r)/;
// -re → -er (centre, metres, theatre, kilometre, fibre, ...). Whole words only.
const RE = /^(cent|met|kilomet|centimet|millimet|theat|lit|fib|calib|somb|spect|lust|sab|manoeuv|amphitheat)re(s|d)?$/;
// -ise/-isation → -ize/-ization (organisation, recognised, civilisation, colonising, ...).
const ISE = /^(organ|recogn|real|civil|colon|national|industrial|critic|apolog|character|popular|memor|standard|special|symbol|harmon|modern|privat|legal|capital|central|minim|maxim|optim|util|summar|emphas|author|categor|global|immun|item|jeopard|mobil|neutral|normal|patron|penal|polar|revolution|sanit|scrutin|social|stabil|subsid|sympath|terror|tranquil|urban|visual|vocal)is(e|es|ed|ing|ation|ations|er|ers)$/;
const YSE = /^(anal|paral|catal)ys(e|es|ed|ing)$/; // analyse → analyze (not "analysis")
const LL = /^(travel|cancel|model|label|signal|fuel|channel|tunnel|marshal|counsel|duel|equal|jewel|level|libel|marvel|pedal|quarrel|rival|shovel|worship)l(ed|ing|er|ers)$/;

function word(w: string): string {
  if (w !== w.toLowerCase()) return w;
  if (Object.hasOwn(WORDS, w)) return WORDS[w];
  let m: RegExpMatchArray | null;
  if ((m = w.match(OUR)) && m[1].endsWith("our")) return m[1].slice(0, -2) + "r" + w.slice(m[1].length);
  if ((m = w.match(RE))) return m[1] + "er" + (m[2] === "d" ? "ed" : m[2] ?? "");
  if ((m = w.match(ISE))) return m[1] + "iz" + m[2];
  if ((m = w.match(YSE))) return m[1] + "yz" + m[2];
  if ((m = w.match(LL))) return m[1] + m[2];
  return w;
}

export function americanize(s: string): string {
  if (!s) return s;
  // "Whom did X succeed?" starts with a capital, so handle it on its own.
  return s.replace(/^Whom\b/, "Who").replace(/[A-Za-z]+/g, word);
}
