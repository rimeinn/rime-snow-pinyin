"""Inventory production shortcut overlap, weighted by frozen repository frequencies.

Static fixed-table eligibility and corpus-bounded observed paths are separate.
No Rime execution; absence from observed paths never proves unavailability.
"""
import argparse
import collections
import csv
import hashlib
import json
import math
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
GROUPS = {
    "21x21": ["oc21-shape", "oc21-tone", "liandao", "classic-shape", "classic-tone"],
    "21x26": ["rc26-shape", "rc26-tone", "huandao"],
}
FILES = dict(zip(sum(GROUPS.values(), []), [
    "landao", "lanpin", "liandao", "jiandao", "sanpin", "hedao", "hepin", "huandao",
]))
SPECIAL = {"结构略码", "尾字键", "词长直选", "大写连接"}


def observed_family(group, word, p):
    code = p["rawCode"]
    if p["source"] == "大写连接":
        return "右括号单字连接" if "]" in code else "大写连接"
    if p["source"] in SPECIAL:
        return p["source"]
    if p["source"] != "普通码":
        return None
    s = "[bpmfdtnlgkhjqwvxrzcsy]"
    b = "[aeuio]"
    if group == "21x26":
        n = len(word)
        if n == 2 and re.fullmatch(s+s+b+"{0,4}", code):
            return "声声空桶二字及补辅"
        if n == 2 and re.fullmatch(s+b+s, code):
            return "声韵声二字"
        if n == 3 and re.fullmatch(s+b+s+b+"{0,3}", code):
            return "声辅声三字及补辅"
        if n == 4 and re.fullmatch(s+b+s+s+b+"{0,2}", code):
            return "声辅声声四字及补辅"
        if n == 3 and re.fullmatch(s+"{3}", code):
            return "三声简拼"
        if n == 3 and re.fullmatch(s+"{3}"+b+"{1,3}", code):
            return "三声后接韵或空桶辅待细分"
        if n >= 5 and re.fullmatch(s+"{4}[BPMFDTNLGKHJQWVXRZCSY]*", code):
            return "长词声母截短" if len(code)<n else "长词显式大写续写"
    if len(word) == 2 and p["keyCost"]<4:
        return "普通入口二字短码待细分"
    return None


def fixed_family(word, code, aux):
    """Use physical key *classes*, never interpret ordered tone keys as shape keys."""
    pattern = "".join("A" if c in aux else "C" for c in code)
    if len(word) == 1:
        # In 21x26 the five vowel keys are also legal finals: CA is not proof
        # of an auxiliary shortcut. Only 21x21 reserves them outside sound codes.
        if aux == "aeuio" and len(code) == 2:
            return "声韵固顶单字"
        return {"C": "一简", "CA": "声辅单字", "CC": "声韵固顶单字"}.get(pattern, "固顶补辅单字")
    if len(word) == 2:
        return {"CC": "声声二简词", "CAA": "声辅辅词", "CCA": "声声辅词"}.get(pattern, "其他固顶词")
    return "其他固顶词"


