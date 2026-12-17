"""Freeze this session's finite CKT frontier and prepare bounded cache compaction.

No deletion occurs here. The paired PowerShell command verifies every source,
then removes only the three explicitly named experiment directories' caches.
Published input/score files remain byte-for-byte unchanged.
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "output/ckt61-session-retained-20261208"
CATALOG = ROOT / "scripts/data/ckt61-toned-frontier-20261208.json"
SCOPES = [
    "output/ckt61-wsx4-local-v7",
    "output/ckt61-wsx4-deeper-v7",
    "output/ckt61-wsx4-fivefold-v7",
]
FROZEN = ROOT / "output/ckt61-pair-merge-v7"


def read(path):
    return json.loads(Path(path).read_text(encoding="utf8"))


def sha(path):
    h = hashlib.sha256()
    with Path(path).open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def write(path, value):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(
        json.dumps(value, ensure_ascii=False, indent=2) + "\n",
        encoding="utf8",
        newline="\n",
    )


def relative(path):
    return Path(path).resolve().relative_to(ROOT).as_posix()


def within(path, scopes=SCOPES):
    p = Path(path).resolve()
    if not any(
        p.is_relative_to((ROOT / s).resolve()) and p != (ROOT / s).resolve()
        for s in scopes
    ):
        raise ValueError(f"outside explicit cleanup scope: {p}")
    if p.is_symlink() or p.is_junction():
        raise ValueError(f"linked cleanup path: {p}")
    return p


def files_below(path):
    p = within(path)
    if p.is_file():
        return [p]
    files = []
    for folder, dirs, names in os.walk(p, followlinks=False):
        for name in dirs + names:
            item = Path(folder) / name
            if item.is_symlink() or item.is_junction():
                raise ValueError(f"linked descendant: {item}")
        files.extend(Path(folder) / n for n in names)
    return sorted(files)


def freeze_catalog():
    sources = []
    for capacity in ["2121", "2126"]:
        base = FROZEN / capacity
        if capacity == "2121":
            summaries = read(base / "frontier-policies/summary.json")["nominalRanking"]
            sources += [
                (
                    capacity,
                    r,
                    base / "word-policies.json"
                    if r["id"] == "wsx4_m15_bp_9175"
                    else base / "frontier-policies" / (r["id"] + ".json"),
                )
                for r in summaries
            ]
        else:
            summaries = read(base / "frontier-policies/summary.json")["nominalRanking"]
            sources += [
                (
                    capacity,
                    r,
                    base / "word-policies.json"
                    if r["id"] == "s8_qaz7_m15_rp34__er_to_0"
                    else base / "frontier-policies" / (r["id"] + ".json"),
                )
                for r in summaries
            ]
    for scope in SCOPES:
        for p in (ROOT / scope / "policies").glob("*.json"):
            if len(read(p)["rows"]) != 144:
                continue
            s = read(ROOT / scope / (p.stem + ".policy-audit.json"))
            sources.append(("2121", s, p))
    physical = {}
    for capacity in ["2121", "2126"]:
        for file in [
            FROZEN / capacity / "scores.json",
            FROZEN / capacity / "neighbors-scores.json",
        ]:
            if file.exists():
                for r in read(file)["records"]:
                    physical[r["id"]] = r
    # Twins' exact physical states are in the old finite-neighbor record.
    for r in read(ROOT / "output/ckt61-samecol-v7/neighbors-scores.json")["records"]:
        physical.setdefault(r["id"], r)
    for scope in SCOPES:
        for p in (ROOT / scope).glob("round*-scores.json"):
            for r in read(p)["records"]:
                physical[r["id"]] = r
    ergos = {}
    for scope in SCOPES:
        for p in (ROOT / scope).glob("*ergonomics*.json"):
            for r in read(p).get("rows", []):
                if "rightPinky" in r:
                    ergos[r["id"]] = r
    roles = {
        "wsx4_m15_bp_9175": "原 WSX 四列低记忆锚点；保留原生产对照",
        "wsz4_m15_bp_9188": "不同四列结构及较高右小指预算的性能对照",
        "free0_m15_bp_9160": "不锁四列的费用敏感性前沿；不冒充 WSX 同约束候选",
        "WSX4-LOCAL-85e178952e8f": "仅交换 k/p 的最小改动对照；部分独立费用情景仍非支配",
        "WSX4-LOCAL-50fac4d11695": "WSX 默认成本领先；k/p 对调并将 er 移入 EDC",
        "WSX4-LOCAL-cfc70e92d548": "er 移入 WSX 的费用敏感性取舍；部分独立费用情景仍非支配",
        "WSX4-LOCAL-8854da9bbba2": "n/v 联动低右小指锚点；后续高成本探索的基线",
        "WSX4-LOCAL-3adc870fdde4": "已发布 QR 型；低右小指条件下本轮 5× 领先",
        "WSX4-LOCAL-2f4d1e0e63fd": "PR 型；CKT 受 QR 支配，但右小指更低，保留人体工学取舍",
        "s8_qaz7_m15_rp34": "21×26 原 RP34 布局锚点",
        "s8_direct_kC_sP": "21×26 仅声母孪生的最小改动对照",
        "s8_direct_kC_sP__er_to_0": "21×26 同约束四终审候选中的默认成本领先",
        "s8_qaz7_m15_rp34__er_to_0": "已发布 21×26 ER；高倍率和多数扰动点领先",
    }
    rows = {}
    for capacity, summary, p in sources:
        d = read(p)
        id = d["id"]
        if id in rows:
            continue
        key = summary["robust"]["key"]
        selected = next(r for r in d["rows"] if r["key"] == key)
        state = physical.get(id, {})
        e = ergos.get(id)
        if e:
            right, left = e["rightPinky"], e["leftPinky"]
        elif capacity == "2121":
            right = state["ergonomics"]["rightPinkyPeak"]
            left = state["ergonomics"]["leftPinkyPeak"]
        else:
            right = summary.get("historicalRightPinkyPeak")
            left = (state.get("metrics") or {}).get("leftPinkyPeak")
        native = []
        for root in [*(ROOT / s for s in SCOPES), FROZEN / capacity]:
            folder = root / "native" / (id + "__policy-" + key.replace("/", "-"))
            if all((folder / (k + ".json")).exists() for k in ["single", "word"]):
                for kind in ["single", "word"]:
                    path = folder / (kind + ".json")
                    a = read(path)
                    native.append(
                        dict(
                            path=relative(path),
                            sha256=sha(path),
                            cases=len(a["cases"]),
                            mismatches=len(a["mismatches"]),
                            dllHash=a["dllHash"],
                        )
                    )
                break
        rows[id] = dict(
            id=id,
            capacity=[21, int(capacity[2:])],
            profile="21x" + capacity[2:] + "-toned",
            role=roles[id],
            memory=state.get("memory", d.get("memory")),
            state=state.get("state"),
            layout=state.get("layout", d.get("layout")),
            shapeKeysByMeaning="AVUIO" if capacity == "2121" else "AEUIO",
            toneKeysByTone="IVUAO" if capacity == "2121" else "IEUAO",
            toneDigitsByShapeMeaning="42310",
            q=d["references"]["q"],
            robust=summary["robust"],
            uniform=summary["uniform"],
            tracks=selected["tracks"],
            feeComponents=selected["feeComponents"],
            feeComponentOrder=selected["feeComponentOrder"],
            historicalRightPinkyPeak=right,
            historicalLeftPinkyPeak=left,
            ergonomicsContract="原 base99 四轨标准码筛选合同；不与 v7 五轨混用",
            fullPolicySource=dict(
                path=relative(p), sha256=sha(p), policies=len(d["rows"])
            ),
            nativeAudit=native,
        )
    assert set(rows) == set(roles), set(rows) ^ set(roles)
    frozen = read(FROZEN / "scores.json")
    references = {
        r["id"]: dict(
            tracks=r["sample"]["tracks"], feeComponents=r["sample"]["feeComponents"]
        )
        for r in frozen["rows"]
        if r["id"].startswith("classic-")
    }
    corpus = read(ROOT / "output/ckt61-pair-merge-v7/2121/scores.json")["records"][0][
        "sample"
    ]
    catalog = dict(
        version="ckt61-toned-session-frontier-20261208-v1",
        correction="pair-reading-merge",
        reference="经典键道／三拼，同口径同费用参数，五轨四次幂，各情景均值10",
        feeOrder=["firstAux", "secondAux", "thirdPlusAux", "selection", "scan", "page"],
        baseFees=[300, 300, 300, 600, 50, 300],
        multipliers=[1, 2, 3, 5],
        gridPoints=4096,
        auxiliaryCriterion="minimize maximum within-layout relative regret; tie break by mean relative regret",
        references=references,
        retainedLayouts=list(rows.values()),
        productionScores=[dict(id=r["id"], score=r["score"]) for r in frozen["rows"]],
        productionTargetComparisons=2934400,
        productionChangedTargets=877,
        productionAuditCases=151157,
        productionAuditNote="合并旧 v7 观察及改变端点，含复用；不是新增独立抽样数，不证明全库最短路径或未来布局全部正确",
        taskUniverse=dict(
            tasks=366800,
            tracks=[
                dict(length=i + 1, tasks=t["tasks"], mass=t["mass"])
                for i, t in enumerate(corpus["tracks"])
            ],
        ),
        searchScope="21×21 原66布局复评、21×26 原19代表复评；21×26 4个严格终审布局各扫144辅序；21×21 新局部搜索累计1540个物理布局。有限邻域与启发式筛选，不证明全局最优。",
        publishedQR=dict(
            benchmarkCommit="80cb619672b0dc0fb46dabc4dad5367786e7c7ae",
            id="T2121-WSX4-G8-M15-NV-QR",
            sourceId="WSX4-LOCAL-3adc870fdde4",
        ),
        compactStorage="output/ckt61-session-retained-20261208; retained source/score paths stay byte-identical; retired files restore through archive index",
    )
    write(CATALOG, catalog)
    # Compact historical ledger: unique physical layout plus its genuinely distinct
    # evaluated policies, without promoting all 1540 layouts into the active catalog.
    ledger = {}
    for scope in SCOPES:
        for p in (ROOT / scope).glob("round*-scores.json"):
            d = read(p)
            key = "/".join(d["policy"].values())
            for r in d["records"]:
                item = ledger.setdefault(
                    r["id"],
                    dict(
                        id=r["id"],
                        state=r["state"],
                        layout=r["layout"],
                        memory=r["memory"],
                        evaluations={},
                    ),
                )
                value = dict(
                    policy=d["policy"],
                    tracks=r["sample"]["tracks"],
                    feeComponents=r["sample"]["feeComponents"],
                    score=r["sample"]["score"],
                )
                if key in item["evaluations"]:
                    assert (
                        abs(value["score"] - item["evaluations"][key]["score"]) < 1e-10
                    )
                item["evaluations"][key] = value
    assert len(ledger) == 1540
    OUT.mkdir(parents=True, exist_ok=True)
    target = OUT / "retired-candidate-ledger.jsonl.gz"
    with target.open("wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", mtime=0) as f:
        for key in sorted(ledger):
            f.write(
                (
                    json.dumps(ledger[key], ensure_ascii=False, separators=(",", ":"))
                    + "\n"
                ).encode("utf8")
            )
    print(
        json.dumps(
            dict(
                stage="catalog",
                retainedLayouts=len(rows),
                deduplicatedHistoricalLayouts=len(ledger),
                ledgerBytes=target.stat().st_size,
            ),
            ensure_ascii=False,
        ),
        flush=True,
    )


def prepare():
    if (OUT / "cleanup-plan.json").exists():
        raise RuntimeError(
            "plan already exists; verify the existing plan instead of replacing its evidence"
        )
    freeze_catalog()
    targets = []
    for scope in SCOPES:
        base = ROOT / scope
        for p in base.glob("native/*"):
            for name in ["compiled", "single", "word"]:
                folder = p / name
                if folder.exists():
                    targets.append(
                        (
                            folder,
                            name != "compiled",
                            "exact sources archived; compiled cache is rebuildable",
                        )
                    )
        for p in base.iterdir():
            if not p.is_file():
                continue
            raw_log = p.name.startswith("round") and "ergonomics" not in p.name
            redundant = p.name in [
                "reranked.json",
                "shortlist.json",
                "paired-proxy-ranking.json",
                "round3-proxy-ranking.json",
                "legacy-words.json",
                "legacy-core.json",
                "legacy-source.json",
                "tokens.json",
            ]
            if raw_log or redundant:
                targets.append(
                    (
                        p,
                        True,
                        "exact raw checkpoint archived; candidate ledger deduplicated",
                    )
                )
        if (base / "__pycache__").exists():
            targets.append((base / "__pycache__", False, "rebuildable Python bytecode"))
    all_files, entries, stored = [], [], set()
    archive = OUT / "retired-evidence.zip"
    with zipfile.ZipFile(
        archive, "x", compression=zipfile.ZIP_DEFLATED, compresslevel=6
    ) as z:
        for target, preserve, reason in targets:
            files = files_below(target)
            items = []
            for p in files:
                h = sha(p)
                item = dict(
                    path=relative(p),
                    bytes=p.stat().st_size,
                    sha256=h,
                    archived=preserve,
                )
                if preserve:
                    item["archiveObject"] = "sha256/" + h
                    if h not in stored:
                        z.write(p, item["archiveObject"])
                        stored.add(h)
                items.append(item)
                all_files.append(item)
            entries.append(
                dict(
                    path=relative(target),
                    type="directory" if target.is_dir() else "file",
                    reason=reason,
                    files=items,
                )
            )
    index = dict(
        version=1,
        archive=relative(archive),
        archiveSha256=sha(archive),
        files=[r for r in all_files if r["archived"]],
    )
    write(OUT / "restore-index.json", index)
    source_files = []
    for scope in SCOPES:
        source_files += [p for p in (ROOT / scope).rglob("*") if p.is_file()]
    plan = dict(
        version=1,
        root=str(ROOT),
        allowedScopes=SCOPES,
        archive=relative(archive),
        archiveSha256=sha(archive),
        restoreIndex=relative(OUT / "restore-index.json"),
        restoreIndexSha256=sha(OUT / "restore-index.json"),
        retainedCatalog=relative(CATALOG),
        retainedCatalogSha256=sha(CATALOG),
        ledger=relative(OUT / "retired-candidate-ledger.jsonl.gz"),
        ledgerSha256=sha(OUT / "retired-candidate-ledger.jsonl.gz"),
        targetCount=len(entries),
        targetFiles=len(all_files),
        removableBytes=sum(r["bytes"] for r in all_files),
        archiveBytes=archive.stat().st_size,
        beforeBytes=sum(p.stat().st_size for p in source_files),
        archivedLogicalFiles=sum(r["archived"] for r in all_files),
        archivedUniqueFiles=len(stored),
        entries=entries,
    )
    write(OUT / "cleanup-plan.json", plan)
    verify_plan(True)
    print(
        json.dumps(
            {
                k: plan[k]
                for k in [
                    "targetCount",
                    "targetFiles",
                    "removableBytes",
                    "archiveBytes",
                    "archivedLogicalFiles",
                    "archivedUniqueFiles",
                ]
            }
        ),
        flush=True,
    )


def verify_plan(require_sources):
    plan = read(OUT / "cleanup-plan.json")
    assert Path(plan["root"]).resolve() == ROOT
    assert plan["allowedScopes"] == SCOPES
    if "preDeletionPlanSha256" in plan:
        assert sha(OUT / "pre-deletion-plan.json") == plan["preDeletionPlanSha256"]
        original = OUT / "pre-normalization-catalog.json"
        assert sha(original) == plan["preNormalizationCatalogSha256"]
        assert read(original) == read(CATALOG), "catalog normalization changed data"
    for file_key, hash_key in [
        ("archive", "archiveSha256"),
        ("restoreIndex", "restoreIndexSha256"),
        ("retainedCatalog", "retainedCatalogSha256"),
        ("ledger", "ledgerSha256"),
    ]:
        assert sha(ROOT / plan[file_key]) == plan[hash_key], file_key
    with zipfile.ZipFile(ROOT / plan["archive"]) as z:
        assert z.testzip() is None
        seen = set()
        for entry in plan["entries"]:
            target = within(ROOT / entry["path"])
            if require_sources:
                assert {relative(p) for p in files_below(target)} == {
                    r["path"] for r in entry["files"]
                }
            for item in entry["files"]:
                if require_sources:
                    p = within(ROOT / item["path"])
                    assert (
                        p.stat().st_size == item["bytes"] and sha(p) == item["sha256"]
                    ), item["path"]
                if item["archived"] and item["sha256"] not in seen:
                    assert (
                        hashlib.sha256(z.read(item["archiveObject"])).hexdigest()
                        == item["sha256"]
                    )
                    seen.add(item["sha256"])
    print(
        json.dumps(
            dict(
                stage="verified",
                requireSources=require_sources,
                targets=plan["targetCount"],
            )
        ),
        flush=True,
    )


def receipt():
    verify_plan(False)
    plan = read(OUT / "cleanup-plan.json")
    assert all(not (ROOT / e["path"]).exists() for e in plan["entries"]), (
        "cleanup is not complete"
    )
    after = sum(
        p.stat().st_size
        for scope in SCOPES
        for p in (ROOT / scope).rglob("*")
        if p.is_file()
    )
    compact_bytes = sum(
        p.stat().st_size
        for p in OUT.iterdir()
        if p.is_file() and p.name != "cleanup-receipt.json"
    )
    result = dict(
        version=1,
        scope=SCOPES,
        retainedLayouts=13,
        retiredHistoricalLayouts=1540,
        cleanupPlanSha256=sha(OUT / "cleanup-plan.json"),
        preDeletionPlanSha256=plan.get("preDeletionPlanSha256"),
        beforeBytes=plan["beforeBytes"],
        afterOriginalDirectoriesBytes=after,
        removedBytes=plan["removableBytes"],
        archiveBytes=plan["archiveBytes"],
        ledgerBytes=(ROOT / plan["ledger"]).stat().st_size,
        compactEvidenceBytes=compact_bytes,
        netFreedBytesExcludingReceipt=plan["beforeBytes"] - after - compact_bytes,
        deletedTargets=plan["targetCount"],
        archivedLogicalFiles=plan["archivedLogicalFiles"],
        archivedUniqueFiles=plan["archivedUniqueFiles"],
        preservedPublishedSources=True,
        untouchedFrozenInputs=True,
        untouchedR11HistoricalSchemes=True,
        storage=str(OUT),
        archiveSha256=plan["archiveSha256"],
        restoreIndexSha256=plan["restoreIndexSha256"],
        retainedCatalogSha256=sha(CATALOG),
    )
    write(OUT / "cleanup-receipt.json", result)
    write(ROOT / "docs/ckt61-session-20261208-cleanup.json", result)
    print(json.dumps(result, ensure_ascii=False), flush=True)


def restore(prefix):
    # Restore a named retired path, preserving its exact bytes. Never overwrite.
    assert prefix, "provide an original relative file or directory path"
    index = read(OUT / "restore-index.json")
    assert sha(ROOT / index["archive"]) == index["archiveSha256"]
    items = [
        r
        for r in index["files"]
        if r["path"] == prefix or r["path"].startswith(prefix.rstrip("/") + "/")
    ]
    assert items, "no archived path matches this prefix"
    with zipfile.ZipFile(ROOT / index["archive"]) as z:
        for item in items:
            p = within(ROOT / item["path"])
            if p.exists():
                assert sha(p) == item["sha256"], f"conflicting existing file: {p}"
                continue
            raw = z.read(item["archiveObject"])
            assert hashlib.sha256(raw).hexdigest() == item["sha256"]
            p.parent.mkdir(parents=True, exist_ok=True)
            with p.open("xb") as f:
                f.write(raw)
    print(
        json.dumps(dict(stage="restored", files=len(items), prefix=prefix)), flush=True
    )


def verify_catalog():
    """Reprice the retained sufficient statistics independently of the scorer."""
    catalog = read(CATALOG)
    assert len(catalog["retainedLayouts"]) == 13
    assert len({r["id"] for r in catalog["retainedLayouts"]}) == 13
    references = list(catalog["references"].values())
    count = 0
    for row in catalog["retainedLayouts"]:
        assert row["state"] and row["layout"]
        shape, tone = row["shapeKeysByMeaning"], row["toneKeysByTone"]
        assert "".join(str((tone.index(k) + 1) % 5) for k in shape) == "42310"
        assert abs(sum(row["q"]) - 1) < 1e-12
        source = ROOT / row["fullPolicySource"]["path"]
        assert sha(source) == row["fullPolicySource"]["sha256"]
        policies = read(source)["rows"]
        assert len(policies) == len({p["key"] for p in policies}) == 144
        selected = next(p for p in policies if p["key"] == row["robust"]["key"])
        assert selected["tracks"] == row["tracks"]
        assert selected["feeComponents"] == row["feeComponents"]
        for audit in row["nativeAudit"]:
            path = ROOT / audit["path"]
            assert sha(path) == audit["sha256"]
            actual = read(path)
            assert len(actual["cases"]) == audit["cases"] and not actual["mismatches"]
        for sample in [row, *references]:
            for track, components in zip(
                sample["tracks"], sample["feeComponents"], strict=True
            ):
                fee = sum(
                    a * b for a, b in zip(catalog["baseFees"], components, strict=True)
                )
                assert abs(fee - track["cognitive"]) <= max(0.01, abs(fee) * 1e-12)
        for factor in catalog["multipliers"]:

            def costs(sample):
                return [
                    (t["motor"] + factor * t["cognitive"]) / t["mass"]
                    for t in sample["tracks"]
                ]

            refs = [costs(r) for r in references]
            base = [(a + b) / 2 for a, b in zip(*refs, strict=True)]

            def raw(values):
                return (
                    sum(
                        q * (c / b) ** 4
                        for q, c, b in zip(row["q"], values, base, strict=True)
                    )
                    ** 0.25
                )

            denominator = sum(raw(ref) for ref in refs) / 2
            score = 10 * raw(costs(row)) / denominator
            assert abs(score - row["uniform"][str(factor)]) < 1e-10, (
                row["id"],
                factor,
                score,
            )
            count += 1
    print(
        json.dumps(dict(stage="catalog-verified", layouts=13, repricedScores=count)),
        flush=True,
    )


if __name__ == "__main__":
    os.chdir(ROOT)
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "action",
        choices=[
            "prepare",
            "verify-plan",
            "verify-archive",
            "verify-catalog",
            "receipt",
            "restore",
        ],
    )
    parser.add_argument("prefix", nargs="?")
    args = parser.parse_args()
    if args.action == "prepare":
        prepare()
    elif args.action == "verify-plan":
        verify_plan(True)
    elif args.action == "verify-archive":
        verify_plan(False)
    elif args.action == "receipt":
        receipt()
    elif args.action == "restore":
        restore(args.prefix)
    elif args.action == "verify-catalog":
        verify_catalog()
