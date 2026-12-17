"""Summarize the finite historical-layout comparison without claiming a global optimum."""

import hashlib
import json
from pathlib import Path

OUT = Path("output/ckt61-samecol-v7")
read = lambda file: json.loads(Path(file).read_text(encoding="utf8"))
curated = read(OUT / "scores.json")
neighbors = read(OUT / "neighbors-scores.json")
compatibility = read(OUT / "compatibility.json")
assert compatibility["atomicOutcomeHash"] == compatibility["originalOutcomeHash"]
legacy = read(OUT / "finalists-legacy.json")
old = {r["id"]: r for r in legacy["rows"]}
records = {r["id"]: r for r in curated["records"] + neighbors["records"]}
original = records["s8_qaz7_m15_rp34"]
twin = records["s8_direct_kC_sP"]
er_only = records["s8_qaz7_m15_rp34__er_to_0"]
best = min((records[i] for i in old), key=lambda r: r["sample"]["score"])
sensitivity_rows = (original, twin, best, er_only)
native = OUT / "native" / best["id"]
plan = read(native / "plan.json")
audits = [read(native / f"{kind}.json") for kind in ("single", "word")]
assert all(not a["mismatches"] for a in audits), "native endpoint audit has failures"
refs = neighbors["references"]
q = refs["q"]


def score(costs, proportions=q, reference=refs["costs"]):
    a, b = reference["classic-shape"], reference["classic-tone"]
    baseline = [(x + y) / 2 for x, y in zip(a, b)]

    def raw(c):
        return (
            sum(w * (x / y) ** 4 for w, x, y in zip(proportions, c, baseline)) ** 0.25
        )

    return 10 * raw(costs) / ((raw(a) + raw(b)) / 2)


def with_long(fraction):
    return [
        v * (1 - fraction) / (1 - q[4]) if i < 4 else fraction for i, v in enumerate(q)
    ]


for row in records.values():
    assert abs(score(row["costs"]) - row["sample"]["score"]) < 1e-12
for row in (original, twin, best):
    state = row["state"]
    assert row["memory"]["lower"] <= 15 and row["memory"]["guard"] <= 19
    assert old[row["id"]]["rightPinkyPeak"] <= 0.05094640904824553
lo, hi = 0.0, 0.1
for _ in range(60):
    mid = (lo + hi) / 2
    if score(original["costs"], with_long(mid)) < score(twin["costs"], with_long(mid)):
        lo = mid
    else:
        hi = mid
crossing = (lo + hi) / 2
classic_tracks = {
    i: read(Path("output/ckt61-progressive/scores-v7") / f"{i}.json")["sample"][
        "tracks"
    ]
    for i in ("classic-shape", "classic-tone")
}
cognitive = []
for factor in (0.5, 1, 2, 3, 5):
    reference = {
        i: [(t["motor"] + factor * t["cognitive"]) / t["mass"] for t in tracks]
        for i, tracks in classic_tracks.items()
    }
    cognitive.append(
        {
            "multiplier": factor,
            "scores": {
                row["id"]: score(
                    [
                        (t["motor"] + factor * t["cognitive"]) / t["mass"]
                        for t in row["sample"]["tracks"]
                    ],
                    reference=reference,
                )
                for row in sensitivity_rows
            },
        }
    )
replay = read(OUT / "multiplier-replay.json")
assert len(replay["records"]) == 12
for replay_row in replay["records"]:
    analytic = next(c for c in cognitive if c["multiplier"] == replay_row["factor"])[
        "scores"
    ][replay_row["id"]]
    assert abs(replay_row["score"] - analytic) < 1e-10
neighborhood_sensitivity = []
for factor in (1, 2, 3, 5):
    reference = {
        i: costs
        for i, costs in (
            (i, [(t["motor"] + factor * t["cognitive"]) / t["mass"] for t in tracks])
            for i, tracks in classic_tracks.items()
        )
    }
    ranking = sorted(
        (
            {
                "id": row["id"],
                "score": score(
                    [
                        (t["motor"] + factor * t["cognitive"]) / t["mass"]
                        for t in row["sample"]["tracks"]
                    ],
                    reference=reference,
                ),
            }
            for row in neighbors["records"]
            if row["id"] != "baseline_huandao_ec60a3637a99"
        ),
        key=lambda r: r["score"],
    )
    assert old[ranking[0]["id"]]["rightPinkyPeak"] <= 0.05094640904824553
    neighborhood_sensitivity.append({"multiplier": factor, "topFive": ranking[:5]})
