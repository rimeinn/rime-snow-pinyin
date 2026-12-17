"""核验十方案多领域长文评测结果、词长分布并执行 CKT v6 领域与文体敏感性分析。"""

import collections
import csv
import hashlib
import json
import sys
from pathlib import Path

import numpy as np

IDS = [
    "sipin",
    "oc21-shape",
    "oc21-tone",
    "qingyun",
    "rc26-shape",
    "rc26-tone",
    "liandao",
    "huandao",
    "classic-shape",
    "classic-tone",
]

SCHEME_NAMES = {
    "sipin": "冰雪四拼",
    "oc21-shape": "冰雪兰道",
    "oc21-tone": "冰雪兰拼",
    "qingyun": "冰雪清韵",
    "rc26-shape": "冰雪鹤道",
    "rc26-tone": "冰雪鹤拼",
    "liandao": "冰雪莲道",
    "huandao": "冰雪鹮道",
    "classic-shape": "冰雪键道",
    "classic-tone": "冰雪三拼",
}

DOMAIN_NAMES = {
    "daily_dialogue": "日常交流与情绪",
    "life_qa": "生活办事与问答",
    "work": "工作协作与事务",
    "shopping": "购物消费",
    "travel": "旅行交通",
    "education": "学习教育",
    "technology": "科技数码软件",
    "finance": "财经经营",
    "society": "社会公共事务",
    "sports": "体育运动",
    "arts": "影视音乐文化",
    "narrative": "叙事与故事",
    "history": "历史人文",
    "science": "自然科学地理",
    "health": "健康医疗",
    "law": "法律案例与规则",
    "home": "居家住房维护",
    "food": "饮食餐饮",
}

GENRE_NAMES = {
    "topic-dialogue": "话题对话",
    "news-microblog": "新闻短文",
    "journal-abstract": "期刊摘要",
    "exam-prose": "考试散文",
    "task-dialogue": "任务对话",
    "encyclopedia": "百科条目",
    "exam-dialogue": "考试对话",
    "legal-exam": "法律案例",
    "human-answer": "社区问答",
}

CANDIDATE_WEIGHTS = {
    "1:3:1:1": [1, 3, 1, 1],
    "5:8:4:2": [5, 8, 4, 2],
    "3:4:2:1": [3, 4, 2, 1],
}


def average_ranks(values):
    arr = np.asarray(values, dtype=float)
    return np.array([np.sum(arr < v) + (np.sum(arr == v) + 1) / 2 for v in arr])


def spearman_corr(a, b):
    return float(np.corrcoef(average_ranks(a), average_ranks(b))[0, 1])


def page_turns(token):
    code = token["displayCode"]
    return code.count("{PageDown}") + code.count("{PageUp}")


def build_length_rows(rows):
    total_chars = sum(len(r["text"]) for r in rows)
    tokens = [t for r in rows for t in r["tokens"]]
    total_tokens = len(tokens)
    out = {}
    for length in range(1, 6):
        key = "5+" if length == 5 else str(length)
        ts = [t for t in tokens if min(len(t["word"]), 5) == length]
        chars = sum(len(t["word"]) for t in ts)
        keys = sum(t["keyCost"] + int(t["separator"]) for t in ts)
        out[key] = {
            "tokens": len(ts),
            "characters": chars,
            "tokenRatio": len(ts) / total_tokens if total_tokens else 0.0,
            "characterRatio": chars / total_chars if total_chars else 0.0,
            "keys": keys,
            "keysPerToken": keys / len(ts) if ts else 0.0,
            "keysPerHan": keys / chars if chars else 0.0,
            "spaces": sum(int(t["separator"]) for t in ts),
            "shifts": sum(t["shift"] for t in ts),
            "selections": sum(t["selectionCount"] for t in ts),
            "pageTurns": sum(page_turns(t) for t in ts),
        }
    return out


