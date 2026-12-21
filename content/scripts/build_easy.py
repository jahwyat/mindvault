# Builds the hand-written starter packs (content/packs/core/easy-*.json) from the easy_*.py lists.
# Pack "core-easy" skips the core −1 shift and the answer-shape floors, so the authored stars stand.
import json, os

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "packs", "core")
SOURCES = {"history": ["easy_history.py", "easy_history2.py"], "geography": ["easy_geography.py"], "astronomy": ["easy_astronomy.py"], "ancient-history": ["easy_ancient.py"], "science": ["easy_science.py"], "music": ["easy_music.py"]}

for category, files in SOURCES.items():
    env = {}
    for f in files:
        exec(open(os.path.join(HERE, f), encoding="utf8").read(), env)
    more = {}
    exec(open(os.path.join(HERE, "easy_more.py"), encoding="utf8").read(), more)
    env["Q2"] = env.get("Q2", []) + more.get({"ancient-history": "ANCIENT2", "astronomy": "ASTRO2"}.get(category, ""), [])
    questions = []
    for stars, rows in ((1, env.get("Q", [])), (2, env.get("Q2", []))):
        for question, correct, incorrect, explanation in rows:
            assert len(incorrect) == 3, question
            questions.append({"difficulty": stars, "question": question, "correct": correct, "incorrect": incorrect, "explanation": explanation})
    path = os.path.join(OUT, f"easy-{category}.json")
    with open(path, "w", encoding="utf8") as fh:
        json.dump({"pack": "core-easy", "category": category, "questions": questions}, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    print(category, len(questions))
