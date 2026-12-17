"""Frozen v7 scores for b060967: finite-layout Pareto and six-fee sensitivity."""

import hashlib
import itertools
import json
from pathlib import Path
import numpy as np

OUT = Path("output/ckt61-samecol-2121-v7")
REVISION = "b0609675e688728338fb1304dbe7a909f5563f33"


def read(p):
    return json.loads(Path(p).read_text(encoding="utf8"))


def ranks(v):
    return np.argsort(np.argsort(v)).astype(float)


def corr(a, b):
    return float(np.corrcoef(a, b)[0, 1]) if len(a) > 1 else None


def column_count(row):
    triples = set(zip(*row["state"]["groupKeys"]))
    families = {
        None: (),
        "free0": (),
        "wsx4": ("WSX", "EDC", "TGB", "YHN"),
        "wsz4": ("WSZ", "EDX", "RFC", "YHB"),
        "center4": ("EDX", "RFC", "TGB", "YHN"),
        "vsplit5": ("WSZ", "EDX", "RFC", "TGB", "YHN"),
        "wsx5_plm": ("WSX", "EDC", "TGB", "YHN", "PLM"),
        "wsx_edc_yhn_plm4": ("WSX", "EDC", "YHN", "PLM"),
    }
    # Report the family's guaranteed columns, not incidental extra alignments.
    required = families[row.get("family")]
    assert all(tuple(t) in triples for t in required), row["id"]
    return len(required)


