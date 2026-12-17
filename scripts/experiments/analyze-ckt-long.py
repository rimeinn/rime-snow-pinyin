"""CKT v6 evidence: common-segment token ratios and actual costs, not fitted weights."""
import csv
import json
import sys
from pathlib import Path
base=Path(sys.argv[1] if len(sys.argv)>1 else "output/ckt-v6-long-production")
ids=["sipin","oc21-shape","oc21-tone","qingyun","rc26-shape","rc26-tone","liandao","huandao","classic-shape","classic-tone","sbxh","flypy"]
data={i:[json.loads(line) for line in (base/f"{i}-paths.jsonl").read_text(encoding="utf-8").splitlines() if line] for i in ids}
summaries={i:json.loads((base/f"{i}-summary.json").read_text(encoding="utf-8")) for i in ids}
assert len({s["sampleSha256"] for s in summaries.values()})==1
assert len({s["definition"] for s in summaries.values()})==1
common=set.intersection(*[{(r["group"],r["index"]) for r in rows} for rows in data.values()])
result=[]
source_rows=[]
for i,rows in data.items():
 for group in ["original5500","gsd","pud","hotel","long36235"]:
  selected=[r for r in rows if (r["group"],r["index"]) in common and (r["group"]==group or group=="long36235" and r["group"]!="original5500")]
  tokens=[t for r in selected for t in r["tokens"]]
  totalchars=sum(len(r["text"]) for r in selected)
  assert sum(len(t["word"]) for t in tokens)==totalchars
  assert sum(t["keyCost"]+int(t["separator"]) for t in tokens)==sum(r["keys"] for r in selected)
  for source in sorted({t["source"] for t in tokens}):
   ts=[t for t in tokens if t["source"]==source]
   source_rows.append(dict(scheme=summaries[i]["name"],corpus=group,source=source,tokens=len(ts),characters=sum(len(t["word"]) for t in ts),keys=sum(t["keyCost"]+int(t["separator"]) for t in ts)))
  for length in [1,2,3,4,5]:
   ts=[t for t in tokens if min(len(t["word"]),5)==length]
   chars=sum(len(t["word"]) for t in ts)
   keys=sum(t["keyCost"]+int(t["separator"]) for t in ts)
   result.append(dict(scheme=summaries[i]["name"],corpus=group,length="5+" if length==5 else str(length),tokens=len(ts),characters=chars,token_ratio=len(ts)/len(tokens) if tokens else 0,character_ratio=chars/totalchars if totalchars else 0,keys=keys,keys_per_token=keys/len(ts) if ts else 0,spaces=sum(t["separator"] for t in ts),shifts=sum(t["shift"] for t in ts),selections=sum(t["selectionCount"] for t in ts),page_turns=sum(t["displayCode"].count("{PageDown}")+t["displayCode"].count("{PageUp}") for t in ts)))
with (base/"ckt-v6-word-length-evidence.csv").open("w",encoding="utf-8-sig",newline="") as f:
 writer=csv.DictWriter(f,fieldnames=list(result[0]));writer.writeheader();writer.writerows(result)
(base/"ckt-v6-word-length-evidence.json").write_text(json.dumps({"definition":"共同片段；词次数比与覆盖字数比独立；5+单列；不是CKT权重定稿", "sampleSha256":next(iter(summaries.values()))["sampleSha256"],"rows":result},ensure_ascii=False,indent=2),encoding="utf-8")
(base/"ckt-v6-route-source-evidence.json").write_text(json.dumps({"definition":"获选路径来源贡献；不是关闭功能后的反事实收益，功能可互相替代", "rows":source_rows},ensure_ascii=False,indent=2),encoding="utf-8")
print(f"Validated {len(result)} length-group rows across 12 schemes; {len(common)} common segments")
