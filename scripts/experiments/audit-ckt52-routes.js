"use strict";
// Reproduce actual 5.2 progressive competition. Motor work only on requested
// examples: other rows' motor ties cannot change whether/when they leave.
const fs = require("node:fs"),
	path = require("node:path");
const root =
	process.argv[2] ||
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
const scorer = require(path.join(root, "tools/score_completion_ckt_v4")),
	model = require(path.join(root, "tools/ckt_v4_model")),
	v52 = require(path.join(root, "tools/score_ckt_v52"));
const data = scorer.loadPayload(path.join(root, "a7_CKT_R11.html"));
const ctx = v52.context(
	data,
	process.cwd(),
	path.join(
		root,
		"research/.cache/ckt-long-code-audit-20261118/error-profile-all-roles.json",
	),
);
const entry = data.entries.find((e) => e.id === "RC26-39a5bfdc045342cd");
const wanted = new Set(
	JSON.parse(fs.readFileSync("output/ckt61-aba/examples.json")).map(
		(r) => r.text,
	),
);
const words = Object.entries({ word2: "12", word3: "12", word4: "24" }).flatMap(
	([kind, order]) =>
		ctx.buildRowsForOrder(
			entry,
			data,
			ctx.words,
			"keytao",
			entry.tone,
			kind,
			order,
			model,
		),
);
const chars = scorer.buildRows(
	entry,
	data,
	ctx.strokes,
	{ word2: [], word3: [], word4: [] },
	"keytao",
);
const options = {
	lengthBalance: { pageSize: 6, maximumCandidates: 120 },
	motorCost: (code, stage, row) =>
		wanted.has(row.text) ? ctx.legacy(code) : { upperMs: 0 },
};
const selected = [
	...model.resolveCompetition(words, options),
	...model.resolveCompetition(chars, options),
]
	.filter((r) => wanted.has(r.text))
	.map(({ motor, ...r }) => ({ ...r, motorUpperMs: ctx.next(r.code).upperMs }));
fs.writeFileSync(
	"output/ckt61-aba/ckt52-examples.json",
	JSON.stringify(selected, null, 2),
);
console.log(
	JSON.stringify(
		selected.filter((r) =>
			["实时", "瑜", "时区", "有益", "时时"].includes(r.text),
		),
		null,
		2,
	),
);
