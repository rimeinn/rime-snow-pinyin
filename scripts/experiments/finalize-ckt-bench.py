"""显式 --publish 才提交推送；两阶段分别核验、提交、验证双端远程。"""
import argparse
import hashlib
import json
import re
import shutil
import subprocess
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("directory", type=Path)
parser.add_argument("--publish", action="store_true")
args = parser.parse_args()
base = args.directory.resolve()
root = Path(__file__).resolve().parents[2]
remotes = ["git@git-swap-github-chenzhu-xie:ChenZhu-Xie/rime-snow-pinyin.git", "git@git-swap-gitee-more-14-different:xie-chenzhu/rime-snow-pinyin.git"]

def run(*argv):
    subprocess.run(argv, cwd=root, check=True)

def git(*argv):
    return subprocess.check_output(["git", *argv], cwd=root).decode("utf-8").strip()

def load(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))

def state(stage, **extra):
    (base / "publication.json").write_text(json.dumps({"stage": stage, **extra}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

def publish(message, allowed):
    assert git("branch", "--show-current") == "main", "分支已变化，停止自动发布"
    assert not git("diff", "--cached", "--name-only"), "已有暂存改动，停止自动发布"
    changed = git("-c", "core.quotepath=false", "diff", "--name-only").splitlines()
    untracked = git("-c", "core.quotepath=false", "ls-files", "--others", "--exclude-standard").splitlines()
    files = sorted(set(changed + untracked))
    assert all(allowed(p) for p in files), f"存在本阶段以外改动，停止自动发布：{[p for p in files if not allowed(p)]}"
    run("git", "diff", "--check")
    if not args.publish:
        state("review-only", files=files)
        return False
    run("git", "swap", "auto")
    if files:
        run("git", "add", "--", *files)
        run("git", "commit", "-m", message)
    run("git", "swap", "auto")
    run("git", "push", "origin", "main")
    head = git("rev-parse", "HEAD")
    for remote in remotes:
        assert git("ls-remote", remote, "refs/heads/main").split()[0] == head, f"远程提交不一致：{remote}"
    state("pushed", commit=head, message=message)
    return True

try:
    state("validating")
    run("bun", "scripts/experiments/benchmark-long-inputs.ts", str(base))
    run("bun", "scripts/experiments/summarize-long-corpus.ts", str(base))
    summary = load(base / "summary.json")
    assert len(summary["results"]) == 12
    assert "真实边界" in summary["definition"]
    for r in summary["results"]:
        if r["id"] == "flypy":
            continue
        replay = load(base / f'{r["id"]}-replay-validation.json')
        count = len((base / f'{r["id"]}-paths.jsonl').read_text(encoding="utf-8").splitlines())
        assert replay["tested"] == count and not replay["failures"]
        assert replay["sourceSampleSha256"] == r["sampleSha256"]
        mixed = load(base / f'{r["id"]}-mixed-replay-validation.json')
        source = root / "output/benchmark-replays" / ("sbxh.json" if r["id"] == "sbxh" else "internal.json")
        assert mixed["tested"] > 0 and not mixed["failures"]
        assert mixed["sourceSha256"] == hashlib.sha256(source.read_bytes()).hexdigest()
    run("python", "scripts/experiments/analyze-ckt-long.py", str(base))
    run("python", "scripts/experiments/plot-ckt-long.py", str(base))
    chart_paths = []
    for name in ["long-key-cost", "long-word-length-ratios"]:
        for extension in ["png", "svg"]:
            target = f"docs/benchmark-{name}.{extension}"
            shutil.copyfile(base / "charts" / f"{name}.{extension}", root / target)
            chart_paths.append(target)
    (root / "docs/long-corpus-current.md").write_text((base / "summary.md").read_text(encoding="utf-8") + "\n\n本批十一套 Rime 方案全部通过独立汉字段及正式混合文本回放；小鹤为官方码表模型。明细保存在 `" + base.as_posix() + "`，不把纯汉字段与含标点总计混合比较。\n\n![共同片段均键](benchmark-long-key-cost.png)\n\n![词次数与覆盖字数比例](benchmark-long-word-length-ratios.png)\n", encoding="utf-8")
    allowed_bench = lambda p: p == "docs/long-corpus-current.md" or p in chart_paths or bool(re.fullmatch(r"docs/benchmark-[a-z0-9-]+-5500-keyboard-heat\.svg", p)) or (p.startswith("reports/") and any(s in p for s in ["5000", "5500", "500字", "十篇五百字", "十一场景"]))
    if publish("bench: 核验十二方案5500与36235字真实路径并更新报告", allowed_bench):
        state("analyzing-ckt")
        run("python", "scripts/experiments/check-ckt-weight-generality.py", str(base))
        run("python", "scripts/experiments/audit-ckt-corpus-overlap.py", str(base))
        run("python", "scripts/experiments/report-ckt-evidence.py", str(base))
        evidence = (base / "ckt-v6-evidence.md").read_text(encoding="utf-8")
        evidence += "\n计算公式、参考口径及未校准的时间模型边界见 [CKT v6 方法](ckt-v6-design.md)。本次完成按键证据分析；整数比的统计检验不等同于人类输入速度校准，也不证明未知布局的泛化。\n"
        (root / "docs/ckt-v6-evidence.md").write_text(evidence, encoding="utf-8")
        publish("research: 发布CKT v6词长权重跨语料验证与适用边界", lambda p: p == "docs/ckt-v6-evidence.md")
        state("complete", commit=git("rev-parse", "HEAD"))
except Exception as error:
    state("failed", error=str(error))
    raise
