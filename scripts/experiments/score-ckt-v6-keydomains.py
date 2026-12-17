"""CKT6-K draft: offline, common-coverage, dual-profile production scoring."""
import argparse
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
GROUPS = {
    "21x21": ["oc21-shape", "oc21-tone", "liandao", "classic-shape", "classic-tone"],
    "21x26": ["rc26-shape", "rc26-tone", "huandao"],
}
NAMES = dict(zip(sum(GROUPS.values(), []), [
    "冰雪兰道", "冰雪兰拼", "冰雪莲道", "冰雪键道", "冰雪三拼",
    "冰雪鹤道", "冰雪鹤拼", "冰雪鹮道",
]))
REFS = ["classic-shape", "classic-tone"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=ROOT / "output/ckt-v6-multidomain-v1")
    parser.add_argument("--output", type=Path, default=ROOT / "output/ckt-v6-keydomains-v1")
    args = parser.parse_args()
    hashes = {}

    def read(name):
        raw = (args.input / name).read_bytes()
        hashes[name] = hashlib.sha256(raw).hexdigest()
        return raw.decode("utf-8")

    scope = json.loads(read("corpus-scope.json"))
    corpus_raw = (ROOT / "output/multidomain-v1/corpora.json").read_bytes()
    assert hashlib.sha256(corpus_raw).hexdigest() == scope["corpusSha256"]
    corpus = json.loads(corpus_raw)
    expected = {(c["id"], i): t for c in corpus["corpora"]
                for i, t in enumerate(c["sample"]["segments"])}
    data = {}
    for scheme in NAMES:
        rows = [json.loads(line) for line in read(f"{scheme}-paths.jsonl").splitlines()]
        replay = json.loads(read(f"{scheme}-replay-validation.json"))
        summary = json.loads(read(f"{scheme}-summary.json"))
        assert replay["sourceSampleSha256"] == summary["sampleSha256"] == scope["sampleSha256"]
        assert replay["tested"] == len(rows) and not replay["failures"]
        keyed = {(r["group"], r["index"]): r for r in rows}
        assert len(keyed) == len(rows)
        for key, row in keyed.items():
            assert row["text"] == expected[key]
            assert "".join(t["word"] for t in row["tokens"]) == row["text"]
            assert sum(t["keyCost"] + int(t["separator"]) for t in row["tokens"]) == row["keys"]
            assert sum(row["counts"]["frequencies"].values()) == row["keys"]
        data[scheme] = keyed
    common = set.intersection(*(set(rows) for rows in data.values()))
    stats = {}
    for scheme, rows in data.items():
        n, h, k = [0]*5, [0]*5, [0]*5
        for key in sorted(common):
            for t in rows[key]["tokens"]:
                length = len(t["word"])
                j = min(length, 5)-1
                n[j] += 1
                h[j] += length
                k[j] += t["keyCost"] + int(t["separator"])
        assert all(n)
        stats[scheme] = dict(counts=n, han=h, keys=k,
                             q=[v/sum(n) for v in n],
                             meanKeys=[v/c for v, c in zip(k, n)],
                             meanLengths=[v/c for v, c in zip(h, n)],
                             actual=sum(k)/sum(h),
                             excludedSegments=len(expected)-len(rows),
                             excludedHan=sum(len(t) for key,t in expected.items() if key not in rows))
    profiles = {}
    for group, members in GROUPS.items():
        q = [sum(stats[s]["q"][i] for s in members)/len(members) for i in range(5)]
        costs = {s: sum(w*k for w,k in zip(q, st["meanKeys"])) /
                 sum(w*l for w,l in zip(q, st["meanLengths"])) for s,st in stats.items()}
        baseline = sum(costs[s] for s in REFS)/2
        scores = {s: 10*c/baseline for s,c in costs.items()}
        assert abs(sum(scores[s] for s in REFS)/2-10) < 1e-12
        profiles[group] = dict(q=q, baseline=baseline, costs=costs, scores=scores)
    actual_base = sum(stats[s]["actual"] for s in REFS)/2
    result = dict(contract="CKT6-K/keydomain-draft-1", scope=scope,
                  sourceHashes=hashes, commonSegments=len(common),
                  commonHan=sum(len(expected[key]) for key in common),
                  profiles=profiles, stats=stats,
                  actualScores={s:10*st["actual"]/actual_base for s,st in stats.items()})
    args.output.mkdir(parents=True, exist_ok=True)
    (args.output/"scores.json").write_text(json.dumps(result,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    lines = ["# CKT v6 按键代理初评", "", "由 `bun` 采集的冻结生产路径离线复算；本脚本不运行 Rime。分数越低越好，每列的生产冰雪键道、冰雪三拼分数平均恒为 10。固定比例列是条件重加权，不是同词集的新布局预测。", "",
             "| 方案 | 键域 | 21×21 比例 | 21×26 比例 | 自身切分实测 | 原始缺测段／字 |",
             "| --- | --- | ---: | ---: | ---: | ---: |"]
    for group,members in GROUPS.items():
        for s in members:
            st=stats[s]
            lines.append(f"| {NAMES[s]} | {group} | {profiles['21x21']['scores'][s]:.4f} | {profiles['21x26']['scores'][s]:.4f} | {result['actualScores'][s]:.4f} | {st['excludedSegments']}／{st['excludedHan']} |")
    lines += ["", f"共同覆盖：{len(common)} 段、{result['commonHan']} 汉字。", "",
              "五字以上使用各方案实测平均长度，不记为固定五字。包含所有已枚举合法短路径与实际确认费用；尚未证明枚举穷尽。样本内校准，不作为留出验证。"]
    (args.output/"scores.md").write_text("\n".join(lines)+"\n",encoding="utf-8")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