result = {
    "compatibility": compatibility,
    "question": "Does s8_qaz7_m15_rp34 remain optimal under frozen CKT6.1 v7?",
    "answer": "No: a feasible direct onset twin and a feasible one-root neighbor score lower.",
    "historicalRevision": "94bde17652b08bb38319f7c312a792716e72c68b",
    "q": q,
    "scope": {
        "curated": len(curated["records"]),
        "oneRootNeighbors": 96,
        "distinctLayouts": len(records),
        "globalOptimalityClaim": False,
    },
    "finalists": [
        {
            "id": row["id"],
            "state": row["state"],
            "memory": row["memory"],
            "score": row["sample"]["score"],
            "costs": row["costs"],
            "legacy": old[row["id"]],
        }
        for row in (original, twin, best)
    ],
    "longWeightTwinCrossing": crossing,
    "noLongScores": {
        row["id"]: score(row["costs"], with_long(0)) for row in (original, twin, best)
    },
    "fixedPathCognitiveSensitivity": cognitive,
    "multiplierReplay": replay,
    "neighborhoodSensitivity": neighborhood_sensitivity,
    "nativeAudit": {
        "candidate": best["id"],
        "cases": sum(len(a["cases"]) for a in audits),
        "failures": sum(len(a["mismatches"]) for a in audits),
        "dllHash": audits[0]["dllHash"],
        "rightPinkyByTrack": plan["rightPinkyByTrack"],
    },
    "hashes": {
        str(p): hashlib.sha256(p.read_bytes()).hexdigest()
        for p in (
            OUT / "atomic-input.json",
            OUT / "source/portfolio.json",
            Path("scripts/data/ckt61-search-approximation.json"),
            Path("scripts/data/ckt61-contract.json"),
        )
    },
    "exeHash": curated["exeHash"],
}
(OUT / "summary.json").write_text(
    json.dumps(result, ensure_ascii=False, indent=2), encoding="utf8"
)

lines = [
    "# 同列低记忆 21×26 带调候选：CKT 6.1 v7 复评",
    "",
    "结论：`s8_qaz7_m15_rp34` 已不是当前冻结 v7 下的最优。存在保留旧约束的明确反例；本次没有启动退火，也没有证明新候选为全局最优。",
    "",
    "旧来源：benchmark 分支 `research/toned-2126-samecol-v52` 的精确提交 `94bde17652b08bb38319f7c312a792716e72c68b`。仅通过 `git show` 读取，未切换或修改该仓库。",
    "",
    "## 约束与主结果",
    "",
    "严口径：21 个声母物理键、韵键行覆盖 10/9/7、qaz7 的 QAZ/WSX/EDC/RFV/TGB/YHN/UJM 七列、M_lower≤15、M_guard≤19、D≤2、F=0、旧四轨口径 rightPinkyPeak≤5.0946409048%。声调排布固定，一／轻声在下排、二／三声在上排、四声在中排；形辅语义 AEUIO↔IEUAO，42310，二三四字词辅序 21/12/23。",
    "",
    "旧报告的『最优』含右小指限制；只限制记忆量时，旧库本来就另有更快候选，不能混用这两种结论。",
    "",
    "| 候选 | 改动 | 记忆量 | 旧 CKT 5.2 | 当前 CKT 6.1 v7 | 旧右小指峰值 |",
    "| --- | --- | ---: | ---: | ---: | ---: |",
]
descriptions = {
    original["id"]: "原方案 k→P、s→C",
    twin["id"]: "只对调为 k→C、s→P",
    best["id"]: "对调声母，并把 er 从 PHB 移入 QAZ",
}
for row in (original, twin, best):
    previous = old[row["id"]]
    lines.append(
        f"| `{row['id']}` | {descriptions[row['id']]} | {row['memory']['lower']}/{row['memory']['guard']} | {previous['score']:.9f} | {row['sample']['score']:.9f} | {previous['rightPinkyPeak'] * 100:.5f}% |"
    )
