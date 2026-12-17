"""从冻结逐字 bench 生成前 N 字曲线、表格和可分享图件。"""
import csv
import os
import hashlib
import json
from pathlib import Path
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(os.environ.get("SINGLE_BENCH_PLOT_BASE", str(ROOT / "output/single-bench-static")))
PROFILE = os.environ.get("SINGLE_BENCH_PLOT_PROFILE", "原冻结独立单字频率")
OUT = BASE / "charts"
OUT.mkdir(exist_ok=True)
plt.rcParams.update({"font.family": "Microsoft YaHei", "axes.unicode_minus": False, "font.size": 10})
SCHEMAS = ["snow_landao", "snow_lanpin", "snow_hedao", "snow_hepin", "snow_liandao", "snow_huandao", "snow_jiandao", "snow_sanpin", "snow_sipin", "snow_qingyun", "flypy", "sbxh"]
REPORTS = [json.loads((BASE / s / "bench.json").read_text(encoding="utf-8")) for s in SCHEMAS]
N = [100, 500, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 8105]
reference = sorted(REPORTS[0]["rows"], key=lambda r: r["rank"])
assert [r["rank"] for r in reference] == list(range(1, 8106))
assert all(a["frequency"] >= b["frequency"] for a, b in zip(reference, reference[1:]))
for report in REPORTS:
    assert report["contract"].startswith("static-single-v2-first-choice-priority")
    report["rows"].sort(key=lambda r: r["rank"])
    assert [(r["text"], r["rank"], r["frequency"]) for r in report["rows"]] == [(r["text"], r["rank"], r["frequency"]) for r in reference]

def stats(rows, strategy="best"):
    covered = [r for r in rows if r[strategy]["encoding"] and r[strategy]["stream"]]
    f = sum(r["frequency"] for r in covered)
    out = {"total": len(rows), "covered": len(covered), "fallback": sum(r["selectionFallback"] for r in rows)}
    for track in ["encoding", "stream"]:
        out[track+"_equal"] = sum(r[strategy][track]["keys"] for r in covered)/len(covered)
        out[track+"_weighted"] = sum(r[strategy][track]["keys"]*r["frequency"] for r in covered)/f
    return out

records = []
for report in REPORTS:
    for label, rows in [(str(n), report["rows"][:n]) for n in N] + [("GB交集6638", [r for r in report["rows"] if r["gbIntersection"]])]:
        for strategy in ["best", "globalBest"]:
            records.append({"schema": report["schema"], "name": report["name"], "set": label, "strategy": strategy, **stats(rows, strategy)})
with (OUT/"metrics.csv").open("w", encoding="utf-8-sig", newline="") as f:
    w=csv.DictWriter(f, fieldnames=list(records[0])); w.writeheader(); w.writerows(records)
colors = list(plt.get_cmap("tab20").colors[:8]) + ["#795548", "#008577", "#111111", "#cf3972"]
metrics=[("encoding_equal", "纯编码 · 等权"), ("encoding_weighted", "纯编码 · 字频加权"), ("stream_equal", "静态单字流 · 等权"), ("stream_weighted", "静态单字流 · 字频加权")]
fig, axes=plt.subplots(2, 2, figsize=(16, 10), sharex=True)
for ax,(metric,title) in zip(axes.flat, metrics):
    for i,report in enumerate(REPORTS):
        values=[stats(report["rows"][:n])[metric] for n in N]
        ax.plot(N,values,label=report["name"],color=colors[i],linestyle="--" if i in [1,3,7] else "-",marker="o",markersize=3,linewidth=1.7)
    ax.set_title(title); ax.set_ylabel("键／字（越低越短）"); ax.grid(alpha=.2); ax.set_xticks([100,1000,3000,5000,7000,8105]); ax.tick_params(axis="x",rotation=25)
