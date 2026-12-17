"""Compile v7's frozen tasks into independent onset/root/tone-row tokens.

No native answers are consumed. Root regroupings and row merges remain dynamic.
"""

from __future__ import annotations
import array
import json
from pathlib import Path
import re
import time
import sys
import numpy as np

OUT = Path("output/ckt61-samecol-v7")


def memory(state, atoms, capacity="21x26"):
    fk, gk, partition = state["firstKeys"], state["groupKeys"], state["partition"]
    ordinary = [i for i, a in enumerate(atoms) if len(a) == 1]
    wy = [atoms.index("zero-W"), atoms.index("zero-Y")]
    aeo = [atoms.index("zero-" + v) for v in "AEO"]
    displaced = sum(fk[i] != atoms[i].upper() for i in ordinary)
    moved_wy = sum(fk[i] != atoms[i][-1] for i in wy)
    zero = len({fk[i] for i in aeo})
    used = [len(set(row)) for row in gk]
    rules = sum(partition.count(g) > 1 for g in range(len(gk[0])))
    links = 18 - len(gk[0])
    merges = sum(len(gk[0]) - u for u in used)
    common = 3 + zero + displaced + moved_wy + 1 + merges
    triples = set(zip(*gk))
    qaz = [tuple(x) for x in ["QAZ", "WSX", "EDC", "RFV", "TGB", "YHN", "UJM"]]
    c21 = capacity == "21x21"
    return dict(
        valid=len(fk) == 26
        and set(fk) == set("BCDEFGHJKLMNPQRSTWXYZ" if c21 else "BCDFGHJKLMNPQRSTVWXYZ")
        and used == ([7, 8, 6] if c21 else [10, 9, 7])
        and all(
            set(row) <= set(region)
            for row, region in zip(
                gk,
                ["QWERTYP", "SDFGHJKL", "ZXCBNM"]
                if c21
                else ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"],
            )
        )
        and len(partition) == 18
        and set(partition) == set(range(len(gk[0]))),
        lower=common + rules,
        guard=common + links,
        D=displaced,
        wy=moved_wy,
        rules=rules,
        samecol=sum(t in triples for t in qaz),
        F=0,
    )


def request_layout(state):
    return {
        "initial": "".join(state["firstKeys"]).lower(),
        "final": "abcdefghijklmnopqrstuvwxyz",
        "rootFinals": "".join(
            state["groupKeys"][r][state["partition"][i]]
            for r in range(3)
            for i in range(18)
        ).lower(),
    }