def main():
    source = read(OUT / "scores.json")
    rows = source["records"]
    assert len(rows) == 66 and len({r["id"] for r in rows}) == 66
    assert read(OUT / "candidates.json")["revision"] == REVISION
    q = np.array(source["references"]["q"])
    refs = [
        read(f"output/ckt61-progressive/scores-v7/{i}.json")["sample"]
        for i in ("classic-shape", "classic-tone")
    ]
    fee_order = [
        "aux1",
        "aux2",
        "aux3Plus",
        "selection",
        "rejectedCandidates",
        "pageActions",
    ]
    fees = np.array([300, 300, 300, 600, 50, 300])
    config = read("scripts/data/ckt61-search-approximation.json")["options"]
    assert list(fees) == [
        config[k]
        for k in (
            "firstAuxMs",
            "secondAuxMs",
            "thirdAuxMs",
            "selectionDecisionMs",
            "candidateScanMs",
            "pageActionMs",
        )
    ]
    assert config["selectionActionMs"] == 0
    scenarios = np.array(list(itertools.product((1, 2, 3, 5), repeat=6)), dtype=float)

    def costs(samples):
        for r in samples:
            assert r["feeComponentOrder"] == fee_order
            for track, comp in zip(r["tracks"], r["feeComponents"]):
                assert abs(float(np.dot(comp, fees)) - track["cognitive"]) < 0.01
        motor = np.array(
            [[t["motor"] / t["mass"] for t in r["tracks"]] for r in samples]
        )
        comp = np.array(
            [
                [
                    np.array(c) / t["mass"]
                    for c, t in zip(r["feeComponents"], r["tracks"])
                ]
                for r in samples
            ]
        )
        return motor[None] + np.einsum("sf,ctf->sct", scenarios * fees, comp)

    c, reference = costs([r["sample"] for r in rows]), costs(refs)
    baseline = reference.mean(axis=1)
    raw = (np.sum(q[None, None] * (c / baseline[:, None]) ** 4, axis=2)) ** 0.25
    ref_raw = (
        np.sum(q[None, None] * (reference / baseline[:, None]) ** 4, axis=2)
    ) ** 0.25
    scores = 10 * raw / ref_raw.mean(axis=1)[:, None]
    ref_scores = 10 * ref_raw / ref_raw.mean(axis=1)[:, None]
    assert np.max(np.abs(ref_scores.mean(axis=1) - 10)) < 1e-12
    for i, r in enumerate(rows):
        assert abs(scores[0, i] - r["sample"]["score"]) < 1e-10
        r["columns"] = column_count(r)
    control = read(OUT / "baseline-control.json")
    assert (
        control["sample"]["allOutcomesHash"] == control["sample"]["baselineControlHash"]
    )
    assert abs(scores[0, 0] - 9.12166341150788) < 1e-12
    uniform_indices = [
        int(np.flatnonzero((scenarios == f).all(axis=1))[0]) for f in (1, 2, 3, 5)
    ]

    def both(r):
        e = r["ergonomics"]
        return e["leftPinkyPeak"] <= 0.0905 and e["rightPinkyPeak"] <= 0.0533

    def low(r):
        return r["memory"]["lower"] <= 15 and r["memory"]["guard"] <= 20

    groups = {
        "all": list(range(len(rows))),
        "m15": [i for i, r in enumerate(rows) if low(r)],
        "m15_both": [i for i, r in enumerate(rows) if low(r) and both(r)],
        "m15_both_4plus": [
            i for i, r in enumerate(rows) if low(r) and both(r) and r["columns"] >= 4
        ],
        "m15_both_5plus": [
            i for i, r in enumerate(rows) if low(r) and both(r) and r["columns"] >= 5
        ],
        "m14_both_5plus": [
            i
            for i, r in enumerate(rows)
            if r["memory"]["lower"] <= 14
            and r["memory"]["guard"] <= 20
            and both(r)
            and r["columns"] >= 5
        ],
        "d1_m14_19_5plus": [
            i
            for i, r in enumerate(rows)
            if r["memory"]["D"] <= 1
            and r["memory"]["lower"] <= 14
            and r["memory"]["guard"] <= 19
            and r["columns"] >= 5
        ],
        "both_4plus": [i for i, r in enumerate(rows) if both(r) and r["columns"] >= 4],
    }
    summaries = {}
    for name, ids in groups.items():
        assert ids, name
        matrix = scores[:, ids]
        regrets = (matrix / matrix.min(axis=1)[:, None] - 1) * 100
        winners = matrix.argmin(axis=1)
        rank = 1 + np.sum(matrix[:, :, None] > matrix[:, None, :], axis=2)
        entries = []
        for j, i in enumerate(ids):
            dominates = [
                rows[ids[k]]["id"]
                for k in range(len(ids))
                if k != j
                and np.all(matrix[:, k] <= matrix[:, j] + 1e-12)
                and np.any(matrix[:, k] < matrix[:, j] - 1e-12)
            ]
            entries.append(
                dict(
                    id=rows[i]["id"],
                    nominal=float(matrix[0, j]),
                    maxRegretPercent=float(regrets[:, j].max()),
                    meanRegretPercent=float(regrets[:, j].mean()),
                    wins=int(np.sum(winners == j)),
                    meanRank=float(rank[:, j].mean()),
                    worstRank=int(rank[:, j].max()),
                    worstScenario=scenarios[regrets[:, j].argmax()].tolist(),
                    gridDominatedBy=dominates,
                )
            )
        legacy = np.array([rows[i]["scores"]["cktV52"] for i in ids])
        summaries[name] = dict(
            count=len(ids),
            pearson=corr(legacy, matrix[0]),
            spearman=corr(ranks(legacy), ranks(matrix[0])),
            robust=sorted(
                entries,
                key=lambda x: (x["maxRegretPercent"], x["meanRegretPercent"], x["id"]),
            ),
            uniform=[
                dict(
                    factor=f,
                    ranking=[
                        dict(id=rows[ids[int(j)]]["id"], score=float(matrix[s, j]))
                        for j in np.argsort(matrix[s])
                    ],
                )
                for f, s in zip((1, 2, 3, 5), uniform_indices)
            ],
        )
    # Minimize score, both memory bounds and ordinary-onset displacement; maximize aligned columns.
    pareto = []
    for i, r in enumerate(rows):
        if not both(r):
            continue
        m = r["memory"]
        dominators = []
        for j, t in enumerate(rows):
            tm = t["memory"]
            if (
                j == i
                or not both(t)
                or tm["lower"] > m["lower"]
                or tm["guard"] > m["guard"]
                or tm["D"] > m["D"]
                or t["columns"] < r["columns"]
            ):
                continue
            if np.all(scores[:, j] <= scores[:, i] + 1e-12) and (
                np.any(scores[:, j] < scores[:, i] - 1e-12)
                or any(tm[k] < m[k] for k in ("lower", "guard", "D"))
                or t["columns"] > r["columns"]
            ):
                dominators.append(t["id"])
        pareto.append(dict(id=r["id"], gridMemoryDominatedBy=dominators))
    selected = ["wsx4_m15_bp_9175", "wsx_edc_yhn_plm4_m15_bp_9180", "wsx4_m15_sfb_9182"]
    selected += [summaries[g]["robust"][0]["id"] for g in groups]
    selected += [summaries[g]["uniform"][0]["ranking"][0]["id"] for g in groups]
    selected += ["CR-REF-7e650f7a4c", "vsplit5_g8_m15_lowRpSfb_9224"]
    selected = list(dict.fromkeys(selected))
    result = dict(
        revision=REVISION,
        candidates=len(rows),
        scope="66 saved layouts only; fixed AVUIO/IVUAO and 21/231/14; no layout or auxiliary search",
        q=q.tolist(),
        fees=fees.tolist(),
        feeOrder=fee_order,
        multipliers=[1, 2, 3, 5],
        scenarios=len(scenarios),
        selection="minimum maximum relative regret within each stated feasible subset; uniform discrete fee grid, not a probability model",
        constraints=dict(
            leftPinkyPeakMax=0.0905,
            rightPinkyPeakMax=0.0533,
            ergonomicsSource="historical four-track metrics; current v7 key-load audit reported separately",
        ),
        baselineAllOutcomesHash=control["sample"]["allOutcomesHash"],
        groups=summaries,
        pareto=pareto,
        selected=[
            dict(
                id=r["id"],
                family=r.get("family"),
                columns=r["columns"],
                memory=r["memory"],
                legacy=r["scores"]["cktV52"],
                uniformScores={
                    str(f): float(scores[s, i])
                    for f, s in zip((1, 2, 3, 5), uniform_indices)
                },
                costs=r["costs"],
                ergonomics=r["ergonomics"],
                state=r["state"],
            )
            for i, r in enumerate(rows)
            if r["id"] in selected
        ],
        timing=dict(
            totalScoringSeconds=sum(r["sample"]["seconds"] for r in rows),
            peakScoringMiB=max(r["sample"]["memory"]["peakMiB"] for r in rows),
        ),
        hashes={
            str(p): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in (
                OUT / "atomic-input.json",
                OUT / "source/portfolio.json",
                Path("scripts/data/ckt61-search-approximation.json"),
                Path("scripts/data/ckt61-contract.json"),
            )
        },
        exeHash=source["exeHash"],
    )
    (OUT / "sensitivity.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf8"
    )
    np.savez_compressed(
        OUT / "fee-grid.npz",
        scenarios=scenarios,
        scores=scores,
        ids=np.array([r["id"] for r in rows]),
    )
    write_report(result, rows, scores, uniform_indices)
    print(
        json.dumps(
            {
                "groups": {
                    k: dict(
                        count=v["count"],
                        pearson=v["pearson"],
                        spearman=v["spearman"],
                        nominal=v["uniform"][0]["ranking"][:3],
                        robust=v["robust"][:3],
                    )
                    for k, v in summaries.items()
                },
                "selected": selected,
            },
            ensure_ascii=False,
        )
    )


