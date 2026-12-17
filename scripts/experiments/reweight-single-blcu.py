"""保持测得路径不变，以北语文学语料字频重新排序、加权并出图。"""
import hashlib
import json
import os
import runpy
from pathlib import Path
import openpyxl

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(os.environ.get("SINGLE_BENCH_PLOT_BASE", str(ROOT / "output/single-bench-static")))
OUT = BASE / "frequency-blcu"
OUT.mkdir(parents=True, exist_ok=True)
SOURCE = Path(os.environ.get("SINGLE_BENCH_BLCU_SOURCE", str(OUT / "source.xlsx")))
URL = "https://faculty.blcu.edu.cn/xinghb/zh_CN/article/167473/content/1437.htm"
rows = list(openpyxl.load_workbook(SOURCE, read_only=True, data_only=True).active.values)
data = [r for r in rows if isinstance(r[0], int) and isinstance(r[1], str) and len(r[1]) == 1 and isinstance(r[2], (int, float))]
assert len({r[1] for r in data}) == len(data)
freq = {r[1]: int(r[2]) for r in data}
source_rank = {r[1]: r[0] for r in data}
total = sum(freq.values())
assert abs(sum(r[2] for r in data[:100]) / total * 100 - data[99][4]) < 1e-6
reference = json.loads((BASE / "snow_landao/bench.json").read_text(encoding="utf-8"))["rows"]
order = sorted(reference, key=lambda r: (-freq.get(r["text"], 0), source_rank.get(r["text"], 999999), r["rank"]))
rank = {r["text"]: i + 1 for i, r in enumerate(order)}
missing = [r["text"] for r in order if r["text"] not in freq]
for source in BASE.glob("*/bench.json"):
    report = json.loads(source.read_text(encoding="utf-8"))
    if not report["contract"].startswith("static-single-v2-first-choice-priority"):
        continue
    for row in report["rows"]:
        row["originalFrequency"] = row["frequency"]
        row["originalRank"] = row["rank"]
        row["frequency"] = freq.get(row["text"], 0)
        row["rank"] = rank[row["text"]]
        row["frequencyObserved"] = row["text"] in freq
    # 原聚合值失效；图表统一从逐字路径重新算，不能混入旧权重结果。
    report.pop("sets", None)
    report["frequencySource"] = URL
    report["frequencySourceSha256"] = hashlib.sha256(SOURCE.read_bytes()).hexdigest()
    target = OUT / source.parent.name
    target.mkdir(exist_ok=True)
    (target / "bench.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
metadata = {
    "url": URL, "sha256": hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
    "sheet": "25亿字文学语料汉字频率表", "sourceCharacterTypes": len(data),
    "sourceTotalCount": total,
    "sourceTopCoverage": {str(n): sum(r[2] for r in data[:n])/total for n in [100, 500, 1000]},
    "normativeCountCoverage": sum(freq.get(r["text"], 0) for r in reference)/total,
    "missingWeightCharacters": missing,
    "policy": "只取原字，不做繁简合并；未收录字暂赋零权重并明确列出，不等于实际频率为零；前N按8105规范字内新频序；等权仍保留所有字。",
}
(OUT / "source-metadata.json").write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
os.environ["SINGLE_BENCH_PLOT_BASE"] = str(OUT)
os.environ["SINGLE_BENCH_PLOT_PROFILE"] = "北语文学语料字频 · 前 N 按新频序重排"
runpy.run_path(str(ROOT / "scripts/experiments/plot-single-static.py"), run_name="__main__")
readme = OUT / "charts/README.md"
with readme.open("a", encoding="utf-8") as f:
    f.write(f"\n来源：{URL}\n\n工作表：{metadata['sheet']}；可求和汉字频次 {total:,}。来源表前100字覆盖 {metadata['sourceTopCoverage']['100']:.4%}，前500字覆盖 {metadata['sourceTopCoverage']['500']:.4%}。\n\n规范8105字覆盖来源汉字次数的 {metadata['normativeCountCoverage']:.6%}；其中 {len(missing)} 字未收录，暂赋零权重（不等于真实字频为零）。不做繁简归并。新频序只在规范字集合内排序；各前N加权分母为该集合内已覆盖字的频次和。\n")
print(json.dumps({k: v for k, v in metadata.items() if k != "missingWeightCharacters"}, ensure_ascii=True))
