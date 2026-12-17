"""迁移未改查询语义的原始观测；仅保留不使用连接配置的四套完成结果。"""
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys

source, target = map(lambda value: Path(value).resolve(), sys.argv[1:3])
assert source != target and not target.exists(), "必须使用新的输出目录"
load = lambda path: json.loads(path.read_text(encoding="utf-8"))
sha = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
manifest = load(source / "production-inputs.json")
baseline = source / "generator-before-terminal-pruning.ts"
generator = Path("scripts/generate_full_benchmark_reports.ts").resolve()
before = baseline.read_text(encoding="utf-8")
after = generator.read_text(encoding="utf-8")
stripped = after.replace('import { terminalConnectorDominated } from "./lib/terminal-connector-pruning";\n', '', 1)
stripped, count = re.subn(r'\t+// BEGIN terminal connector pruning\n.*?\t+// END terminal connector pruning\n', '', stripped, flags=re.S)
assert count == 1 and stripped == before, "生成器存在剪枝之外的改动"
for path, expected in manifest["files"].items():
    actual = baseline if Path(path).resolve() == generator else Path(path)
    assert sha(actual) == expected, f"原始输入变化：{path}"
base = load(source / "query-audit-hedao-base.json")
opt = load(source / "query-audit-hedao-opt.json")
integrated = load(source / "query-audit-hedao-integrated.json")
for key in ["snapshotSha256", "missingInput", "partialFrontierSha256"]:
    assert base[key] and base[key] == opt[key], f"离线剪枝对照失败：{key}"
    assert opt[key] == integrated[key], f"集成剪枝对照失败：{key}"
assert opt["uniqueCallbackInputs"] == integrated["uniqueCallbackInputs"]
assert opt["uniqueCallbackInputs"] < base["uniqueCallbackInputs"]
subprocess.run(["bun", "scripts/experiments/benchmark-long-inputs.ts", str(target)], check=True)
new_manifest = load(target / "production-inputs.json")
assert set(new_manifest["files"]) == set(manifest["files"]) | {str(Path("scripts/lib/terminal-connector-pruning.ts").resolve())}, "出现未审计的新输入"
copied = {}
for directory in ["cache", "compiled"]:
    if not (source / directory).exists():
        continue
    shutil.copytree(source / directory, target / directory)
    for path in (source / directory).rglob("*"):
        if path.is_file():
            relative = path.relative_to(source)
            digest = sha(path)
            assert sha(target / relative) == digest, f"复制不一致：{relative}"
            copied[str(relative)] = digest
configs = load(Path("config/connector-trial.json"))["schemas"]
ids = {"sipin":"snow_sipin", "oc21-shape":"snow_landao", "oc21-tone":"snow_lanpin", "qingyun":"snow_qingyun"}
for id, schema in ids.items():
    assert schema not in configs, "有连接配置的方案必须重新生成结果"
    replay = load(source / f"{id}-replay-validation.json")
    assert replay["tested"] > 0 and not replay["failures"]
    summary = load(source / f"{id}-summary.json")
    assert replay["sourceSampleSha256"] == summary["sampleSha256"]
    summary["evidence"]["terminalPruningMigration"] = {"source": str(source), "originalSummarySha256":sha(source / f"{id}-summary.json"), "reason":"schema has no connector configuration"}
    summary["evidence"]["cache"] = str(target / Path(summary["evidence"]["cache"]).relative_to(source))
    (target / f"{id}-summary.json").write_text(json.dumps(summary,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    for suffix in ["paths.jsonl","paths.tsv","replay-validation.json"]:
        shutil.copy2(source / f"{id}-{suffix}",target / f"{id}-{suffix}")
for name in ["external-inputs.json"]:
    if (source / name).exists():
        shutil.copy2(source / name,target / name)
(target / "migration.json").write_text(json.dumps({"source":str(source),"generatorBeforeSha256":sha(baseline),"generatorAfterSha256":sha(generator),"helperSha256":sha(Path("scripts/lib/terminal-connector-pruning.ts")),"completedIds":list(ids),"copiedFiles":copied,"partialAudit":opt},ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
print(f"迁移完成：{len(copied)} 个缓存/编译文件逐一校验；4 套不受影响结果保留；其余重新生成")
