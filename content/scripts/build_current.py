# Builds content/packs/current/hand.json from the hand-written ce_*.py lists (Q1..Q4 = one to four stars).
import glob, json, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "packs", "current", "hand.json")
# Leftovers from drafting that must never reach players.
SUSPICIOUS = re.compile(r"\.\.\. ?no\b|\bno:|\(Hint|\(Answer|\?\?")

questions, problems = [], []
for path in sorted(glob.glob(os.path.join(HERE, "ce_*.py"))):
    env = {}
    exec(open(path, encoding="utf8").read(), env)
    for stars in (1, 2, 3, 4):
        for row in env.get(f"Q{stars}", []):
            question, correct, incorrect, explanation = row
            text = " ".join([question, correct, *incorrect])
            if SUSPICIOUS.search(text):
                problems.append(f"{os.path.basename(path)}: {question[:90]}")
            if len(incorrect) != 3 or correct in incorrect:
                problems.append(f"{os.path.basename(path)}: bad options in {question[:70]}")
            questions.append({"difficulty": stars, "question": question, "correct": correct, "incorrect": incorrect, "explanation": explanation})
if problems:
    raise SystemExit("Fix these first:\n  " + "\n  ".join(problems))
with open(OUT, "w", encoding="utf8") as fh:
    json.dump({"pack": "current-hand", "category": "current-events", "questions": questions}, fh, ensure_ascii=False, indent=1)
    fh.write("\n")
print(len(questions), "hand-written current-events questions")
