"""Validate independently replayed multidomain results and summarize by domain."""
import argparse
import collections
import csv
import json
import pathlib

DEFAULT_IDS = [
    "sipin",
    "oc21-shape",
    "oc21-tone",
    "qingyun",
    "rc26-shape",
    "rc26-tone",
    "liandao",
    "huandao",
    "classic-shape",
    "classic-tone",
]
ALL_IDS = [*DEFAULT_IDS, "sbxh", "flypy"]

parser = argparse.ArgumentParser()
parser.add_argument("base", nargs="?", default="output/ckt-v6-multidomain-v2")
parser.add_argument("--schemes", default="")
args = parser.parse_args()

base = pathlib.Path(args.base)
scope = json.loads((base / "corpus-scope.json").read_text(encoding="utf-8"))
root = pathlib.Path(__file__).resolve().parents[2]
corpus = json.loads((root / "output/multidomain-v1/corpora.json").read_text(encoding="utf-8"))
expected = {c["id"]: c["sample"] for c in corpus["corpora"]}
if args.schemes:
    ids = [s.strip() for s in args.schemes.split(",") if s.strip()]
else:
    present = [s for s in ALL_IDS if (base / f"{s}-summary.json").exists()]
    ids = present if len(present) >= len(DEFAULT_IDS) else DEFAULT_IDS
totals, domains = [], []
for id_ in ids:
    summary = json.loads((base / f"{id_}-summary.json").read_text(encoding="utf-8"))
    paths = [
        json.loads(s)
        for s in (base / f"{id_}-paths.jsonl").read_text(encoding="utf-8").splitlines()
        if s
    ]
    assert summary["sampleSha256"] == scope["sampleSha256"]
    if id_ != "flypy":
        replay = json.loads((base / f"{id_}-replay-validation.json").read_text(encoding="utf-8"))
        assert replay["sourceSampleSha256"] == scope["sampleSha256"]
        assert not replay["failures"] and replay["tested"] == len(paths)
    assert len(summary["summaries"]) == 18 and {d["group"] for d in summary["summaries"]} == set(expected)
    assert all(r["group"] in expected for r in paths)
    keys, covered, requested = 0,0,0
    ratios = []
    for d in summary["summaries"]:
        rows = [r for r in paths if r["group"] == d["group"]]
        sample = expected[d["group"]]
        assert d["requested"] == sample["hanCharacters"]
        assert len({r["index"] for r in rows}) == len(rows)
        assert all(r["text"] == sample["segments"][r["index"]] for r in rows)
        assert len(rows) + len(d["excluded"]) == len(sample["segments"])
        assert sum(len(r["text"]) for r in rows) == d["characters"]
        assert sum(r["keys"] for r in rows) == d["keys"]
        counts = collections.Counter(min(5,len(t["word"])) for r in rows for t in r["tokens"])
        ratio = d["keys"]/d["characters"] if d["characters"] else None
        domains.append(dict(scheme=id_,domain=d["group"],requested=d["requested"],covered=d["characters"],keys=d["keys"],selections=d["selections"],keysPerCoveredHan=ratio,**{f"words{k if k<5 else '5plus'}":counts[k] for k in range(1,6)}))
        if ratio is not None: ratios.append(ratio)
        keys += d["keys"];covered += d["characters"];requested += d["requested"]
    totals.append(dict(scheme=id_,requested=requested,covered=covered,keys=keys,pooledKeysPerCoveredHan=keys/covered if covered else None,domainMacroKeysPerCoveredHan=sum(ratios)/len(ratios) if len(ratios)==18 else None,fullyCovered=covered==requested))
for name,rows in [("domain-summary",domains),("summary",totals)]:
    (base/f"{name}.json").write_text(json.dumps(rows,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    with (base/f"{name}.csv").open("w",encoding="utf-8-sig",newline="") as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
print(json.dumps(totals,ensure_ascii=False,indent=2))