gain = (1 - best["sample"]["score"] / original["sample"]["score"]) * 100
lines += [
    "",
    f"最低候选比原方案低 {gain:.5f}%，只相差 {original['sample']['score'] - best['sample']['score']:.9f} 分；这里的降低是指标变化，不等同于真实输入速度提升。对照生产冰雪鹮道为 8.370897219（记忆量 18/21，不在本次 M≤15/19 可行域）。",
    "",
    "本次最低候选的完整分组为：`QAZ:a/er/ong WSX:ao EDC:ang RFV:i TGB:ou YHN:u UJM:an IKN:en/ng/o/v OLM:e/ei/eng PHB:ai/n`。声母为 `k→C、s→P、zh→K、ch→V、sh→S、A/E/O→R`，其余普通声母及 w/y 不改。完整 state 保存在 summary.json。",
    "",
    "## 评分合同与反转原因",
    "",
    "五轨顺序为单字、二字词、三字词、四字词、五字以上；使用当前冻结的 21×26 带调 q：",
    "",
    "`" + ", ".join(f"{v:.12f}" for v in q) + "`",
    "",
    "各轨平均成本 C_i 先除以经典键道／三拼的同轨均值 B_i，R(C)=(Σq_i(C_i/B_i)^4)^(1/4)；最终主分为 10×R(C)/[(R(经典键道)+R(经典三拼))/2]。经典两个成员的主分均值仍为 10。使用 v7 原字词频、筛选、主读音、ABA、三声路径、SBS 竞争、分页和收费合同，未重新拟合比例。",
    "",
    "| 候选 | 单字 ms | 二字词 ms | 三字词 ms | 四字词 ms | 五字以上 ms |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
]
for row in (original, twin, best):
    lines.append(
        f"| `{row['id']}` | " + " | ".join(f"{v:.6f}" for v in row["costs"]) + " |"
    )
lines += [
    "",
    "声母对调后，单字、二字词略差，三字词、四字词及五字以上更好。五字以上轨从 664.654047 降至 656.923314 ms，是此次微小总分反转的重要因素；不能只看旧四轨分数。",
    "",
    "固定其他四轨的相对比例，只将五字以上 q 设为零，重新归一经典参考后：",
    "",
    *[f"- `{i}`：{v:.9f}。" for i, v in result["noLongScores"].items()],
    "",
    f"该声母孪生与原方案的交叉点约在五字以上占比 {crossing * 100:.5f}%；当前为 {q[4] * 100:.5f}%。这是比例敏感性，不是模型误差界。",
    "",
    "保持选定路径不变，同时按同一倍数调整候选及两个经典参考的认知成本，得到：",
    "",
    "这里统一放大首辅、次辅、第三辅及后续、选重决策、候选扫描和翻页费；运动时间、错误风险、首键／Space／Shift 附加及比例不变。当前 selectionActionMs=0，认知附加不介入按最少选重、最少按键、运动成本的选路优先级。",
    "",
    "| 认知成本倍数 | 原方案 | 声母孪生 | 声母孪生＋er 移组 | 只移 er，保留原声母 |",
    "| --- | ---: | ---: | ---: | ---: |",
]
for row in cognitive:
    lines.append(
        f"| {row['multiplier']} | "
        + " | ".join(f"{row['scores'][c['id']]:.9f}" for c in sensitivity_rows)
        + " |"
    )