for ax in axes[-1]:ax.set_xlabel("同一冻结字频表的前 N 字")
handles,labels=axes[0,0].get_legend_handles_labels()
fig.legend(handles,labels,loc="lower center",ncol=6,bbox_to_anchor=(.5,.035))
fig.suptitle("十二方案前 N 字：无选重最短优先，选重仅兜底\n" + PROFILE,fontsize=16)
fig.text(.5,.008,"两轨均含选重、翻页；单字流不可顶加空格，小鹤每字 +1。声笔「尢」未覆盖，按已覆盖字计算。",ha="center",fontsize=10)
fig.tight_layout(rect=[0,.12,1,.95])
for ext in ["png","svg"]:fig.savefig(OUT/("top-n-curves."+ext),dpi=180)
plt.close(fig)
labels=["100", "500", "1000", "2000", "3000", "5000", "GB交集6638", "8000", "8105"]
fig,axes=plt.subplots(2,2,figsize=(17,12))
for ax,(metric,title) in zip(axes.flat,metrics):
    matrix=np.array([[next(x[metric] for x in records if x["schema"]==report["schema"] and x["set"]==label and x["strategy"]=="best") for label in labels] for report in REPORTS])
    # 每列比较方案差距，数字仍是绝对均码。
    norm=(matrix-matrix.min(axis=0))/(matrix.max(axis=0)-matrix.min(axis=0)+1e-12)
    ax.imshow(norm,cmap="YlOrRd",aspect="auto",vmin=0,vmax=1)
    for i in range(12):
        for j in range(len(labels)):ax.text(j,i,f"{matrix[i,j]:.3f}",ha="center",va="center",fontsize=9,color="white" if norm[i,j]>.72 else "black")
    ax.set_xticks(range(len(labels)),labels,rotation=35,ha="right");ax.set_yticks(range(12),[r["name"] for r in REPORTS]);ax.set_title(title)
fig.suptitle("前 N 字均码表：每列颜色越浅，均码越低\n" + PROFILE,fontsize=16)
fig.text(.5,.01,"GB交集6638 是标准集合，不是字频前6638；列间颜色不可比较。声笔缺1字；加权频率是冻结实验字频。",ha="center")
fig.tight_layout(rect=[0,.04,1,.96])
for ext in ["png","svg"]:fig.savefig(OUT/("top-n-table."+ext),dpi=180)
plt.close(fig)
lines=["# 前 N 字静态单字比较", "", "前 N 按 bench 的冻结字频降序 rank，十二套使用相同字集和频率。主结果优先无选重；含选重全局最短对照保存于 CSV。GB2312∩通用规范 6638 是独立集合，不等于前6638。", "", "![曲线](top-n-curves.png)", "", "![数值表](top-n-table.png)", "", "## 前 N 字频覆盖", "", "| N | 累计频率占比 |", "| --- | ---: |"]
total=sum(r["frequency"] for r in reference)
for n in N:lines.append(f"| {n} | {sum(r['frequency'] for r in reference[:n])/total:.4%} |")
experimental = [r["name"] for r in REPORTS if r.get("variant", "").startswith("isolated-")]
allocation_note = ("隔离实验分配方案：" + "、".join(experimental) + "；其余使用各自冻结配置。") if experimental else "本轮各方案均使用生产配置，学习在独立评测副本中冻结。"
lines += ["", f"全表 {sum(r['frequency']==0 for r in reference)} 字权重为零；加权均码不能反映这些字的难度，不能等同普遍中文或长文实际均码。各轨分别优化，所以两轨差值不严格等于某一固定打法的空格率。", "", f"{allocation_note}小鹤为官方码表静态排序，其他为隔离 Rime 采集。声笔未覆盖「尢」，仅按覆盖子集求均值。", "", "来源指纹："]
for s in SCHEMAS:lines.append(f"- `{s}/bench.json` SHA256 `{hashlib.sha256((BASE/s/'bench.json').read_bytes()).hexdigest()}`")
(OUT/"README.md").write_text("\n".join(lines)+"\n",encoding="utf-8")
print(OUT)
print("frequency coverage", [(n, round(sum(r['frequency'] for r in reference[:n])/total*100,4)) for n in [100,500,1000,2000,3000,5000]])
