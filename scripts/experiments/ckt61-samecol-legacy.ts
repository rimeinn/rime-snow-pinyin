/** Independently retain the historical right-pinky constraint and CKT 5.2 control. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
const root = "D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
const out = "output/ckt61-samecol-v7";
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const exp = require(join(root, "tools/explore_toned_2126.js"));
const toned = require(join(root, "tools/score_toned_2121_ckt_v51.js"));
const corpus = require(join(root, "tools/score_completion_ckt_v4.js"));
const model = require(join(root, "tools/ckt_v4_model.js"));
const native = require(
	join(root, "tools/score_snow_jiandao_toned_benchmark.js"),
);
const { blockErrorMotor } = require(join(root, "tools/ckt_block_error.js"));
const { summarize } = require("../research/evaluate_ckt51_aux_order.js");
const {
	buildRowsForOrder,
} = require("../research/evaluate_ckt_v4_word_aux_order.js");
const revision = "94bde17652b08bb38319f7c312a792716e72c68b";
const published = JSON.parse(
	execFileSync(
		"git",
		["show", `${revision}:research/notes/2026-11-18-ckt-v52-all-schemes.json`],
		{ cwd: root, maxBuffer: 8 * 1024 * 1024 },
	).toString("utf8"),
);
const sourceHashes: Record<string, string> = {};
for (const name of [
	"explore_toned_2126",
	"score_toned_2121_ckt_v51",
	"score_completion_ckt_v4",
	"ckt_v4_model",
	"score_snow_jiandao_toned_benchmark",
	"ckt_block_error",
	"auxiliary_semantics",
]) {
	const file = `tools/${name}.js`;
	const bytes = execFileSync("git", ["show", `${revision}:${file}`], {
		cwd: root,
		maxBuffer: 8 * 1024 * 1024,
	});
	assert.equal(
		bytes.toString("utf8").replace(/\r\n/g, "\n"),
		readFileSync(join(root, file), "utf8").replace(/\r\n/g, "\n"),
		`historical implementation changed: ${file}`,
	);
	sourceHashes[file] = createHash("sha256").update(bytes).digest("hex");
}
// The general atlas loader restores every published layout's filter rows.
// Legacy scoring only needs the shared corpus and tensors, so leave those
// unrelated menus compressed and discard them before building this layout.
function loadScoringCore() {
	const html = readFileSync(join(root, "a7_CKT_R11.html"), "utf8");
	const tag = html.indexOf('<script id="payload"');
	assert.ok(tag >= 0, "missing R11 payload");
	const start = html.indexOf(">", tag) + 1;
	const end = html.indexOf("</script>", start);
	assert.ok(end > start, "invalid R11 payload");
	const data = JSON.parse(
		gunzipSync(Buffer.from(html.slice(start, end), "base64")).toString("utf8"),
	);
	delete data.tonedContractBenchmark;
	delete data.tonedFilterRowPool;
	return data;
}
const data = loadScoringCore();
Bun.gc(true);
const baseBytes = execFileSync(
	"git",
	[
		"show",
		"5607667979906e299c6983bf60de6bf0cb61a79d:snow_pinyin.base.dict.yaml",
	],
	{ maxBuffer: 40 * 1024 * 1024 },
);
assert.equal(
	createHash("sha256")
		.update(baseBytes.toString("utf8").replace(/\r?\n/g, "\r\n"))
		.digest("hex"),
	"fbb591096db8521012220b80cf3730ed72e94c32dc9c92b4e01e0cf14298e4be",
);
writeFileSync(`${out}/source/base-v52.dict.yaml`, baseBytes);
const words = corpus.multiwords(`${out}/source/base-v52.dict.yaml`, data, 0.99);
const snapshot = read(join(root, "tools/ckt_v4_upstream_role_tables.json"));
const errors = read(
	"output/ckt61-prediction-audit/rebuilt-errors/error-profile-all-roles.json",
);
// Every layout changes physical strings. A cross-layout motor cache would grow
// with the entire batch instead of the current candidate.
const makeMotor = () =>
	model.projectedMotor(
		blockErrorMotor(snapshot, errors),
		snapshot.keys,
		data.ckt.calibration.extension_maps,
	);
const tokens = read(`${out}/source/tokens.json`).tokenKeys;
const onsets = read(`${out}/source/onsets.json`);
const inventory = read(`${out}/source/inventory.json`);
const decomposition = new Map(
	inventory.decomposition.map((d: any) => [d.pinyin, d]),
);
const rootOf = (d: any) => (d.rhymeBody === "_" ? d.fullFinal : d.rhymeBody);
const roots = [...new Set<string>(inventory.decomposition.map(rootOf))].sort();
const rows: any[] = [];
const label = process.argv[2] || "twins";
const portfolio = read(`${out}/${label}.json`);
for (const item of portfolio.candidates) {
	Bun.gc(true);
	const motor = makeMotor();
	const state = item.state;
	const flatCodes = tokens.map(
		(p: string, i: number) =>
			state.firstKeys[onsets.tokenAtoms[i]] +
			state.groupKeys[
				({ "1": 2, "2": 0, "3": 0, "4": 1, "5": 2 } as any)[p.at(-1)!]
			][
				state.partition[
					roots.indexOf(rootOf(decomposition.get(p.slice(0, -1))))
				]
			],
	);
	const layout = {
		tonedCodes: flatCodes,
		toneRowsByTone: { "1": 2, "2": 0, "3": 0, "4": 1, "5": 2 },
		shapeKeysByMeaning: "AEUIO",
	};
	const chars = toned.buildCharacterRows(
		layout,
		{ tokenKeys: tokens },
		data,
		"IEUAO",
	);
	const adapted = exp.adaptWords(layout, tokens, data, words);
	const entry = { capacity: [21, 26], codeList: flatCodes, tone: "IEUAO" };
	const wordRows = Object.entries({
		word2: "21",
		word3: "12",
		word4: "23",
	}).flatMap(([k, p]) =>
		buildRowsForOrder(entry, data, adapted, "keytao", "IEUAO", k, p, model),
	);
	const outcomes = [
		...model.resolveCompetition(chars, { motorCost: motor }),
		...model.resolveCompetition(wordRows, {
			motorCost: motor,
			lengthBalance: exp.BALANCE,
		}),
	];
	const kinds = ["character", "word2", "word3", "word4"];
	const tracks = Object.fromEntries(
		kinds.map((k) => [k, summarize(outcomes.filter((o: any) => o.kind === k))]),
	);
	const score = toned.normalizedScore(tracks, published.references.v52.keytao);
	const ergo = native.loadSummary(outcomes);
	const rightPinky = kinds.map((k) => ergo.tracks[k].load.P);
	if (item.metrics) {
		assert.ok(
			Math.abs(score - item.metrics.cktV52) < 1e-9,
			`${item.id}: historical score mismatch ${score} vs ${item.metrics.cktV52}`,
		);
		assert.ok(
			Math.abs(Math.max(...rightPinky) - item.metrics.rightPinkyPeak) < 1e-12,
			"historical right-pinky control",
		);
	}
	rows.push({
		id: item.id,
		score,
		rightPinky,
		rightPinkyPeak: Math.max(...rightPinky),
		tracks,
	});
	console.log(JSON.stringify(rows.at(-1)));
	writeFileSync(
		`${out}/${label}-legacy.json`,
		JSON.stringify({ revision, sourceHashes, rows }, null, 2),
	);
}