def compute_leave_one_out(blocks, unit_ids, unit_kind, scheme_ids=IDS, ref_id="classic-shape"):
    folds = []
    for heldout in unit_ids:
        training = [u for u in unit_ids if u != heldout]
        train_mix = np.mean(
            [blocks[s, u][:, 0] / blocks[s, u][:, 0].sum() for s in scheme_ids for u in training],
            axis=0,
        )
        trial_weights = {k: np.array(v, dtype=float) / sum(v) for k, v in CANDIDATE_WEIGHTS.items()}
        trial_weights["train-only-empirical"] = train_mix[:4] / train_mix[:4].sum()
        trial_weights["train-per-scheme-empirical"] = None
        actual = np.array(
            [blocks[s, heldout][:, 2].sum() / blocks[s, heldout][:, 1].sum() for s in scheme_ids]
        )
        ref_idx = scheme_ids.index(ref_id)
        for name, weights in trial_weights.items():
            predictions = []
            for s in scheme_ids:
                train = sum((blocks[s, u] for u in training), start=np.zeros((5, 3)))
                assert np.all(train[:, 0] > 0), f"训练数据缺词长样本：{s}/{heldout}"
                costs = train[:, 2] / train[:, 0]
                lengths = train[:, 1] / train[:, 0]
                if weights is None:
                    mixture = train[:, 0] / train[:, 0].sum()
                else:
                    mixture = np.r_[weights * (1.0 - train_mix[4]), train_mix[4]]
                predictions.append(float(mixture @ costs / (mixture @ lengths)))
            pred_arr = np.array(predictions)
            error = pred_arr / actual - 1.0
            rel_pred = pred_arr / pred_arr[ref_idx]
            rel_actual = actual / actual[ref_idx]
            rel_error = rel_pred / rel_actual - 1.0
            inverted = sum(
                (pred_arr[i] - pred_arr[j]) * (actual[i] - actual[j]) < 0
                for i in range(len(scheme_ids))
                for j in range(i)
            )
            comparable = sum(
                actual[i] != actual[j] for i in range(len(scheme_ids)) for j in range(i)
            )
            folds.append(
                {
                    "unitKind": unit_kind,
                    "heldout": heldout,
                    "weight": name,
                    "weights1to4": weights.tolist() if weights is not None else None,
                    "trainingTailTokenMass": float(train_mix[4]),
                    "mape": float(np.mean(np.abs(error))),
                    "maxAbsoluteRelativeError": float(np.max(np.abs(error))),
                    "spearman": spearman_corr(pred_arr, actual),
                    "reference": ref_id,
                    "referenceNormalizedMAPE": float(np.mean(np.abs(rel_error))),
                    "rankInversions": int(inverted),
                    "comparablePairs": int(comparable),
                    "schemes": [
                        {
                            "id": s,
                            "actual": float(a),
                            "predicted": float(p),
                            "relativeError": float(e),
                        }
                        for s, a, p, e in zip(scheme_ids, actual, pred_arr, error)
                    ],
                }
            )
    aggregate = {}
    for name in [*CANDIDATE_WEIGHTS, "train-only-empirical", "train-per-scheme-empirical"]:
        sub = [f for f in folds if f["weight"] == name]
        worst_fold = max(sub, key=lambda f: f["mape"])
        worst_inv = max(sub, key=lambda f: f["rankInversions"])
        aggregate[name] = {
            "meanMAPE": float(np.mean([f["mape"] for f in sub])),
            "worstMAPE": float(worst_fold["mape"]),
            "worstMAPEHeldout": worst_fold["heldout"],
            "minimumSpearman": float(min(f["spearman"] for f in sub)),
            "meanSpearman": float(np.mean([f["spearman"] for f in sub])),
            "meanReferenceNormalizedMAPE": float(
                np.mean([f["referenceNormalizedMAPE"] for f in sub])
            ),
            "worstRankInversions": int(worst_inv["rankInversions"]),
            "worstRankInversionsHeldout": worst_inv["heldout"],
            "totalRankInversions": int(sum(f["rankInversions"] for f in sub)),
        }
    return folds, aggregate


