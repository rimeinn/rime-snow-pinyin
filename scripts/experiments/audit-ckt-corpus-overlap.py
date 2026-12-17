"""审计实际受测片段的重复与领域交集；不把短常用语重合称为训练泄漏。"""
import json
import sys
from collections import Counter
from pathlib import Path

base = Path(sys.argv[1])
rows = [json.loads(line) for line in (base / "sipin-paths.jsonl").read_text(encoding="utf-8").splitlines() if line]
groups = ["original5500", "gsd", "pud", "hotel"]
counts = {g: Counter(row["text"] for row in rows if row["group"] == g) for g in groups}
totals = {g: sum(len(text) * n for text, n in c.items()) for g, c in counts.items()}
within = []
for group, count in counts.items():
    repeated = sorted(((text, n) for text, n in count.items() if n > 1), key=lambda item: -len(item[0]) * (item[1] - 1))
    within.append({"group": group, "coveredCharacters": totals[group], "segments": sum(count.values()), "distinctSegments": len(count), "duplicateCharactersBeyondFirst": sum(len(text) * (n - 1) for text, n in repeated), "longDuplicateCharactersBeyondFirst": sum(len(text) * (n - 1) for text, n in repeated if len(text) >= 8), "longExamples": [{"text": text, "count": n} for text, n in repeated if len(text) >= 8][:10]})
heldout = []
for group in groups:
    training = set().union(*(set(counts[g]) for g in groups if g != group))
    overlap = sorted(set(counts[group]) & training, key=lambda text: (-len(text), text))
    heldout.append({"heldout": group, "allExactOverlapCharacters": sum(len(text) * counts[group][text] for text in overlap), "eightPlusExactOverlapCharacters": sum(len(text) * counts[group][text] for text in overlap if len(text) >= 8), "eightPlusExamples": [text for text in overlap if len(text) >= 8][:10]})
output = {"contract": "ckt-corpus-exact-overlap-v1", "definition": "Exact full segments in completed sipin paths; 8-character threshold is a diagnostic, not a statistical significance test. Does not detect paraphrases or partial overlaps. Short common expressions do not by themselves prove leakage. Original5500 deliberately repeats article10.", "within": within, "heldout": heldout}
(base / "ckt-v6-corpus-overlap.json").write_text(json.dumps(output, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"within": [{k: v for k, v in r.items() if k != "longExamples"} for r in within], "heldout": heldout}, ensure_ascii=False))
