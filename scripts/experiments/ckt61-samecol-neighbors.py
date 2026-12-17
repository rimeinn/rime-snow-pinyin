"""Finite one-root neighbors of the requested candidate and its onset twin; no annealing."""

import copy
import importlib
import json
import sys
from pathlib import Path

compiler = importlib.import_module("ckt61-samecol-compile")
out = Path("output/ckt61-samecol-v7")
if "--finalists" in sys.argv:
    records = json.loads((out / "neighbors-scores.json").read_text(encoding="utf8"))[
        "records"
    ]
    best = min(
        (c for c in records if c["id"] != "baseline_huandao_ec60a3637a99"),
        key=lambda c: c["sample"]["score"],
    )
    selected = list(
        dict.fromkeys(
            [
                "s8_qaz7_m15_rp34",
                "s8_direct_kC_sP",
                best["id"],
                "s8_qaz7_m15_rp34__er_to_0",
            ]
        )
    )
    (out / "finalists.json").write_text(
        json.dumps(
            {
                "candidates": [
                    next(c for c in records if c["id"] == i) for i in selected
                ]
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf8",
    )
    print(json.dumps({"finalists": selected}))
    sys.exit(0)
portfolio = json.loads((out / "candidates.json").read_text(encoding="utf8"))
atoms = json.loads((out / "source/onsets.json").read_text(encoding="utf8"))["atomNames"]
inventory = json.loads((out / "source/inventory.json").read_text(encoding="utf8"))
roots = sorted(
    {
        d["fullFinal"] if d["rhymeBody"] == "_" else d["rhymeBody"]
        for d in inventory["decomposition"]
    }
)
base = next(c for c in portfolio["candidates"] if c["id"] == "s8_qaz7_m15_rp34")
twin = copy.deepcopy(base)
twin["id"] = "s8_direct_kC_sP"
i, j = atoms.index("k"), atoms.index("s")
twin["state"]["firstKeys"][i], twin["state"]["firstKeys"][j] = (
    twin["state"]["firstKeys"][j],
    twin["state"]["firstKeys"][i],
)
twin["metrics"] = None
twin["layout"] = compiler.request_layout(twin["state"])
(out / "twins.json").write_text(
    json.dumps({"candidates": [base, twin]}, ensure_ascii=False, indent=2),
    encoding="utf8",
)
neighbors = [portfolio["candidates"][0], base, twin]
for parent in [base, twin]:
    for r in range(18):
        for g in range(10):
            if parent["state"]["partition"][r] == g:
                continue
            state = copy.deepcopy(parent["state"])
            state["partition"][r] = g
            memory = compiler.memory(state, atoms)
            if (
                not memory["valid"]
                or memory["lower"] > 15
                or memory["guard"] > 19
                or memory["D"] > 2
                or memory["samecol"] != 7
            ):
                continue
            neighbors.append(
                {
                    "id": f"{parent['id']}__{roots[r]}_to_{g}",
                    "parent": parent["id"],
                    "state": state,
                    "memory": memory,
                    "layout": compiler.request_layout(state),
                    "metrics": None,
                }
            )
(out / "neighbors.json").write_text(
    json.dumps({"candidates": neighbors}, ensure_ascii=False, indent=2), encoding="utf8"
)
print(json.dumps({"candidates": len(neighbors), "singleRootMoves": len(neighbors) - 3}))