lines += [
    "",
    "2×、3×、5×已用 Rust 对四个候选及两个经典参考分别全量重算，共 18 次，均与线性重聚合相符；各轨运动成本、按键数、选重率、加辅数保持。每个倍数都重新计算经典分母并保持经典双成员均值 10。分数随倍率降低代表相对经典更有利，不代表绝对耗时下降。",
    "",
    f"已检查的 96 个单韵根近邻及两个声母锚点中，2×、3×、5×均由 `{er_only['id']}` 最低：保留 k→P、s→C，只把 er 从 PHB 移入 QAZ。该候选的旧四轨 P 峰值为 {old[er_only['id']]['rightPinkyPeak'] * 100:.5f}%，记忆量仍为 15/19，满足原约束。3×、5×时原方案也重新胜过仅换 k／s 的孪生；乘倍后的局部最低不等于全局最优。",
    "",
    "## 范围、校准与原生抽查",
    "",
    f"共复评旧报告 19 个代表布局，并检查原声母分配及其孪生下全部满足记忆限制的 96 个单韵根移动；含对照共 {len(records)} 个不同布局。未穷举换列、双根／多根交换、其他声母分配或新的合并拓扑。旧 Stage 9 的 5.2 搜索结论不能作为 v7 的最优性证明。",
    "",
    "不能把旧物理键模板中的某个字母直接改名来评估拆组。此次将输入重编为 26 个语音声母原子、18 个韵根及 3 个声调行，显式映射到每个候选的物理键。声韵组改变时，候选桶、排名、前缀后置和最短免选重路径重新计算；费用及聚合公式保持冻结 v7。",
    "",
    "控制一：八个生产方案的五轨及费用分量不变；冰雪鹮道全部 366800 个任务的逐项编码、名次、加辅及成本哈希相同，见 compatibility.json。冰雪鹮道主分仍为 8.3708972189328。控制二：独立旧 JS 评测器、原始历史 base 字典恢复后，原方案旧分复算为 8.634578531995901，与报告差约 5.5e-14；声母孪生复现旧 Stage 9 的 8.638763649806。历史字典来自本仓库 5607667，按 CRLF 计算的 SHA-256 与旧记录 fbb591...4be 完全一致；未把后来补入轻声的当前字典冒充旧输入。",
    "",
    f"原生抽查最低候选：隔离源码副本、空用户词典、无英数／无固顶，保留均匀分页。每轨 64 个最高频目标＋64 个固定种子均匀样本，共 {result['nativeAudit']['cases']} 项；单字 128 项，二至五字以上共 512 项，预测终点及名次全部相符。该抽查没有遍历每个目标的所有更短路径，也没有为 0.033% 的指标差提供真实输入误差上界。",
    "",
    "最低候选按当前 v7 最终路径计算的 P 键加权负担，五轨分别为：`"
    + ", ".join(f"{v * 100:.5f}%" for v in plan["rightPinkyByTrack"])
    + "`；峰值也低于 5.0946%。这与旧四轨峰值是不同任务口径，分别报告。",
    "",
    "Rust 20 项、相关 Bun 9 项测试通过；原始 v7 可执行文件没有被覆盖。新程序及每份结果记录 SHA-256。评分进程约 0.5 GiB 峰值，导出阶段约 1.5 GiB；96 近邻加三个对照的 99 次评分合计约 132.3 秒，此次约 1.34 秒／次，仅作执行记录，不当作严控环境吞吐基准。",
    "",
    "## 旧代表候选复评全表",
    "",
    "不同列族、记忆量及右小指负担的候选仅作背景，不能拿其更低分充当严约束下的反例。",
    "",
    "| 旧候选 | 列族 | M | 旧 CKT 5.2 | 当前 v7 | 旧 P 峰值 |",
    "| --- | --- | ---: | ---: | ---: | ---: |",
]
for row in sorted(curated["records"], key=lambda c: c["sample"]["score"]):
    met = row["metrics"]
    lines.append(
        f"| `{row['id']}` | {row.get('family') or '生产对照'} | {row['memory']['lower']}/{row['memory']['guard']} | {met['cktV52']:.6f} | {row['sample']['score']:.6f} | {met['rightPinkyPeak'] * 100:.4f}% |"
    )
lines += [
    "",
    "## 复现及文件",
    "",
    "前置为现有 v7 冻结输入、审计源码副本与旧 benchmark 仓库；Python 需 NumPy。串行执行：",
    "",
    "```powershell",
    "just ckt61-samecol-prepare",
    "just ckt61-samecol-score",
    "just ckt61-samecol-multipliers",
    "just ckt61-samecol-audit",
    "just ckt61-samecol-audit s8_qaz7_m15_rp34__er_to_0",
    "just ckt61-samecol-report",
    "```",
    "",
    "主表和敏感性：summary.json；完整 19 候选：scores.json；96 近邻及对照：neighbors-scores.json；旧四轨独立核验：finalists-legacy.json；原生抽查：native/<候选>/single.json、word.json；控制结果：baseline-control.json；指定提交原文：source/report.md、portfolio.json。正式生产布局、默认评分参数及现有八方案分数均未修改。",
    "",
]
(OUT / "report.md").write_text("\n".join(lines), encoding="utf8")
print(
    json.dumps(
        {
            "report": str(OUT / "report.md"),
            "best": best["id"],
            "score": best["sample"]["score"],
            "gainPercent": gain,
            "crossingLongPercent": crossing * 100,
            "cognitive": cognitive,
        },
        ensure_ascii=False,
    )
)
