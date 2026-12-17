"""同一前N字集下：等权与两套字频 × 两条成本轨，六面板比较。"""
import csv
import json
import os
from pathlib import Path
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

ROOT=Path(__file__).resolve().parents[2]
BASE=Path(os.environ.get("SINGLE_BENCH_PLOT_BASE", str(ROOT/"output/single-bench-static")))
SCHEMAS=["snow_landao","snow_lanpin","snow_hedao","snow_hepin","snow_liandao","snow_huandao","snow_jiandao","snow_sanpin","snow_sipin","snow_qingyun","flypy","sbxh"]
reports=[json.loads((BASE/s/"bench.json").read_text(encoding="utf-8")) for s in SCHEMAS]
alternate=[json.loads((BASE/"frequency-blcu"/s/"bench.json").read_text(encoding="utf-8")) for s in SCHEMAS]
old={r["text"]:r for r in reports[0]["rows"]}
new={r["text"]:r for r in alternate[0]["rows"]}
for a,b in zip(reports,alternate):
    assert set(old)=={r["text"] for r in a["rows"]}=={r["text"] for r in b["rows"]}
    bm={r["text"]:r for r in b["rows"]}
    assert all(r["best"]==bm[r["text"]]["best"] for r in a["rows"])
plt.rcParams.update({"font.family":"Microsoft YaHei","axes.unicode_minus":False,"font.size":10})
N=[100,500,1000,2000,3000,4000,5000,6000,7000,8000,8105]
labels=["100","500","1000","2000","3000","5000","GB交集6638","8000","8105"]
weights=[("equal","等权"),("original","原独立单字频率加权"),("blcu","北语文学语料字频加权")]
tracks=[("encoding","纯编码"),("stream","静态单字流")]
colors=list(plt.get_cmap("tab20").colors[:8])+["#795548","#008577","#111111","#cf3972"]
for order,order_name,out in [(old,"原独立单字频序",BASE/"charts"),(new,"北语文学语料字频序",BASE/"frequency-blcu/charts")]:
    out.mkdir(exist_ok=True)
    texts=sorted(order,key=lambda c:order[c]["rank"])
    sets={str(n):set(texts[:n]) for n in N}
    sets["GB交集6638"]={c for c in texts if old[c]["gbIntersection"]}
    records=[]
    for report in reports:
        for label,chars in sets.items():
            covered=[r for r in report["rows"] if r["text"] in chars and r["best"]["encoding"] and r["best"]["stream"]]
            for weight,_ in weights:
                wf=lambda c:1 if weight=="equal" else (old if weight=="original" else new)[c]["frequency"]
                denom=sum(wf(r["text"]) for r in covered)
                assert denom>0
                for track,_ in tracks:
                    mean=sum(wf(r["text"])*r["best"][track]["keys"] for r in covered)/denom
                    records.append(dict(schema=report["schema"],name=report["name"],set=label,weight=weight,track=track,mean=mean,covered=len(covered),total=len(chars)))
    lookup={(r["schema"],r["set"],r["weight"],r["track"]):r["mean"] for r in records}
    with (out/"combined-metrics.csv").open("w",encoding="utf-8-sig",newline="") as f:
        w=csv.DictWriter(f,fieldnames=list(records[0]));w.writeheader();w.writerows(records)
    fig,axes=plt.subplots(3,2,figsize=(19,18))
    for i,(weight,wn) in enumerate(weights):
        for j,(track,tn) in enumerate(tracks):
            ax=axes[i,j]
            matrix=np.array([[lookup[(r["schema"],label,weight,track)] for label in labels] for r in reports])
            normalized=(matrix-matrix.min(axis=0))/(matrix.max(axis=0)-matrix.min(axis=0)+1e-12)
            im=ax.imshow(normalized,cmap="YlOrRd",aspect="auto",vmin=0,vmax=1)
            for y in range(len(reports)):
                for x in range(len(labels)):
                    ax.text(x,y,f"{matrix[y,x]:.3f}",ha="center",va="center",fontsize=9,color="white" if normalized[y,x]>.72 else "black")
            ax.set_xticks(range(len(labels)),labels,rotation=35,ha="right")
            ax.set_yticks(range(len(reports)),[r["name"] for r in reports])
            ax.set_title(f"{wn} · {tn}",fontsize=14,pad=12)
    fig.suptitle("十二方案：三种权重 × 两条成本轨\n同一前 N 字集，按"+order_name+"排列",fontsize=20)
    fig.text(.5,.015,"统一色阶：各列内越浅越短；跨列、跨面板请比较数字。GB交集是独立标准集合，位于5000与8000之间。\n无选重优先，选重仅兜底；两轨均计选重翻页。声笔缺「尢」按已覆盖字计算；北语未收录445字暂赋零权重。",ha="center",fontsize=11)
    fig.tight_layout(rect=[0,.055,1,.95])
    for ext in ["png","svg"]:fig.savefig(out/("top-n-table."+ext),dpi=160)
    plt.close(fig)
    fig,axes=plt.subplots(3,2,figsize=(17,15),sharex=True)
    for i,(weight,wn) in enumerate(weights):
        for j,(track,tn) in enumerate(tracks):
            ax=axes[i,j]
            for k,r in enumerate(reports):
                ax.plot(N,[lookup[(r["schema"],str(n),weight,track)] for n in N],label=r["name"],color=colors[k],linestyle="--" if k in [1,3,7] else "-",marker="o",markersize=3)
            ax.set_title(f"{wn} · {tn}");ax.set_ylabel("键／字");ax.grid(alpha=.2)
            ax.set_xticks([100,1000,3000,5000,7000,8105]);ax.tick_params(axis="x",rotation=25)
    for ax in axes[-1]:ax.set_xlabel("同一前 N 字集")
    handles,names=axes[0,0].get_legend_handles_labels()
    fig.legend(handles,names,loc="lower center",ncol=6,bbox_to_anchor=(.5,.025))
    fig.suptitle("十二方案：三种权重 × 两条成本轨\n前 N 统一按"+order_name+"排列；方案颜色跨面板固定",fontsize=18)
    fig.tight_layout(rect=[0,.09,1,.94])
    for ext in ["png","svg"]:fig.savefig(out/("top-n-curves."+ext),dpi=160)
    plt.close(fig)
    readme = out/"README.md"
    existing = readme.read_text(encoding="utf-8").split("\n## 六面板合并版\n")[0] if readme.exists() else ""
    readme.write_text(existing, encoding="utf-8")
    with readme.open("a",encoding="utf-8") as f:
        f.write("\n## 六面板合并版\n\n运行 `python scripts/experiments/plot-single-combined.py` 生成当前两张图。三行：等权、原独立单字权重、北语文学字频权重；两列：纯编码、单字流。本目录的六面板使用同一字集，前N统一按"+order_name+"排序，不能把排序口径与加权口径混为一谈。原四面板CSV仍保留；当前六面板对应 combined-metrics.csv。热图统一色阶，只在同列内表示相对差异；曲线方案色固定。\n")
    print(out)