def main():
    global OUT
    c21 = "--2121" in sys.argv
    if c21:
        OUT = Path("output/ckt61-samecol-2121-v7")
    policy_ready = "--policy-ready" in sys.argv
    began = time.monotonic()
    d = json.loads((OUT / "dataset.json").read_text(encoding="utf8"))
    portfolio = json.loads((OUT / "source/portfolio.json").read_text(encoding="utf8"))
    atoms = d["atomNames"]
    atom_id = {a: i for i, a in enumerate(atoms)}
    roots = d["roots"]
    root_id = {r: i for i, r in enumerate(roots)}
    known = {
        p: (a, r) for p, a, r in zip(d["tokenKeys"], d["tokenAtoms"], d["tokenRoots"])
    }
    plain = {p[:-1]: (a, r) for p, (a, r) in known.items()}
    finals = {
        "ia": "a",
        "ua": "a",
        "io": "o",
        "uo": "o",
        "ie": "e",
        "ve": "e",
        "iao": "ao",
        "uai": "ai",
        "ian": "an",
        "uan": "an",
        "van": "an",
        "iang": "ang",
        "uang": "ang",
        "iong": "ong",
        "ueng": "eng",
        "in": "n",
        "uen": "en",
        "vn": "n",
        "ing": "ng",
        "iou": "ou",
        "uei": "ei",
    }
    tone_rows = d.get("routing", {}).get(
        "toneRows", {"1": 2, "2": 0, "3": 0, "4": 1, "5": 2}
    )
    cached = {}

    def sound(reading):
        if reading in cached:
            return cached[reading]
        p = reading[:-1]
        tone = reading[-1]
        if tone == "0":
            tone = "5"
        if p == "r" and tone == "5":
            p = "er"
        if p in plain:
            a, r = plain[p]
        else:
            if p[0] in "aeo":
                a = atom_id["zero-" + p[0].upper()]
                f = p
            else:
                m = re.match(r"^(zh|ch|sh|[a-z])(.*)$", p)
                assert m, p
                initial, f = m.groups()
                # The production algebra leaves only these unsupported zero-onset spellings literal.
                a = 52 + ord(initial) - 97 if initial in "wy" else atom_id[initial]
            f = {"ui": "uei", "iu": "iou", "un": "uen", "ue": "ve"}.get(f, f)
            r = root_id[finals.get(f, f)]
        value = (a, 156 + tone_rows[tone] * 18 + r)
        cached[reading] = value
        return value

    baseline = portfolio["candidates"][0]
    layout = request_layout(baseline["state"])
    lookup = layout["initial"] + layout["final"] + "abcdefghijklmnopqrstuvwxyz"
    lookup += lookup.upper()
    lookup += layout["rootFinals"]
    mismatches = []
    for p, code in d["currentCodes"].items():
        if code:
            new = "".join(lookup[t] for t in sound(p))
            if new != code:
                mismatches.append((p, code, new))
    assert not mismatches, (
        f"baseline syllable mismatch: {mismatches[:20]} ({len(mismatches)})"
    )
    for e in d["singleLexicon"]["entries"]:
        e["sound"] = list(sound(e.pop("readingText")))
    lex = d["singleLexicon"]
    for t in lex["targets"]:
        t[2:] = sound(d["primaryReadings"][lex["texts"][t[1]]])
    names = d["names"]
    name_ids = {s: i for i, s in enumerate(names)}
    shapes = d["shapeCodes"]

    def auxiliary(text):
        return tuple(52 + ord(k) - 97 for k in shapes.get(text, ""))

    def word_routes(text, reading, competitor=False):
        chars = list(text)
        syllables = reading.split(" ")
        n = len(syllables)
        sounds = [sound(p) for p in syllables]
        if n > 1:
            assert all(s[0] < 26 for s in sounds), (
                "Literal unsupported onsets are single-lexicon-only; extend the role namespace before adding them to word competition",
                text,
                reading,
            )
        if n == 1:
            suffix = shapes.get(text, "")
            if suffix and len(suffix) < 4:
                suffix += suffix[-1]
            aux = tuple(52 + ord(k) - 97 for k in suffix[:4])
            main = tuple(sounds[0])
        else:
            initial = tuple(s[0] for s in sounds)
            main = (
                tuple(sum((list(s) for s in sounds), []))
                if n == 2
                else initial + (sounds[2][1],)
                if n == 3 and not c21
                else initial
                if n in (3, 4)
                else initial[:4] + tuple(t + 78 for t in initial[4:])
            )
            positions = (
                {2: [1, 0], 3: [1, 2, 0], 4: [0, 3]}
                if c21
                else {2: [1, 0], 3: [0, 1], 4: [1, 2]}
            ).get(n, [])
            keys = []
            for position in positions:
                shape = auxiliary(chars[position])
                if not shape:
                    if not policy_ready:
                        break
                    keys.append(52)
                else:
                    keys.append(shape[0])
            aux = tuple(keys)
        routes = [
            (main + aux[:k], k, len(main) if n in (2, 3, 4) and k else 0)
            for k in range(len(aux) + 1)
        ]
        if n == 3 and not c21:
            aaa = tuple(s[0] for s in sounds)
            routes.extend(
                (aaa + aux[:k], k, 3 if k else 0) for k in range(len(aux) + 1)
            )
        if competitor:
            if n == 2 and not c21:
                routes.append((main[:3], 0, 0))
            if n >= 5:
                routes.extend((main[:k], 0, 0) for k in range(4, len(main)))
            if n in (3, 4) and not c21:
                used = [0] * n
                aux_list = []
                for position in [1, 0, 1, 2] if n == 3 else [1, 0, 3]:
                    shape = auxiliary(chars[position])
                    index = used[position]
                    used[position] += 1
                    if index >= len(shape):
                        break
                    aux_list.append(shape[index])
                    head = (sounds[0][0], aux_list[0], sounds[2][0]) + (
                        (sounds[3][0],) if n == 4 else ()
                    )
                    routes.append((head + tuple(aux_list[1:]), len(aux_list) - 1, 0))
        return routes

    signatures = {}
    offsets = array.array("I", [0])
    tokens = array.array("B")
    word_auxiliary_positions = []

    def intern(code, text="", main=0):
        key = bytes(code)
        metadata = None
        if policy_ready and main:
            shape_tokens = [auxiliary(c)[0] if auxiliary(c) else 255 for c in text]
            shape_tokens += [255] * (4 - len(shape_tokens))
            metadata = [main, len(text), *shape_tokens]
            key += bytes([255, *metadata])
        s = signatures.get(key)
        if s is None:
            s = len(signatures)
            signatures[key] = s
            tokens.extend(code)
            offsets.append(len(tokens))
            if metadata is not None:
                word_auxiliary_positions.append([s, *metadata])
        return s

    raw_s = array.array("I")
    raw_id = array.array("I")
    raw_w = array.array("d")
    raw_r = array.array("I")
    raw_o = array.array("I")
    rows = []
    source = Path(
        "output/ckt61-prediction-audit/v6/words/source/snow_pinyin.base.dict.yaml"
    )
    rejected = set(d["runtimeRejected"])
    for order, line in enumerate(source.read_text(encoding="utf8").splitlines(), 1):
        row = line.split("\t")
        if len(row) < 3 or row[0] not in name_ids or row[0] in rejected:
            continue
        try:
            w = float(row[2])
        except ValueError:
            continue
        if w > 0:
            rows.append((row[0], row[1], w, order))
    reading_ids = {
        p: i
        for i, p in enumerate(
            sorted({" ".join(p.split(" ")[:3]) for _, p, _, _ in rows})
        )
    }
    aba = set()
    for i, (text, p, w, order) in enumerate(rows):
        target = name_ids[text]
        rid = reading_ids[" ".join(p.split(" ")[:3])]
        for code, aux, main in word_routes(text, p, True):
            s = intern(code, text, main)
            raw_s.append(s)
            raw_id.append(target)
            raw_w.append(w)
            raw_r.append(rid)
            raw_o.append(order)
            if len(text) == 2 and len(code) == 3 and code[1] >= 156:
                aba.add(s)
        if (i + 1) % 100000 == 0:
            print(
                json.dumps(
                    dict(
                        stage="edges",
                        rows=i + 1,
                        signatures=len(signatures),
                        edges=len(raw_s),
                        seconds=time.monotonic() - began,
                    )
                ),
                flush=True,
            )
    route_ids = array.array("I")
    route_aux = array.array("B")
    task_offsets = array.array("I", [0])
    word_index = 0
    for ti, target in enumerate(d["targets"]):
        text = names[target]
        length = d["taskLengths"][ti]
        if length == 1:
            readings = [d["primaryReadings"][text]]
        else:
            task = d["wordTasks"][word_index]
            word_index += 1
            assert task["text"] == text and task["weight"] == d["weights"][ti]
            readings = task["readings"]
        seen = set()
        for p in readings:
            for code, aux, main in word_routes(text, p):
                s = intern(code, text, main)
                key = (s, aux)
                if key in seen:
                    continue
                seen.add(key)
                route_ids.append(s)
                route_aux.append(aux)
                if length == 1:
                    # The lexical evaluator supplies single outcomes; these edges preserve shared target bookkeeping.
                    raw_s.append(s)
                    raw_id.append(target)
                    raw_w.append(d["priorityWeights"][target])
                    raw_r.append(0)
                    raw_o.append(d["order"][target])
        task_offsets.append(len(route_ids))
    print(
        json.dumps(dict(stage="dedup", signatures=len(signatures), edges=len(raw_s))),
        flush=True,
    )
    # Sort once by signature/text, then choose highest path-reading frequency and stable reading order.
    si = np.frombuffer(raw_s, dtype=np.uint32)
    ids = np.frombuffer(raw_id, dtype=np.uint32)
    ws = np.frombuffer(raw_w, dtype=np.float64)
    rs = np.frombuffer(raw_r, dtype=np.uint32)
    orders = np.frombuffer(raw_o, dtype=np.uint32)
    index = np.lexsort((orders, rs, -ws, ids, si))
    sorted_s = si[index]
    sorted_ids = ids[index]
    keep = np.ones(len(index), dtype=bool)
    keep[1:] = (sorted_s[1:] != sorted_s[:-1]) | (sorted_ids[1:] != sorted_ids[:-1])
    index = index[keep]
    competitor_s = si[index]
    counts = np.bincount(competitor_s, minlength=len(signatures))
    co = np.concatenate(([0], np.cumsum(counts))).astype(np.uint32)
    result = {
        k: d[k]
        for k in [
            "version",
            "id",
            "capacity",
            "taskHash",
            "order",
            "priorityWeights",
            "lengths",
            "targets",
            "weights",
            "taskLengths",
            "taskFixed",
            "fixed",
            "singlePolicy",
            "singleReadingPolicy",
        ]
    }
    result.update(
        signatureOffsets=offsets,
        tokens=tokens,
        competitorOffsets=co,
        competitorIds=ids[index],
        competitionWeights=ws[index],
        competitionReadings=rs[index],
        competitionOrders=orders[index],
        taskOffsets=task_offsets,
        routeIds=route_ids,
        routeAux=route_aux,
        abaPrefixIds=sorted(aba),
        abaOwners=[],
        standardFixed=[],
        singleLexicon=lex,
    )

    def encode(v):
        if isinstance(v, (array.array, np.ndarray)):
            return v.tolist()
        raise TypeError(type(v))

    if policy_ready:
        result["wordAuxiliaryPositions"] = word_auxiliary_positions
    with (OUT / ("policy-input.json" if policy_ready else "atomic-input.json")).open(
        "w", encoding="utf8"
    ) as file:
        json.dump(
            result, file, ensure_ascii=False, separators=(",", ":"), default=encode
        )
    for c in portfolio["candidates"]:
        c["layout"] = request_layout(c["state"])
        m = memory(c["state"], atoms, d["capacity"])
        assert m["valid"], c["id"]
        assert m["lower"] == c["memory"]["lower"], (c["id"], m, c["memory"])
        assert m["guard"] == c["memory"]["guard"]
    (OUT / "candidates.json").write_text(
        json.dumps(portfolio, ensure_ascii=False, indent=2), encoding="utf8"
    )
    (OUT / "atomic-sounds.json").write_text(
        json.dumps(cached, ensure_ascii=False, sort_keys=True), encoding="utf8"
    )
    print(
        json.dumps(
            dict(
                stage="done",
                tasks=len(d["targets"]),
                edges=len(index),
                signatures=len(signatures),
                seconds=time.monotonic() - began,
            )
        ),
        flush=True,
    )


if __name__ == "__main__":
    main()
