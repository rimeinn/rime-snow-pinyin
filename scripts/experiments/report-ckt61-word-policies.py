"""144 standard auxiliary policies x 4096 independent fee scenarios, fixed classic anchors."""

import hashlib
import itertools
import json
import sys
import os
from pathlib import Path
import numpy as np

c21 = "--2121" in sys.argv
OUT = Path("output/ckt61-samecol-2121-v7" if c21 else "output/ckt61-samecol-v7")
corrected = os.environ.get("CKT61_PAIR_MERGE") == "1"
if corrected:
    OUT = Path("output/ckt61-pair-merge-v7") / ("2121" if c21 else "2126")


def read(p):
    return json.loads(Path(p).read_text(encoding="utf8"))


def main():
    source = read(OUT / "word-policies.json")
    rows = source["rows"]
    assert len(rows) == 144 and len({r["key"] for r in rows}) == 144
    reference = [
        read(Path("output/ckt61-progressive/scores-v7") / f"{i}.json")["sample"]
        for i in ("classic-shape", "classic-tone")
    ]
    if corrected:
        reference = [
            next(
                r["sample"]
                for r in read("output/ckt61-pair-merge-v7/scores.json")["rows"]
                if r["id"] == i
            )
            for i in ("classic-shape", "classic-tone")
        ]
    fees = np.array([300, 300, 300, 600, 50, 300])
    scenarios = np.array(
        list(itertools.product((1, 2, 3, 5), repeat=6)), dtype=np.float64
    )
    motor = np.array([[t["motor"] / t["mass"] for t in r["tracks"]] for r in rows])
    components = np.array(
        [
            [np.array(c) / t["mass"] for c, t in zip(r["feeComponents"], r["tracks"])]
            for r in rows
        ]
    )
    reference_motor = np.array(
        [[t["motor"] / t["mass"] for t in r["tracks"]] for r in reference]
    )
    reference_components = np.array(
        [
            [np.array(c) / t["mass"] for c, t in zip(r["feeComponents"], r["tracks"])]
            for r in reference
        ]
    )
    costs = motor[None, :, :] + np.einsum("sf,ptf->spt", scenarios * fees, components)
    reference_costs = reference_motor[None, :, :] + np.einsum(
        "sf,ptf->spt", scenarios * fees, reference_components
    )
    baseline = reference_costs.mean(axis=1)
    q = np.array(source["references"]["q"])
    raw = ((q[None, None, :] * (costs / baseline[:, None, :]) ** 4).sum(axis=2)) ** 0.25
    ref_raw = (
        (q[None, None, :] * (reference_costs / baseline[:, None, :]) ** 4).sum(axis=2)
    ) ** 0.25
    scores = 10 * raw / ref_raw.mean(axis=1)[:, None]
    best = scores.min(axis=1)
    regrets = (scores / best[:, None] - 1) * 100
    winners = scores.argmin(axis=1)
    ranks = np.array(
        [
            1
            + (r[:, None] > r[None, :]).sum(axis=1)
            + ((r[:, None] == r[None, :]).sum(axis=1) - 1) / 2
            for r in scores
        ]
    )
    summaries = [
        dict(
            key=r["key"],
            policy=r["policy"],
            maxRelativeRegretPercent=float(regrets[:, i].max()),
            meanRelativeRegretPercent=float(regrets[:, i].mean()),
            wins=int((winners == i).sum()),
            meanRank=float(ranks[:, i].mean()),
            worstRank=float(ranks[:, i].max()),
            top3Rate=float((ranks[:, i] <= 3).mean()),
            nominalScore=r["score"],
            worstScenario=scenarios[regrets[:, i].argmax()].tolist(),
        )
        for i, r in enumerate(rows)
    ]
    ranking = sorted(
        summaries,
        key=lambda r: (
            r["maxRelativeRegretPercent"],
            r["meanRelativeRegretPercent"],
            r["key"],
        ),
    )
    uniform = []
    for factor in (1, 2, 3, 5):
        index = int(np.flatnonzero((scenarios == factor).all(axis=1))[0])
        order = np.argsort(scores[index])
        uniform.append(
            dict(
                factor=factor,
                topFive=[
                    dict(key=rows[int(i)]["key"], score=float(scores[index, i]))
                    for i in order[:5]
                ],
                baselineScore=float(scores[index, 0]),
                baselineRank=int(np.flatnonzero(order == 0)[0]) + 1,
            )
        )
        for i, r in enumerate(rows):
            if factor == 1:
                assert abs(scores[index, i] - r["score"]) < 1e-10
    result = dict(
        version="ckt61-v7-word-policy-4096-v1",
        candidate=source["id"],
        policies=144,
        scenarioPoints=len(scenarios),
        feeOrder=["firstAux", "secondAux", "thirdPlusAux", "selection", "scan", "page"],
        feeMultipliers=[1, 2, 3, 5],
        selectionCriterion="minimize maximum relative regret across 4096 grid points; break ties by mean relative regret",
        baselinePolicy=source["baselinePolicy"],
        uniform=uniform,
        ranking=ranking,
        baselineNextToRobust=[
            r
            for r in summaries
            if r["key"] in [source["baselinePolicy"], ranking[0]["key"]]
        ],
        sourceHash=hashlib.sha256(
            (OUT / "word-policies.json").read_bytes()
        ).hexdigest(),
        baselineOutcomeHash=source["baselineHash"],
        scope=source["scope"],
    )
    (OUT / "word-policy-audit.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf8"
    )
    np.savez_compressed(
        OUT / "word-policy-grid.npz",
        scenarios=scenarios,
        scores=scores,
        keys=np.array([r["key"] for r in rows]),
    )
    text = [
        "# CKT 6.1 v7："
        + ("wsx4_m15_bp_9175" if c21 else "只移 er 候选")
        + "的标准辅序核算",
        "",
        "枚举二字词 2 种、三字词 6 种、四字词 12 种，共 144 组合。"
        + (
            "三字词使用三辅，单字及五字以上保持冻结；"
            if c21
            else "单字、五字以上及 SBS 竞争辅序保持冻结；"
        )
        + "每种组合重新建桶、排名、选路。基准 "
        + source["baselinePolicy"]
        + " 的 366800 项完整结果哈希与旧固定模板相同。",
        "",
        "六种费用各取 1／2／3／5 倍，4096 个情景；经典参考使用相同参数，均值归一为 10。主结论仅限所列有限辅序与费用网格，不代表其他辅序结构或布局全空间。",
        "",
        f"| 倍率 | 最低辅序 | 最低 v7 | {source['baselinePolicy']} v7 | {source['baselinePolicy']} 名次 |",
        "| --- | --- | ---: | ---: | ---: |",
    ]
    text += [
        f"| {r['factor']}× | {r['topFive'][0]['key']} | {r['topFive'][0]['score']:.9f} | {r['baselineScore']:.9f} | {r['baselineRank']}/144 |"
        for r in uniform
    ]
    text += [
        "",
        "稳定辅序定义为最小化相对同情景最优辅序的最大遗憾值，再比较平均遗憾值；不是以最低平均分或最多夺冠次数替代最坏情景考量。",
        "",
        "| 辅序 | 最大相对遗憾 | 平均相对遗憾 | 最低次数 | 1× v7 |",
        "| --- | ---: | ---: | ---: | ---: |",
    ]
    text += [
        f"| {r['key']} | {r['maxRelativeRegretPercent']:.6f}% | {r['meanRelativeRegretPercent']:.6f}% | {r['wins']}/4096 | {r['nominalScore']:.9f} |"
        for r in ranking[:10]
    ]
    text += [
        "",
        "完整 144 辅序的五轨和六项费用系数在 word-policies.json，全部网格在 word-policy-grid.npz，排序及来源哈希在 word-policy-audit.json。",
        "上述只是预测评分；变更生产或 R11 辅序前应另查新辅序原生候选终点及重新核算对应 R11 列，不能将原固定辅序的旧列改标签冒充新辅序成绩。",
        "",
    ]
    (OUT / "word-policy-report.md").write_text("\n".join(text), encoding="utf8")
    if c21:
        native = (
            OUT
            / "native"
            / (source["id"] + "__policy-" + ranking[0]["key"].replace("/", "-"))
        )
        if (native / "word.json").exists():
            audit = [read(native / f"{kind}.json") for kind in ("single", "word")]
            with (OUT / "word-policy-report.md").open("a", encoding="utf8") as file:
                file.write(
                    f"\n隔离空用户词典、无英数／固顶、保留均匀分页，原生终点／名次抽查 {sum(len(a['cases']) for a in audit)} 项，偏差 {sum(len(a['mismatches']) for a in audit)} 项；记录在 native/ 对应目录。"
                    + (
                        "本轮包含通用二字词同频合流修正；不以样本答案改分。\n"
                        if corrected
                        else "基准已有『餐盒』同频合流／前缀历史余差，本轮不修改冻结 v7。\n"
                    )
                )
    print(
        json.dumps(
            {
                "robust": ranking[0],
                "uniform": uniform,
                "baseline": [
                    r for r in summaries if r["key"] == source["baselinePolicy"]
                ][0],
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
