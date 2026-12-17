"""Validate and freeze the selected local corpus, preserving document provenance."""
import collections
import json
import pathlib
import subprocess
import sys
import regex as re

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from importlib import import_module

build = import_module("prepare-multidomain-corpus")
ROOT, OUT, sha, han, dump, load = build.ROOT, build.OUT, build.sha, build.han, build.dump, build.load
x = load(OUT / "candidate.json")
originals = load(OUT / "originals.json")
raw_texts = [r["text"] for d in x["domains"] for r in d["documents"]]
convert_script = 'import {Converter} from "./output/append-generalization/node_modules/opencc-js/dist/esm/full.js"; const c=Converter({from:"tw",to:"cn"}); console.log(JSON.stringify(JSON.parse(await Bun.stdin.text()).map(c)));'
converted = json.loads(subprocess.check_output(["bun","-e",convert_script],input=json.dumps(raw_texts,ensure_ascii=False).encode(),cwd=ROOT).decode("utf-8"))
conversion = dict(zip(raw_texts, converted))
conversion_count = sum(a != b for a,b in zip(raw_texts,converted))
seen = set()
texts = set()
families = collections.Counter()
genres = collections.Counter()
corpora = []
allrows = []
for domain in x["domains"]:
    docs = domain["documents"]
    assert len(docs) >= 20, domain["id"]
    total = sum(han(d["text"]) for d in docs)
    assert 1900 <= total <= 2100, (domain["id"], total)
    segments, owners = [], []
    for row in docs:
        assert row["cluster"] not in seen and row["id"] not in seen
        seen.update((row["id"], row["cluster"]))
        norm = "".join(re.findall(r"\p{Script=Han}", row["text"]))
        assert norm not in texts
        texts.add(norm)
        original = originals[row["id"]]["text"]
        assert original[row["start"]:row["end"]] == row["text"]
        assert han(row["text"]) == row["hanCharacters"] <= 150
        families[row["family"]] += han(row["text"])
        genres[row["genre"]] += han(row["text"])
        row["normalizedText"] = conversion[row["text"]]
        assert han(row["normalizedText"]) == han(row["text"]), "Conversion changed Han count; inspect explicitly"
        spans = re.findall(r"\p{Script=Han}{1,80}", row["normalizedText"])
        owners.extend([row["id"]]*len(spans))
        segments.extend(spans)
        allrows.append(dict(domain=domain["id"], **row))
    assert sum(map(len, segments)) == total
    corpora.append(dict(id=domain["id"], description=domain["name"], sample=dict(documents=docs, hanCharacters=total, segments=segments, segmentDocumentIds=owners, segmentSha256=sha(json.dumps(segments,ensure_ascii=False,separators=(",",":"))))))
total = sum(families.values())
assert len(families) >= 6
assert max(families.values()) / total <= .2
# Audit exactly the Han-only normalization used during sampling.
def grams5(text):
    t = "".join(re.findall(r"\p{Script=Han}", text))
    return {t[i:i+5] for i in range(len(t)-4)}
grams = [grams5(r["normalizedText"]) for r in allrows]
pairs = []
for i, a in enumerate(grams):
    for j in range(i):
        b = grams[j]
        score = len(a & b)/len(a | b)
        if score > .15:
            pairs.append(dict(a=allrows[i]["id"], b=allrows[j]["id"], jaccard=score))
assert all(p["jaccard"] <= .25 for p in pairs)
old = load(ROOT / "output/append-generalization/corpora.json")
old_docs = [dict(id=c["id"]+"/"+d["id"],text=d["text"]) for c in old["corpora"] for d in c["sample"]["documents"]]
code = 'import {exact500Articles} from "./scripts/exact_500_articles"; console.log(JSON.stringify(exact500Articles.map((a,i)=>({id:"original5500/"+i,text:a.lines.join("\\n")}))));'
old_docs += json.loads(subprocess.check_output(["bun","-e",code],cwd=ROOT).decode("utf-8"))
old_grams = [grams5(d["text"]) for d in old_docs]
overlaps = []
for r, a in zip(allrows, grams):
    best = max(((len(a & b)/len(a | b),j) for j,b in enumerate(old_grams) if a|b),default=(0,0))
    if best[0] > .15:
        overlaps.append(dict(id=r["id"],old=old_docs[best[1]]["id"],jaccard=best[0]))
assert all(r["jaccard"] <= .25 for r in overlaps), overlaps
audit = dict(totalHan=total,documents=len(allrows),familyHan=dict(families),genreHan=dict(genres),nearPairs=pairs,oldCorpusOverlaps=overlaps,review="Upstream human-created/edited/annotated sources; deterministic rules and assistant sample review, NOT a new human review of every excerpt",translation="Not using an explicitly translated parallel corpus; original-language provenance is not individually verified",thresholds=dict(minDocumentsPerDomain=20,maxDocumentHan=150,maxFamilyShare=.2,maxHan5gramJaccard=.25))
audit["normalization"] = dict(tool="opencc-js@1.0.5",from_="tw",to="cn",changedDocuments=conversion_count,originalOffsetsPreserved=True)
prepared = dict(version="multidomain-v1",sampling=x["seed"],sources=x["sources"],audit=audit,corpora=corpora)
target = OUT / "corpora.json"
dump(target,prepared)
dump(OUT / "audit.json",audit)
dump(ROOT / "scripts/data/multidomain-lock.json",dict(version="multidomain-v1",corpusSha256=sha(target.read_bytes()),domainIds=[c["id"] for c in corpora],totalHan=total,documents=len(allrows)))
folder = OUT / "texts"
folder.mkdir(exist_ok=True)
for c in corpora:
    (folder / (c["id"]+".txt")).write_text("\n\n".join(r["normalizedText"] for r in c["sample"]["documents"])+"\n",encoding="utf-8")
print(json.dumps(audit,ensure_ascii=False,indent=2))
