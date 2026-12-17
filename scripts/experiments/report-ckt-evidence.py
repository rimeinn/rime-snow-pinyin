"""从已验证的同批结果生成可审阅文字表；不自动发布、不将按键冒充时间。"""
import json
import hashlib
import sys
from pathlib import Path

base = Path(sys.argv[1])
summary = json.loads((base / "summary.json").read_text(encoding="utf-8"))
evidence = json.loads((base / "ckt-v6-word-length-evidence.json").read_text(encoding="utf-8"))
generality = json.loads((base / "ckt-v6-generality.json").read_text(encoding="utf-8"))
results = summary["results"]
assert len(results) == 12
assert "真实边界" in summary["definition"]
assert {r["sampleSha256"] for r in results} == {evidence["sampleSha256"]}
assert generality["sampleSha256"] == evidence["sampleSha256"]
for result in results:
    assert hashlib.sha256((base / f'{result["id"]}-paths.jsonl').read_bytes()).hexdigest() == generality["sourcePathsSha256"][result["id"]], "权重分析的路径来源已变化"
for result in results:
    if result["id"] == "flypy":
        continue
    for suffix in ["replay-validation", "mixed-replay-validation"]:
        audit = json.loads((base / f'{result["id"]}-{suffix}.json').read_text(encoding="utf-8"))
        assert audit["tested"] > 0 and not audit["failures"], result["id"]
        if suffix == "replay-validation":
            assert audit["sourceSampleSha256"] == evidence["sampleSha256"]

lines = ["# 十二方案长文与 CKT v6 权重证据", "", f'本批来源：`{base.as_posix()}`；语料摘要：`{evidence["sampleSha256"]}`。', "", summary["definition"] + "。小鹤为官方码表模型，其他十一套已逐段回放；本表比较物理按键，不表示输入速度。", "", "## 共同片段排名", "", "| 方案 | 5500同流程均键 | 3万字均键 | 3万字共同覆盖 | 各自缺测字数 | 选重 | 翻页 |", "| --- | ---: | ---: | ---: | ---: | ---: | ---: |"]
for r in sorted(results, key=lambda r: r["common"]["average"]):
    lines.append(f'| {r["name"]} | {r["common5500"]["average"]:.5f} | {r["common"]["average"]:.5f} | {r["common"]["characters"]} | {36235-r["all"]["characters"]} | {r["common"]["selections"]} | {r["common"]["pageTurns"]} |')
lines += ["", "纯汉字段按标点分界并计段末确认，不能直接与包含标点的正式5500总键数相减。排除量按完整缺测片段中的字数计，并非缺字种数。", "", "## 一至四字词次数比", "", "比例按四字词次数归一为1，不是覆盖字数比，不进行强制整数拟合。五字以上另列；不存在四字词时不计算此比例。", ""]
for corpus, title in [("original5500", "原5500"), ("long36235", "36,235字")]:
    lines += [f"### {title}", "", "| 方案 | 一:二:三:四 | 五字以上词次占比 | 五字以上字数占比 |", "| --- | --- | ---: | ---: |"]
    for r in results:
        selected = [x for x in evidence["rows"] if x["scheme"] == r["name"] and x["corpus"] == corpus]
        by_length = {x["length"]: x for x in selected}
        denominator = by_length["4"]["tokens"]
        ratio = ":".join(f'{by_length[str(i)]["tokens"]/denominator:.2f}' for i in range(1, 5)) if denominator else "无四字样本"
        tail = by_length["5+"]
        lines.append(f'| {r["name"]} | {ratio} | {tail["token_ratio"]:.2%} | {tail["character_ratio"]:.2%} |')
    lines.append("")
lines += ["## 留一语料预测", "", "| 训练权重 | 平均相对绝对误差 | 最差领域误差 | 归一到键道后的误差 | 最低排名相关 | 最多逆序对 |", "| --- | ---: | ---: | ---: | ---: | ---: |"]
for name, value in generality["aggregate"].items():
    lines.append(f'| {name} | {value["meanMAPE"]:.2%} | {value["worstMAPE"]:.2%} | {value["meanReferenceNormalizedMAPE"]:.2%} | {value["minimumSpearman"]:.3f} | {value["worstRankInversions"]} |')
lines += ["", "这是已知方案在其他语料上的预测验证；不是新布局预测，也不是人的速度实验。十二套方案相关，不能当作十二个独立样本。误差及逆序对须结合具体领域审阅，不能只按平均误差挑一个整数比并宣布普适。", "", "## 解释边界", "", "- 最优切分依赖词库、简码、固顶和优化目标；观察到的比例是方案与语料共同产生的结果。", "- 翻页和选重成本已在路径表示中计入，但当前候选枚举范围有限；翻页次数为零不代表所有字词永远无需翻页。", "- 单字静态顶功与长文真实后继边界是两种不同口径，不能直接混合平均。", "- 单字实验分配与本批生产配置需统一快照后才能合成总分。", "- 运动与认知毫秒模型尚未由本轮按键证据校准；CKT公式与适用范围见 `docs/ckt-v6-design.md`。", ""]
target = base / "ckt-v6-evidence.md"
target.write_text("\n".join(lines), encoding="utf-8")
print(target)
