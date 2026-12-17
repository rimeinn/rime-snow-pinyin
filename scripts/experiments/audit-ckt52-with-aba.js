"use strict";
const fs = require("node:fs"),
	path = require("node:path");
const {
	withAbaPriority,
	prependAba,
	priority,
} = require("../research/ckt52-aba");
const root =
	process.argv[2] ||
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
const scorer = require(path.join(root, "tools/score_completion_ckt_v4")),
	v52 = require(path.join(root, "tools/score_ckt_v52"));
const model = withAbaPriority(path.join(root, "tools/ckt_v4_model.js"));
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
const wanted = new Set([
	"模式",
	"实施",
	"实时",
	"事实",
	"时尚",
	"北京",
	"试试",
]);
const original = Object.entries({
	word2: "12",
	word3: "12",
	word4: "24",
}).flatMap(([kind, order]) =>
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
const options = {
	lengthBalance: { pageSize: 6, maximumCandidates: 120 },
	motorCost: (code, stage, row) =>
		wanted.has(row.text) ? ctx.legacy(code) : { upperMs: 0 },
};
const run = (rows, opts) =>
	model
		.resolveCompetition(rows, opts)
		.filter((r) => wanted.has(r.text))
		.map(({ motor, ...r }) => r);
const rows = prependAba(original),
	ownerText = fs.readFileSync(
		"lua/snow/shortcut_owners/snow_hedao.txt",
		"utf8",
	);
const result = {
	definition:
		"5.2 progressive resolution with selectable ABA first stage; production shortcut-owner priority at ABA only",
	original: run(original, options),
	aba: run(rows, { ...options, transformBucket: priority(ownerText) }),
	routes: rows
		.filter((r) => wanted.has(r.text))
		.map((r) => ({ text: r.text, stages: r.stages })),
	addedTasks: rows.filter((r) => r.stages[0].pool === "word2:aba").length,
};
fs.mkdirSync("output/ckt52-aba", { recursive: true });
fs.writeFileSync(
	"output/ckt52-aba/result.json",
	JSON.stringify(result, null, 2),
);
console.log(
	JSON.stringify(
		{
			addedTasks: result.addedTasks,
			original: result.original.map((r) => [r.text, r.code, r.rank]),
			aba: result.aba.map((r) => [r.text, r.code, r.rank]),
		},
		null,
		2,
	),
);
