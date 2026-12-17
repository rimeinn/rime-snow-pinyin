"""留一语料检验词长权重；只检验按键代理，不声称校准了运动/认知毫秒。"""
import json
import hashlib
import sys
from pathlib import Path
import numpy as np

base = Path(sys.argv[1] if len(sys.argv) > 1 else "output/ckt-v6-long-production")
ids = ["sipin", "oc21-shape", "oc21-tone", "qingyun", "rc26-shape", "rc26-tone", "liandao", "huandao", "classic-shape", "classic-tone", "sbxh", "flypy"]
groups = ["original5500", "gsd", "pud", "hotel"]
summaries = {s: json.loads((base / f"{s}-summary.json").read_text(encoding="utf-8")) for s in ids}
assert len({s["sampleSha256"] for s in summaries.values()}) == 1, "语料摘要不一致"
assert len({s["definition"] for s in summaries.values()}) == 1, "优化口径不一致"
source_hashes = {s: hashlib.sha256((base / f"{s}-paths.jsonl").read_bytes()).hexdigest() for s in ids}
raw = {s: [json.loads(x) for x in (base / f"{s}-paths.jsonl").read_text(encoding="utf-8").splitlines() if x] for s in ids}
common = set.intersection(*[{(r["group"], r["index"]) for r in rows} for rows in raw.values()])
# Each block: token count, character count, actual physical key count, for lengths 1..4 and 5+.
blocks = {}
for scheme, rows in raw.items():
    for group in groups:
        block = np.zeros((5, 3), dtype=float)
        for row in rows:
            if row["group"] != group or (group, row["index"]) not in common:
                continue
            assert "".join(t["word"] for t in row["tokens"]) == row["text"]
            assert abs(sum(t["keyCost"] + t["separator"] for t in row["tokens"]) - row["keys"]) < 1e-9
            for t in row["tokens"]:
                length = len(t["word"])
                block[min(length, 5) - 1] += [1, length, t["keyCost"] + t["separator"]]
        assert block[:, 0].sum() > 0
        blocks[scheme, group] = block

def rank(values):
    # Average ranks for exact ties.
    a = np.asarray(values)
    return np.array([np.sum(a < v) + (np.sum(a == v) + 1) / 2 for v in a])

def spearman(a, b):
    return float(np.corrcoef(rank(a), rank(b))[0, 1])

candidates = {"1:3:1:1": [1, 3, 1, 1], "5:8:4:2": [5, 8, 4, 2], "3:4:2:1": [3, 4, 2, 1]}
folds = []
for heldout in groups:
    training = [g for g in groups if g != heldout]
    # Equal weight per scheme and per corpus; do not let the longest corpus or richest lexicon dominate.
    train_mix = np.mean([blocks[s, g][:, 0] / blocks[s, g][:, 0].sum() for s in ids for g in training], axis=0)
    trial_weights = {k: np.array(v, dtype=float) / sum(v) for k, v in candidates.items()}
    trial_weights["train-only-empirical"] = train_mix[:4] / train_mix[:4].sum()
    actual = np.array([blocks[s, heldout][:, 2].sum() / blocks[s, heldout][:, 1].sum() for s in ids])
    for name, weights in trial_weights.items():
        # Tail mass learned on training corpora, not silently discarded or folded into word4.
        mixture = np.r_[weights * (1 - train_mix[4]), train_mix[4]]
        predictions = []
        for scheme in ids:
            train = sum((blocks[scheme, g] for g in training), start=np.zeros((5, 3)))
            assert np.all(train[:, 0] > 0), "训练语料某词长缺样本，不能虚构成本"
            costs = train[:, 2] / train[:, 0]
            lengths = train[:, 1] / train[:, 0]
            predictions.append(float(mixture @ costs / (mixture @ lengths)))
        error = np.array(predictions) / actual - 1
        reference_index = ids.index("classic-shape")
        relative_predictions = np.array(predictions) / predictions[reference_index]
        relative_actual = actual / actual[reference_index]
        reference_error = relative_predictions / relative_actual - 1
        inverted = sum((predictions[i]-predictions[j])*(actual[i]-actual[j]) < 0 for i in range(len(ids)) for j in range(i))
        comparable = sum(actual[i] != actual[j] for i in range(len(ids)) for j in range(i))
        folds.append({"heldout": heldout, "weight": name, "weights1to4": weights.tolist(), "trainingTailTokenMass": float(train_mix[4]), "mape": float(np.mean(np.abs(error))), "maxAbsoluteRelativeError": float(np.max(np.abs(error))), "spearman": spearman(predictions, actual), "reference": "classic-shape", "referenceNormalizedMAPE": float(np.mean(np.abs(reference_error))), "rankInversions": int(inverted), "comparablePairs": int(comparable), "schemes": [{"id": s, "actual": float(a), "predicted": float(p), "relativeError": float(e)} for s, a, p, e in zip(ids, actual, predictions, error)]})

ratios = []
for (scheme, group), block in blocks.items():
    q = block[:4, 0] / block[:4, 0].sum()
    ratios.append({"scheme": scheme, "corpus": group, "tokenRatios1to4": q.tolist(), "fivePlusTokenMass": float(block[4, 0] / block[:, 0].sum()), "fivePlusCharacterMass": float(block[4, 1] / block[:, 1].sum()), "distanceToFixedRatios": {name: float(np.abs(q - np.array(w) / sum(w)).sum() / 2) for name, w in candidates.items()}})
out = {
    "sampleSha256": summaries[ids[0]]["sampleSha256"],
    "sourcePathsSha256": source_hashes,
    "contract": "ckt-v6-weight-domain-holdout-v1",
    "definition": "Common segments; leave one corpus out; training-only mixture and per-scheme mean costs; no heldout outcomes in predictions. Not unseen-layout validation. Physical keys, not calibrated CKT milliseconds.",
    "limitations": ["四组语料数量有限且非随机代表全中文", "词长类别由方案最优切分产生，具有内生性", "测试方案成本来自该方案其他语料，不证明未知布局泛化", "同源词典与同族方案相关，十二方案不是十二独立样本", "未校准运动、认知、学习、纠错成本", "语料内分段相关，未把逐段当独立总体样本", "比较使用共同覆盖片段，排除造成的偏差须另报"],
    "ratios": ratios, "folds": folds,
    "aggregate": {name: {"meanMAPE": float(np.mean([f["mape"] for f in folds if f["weight"] == name])), "worstMAPE": max(f["mape"] for f in folds if f["weight"] == name), "minimumSpearman": min(f["spearman"] for f in folds if f["weight"] == name), "meanReferenceNormalizedMAPE": float(np.mean([f["referenceNormalizedMAPE"] for f in folds if f["weight"] == name])), "worstRankInversions": max(f["rankInversions"] for f in folds if f["weight"] == name)} for name in [*candidates, "train-only-empirical"]},
}
(base / "ckt-v6-generality.json").write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(out["aggregate"]))