def signature(family, p):
    # A structural signature is only a conservative overlap gate, not a remapper.
    raw = p["rawCode"]
    if family == "右括号单字连接":
        return family
    if family in SPECIAL:
        trigger = raw[-1:] if family != "大写连接" else "".join(c for c in raw if c.isupper())
        return f"{family}/触发={trigger}/Shift={p.get('shift',0)}"
    return family


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=ROOT/"output/ckt-v6-multidomain-v1")
    parser.add_argument("--output", type=Path, default=ROOT/"output/ckt-v6-shortcut-overlap-v1")
    args = parser.parse_args()
    hashes = {}

    def read(path):
        raw = path.read_bytes()
        hashes[str(path.relative_to(ROOT)) if path.is_relative_to(ROOT) else str(path)] = hashlib.sha256(raw).hexdigest()
        return raw.decode("utf-8-sig")

    weights = {}
    for line in read(ROOT/"scripts/data/benchmark-character-frequency.tsv").splitlines():
        if line.startswith("#") or not line.strip():
            continue
        word, freq, *_ = line.split("\t")
        weights[word] = int(freq)
    readings = {}
    for line in read(ROOT/"snow_pinyin.base.dict.yaml").splitlines():
        fields = line.split("\t")
        if len(fields) != 3 or fields[0].startswith("#"):
            continue
        word, reading, freq = fields
        if len(word) < 2 or reading.startswith("~"):
            continue
        try:
            value = float(freq)
        except ValueError:
            continue
        if value > 0:
            readings[word, reading] = max(value, readings.get((word, reading), 0))
    # Text-only paths have no reading identity: use max across readings, not sum.
    # Keep this explicit; a future reading-level CKT task manifest must expand them.
    for (word, _), freq in readings.items():
        weights[word] = max(freq, weights.get(word, 0))
    total_mass = {l:sum(f for w,f in weights.items() if min(len(w),5)==l) for l in range(1,6)}
    inventories = {layer:collections.defaultdict(dict) for layer in ["fixed", "observed"]}
    observed_targets = {}
    scope = json.loads(read(args.input/"corpus-scope.json"))
    for group, members in GROUPS.items():
        aux = "avuio" if group == "21x21" else "aeuio"
        for scheme in members:
            lookup = {}
            for line in read(ROOT/f"snow_{FILES[scheme]}.fixed.txt").splitlines():
                if line.startswith("#") or "\t" not in line:
                    continue
                code, values = line.split("\t",1)
                word = values.split()[0]
                if not all("\u3400" <= c <= "\u9fff" or ord(c)>0xffff for c in word):
                    continue
                family = fixed_family(word, code, aux)
                lookup[word, code] = family
                p = dict(rawCode=code, sectionFamily=family, evidence="production-fixed-first")
                inventories["fixed"][(word,family)].setdefault(scheme,[]).append(p)
            alternatives = json.loads(read(args.input/f"{scheme}-validated-alternatives.json"))
            summary = json.loads(read(args.input/f"{scheme}-summary.json"))
            replay = json.loads(read(args.input/f"{scheme}-replay-validation.json"))
            assert summary["sampleSha256"] == replay["sourceSampleSha256"] == scope["sampleSha256"]
            assert not replay["failures"]
            observed_targets[scheme] = {word for word,_ in alternatives["alternatives"]}
            for word, paths in alternatives["alternatives"]:
                standard = [p for p in paths if p["source"] in {"普通码","次选"}
                            and (word,p["rawCode"]) not in lookup
                            and p["keyCost"] >= (2 if len(word)==1 else 4 if len(word)==2 else len(word))]
                for p in paths:
                    family = lookup.get((word,p["rawCode"]))
                    if not family:
                        family = observed_family(group,word,p)
                    if not family:
                        continue
                    if p.get("selectionCount",0):
                        continue
                    def cost(path):
                        return path.get("selectionCount",0), path["keyCost"] + int(not path["instant"])
                    baseline = min(map(cost,standard)) if standard else None
                    # Standalone submission comparison only; never infer contextual savings.
                    record = {**p, "standaloneCost":cost(p)[1],
                              "observedStandardCost":baseline,
                              "strictlyBetterThanObservedStandard":baseline is not None and cost(p)<baseline}
                    inventories["observed"][(word,signature(family,p))].setdefault(scheme,[]).append(record)
    output = dict(contract="CKT6-shortcut-overlap-v1", frequencyPolicy="character frozen TSV; base dictionary max frequency per text across readings; no corpus counts", sourceHashes=hashes, totalMass=total_mass, groups={})
    lines = ["# CKT v6 短路径重叠审计", "", "固定表是完整静态首选合同；observed 是语料目标范围内保存的全部候选路径，不是只看最终切分。缺席不证明不可用。所有覆盖率以仓库频率加权，不以语料词次加权。多读音暂按文本取最大频率，尚非 CKT 5.x 读音级完整任务集。", "",
             "特殊路径按来源族、触发键和 Shift 数保守分组；这仍不证明各方案内部基码构造相同，不能直接当作新布局构码器。普通入口二字短码待细分组不进入初版白名单。", "",
             "| 键域 | 证据层 | 支持阈值 | 字长 | 去重字词数 | 全词表频率覆盖 | 共同观测目标内覆盖 |",
             "| --- | --- | --- | ---: | ---: | ---: | ---: |"]
    for group,members in GROUPS.items():
        common = set.intersection(*(observed_targets[s] for s in members))
        group_result = {}
        for layer,inventory in inventories.items():
            records = []
            for (word,family),support in sorted(inventory.items()):
                subset = {s:support[s] for s in members if s in support}
                if not subset:
                    continue
                records.append(dict(word=word, family=family, frequency=weights.get(word,0),
                                    length=min(len(word),5), support=len(subset), schemes=subset,
                                    commonObservedTarget=word in common))
            summaries = []
            for threshold in sorted({len(members),math.ceil(len(members)*.8),math.ceil(len(members)*2/3)},reverse=True):
                selected = [r for r in records if r["support"]>=threshold]
                for l in range(1,6):
                    words = {r["word"] for r in selected if r["length"]==l}
                    common_l = {w for w in common if min(len(w),5)==l}
                    common_mass = sum(weights.get(w,0) for w in common_l)
                    mass = sum(weights.get(w,0) for w in words)
                    common_covered = sum(weights.get(w,0) for w in words & common_l)
                    item = dict(threshold=threshold,length=l,words=len(words),mass=mass,
                                fullMassCoverage=mass/total_mass[l],
                                commonObservedCoverage=common_covered/common_mass if common_mass else None)
                    summaries.append(item)
                    lines.append(f"| {group} | {layer} | {threshold}/{len(members)} | {l if l<5 else '5+'} | {len(words)} | {100*item['fullMassCoverage']:.2f}% | {100*item['commonObservedCoverage']:.2f}% |")
            family_summary = []
            for family in sorted({r["family"].split("/")[0] for r in records}):
                for threshold in [len(members),len(members)-1]:
                    # Preserve signature-level support before unioning by family.
                    selected = [r for r in records if r["support"]>=threshold and r["family"].split("/")[0]==family]
                    for l in range(1,6):
                        words = {r["word"] for r in selected if r["length"]==l}
                        if not words:
                            continue
                        family_summary.append(dict(family=family,threshold=threshold,length=l,
                            words=len(words), fullMassCoverage=sum(weights.get(w,0) for w in words)/total_mass[l],
                            examples=sorted(words,key=lambda w:(-weights.get(w,0),w))[:10]))
            group_result[layer] = dict(records=records,summary=summaries,families=family_summary)
        output["groups"][group] = group_result
    args.output.mkdir(parents=True,exist_ok=True)
    (args.output/"overlap.json").write_text(json.dumps(output,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    # Freeze concrete text/path seeds for a future candidate-layout remapper.
    # Physical codes are evidence only, never transplantable new-layout codes.
    seeds = dict(contract="CKT6-shortcut-seeds-v1", sourceHashes=hashes, groups={})
    for group,layers in output["groups"].items():
        n = len(GROUPS[group])
        seeds["groups"][group] = {}
        for label,threshold in [("strict",n),("overlap",n-1)]:
            selected = []
            for layer in ["fixed","observed"]:
                for row in layers[layer]["records"]:
                    if row["support"]<threshold or row["frequency"]<=0 or "待细分" in row["family"]:
                        continue
                    selected.append({**row,"evidenceLayer":layer,
                                     "requiresCandidateRemapping":True,
                                     "requiresCompetitionRecheck":True})
            seeds["groups"][group][label] = selected
    (args.output/"seeds.json").write_text(json.dumps(seeds,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    with (args.output/"seeds.tsv").open("w",encoding="utf-8-sig",newline="") as handle:
        writer=csv.writer(handle,delimiter="\t")
        writer.writerow(["键域","证据层","字词","路径族","支持方案数","仓库频率","支持方案"])
        for group,layers in output["groups"].items():
            for layer,details in layers.items():
                for row in sorted(details["records"],key=lambda r:(-r["support"],-r["frequency"],r["word"])):
                    if row["support"]>=len(GROUPS[group])-1:
                        writer.writerow([group,layer,row["word"],row["family"],row["support"],row["frequency"],",".join(row["schemes"])])
    (args.output/"summary.md").write_text("\n".join(lines)+"\n",encoding="utf-8")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