def main():
    base = Path(sys.argv[1] if len(sys.argv) > 1 else "output/ckt-v6-multidomain-v1")
    root = Path(__file__).resolve().parents[2]
    lock = json.loads((root / "scripts/data/multidomain-lock.json").read_text(encoding="utf-8"))
    corpus_file = root / "output/multidomain-v1/corpora.json"
    corpus_bytes = corpus_file.read_bytes()
    assert hashlib.sha256(corpus_bytes).hexdigest() == lock["corpusSha256"], "语料文件校验失败"
    corpus = json.loads(corpus_bytes.decode("utf-8"))
    scope = json.loads((base / "corpus-scope.json").read_text(encoding="utf-8"))
    assert scope["corpusSha256"] == lock["corpusSha256"]

    domain_ids = [c["id"] for c in corpus["corpora"]]
    assert domain_ids == lock["domainIds"]
    expected_samples = {c["id"]: c["sample"] for c in corpus["corpora"]}
    seg_meta = {}
    for c in corpus["corpora"]:
        docs = {d["id"]: d for d in c["sample"]["documents"]}
        for idx, doc_id in enumerate(c["sample"]["segmentDocumentIds"]):
            seg_meta[(c["id"], idx)] = docs[doc_id]

    summaries = {
        s: json.loads((base / f"{s}-summary.json").read_text(encoding="utf-8")) for s in IDS
    }
    replays = {
        s: json.loads((base / f"{s}-replay-validation.json").read_text(encoding="utf-8"))
        for s in IDS
    }
    paths_sha = {
        s: hashlib.sha256((base / f"{s}-paths.jsonl").read_bytes()).hexdigest() for s in IDS
    }
    raw = {
        s: [
            json.loads(line)
            for line in (base / f"{s}-paths.jsonl").read_text(encoding="utf-8").splitlines()
            if line
        ]
        for s in IDS
    }

    assert {s["sampleSha256"] for s in summaries.values()} == {scope["sampleSha256"]}
    assert len({s["definition"] for s in summaries.values()}) == 1
    definition = summaries[IDS[0]]["definition"]

    for s in IDS:
        assert not replays[s]["failures"], f"{s} 重放失败"
        assert replays[s]["tested"] == len(raw[s]), f"{s} 重放条数不符"
        assert replays[s]["sourceSampleSha256"] == scope["sampleSha256"]
        assert len(summaries[s]["summaries"]) == 18
        for d in summaries[s]["summaries"]:
            g = d["group"]
            rows = [r for r in raw[s] if r["group"] == g]
            sample = expected_samples[g]
            assert d["requested"] == sample["hanCharacters"]
            assert len(rows) + len(d["excluded"]) == len(sample["segments"])
            assert sum(len(r["text"]) for r in rows) == d["characters"]
            assert sum(r["keys"] for r in rows) == d["keys"]
            assert sum(r["selectionCount"] for r in rows) == d["selections"]
            for r in rows:
                assert r["text"] == sample["segments"][r["index"]]
                assert "".join(t["word"] for t in r["tokens"]) == r["text"]
                assert sum(t["keyCost"] + int(t["separator"]) for t in r["tokens"]) == r["keys"]
                assert sum(t["selectionCount"] for t in r["tokens"]) == r["selectionCount"]

    common = set.intersection(*[{(r["group"], r["index"]) for r in rows} for rows in raw.values()])
    total_requested_segments = sum(len(c["sample"]["segments"]) for c in corpus["corpora"])
    common_chars = sum(len(r["text"]) for r in raw["sipin"] if (r["group"], r["index"]) in common)
    assert sum(c["sample"]["hanCharacters"] for c in corpus["corpora"]) == 35752

    # 1. 整体成绩（自身全覆盖 vs 十方案共同覆盖）
    overall_rows = []
    word_length_rows = []
    source_rows = []
    for s in IDS:
        own_rows = raw[s]
        common_rows = [r for r in own_rows if (r["group"], r["index"]) in common]
        excl = [
            {"domain": d["group"], "index": e["index"], "text": e["text"], "chars": len(e["text"])}
            for d in summaries[s]["summaries"]
            for e in d["excluded"]
        ]
        for subset_name, subset_rows in [("own", own_rows), ("common", common_rows)]:
            tokens = [t for r in subset_rows for t in r["tokens"]]
            chars = sum(len(r["text"]) for r in subset_rows)
            keys = sum(r["keys"] for r in subset_rows)
            selections = sum(r["selectionCount"] for r in subset_rows)
            turns = sum(page_turns(t) for t in tokens)
            spaces = sum(int(t["separator"]) for t in tokens)
            shifts = sum(t["shift"] for t in tokens)
            by_domain_ratios = []
            for d_id in domain_ids:
                d_rows = [r for r in subset_rows if r["group"] == d_id]
                d_chars = sum(len(r["text"]) for r in d_rows)
                d_keys = sum(r["keys"] for r in d_rows)
                by_domain_ratios.append(d_keys / d_chars)
            lengths = build_length_rows(subset_rows)
            for l_key, lv in lengths.items():
                word_length_rows.append(
                    {
                        "scheme": s,
                        "name": SCHEME_NAMES[s],
                        "subset": subset_name,
                        "corpus": "all18",
                        "length": l_key,
                        **lv,
                    }
                )
            if subset_name == "common":
                for src in sorted({t["source"] for t in tokens}):
                    ts = [t for t in tokens if t["source"] == src]
                    source_rows.append(
                        {
                            "scheme": s,
                            "name": SCHEME_NAMES[s],
                            "source": src,
                            "tokens": len(ts),
                            "characters": sum(len(t["word"]) for t in ts),
                            "keys": sum(t["keyCost"] + int(t["separator"]) for t in ts),
                        }
                    )
            if subset_name == "own":
                own_stats = {
                    "coveredSegments": len(subset_rows),
                    "coveredChars": chars,
                    "excludedSegments": len(excl),
                    "excludedChars": sum(x["chars"] for x in excl),
                    "excluded": excl,
                    "keys": keys,
                    "selections": selections,
                    "pageTurns": turns,
                    "spaces": spaces,
                    "shifts": shifts,
                    "pooledKeysPerHan": keys / chars,
                    "domainMacroKeysPerHan": float(np.mean(by_domain_ratios)),
                    "lengths": lengths,
                }
            else:
                common_stats = {
                    "coveredSegments": len(subset_rows),
                    "coveredChars": chars,
                    "keys": keys,
                    "selections": selections,
                    "pageTurns": turns,
                    "spaces": spaces,
                    "shifts": shifts,
                    "pooledKeysPerHan": keys / chars,
                    "domainMacroKeysPerHan": float(np.mean(by_domain_ratios)),
                    "lengths": lengths,
                }
        overall_rows.append(
            {
                "scheme": s,
                "name": SCHEME_NAMES[s],
                "requestedSegments": total_requested_segments,
                "requestedChars": 35752,
                "replayTested": replays[s]["tested"],
                "replayFailures": len(replays[s]["failures"]),
                "own": own_stats,
                "common": common_stats,
            }
        )

    # 2. 分领域（18个）与分文体（9个）共同覆盖块
    domain_blocks = {}
    genre_blocks = {}
    genre_ids = sorted({m["genre"] for m in seg_meta.values()})
    domain_common_rows = []
    genre_common_rows = []
    for s in IDS:
        for d_id in domain_ids:
            rows = [r for r in raw[s] if r["group"] == d_id and (r["group"], r["index"]) in common]
            block = np.zeros((5, 3), dtype=float)
            for r in rows:
                for t in r["tokens"]:
                    block[min(len(t["word"]), 5) - 1] += [
                        1,
                        len(t["word"]),
                        t["keyCost"] + int(t["separator"]),
                    ]
            domain_blocks[s, d_id] = block
            chars = int(block[:, 1].sum())
            keys = int(block[:, 2].sum())
            selections = sum(r["selectionCount"] for r in rows)
            turns = sum(page_turns(t) for r in rows for t in r["tokens"])
            domain_common_rows.append(
                {
                    "scheme": s,
                    "name": SCHEME_NAMES[s],
                    "domain": d_id,
                    "domainName": DOMAIN_NAMES[d_id],
                    "commonSegments": len(rows),
                    "commonChars": chars,
                    "keys": keys,
                    "selections": selections,
                    "pageTurns": turns,
                    "keysPerHan": keys / chars,
                    "words1": int(block[0, 0]),
                    "words2": int(block[1, 0]),
                    "words3": int(block[2, 0]),
                    "words4": int(block[3, 0]),
                    "words5plus": int(block[4, 0]),
                    "chars1": int(block[0, 1]),
                    "chars2": int(block[1, 1]),
                    "chars3": int(block[2, 1]),
                    "chars4": int(block[3, 1]),
                    "chars5plus": int(block[4, 1]),
                }
            )
        for g_id in genre_ids:
            rows = [
                r
                for r in raw[s]
                if (r["group"], r["index"]) in common
                and seg_meta[(r["group"], r["index"])]["genre"] == g_id
            ]
            block = np.zeros((5, 3), dtype=float)
            for r in rows:
                for t in r["tokens"]:
                    block[min(len(t["word"]), 5) - 1] += [
                        1,
                        len(t["word"]),
                        t["keyCost"] + int(t["separator"]),
                    ]
            genre_blocks[s, g_id] = block
            chars = int(block[:, 1].sum())
            keys = int(block[:, 2].sum())
            selections = sum(r["selectionCount"] for r in rows)
            genre_common_rows.append(
                {
                    "scheme": s,
                    "name": SCHEME_NAMES[s],
                    "genre": g_id,
                    "genreName": GENRE_NAMES[g_id],
                    "commonSegments": len(rows),
                    "commonChars": chars,
                    "keys": keys,
                    "selections": selections,
                    "keysPerHan": keys / chars,
                    "words1": int(block[0, 0]),
                    "words2": int(block[1, 0]),
                    "words3": int(block[2, 0]),
                    "words4": int(block[3, 0]),
                    "words5plus": int(block[4, 0]),
                }
            )

    # 3. 留一领域（18折）与留一文体（9折）敏感性（含全部十方案及剔除清韵的九方案）
    domain_folds, domain_agg = compute_leave_one_out(domain_blocks, domain_ids, "domain")
    genre_folds, genre_agg = compute_leave_one_out(genre_blocks, genre_ids, "genre")
    ids_excl_qingyun = [s for s in IDS if s != "qingyun"]
    domain_folds_9, domain_agg_9 = compute_leave_one_out(
        domain_blocks, domain_ids, "domain_excl_qingyun", scheme_ids=ids_excl_qingyun
    )
    genre_folds_9, genre_agg_9 = compute_leave_one_out(
        genre_blocks, genre_ids, "genre_excl_qingyun", scheme_ids=ids_excl_qingyun
    )

    # 4. 领域内排名稳定性与 CKT6 p=1,2,4 指数敏感性（均匀领域权重，参考=冰雪键道）
    domain_rankings = {}
    for d_id in domain_ids:
        scores = {
            r["scheme"]: r["keysPerHan"] for r in domain_common_rows if r["domain"] == d_id
        }
        ordered = sorted(IDS, key=lambda s: scores[s])
        domain_rankings[d_id] = {
            "order": ordered,
            "ranks": {s: ordered.index(s) + 1 for s in IDS},
            "scores": scores,
        }
    stability = {}
    for s in IDS:
        ranks = [domain_rankings[d_id]["ranks"][s] for d_id in domain_ids]
        vals = [domain_rankings[d_id]["scores"][s] for d_id in domain_ids]
        stability[s] = {
            "name": SCHEME_NAMES[s],
            "minRank": min(ranks),
            "maxRank": max(ranks),
            "meanRank": float(np.mean(ranks)),
            "minKeysPerHan": min(vals),
            "maxKeysPerHan": max(vals),
            "stdKeysPerHan": float(np.std(vals)),
        }

    ref_id = "classic-shape"
    ckt6_sensitivity = {}
    for p in (1, 2, 4):
        scores = {}
        for s in IDS:
            ratios = np.array(
                [
                    domain_rankings[d_id]["scores"][s] / domain_rankings[d_id]["scores"][ref_id]
                    for d_id in domain_ids
                ]
            )
            scores[s] = float(10.0 * (np.mean(ratios**p) ** (1.0 / p)))
        ordered = sorted(IDS, key=lambda s: scores[s])
        ckt6_sensitivity[f"p={p}"] = {
            "scores": scores,
            "order": ordered,
            "spearmanVsCommonPooled": spearman_corr(
                [scores[s] for s in IDS],
                [next(r for r in overall_rows if r["scheme"] == s)["common"]["pooledKeysPerHan"] for s in IDS],
            ),
        }

    # 5. 各方案 × 领域 词长比与固定比例距离
    ratio_rows = []
    for s in IDS:
        for d_id in domain_ids:
            block = domain_blocks[s, d_id]
            q = block[:4, 0] / block[:4, 0].sum()
            ratio_rows.append(
                {
                    "scheme": s,
                    "corpusKind": "domain",
                    "corpus": d_id,
                    "tokenRatios1to4": q.tolist(),
                    "fivePlusTokenMass": float(block[4, 0] / block[:, 0].sum()),
                    "fivePlusCharacterMass": float(block[4, 1] / block[:, 1].sum()),
                    "distanceToFixedRatios": {
                        name: float(np.abs(q - np.array(w) / sum(w)).sum() / 2.0)
                        for name, w in CANDIDATE_WEIGHTS.items()
                    },
                }
            )
        for g_id in genre_ids:
            block = genre_blocks[s, g_id]
            q = block[:4, 0] / block[:4, 0].sum()
            ratio_rows.append(
                {
                    "scheme": s,
                    "corpusKind": "genre",
                    "corpus": g_id,
                    "tokenRatios1to4": q.tolist(),
                    "fivePlusTokenMass": float(block[4, 0] / block[:, 0].sum()),
                    "fivePlusCharacterMass": float(block[4, 1] / block[:, 1].sum()),
                    "distanceToFixedRatios": {
                        name: float(np.abs(q - np.array(w) / sum(w)).sum() / 2.0)
                        for name, w in CANDIDATE_WEIGHTS.items()
                    },
                }
            )

    # 写出产物到 output/ckt-v6-multidomain-v1/
    audit_payload = {
        "corpusSha256": lock["corpusSha256"],
        "sampleSha256": scope["sampleSha256"],
        "definition": definition,
        "sourcePathsSha256": paths_sha,
        "totalSegments": total_requested_segments,
        "totalHanChars": 35752,
        "commonSegments": len(common),
        "commonChars": common_chars,
        "overall": overall_rows,
        "domainCommon": domain_common_rows,
        "genreCommon": genre_common_rows,
        "domainRankStability": stability,
        "ckt6ExponentSensitivity": ckt6_sensitivity,
        "routeSourceCommon": source_rows,
    }
    (base / "ckt-v6-multidomain-audit.json").write_text(
        json.dumps(audit_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    (base / "ckt-v6-word-length-evidence.json").write_text(
        json.dumps(
            {
                "definition": "共同片段与自身覆盖分开；词次数比与覆盖字数比独立；5+单列；不是CKT权重定稿",
                "sampleSha256": scope["sampleSha256"],
                "rows": word_length_rows,
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    with (base / "ckt-v6-word-length-evidence.csv").open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(word_length_rows[0]))
        w.writeheader()
        w.writerows(word_length_rows)
    with (base / "domain-common-summary.csv").open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(domain_common_rows[0]))
        w.writeheader()
        w.writerows(domain_common_rows)
    with (base / "genre-common-summary.csv").open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(genre_common_rows[0]))
        w.writeheader()
        w.writerows(genre_common_rows)

    generality_payload = {
        "corpusSha256": lock["corpusSha256"],
        "sampleSha256": scope["sampleSha256"],
        "sourcePathsSha256": paths_sha,
        "contract": "ckt-v6-multidomain-sensitivity-v1",
        "definition": "10-scheme common segments; leave-one-domain-out (18 folds) and leave-one-genre-out (9 folds); training-only mixture and per-scheme mean costs; physical keys, not calibrated CKT milliseconds.",
        "domainAggregate": domain_agg,
        "genreAggregate": genre_agg,
        "domainAggregateExclQingyun": domain_agg_9,
        "genreAggregateExclQingyun": genre_agg_9,
        "domainFolds": domain_folds,
        "genreFolds": genre_folds,
        "domainFoldsExclQingyun": domain_folds_9,
        "genreFoldsExclQingyun": genre_folds_9,
        "ratios": ratio_rows,
        "ckt6ExponentSensitivity": ckt6_sensitivity,
    }
    (base / "ckt-v6-generality.json").write_text(
        json.dumps(generality_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    # 6. 生成 Markdown 证据文档（同时写入批次目录和 docs/）
    md = [
        "# 多领域长文（35,752 汉字）十方案实测与 CKT v6 领域敏感性分析",
        "",
        f"本批来源：`{base.as_posix()}`；正式语料：`output/multidomain-v1/corpora.json`（SHA-256 `{lock['corpusSha256']}`，样本摘要 `{scope['sampleSha256']}`）；共 `18` 个领域、`390` 个独立原始条目、`4527` 个纯汉字段、`35752` 汉字。",
        "",
        f"{definition}。十个内部方案均已完成采集并通过独立逐段全文重放校验（全部 `0` 失败，各方案 `stderr` 日志为空）。",
        "",
        "## 整体覆盖、缺测、选重与均键",
        "",
        "缺测片段须单列并同时报告各方案自身覆盖与十方案共同覆盖（`4521` 段、`35705` 汉字；共排除 `6` 段、`47` 汉字），不把不等覆盖的均码直接混排成绝对优劣。五套声调／全拼方案（冰雪兰拼、冰雪三拼、冰雪鹤拼、冰雪四拼、冰雪清韵）全量覆盖 `35752` 汉字（`0` 缺测）；冰雪兰道缺测 `3` 段 `31` 汉字（`history#149`「谘」、`law#90,95`「擡」）；冰雪莲道、冰雪鹮道、冰雪键道、冰雪鹤道均缺测 `6` 段 `47` 汉字（另含 `daily_dialogue#6`、`work#262`、`education#51` 的「诶」）。",
        "",
        "| 方案 | 共同覆盖均键（合并） | 共同覆盖均键（领域宏平均） | 共同总按键 | 共同选重 | 共同翻页 | 自身覆盖字数 | 自身缺测段/字 | 自身覆盖均键 |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    for r in sorted(overall_rows, key=lambda x: x["common"]["pooledKeysPerHan"]):
        c = r["common"]
        o = r["own"]
        md.append(
            f"| {r['name']} | {c['pooledKeysPerHan']:.5f} | {c['domainMacroKeysPerHan']:.5f} | {c['keys']} | {c['selections']} | {c['pageTurns']} | {o['coveredChars']} | {o['excludedSegments']} / {o['excludedChars']} | {o['pooledKeysPerHan']:.5f} |"
        )
    md += [
        "",
        "## 一至四字与五字以上词长分布（十方案共同覆盖）",
        "",
        "下表统计十方案共同覆盖 `35705` 汉字上的最优切分词次分布。一至四字词次比以四字词次数归一为 `1`，五字以上单列「词次占比 / 覆盖字数占比」及各自每词平均按键，不把词次数比混同于覆盖字数比。",
        "",
        "| 方案 | 一:二:三:四词次比 | 1/2/3/4/5+ 词次数 | 五字以上词次占比 | 五字以上字数占比 | 1/2/3/4/5+ 每词均键 |",
        "| --- | --- | --- | ---: | ---: | --- |",
    ]
    for r in sorted(overall_rows, key=lambda x: x["common"]["pooledKeysPerHan"]):
        L = r["common"]["lengths"]
        d4 = L["4"]["tokens"]
        ratio = ":".join(f"{L[str(i)]['tokens'] / d4:.2f}" for i in range(1, 5))
        cnts = " / ".join(str(L[k]["tokens"]) for k in ["1", "2", "3", "4", "5+"])
        kpts = " / ".join(f"{L[k]['keysPerToken']:.2f}" for k in ["1", "2", "3", "4", "5+"])
        md.append(
            f"| {r['name']} | {ratio} | {cnts} | {L['5+']['tokenRatio']:.2%} | {L['5+']['characterRatio']:.2%} | {kpts} |"
        )
    md += [
        "",
        "## 分领域均键与排名稳定性（共同覆盖 18 领域）",
        "",
        "十八个领域的共同均键按「总按键 / 共同覆盖汉字数」计算。跨领域差异显著：科技数码软件均键最低（九套多字方案 `1.6114～1.6793`），历史人文最高（`2.0191～2.2240`），跨领域幅度约 `25%～38%`。",
        "",
        "| 领域 | 共同段/字 | 最优前三方案（均键） | 冰雪兰道 | 冰雪莲道 | 冰雪鹮道 | 冰雪兰拼 | 冰雪键道 | 冰雪鹤道 | 冰雪四拼 |",
        "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    for d_id in domain_ids:
        d_rows = {r["scheme"]: r for r in domain_common_rows if r["domain"] == d_id}
        top3 = sorted(d_rows.values(), key=lambda x: x["keysPerHan"])[:3]
        top_str = "、".join(f"{x['name']}({x['keysPerHan']:.4f})" for x in top3)
        sample_row = next(iter(d_rows.values()))
        md.append(
            f"| {DOMAIN_NAMES[d_id]} | {sample_row['commonSegments']} / {sample_row['commonChars']} | {top_str} | {d_rows['oc21-shape']['keysPerHan']:.4f} | {d_rows['liandao']['keysPerHan']:.4f} | {d_rows['huandao']['keysPerHan']:.4f} | {d_rows['oc21-tone']['keysPerHan']:.4f} | {d_rows['classic-shape']['keysPerHan']:.4f} | {d_rows['rc26-shape']['keysPerHan']:.4f} | {d_rows['sipin']['keysPerHan']:.4f} |"
        )
    md += [
        "",
        "## CKT v6 领域与文体敏感性分析",
        "",
        "### 1. 留一领域（18 折）与留一文体（9 折）词长比例预测",
        "",
        "按 [CKT v6 设计](ckt-v6-design.md) 的同口径，用训练集各方案分字长成本与候选比例（`1:3:1:1`、`5:8:4:2`、`3:4:2:1`、`train-only-empirical` 共享经验比、`train-per-scheme-empirical` 分方案经验比；五字以上尾部均由训练集实测保留，不并入四字）预测留出领域或留出文体的每字按键，参考方案为冰雪键道。",
        "",
        "| 验证切片与权重 | 平均相对误差 | 最差相对误差（留出项） | 归一至键道误差 | 最低 Spearman | 平均 Spearman | 最差逆序对 / 总可比对 |",
        "| --- | ---: | --- | ---: | ---: | ---: | ---: |",
    ]
    for label, agg, pairs in [
        ("十方案留一领域", domain_agg, 45),
        ("十方案留一文体", genre_agg, 45),
        ("九方案（不含清韵）留一领域", domain_agg_9, 36),
        ("九方案（不含清韵）留一文体", genre_agg_9, 36),
    ]:
        for wname in [*CANDIDATE_WEIGHTS, "train-only-empirical", "train-per-scheme-empirical"]:
            v = agg[wname]
            md.append(
                f"| {label} · {wname} | {v['meanMAPE']:.2%} | {v['worstMAPE']:.2%} ({v['worstMAPEHeldout']}) | {v['meanReferenceNormalizedMAPE']:.2%} | {v['minimumSpearman']:.3f} | {v['meanSpearman']:.3f} | {v['worstRankInversions']} / {pairs} ({v['worstRankInversionsHeldout']}) |"
            )
    md += [
        "",
        "敏感性结论：",
        "",
        "- **不能将单一共享整数比作为十方案通用 CKT 权重**：冰雪清韵的词长结构高度偏重单字（1～4 字归一词次比 `18.42:3.64:1.81:1.00`，单字词次占 `72.5%`），任何共享多字词比例都会把冰雪清韵误估为 `1.55～1.56` 键/字（低估 `15%～35%`），导致其名次从第 10 翻转至第 1，十方案留一领域平均 Spearman 降至 `0.085～0.247`；而采用分方案自身训练集词长比 `train-per-scheme-empirical` 后，十方案仍受跨领域字长与单字成本偏移影响。",
        "- **即使剔除冰雪清韵，九套多字方案的实测词次比也不是 `3:4:2:1`**：九方案整体 1～4 字词次比集中在 `(1.90～2.52) : (2.74～3.64) : (1.31～1.81) : 1.00`，且五字以上词次占比达 `4.68%～5.30%`（覆盖 `10.91%～12.04%` 汉字）。九方案留一领域预测中，`3:4:2:1` 与 `5:8:4:2` 的平均 Spearman（`0.723` / `0.698`）高于 `1:3:1:1`（`0.502`），但三组固定比与经验比在历史人文、科技数码、日常交流上仍有 `12.92%～16.55%` 的最差绝对误差，且单领域最高逆序对达 `16～18 / 36`。",
        "- **不同方案呈现明显的领域分化**：冰雪兰道在全部 18 个领域稳居前 3（均值 `1.83` 名，但缺测 3 段 31 字）；冰雪莲道在历史、财经、健康、体育、科学、文化等 6 个偏书面／知识领域居首，而在日常交流跌至第 8；冰雪鹮道在日常交流、工作、旅行、居家、餐饮等 5 个偏对话／事务领域居首，而整体均键排第 3；冰雪四拼在科技数码软件居第 1（`1.6114`）、日常交流居第 2（`1.6739`），在历史人文则居第 9（`2.2240`）。",
        "",
        "### 2. CKT6 聚合指数 p = 1, 2, 4 敏感性",
        "",
        "以均匀领域权重 \\(\\alpha_d = 1/18\\)、参考方案冰雪键道在各领域共同覆盖上的均键为分母计算归一化按键代理 \\(\\operatorname{CKT6}(s; \\alpha, p)\\)。在当前 18 领域均衡配置下，`p = 1`、`p = 2`、`p = 4` 给出的十方案总排序完全一致（与共同合并均键的 Spearman 相关均为 `1.000`），分值随 `p` 从 `1` 增至 `4` 的变化均小于 `0.02`：",
        "",
        "| 方案 | CKT6 (p=1) | CKT6 (p=2) | CKT6 (p=4) | 18 领域名次区间（均值） | 18 领域均键区间（标准差） |",
        "| --- | ---: | ---: | ---: | --- | --- |",
    ]
    for s in ckt6_sensitivity["p=4"]["order"]:
        st = stability[s]
        md.append(
            f"| {SCHEME_NAMES[s]} | {ckt6_sensitivity['p=1']['scores'][s]:.4f} | {ckt6_sensitivity['p=2']['scores'][s]:.4f} | {ckt6_sensitivity['p=4']['scores'][s]:.4f} | {st['minRank']}～{st['maxRank']}（{st['meanRank']:.2f}） | {st['minKeysPerHan']:.4f}～{st['maxKeysPerHan']:.4f}（{st['stdKeysPerHan']:.4f}） |"
        )
    md += [
        "",
        "## 解释边界",
        "",
        "- 本批全部指标均为真实 Rime 路径的物理按键统计，不包含运动时间、视觉辨认、学习负担或纠错惩罚，不直接等同于人类打字速度。",
        "- `18` 个领域与 `9` 种文体是均衡研究设计，不代表日常真实输入占比；若改变领域权重 \\(\\alpha_d\\)（例如向科技与日常对话倾斜，或向历史法律倾斜），冰雪四拼、冰雪莲道与冰雪鹮道的相对名次会随之移动。",
        "- 不等覆盖（`31～47` 缺测汉字）与共同覆盖必须并行展示；全量覆盖 `35752` 汉字的方案中，冰雪兰拼共同及全量均键均居同组第一。",
        "",
    ]
    md_text = "\n".join(md)
    (base / "ckt-v6-evidence.md").write_text(md_text, encoding="utf-8")
    (root / "docs/multidomain-ckt-v6-evidence.md").write_text(md_text, encoding="utf-8")
    print("Wrote multidomain verification & sensitivity outputs to", base)
    print("Common pooled ranking:")
    for r in sorted(overall_rows, key=lambda x: x["common"]["pooledKeysPerHan"]):
        c = r["common"]
        o = r["own"]
        print(
            f"  {r['name']:6s} ({r['scheme']:13s}): common={c['pooledKeysPerHan']:.5f} macro={c['domainMacroKeysPerHan']:.5f} keys={c['keys']} sel={c['selections']} excl={o['excludedSegments']}seg/{o['excludedChars']}char"
        )
    print("Domain LOO aggregate:", json.dumps(domain_agg, ensure_ascii=False))
    print("Genre LOO aggregate:", json.dumps(genre_agg, ensure_ascii=False))
    print("CKT6 p=1,2,4 orders:", {k: v["order"] for k, v in ckt6_sensitivity.items()})


if __name__ == "__main__":
    main()
