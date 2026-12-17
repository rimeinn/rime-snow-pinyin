"""长文共同片段图；只画已通过回放的本轮结果，不画旧静态模型。"""
import json
import sys
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

base = Path(sys.argv[1])
summary = json.loads((base / "summary.json").read_text(encoding="utf-8"))
rows = summary["results"]
assert len(rows) == 12
assert "真实边界" in summary["definition"]
for row in rows:
    if row["id"] == "flypy":
        continue
    audit = json.loads((base / f'{row["id"]}-replay-validation.json').read_text(encoding="utf-8"))
    assert audit["tested"] > 0 and not audit["failures"]
    assert audit["sourceSampleSha256"] == row["sampleSha256"]
plt.rcParams.update({"font.sans-serif": ["Microsoft YaHei", "SimHei", "DejaVu Sans"], "axes.unicode_minus": False, "font.size": 11})
out = base / "charts"
out.mkdir(exist_ok=True)
order = sorted(rows, key=lambda r: r["common"]["average"])
names = [r["name"] for r in order]
colors = [plt.get_cmap("tab20")(i) for i in range(12)]
fig, axes = plt.subplots(1, 2, figsize=(15, 7), sharey=True)
for ax, field, title in zip(axes, ["common5500", "common"], ["原5500字：纯汉字段", "36,235字：纯汉字段"]):
    values = [r[field]["average"] for r in order]
    ax.barh(names, values, color=colors)
    for i, v in enumerate(values):
        ax.text(v + .015, i, f"{v:.4f}", va="center")
    ax.set_xlim(0, max(values) * 1.16)
    ax.set_xlabel("物理按键／汉字（含确认、Shift、选重、翻页）")
    ax.set_title(f'{title}\n共同覆盖 {order[0][field]["characters"]:,} 字')
    ax.grid(axis="x", alpha=.2)
axes[0].invert_yaxis()
fig.suptitle("十二方案长文按键：优先少选重，再最少按键", fontsize=17)
fig.text(.5, .015, "已枚举路径内优化；共同片段分母；小鹤为官方码表模型。非实际打字速度。", ha="center", fontsize=10)
fig.tight_layout(rect=[0, .05, 1, .95])
for ext in ["png", "svg"]:
    fig.savefig(out / f"long-key-cost.{ext}", dpi=170)
plt.close(fig)

evidence = json.loads((base / "ckt-v6-word-length-evidence.json").read_text(encoding="utf-8"))["rows"]
fig, axes = plt.subplots(2, 2, figsize=(16, 12), sharey=True)
lengths = ["1", "2", "3", "4", "5+"]
palette = ["#3b82b6", "#54a879", "#e4b84b", "#bd76a6", "#888888"]
for col, corpus in enumerate(["original5500", "long36235"]):
    for line, measure in enumerate(["token_ratio", "character_ratio"]):
        ax = axes[line, col]
        cumulative = np.zeros(12)
        for length, color in zip(lengths, palette):
            values = np.array([next(r[measure] for r in evidence if r["scheme"] == name and r["corpus"] == corpus and r["length"] == length) * 100 for name in names])
            ax.barh(names, values, left=cumulative, color=color, label=length + "字")
            for i, value in enumerate(values):
                if value >= 5:
                    ax.text(cumulative[i] + value / 2, i, f"{value:.1f}", ha="center", va="center", fontsize=9)
            cumulative += values
        assert np.allclose(cumulative, 100)
        ax.set_xlim(0, 100)
        ax.set_xlabel("词次数占比（%）" if line == 0 else "覆盖字数占比（%）")
        ax.set_title("原5500字" if col == 0 else "36,235字")
axes[0, 0].invert_yaxis()
handles, labels = axes[0, 0].get_legend_handles_labels()
fig.legend(handles, labels, loc="lower center", ncol=5)
fig.suptitle("方案最优切分分布：词次数与覆盖字数分别统计", fontsize=17)
fig.tight_layout(rect=[0, .05, 1, .96])
for ext in ["png", "svg"]:
    fig.savefig(out / f"long-word-length-ratios.{ext}", dpi=170)
plt.close(fig)
print(out)