def write_report(result, rows, scores, uniform_indices):
    by_id = {r["id"]: r for r in rows}
    groups = result["groups"]
    audits = []
    loads = []
    for r in rows:
        native = OUT / "native" / r["id"]
        if (native / "plan.json").exists():
            plan = read(native / "plan.json")
            loads.append(
                dict(
                    id=r["id"],
                    left=max(sum(t[i] for i in (0, 16, 25)) for t in plan["keyLoads"]),
                    right=max(plan["rightPinkyByTrack"]),
                )
            )
        for kind in ("single", "word"):
            if (native / f"{kind}.json").exists():
                a = read(native / f"{kind}.json")
                audits.append(
                    dict(
                        id=r["id"],
                        kind=kind,
                        cases=len(a["cases"]),
                        mismatches=a["mismatches"],
                        dllHash=a["dllHash"],
                    )
                )
    replay_file = OUT / "multiplier-replay.json"
    replay = read(replay_file) if replay_file.exists() else None
    if replay:
        assert len(replay["records"]) == 12
        for r in replay["records"]:
            si = uniform_indices[(1, 2, 3, 5).index(r["factor"])]
            ci = next(i for i, t in enumerate(rows) if t["id"] == r["id"])
            assert abs(scores[si, ci] - r["score"]) < 1e-10
    (OUT / "native-summary.json").write_text(
        json.dumps(dict(audits=audits, loads=loads), ensure_ascii=False, indent=2)
        + "\n",
        encoding="utf8",
    )
    text = [
        "# 带调 21×21 同列低记忆候选：冻结 CKT 6.1 v7 复评",
        "",
        "指定分支 research/toned-2121-samecol-v52、精确提交 `"
        + REVISION
        + "`；只读 git show，不切换或修改 benchmark 仓库。复评其中全部 66 个不同布局，未退火、未修改生产布局或 R11、未搜索五辅键或辅序。",
        "",
        "结论：旧低记忆前沿仍有好候选，但 5.2 排名不能直接沿用。M≤15/20 且至少四列的旧双小指低集合中，`wsz4_m15_bp_9188` 与 `wsx4_m15_bp_9175` 包揽全部 4096 点最低；五列保留 `wsx5_plm_m15_bp_9188` 与 `vsplit5_g8_m15_lowRpSfb_9224`。若不限制小指负担，M≤15/20 的默认与最小最大遗憾值候选均为 `wsz4_m15_rp62_9183`。这里都是有限保存库内的比较，不是布局全空间最优。",
        "",
        "## 固定合同与范围",
        "",
        "当前冻结 v7：五轨、词轨文本去重及读音组守恒、单字冻结主入口、base 筛选、三四字累计 99%、长词及前缀历史、六槽均匀分页。首键／Space／Shift 附加及选重物理动作附加为零；五／六码风险修正保留。21×21 标准三字为 AAA 后逐级 231 辅码；不套用 21×26 的 AAAU、ABA 或 SBS 分支。",
        "",
        "形辅 AVUIO、调辅 IVUAO（42310），标准二／三／四字词辅序始终 **21/231/14**。三声／二声中排，四声上排，一／轻声下排；声母覆盖 21 键，韵键行覆盖 7/8/6，所有候选的分组及 M/Guard 已重新核算。列数按原几何族保证的列数，不把偶然多对齐的一组增加为新族。",
        "",
        "q 顺序为单字、二、三、四、五字以上：`"
        + ", ".join(f"{v:.12f}" for v in result["q"])
        + "`。",
        "",
        "每轨成本 C_i 以经典键道／三拼的同轨均值 B_i 为基线，R(C)=(Σq_i(C_i/B_i)^4)^(1/4)；最终分为 10×R(C)/[(R(经典键道)+R(三拼))/2]。每个费用情景都重新计算参考分母，经典两成员均值保持 10。低分更好。",
        "",
        "旧分直接引用指定提交。旧错误率表 SHA-256 为 70af65c9…89575a，当前为 4a1b9a67…bd70c；旧字词频快照、轨道及选路合同也不同。不能把表中跨版本分差解释为布局自身或实际输入速度的提升。",
        "",
        "## 主候选和统一倍率",
        "",
        "倍数同时作用于首辅／次辅／第三辅及后续／选重决策／候选扫描／翻页六项，基费依次 300/300/300/600/50/300 ms；运动、风险及 q 不变。",
        "",
        "| 候选 | 列数 | M/Guard | D | 旧 5.2 | v7 1× | 2× | 3× | 5× |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    for r in result["selected"]:
        m = r["memory"]
        text.append(
            f"| `{r['id']}` | {r['columns']} | {m['lower']}/{m['guard']} | {m['D']} | {r['legacy']:.6f} | "
            + " | ".join(f"{r['uniformScores'][str(f)]:.6f}" for f in (1, 2, 3, 5))
            + " |"
        )
    text += [
        "",
        "你点名的新三候选中，9175 仍是强代表；9180 与 9182 的 v7 也低于生产冰雪莲道，但在上述十个候选的分数网格上都受 9175 压制。其旧右小指／同指指标可能更好，不能把『分数受压制』写成『人体工学全部劣于』。",
        "",
        "## 独立费用扰动与稳定前沿",
        "",
        "六项各取 1/2/3/5 倍，共 4096 点。稳定性准则：先最小化相对同情景最优候选的最大遗憾值，再比较平均遗憾；网格等权只是排序约定，不是用户参数概率分布。此处未扰动 q、风险表或辅序。",
        "",
        "历史双小指集合阈值为 lp≤9.05%、rp≤5.33%，沿用旧四轨报告作筛选；当前 v7 五轨负担另列，不能混用。",
        "",
        "| 比较集合 | 候选数 | 代表 | 1× v7 | 最大遗憾 | 平均遗憾 | 最低次数 | 最差名次 |",
        "| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |",
    ]
    names = {
        "m15": "M≤15/20，不限小指／列数",
        "m15_both": "M≤15/20，旧双小指低，不限列数",
        "m15_both_4plus": "M≤15/20，旧双小指低，至少四列",
        "m15_both_5plus": "M≤15/20，旧双小指低，至少五列",
    }
    for group, label in names.items():
        g = groups[group]
        for r in g["robust"][:2]:
            text.append(
                f"| {label} | {g['count']} | `{r['id']}` | {r['nominal']:.6f} | {r['maxRegretPercent']:.6f}% | {r['meanRegretPercent']:.6f}% | {r['wins']}/4096 | {r['worstRank']} |"
            )
    text += [
        "",
        "四列以上集合：只有 wsz4…9188（3014 点）及 wsx4…9175（1082 点）取到最低，9175 的最差名次为第二。五列集合：wsx5…9188 为 2750 点、vsplit5…9224 为 1346 点，两者的最差名次均为第二。旧 vsplit5…9210 在 4096 点都被这两个五列候选压过。",
        "",
        "M14 的 …9226、单普通声母移位 D1/M14/19 的 …9243 是另外的记忆取舍。各自在严格小集合中仅一个候选，零遗憾和 4096 次最低不构成稳定性证据。D1…9243 旧 lp≈9.053%，略越 9.05% 硬阈值，未偷偷放入双小指低集合。",
        "",
        "66 个样本旧新分 Pearson="
        + f"{groups['all']['pearson']:.6f}"
        + "、Spearman="
        + f"{groups['all']['spearman']:.6f}"
        + "；十个 M≤15/20 双小指低且四列以上样本 Spearman="
        + f"{groups['m15_both_4plus']['spearman']:.6f}"
        + "。存在明显换序，不能称为近乎正比例。",
        "",
        "## 当前 v7 的手指负担",
        "",
        "按最终标准路径逐轨频率加权统计，lp=Q/A/Z，rp=P；Shift 附加不计。下表峰值取五轨最大值。它是当前评测任务的按键分布，不是历史报告的旧四轨门禁。",
        "",
        "| 候选 | 当前 lp 峰值 | 当前 rp 峰值 |",
        "| --- | ---: | ---: |",
    ]
    for r in loads:
        text.append(
            f"| `{r['id']}` | {r['left'] * 100:.5f}% | {r['right'] * 100:.5f}% |"
        )
    text += [
        "",
        "特别是 wsz4…9188 当前右小指峰值约 6.34059%，出现在单字轨；wsx4…9175 约 4.74781%。所以若当前右小指低载是硬约束，优先保留 wsx4…9175；不能只看 wsz4…9188 的稳定分数。这里只对所列表单独复算负担，没有把 66 个布局全部按新人体工学口径重筛。",
        "",
        "## 分轨成本及换序",
        "",
        "| 候选 | 单字 ms | 二字词 ms | 三字词 ms | 四字词 ms | 五字以上 ms |",
        "| --- | ---: | ---: | ---: | ---: | ---: |",
    ]
    for id in (
        "CR-REF-7e650f7a4c",
        "wsz4_m15_bp_9188",
        "wsx4_m15_bp_9175",
        "wsx_edc_yhn_plm4_m15_bp_9180",
        "wsx4_m15_sfb_9182",
    ):
        text.append(
            f"| `{id}` | " + " | ".join(f"{v:.6f}" for v in by_id[id]["costs"]) + " |"
        )
    text += [
        "",
        "例如 wsz4…9188 相对 wsx4…9175：单字轨更低，四字词轨反而更高，长词轨更低。不是所有轨同向进步；五轨比例与四次幂、各布局重新竞争和选路共同影响排名。",
        "",
        "## 控制、原生抽查及限度",
        "",
        "生产冰雪莲道全部 366800 目标的编码／名次／加辅／成本结果与冻结输入哈希一致：`"
        + result["baselineAllOutcomesHash"]
        + "`；五轨成本与主分 9.12166341150788 复现。原冻结二进制、默认配置及生产八方案没有改动。",
        "",
        "原生查询使用隔离副本、空用户词典、关闭英数／固顶、保留均匀分页；每轨 64 个最高频及 64 个固定种子均匀样本。抽查不是全库最短路径证明。",
        "",
        "| 候选 | 单字核查／偏差 | 多字核查／偏差 |",
        "| --- | ---: | ---: |",
    ]
    for id in dict.fromkeys(a["id"] for a in audits):
        cells = []
        for kind in ("single", "word"):
            a = next((x for x in audits if x["id"] == id and x["kind"] == kind), None)
            cells.append(f"{a['cases']} / {len(a['mismatches'])}" if a else "待核查")
        text.append(f"| `{id}` | " + " | ".join(cells) + " |")
    text += [
        "",
        "已发现可迁移布局上的冻结预测余差：wsx4…9175 的「餐盒」预测 cnhli 首选，实际第三，cnhlii 才首选；wsx5…9188 对应为 cnhki 第三。属于『开合／开盒』在新增声母合并后参与候选历史的偏差，详见原生 observations 与 mismatch-diagnostic.json；本轮不改 v7 内核、不用少数答案回填全库分数。它提醒我们细小分差仍须后续扩大审计；不能将网格遗憾当成真实模型误差界。",
        "",
        f"本次完成 {sum(a['cases'] for a in audits)} 项原生终点／名次核查，偏差 {sum(len(a['mismatches']) for a in audits)} 项。"
        + (
            "四候选及两经典在 2×/3×/5×共 18 次全量 Rust 重算，与线性费用重聚合逐项一致。"
            if replay
            else "倍数全量重放待完成。"
        ),
        "",
        f"66 次评分内核合计约 {result['timing']['totalScoringSeconds']:.1f} 秒，最大记录峰值 {result['timing']['peakScoringMiB']:.1f} MiB；导出峰值约 1.34 GiB。任务串行，未展开 R11 全部候选菜单。执行耗时不是严格受控的性能基准。",
        "",
        "## 复现与文件",
        "",
        "依赖现有冻结 v7 输入及审计副本、benchmark 指定提交、Python NumPy 与原生 DLL；不调用 Mira。串行执行：",
        "",
        "```powershell",
        "just ckt61-samecol-2121-prepare",
        "just ckt61-samecol-2121-score",
        "just ckt61-samecol-2121-multipliers",
        "just ckt61-samecol-2121-audit wsz4_m15_bp_9188",
        "just ckt61-samecol-2121-audit wsx4_m15_bp_9175",
        "just ckt61-samecol-2121-audit wsx5_plm_m15_bp_9188",
        "just ckt61-samecol-2121-audit vsplit5_g8_m15_lowRpSfb_9224",
        "just ckt61-samecol-2121-audit free0_m15_bp_9160",
        "just ckt61-samecol-2121-report",
        "```",
        "",
        "全部分数及布局：scores.json；各严格子集、遗憾值与支配关系：sensitivity.json；完整 4096×66 网格：fee-grid.npz；原生抽查与指纹：native/<候选>/；规范化及原始提交数据：source/portfolio.json、frontier-original.json、report.md。所有输出留在忽略的 output/，不提交旧布局比较至 reports/。",
        "",
        "## 66 布局全表",
        "",
        "| 候选 | 族 | 列数 | M/Guard | 旧 5.2 | 当前 v7 | 旧 lp | 旧 rp |",
        "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    for r in sorted(rows, key=lambda t: t["sample"]["score"]):
        m, e = r["memory"], r["ergonomics"]
        text.append(
            f"| `{r['id']}` | {r.get('family') or '生产对照'} | {r['columns']} | {m['lower']}/{m['guard']} | {r['scores']['cktV52']:.6f} | {r['sample']['score']:.6f} | {e['leftPinkyPeak'] * 100:.4f}% | {e['rightPinkyPeak'] * 100:.4f}% |"
        )
    (OUT / "report.md").write_text("\n".join(text) + "\n", encoding="utf8")


if __name__ == "__main__":
    main()
