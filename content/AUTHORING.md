# Adding questions

Questions live in JSON packs under `content/packs/`. The server imports every pack each time it starts. Packs are the source of truth, and the database is rebuilt from them.

## Pack format

```json
{
  "pack": "space-pack-1",
  "category": "astronomy",
  "status": "draft",
  "questions": [
    {
      "difficulty": 3,
      "question": "Which planet has the shortest day?",
      "correct": "Jupiter",
      "incorrect": ["Saturn", "Earth", "Mars"],
      "explanation": "Jupiter spins once every ~10 hours despite being the largest planet."
    }
  ]
}
```

- `category` is the default for every question in the pack. A single question can override it with its own `"category"`.
- `status` can be `approved` (served to players), `draft` (imported but never served) or `retired`.
- Difficulty runs from 1 (★, everyone knows it) to 5 (★★★★★, specialist knowledge). Rungs 1–2 use ★1, rungs 3–5 ★2, 6–8 ★3, 9–10 ★4, and the $1M question ★5.
- Answers are shuffled when served, so write `correct` and `incorrect` without worrying about position.
- To add a category, add an entry to `categories.json` and write a pack for it.

## Workflow

```
write or generate a pack → npm run content:check → review → set status "approved" → restart the server
```

`npm run content:check` does the following:
- validates the schema;
- rejects exact duplicates and "all/none of the above" answers;
- warns about near-duplicates (similar wording, or the same answer);
- warns when the correct answer is suspiciously longer than the others;
- prints pool depth per category × difficulty, with thin spots in yellow or red.

Players can also flag questions in-game with ⚑ Report. Those reports land in the `question_reports` table for review.

## AI-assisted generation (offline, never during play)

Paste this prompt into Claude, filling in the blanks, and save the output as a new pack with `"status": "draft"`:

> Write {N} original multiple-choice trivia questions for the category "{Category}" as a JSON array.
> Each item: `difficulty` (1–5; spread evenly: {how many per level}), `question`, `correct`, `incorrect` (exactly 3), `explanation` (one sentence that teaches something extra).
> Rules: one unambiguously correct answer; plausible wrong answers of similar length and type; no "all/none of the above"; avoid facts likely to change (records, "current" holders, populations); no trick wording.
> Avoid these existing questions: {paste output of a quick grep of the category's pack}.

Then:
1. Run `npm run content:check` and fix any errors or near-duplicate warnings.
2. **Fact-check every question yourself.** AI drafts are a starting point, not a source of truth.
3. Flip the pack to `"status": "approved"` and restart.

## Facts from Wikidata

Most volume comes from Wikidata (public domain, CC0) through fact tables:

```
npm run content:wikidata            # run every query in server/scripts/wikidata-specs.ts (cached in .cache/wikidata)
npm run content:wikidata -- people  # just one spec; add --refresh to ignore the cache
npm run content:generate            # tables -> packs/generated/*.json
npm run content:check
```

Each spec is a SPARQL query plus question templates. Difficulty comes from sitelinks (how many Wikipedias
cover the subject): famous means easy, obscure means hard, and anything below the spec's `min` is dropped.
Wrong answers are drawn from the same field of other rows, preferring the same group (e.g. the same
century for year questions), and never an answer that would also be right.

Dates are New Style (Gregorian). When Wikidata says a date was recorded Old Style (Julian), the
explanation gives both, e.g. Newton: January 4, 1643 (New Style; December 25, 1642 Old Style).

The query service times out on big scans; split a spec into `query: [...]` slices, or use `seeds`
(cheap queries that just list items) plus a batched detail query with `{{ITEMS}}`.
