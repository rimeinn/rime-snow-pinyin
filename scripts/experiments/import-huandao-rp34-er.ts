/** Freeze the requested atlas entry without expanding other schemes' candidate tables. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { rootPath } from "../lib/paths";
const benchmark =
	process.argv[2] ||
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
const id = "T2126-QAZ7-M15-RP34-ER";
const sourceFile = join(benchmark, "a7_CKT_R11.html");
const bytes = readFileSync(sourceFile);
// Select only this layout and shared descriptors; never parse the entire 320 MB atlas.
execFileSync(
	"python",
	[rootPath("scripts/experiments/extract-huandao-r11.py"), benchmark],
	{ cwd: rootPath(), stdio: "pipe" },
);
const selected = JSON.parse(
	readFileSync(rootPath("output/r11-huandao-selected.json"), "utf8"),
);
assert.equal(
	selected.sourceSha256,
	createHash("sha256").update(bytes).digest("hex"),
);
assert.equal(selected.id, id);
const data = {
	pinyin: selected.pinyin,
	tonedContractBenchmark: {
		schemes: { research: { [id]: selected.entries[0] } },
	},
};
const source = data.tonedContractBenchmark.schemes.research[id];
assert.ok(source, `Missing requested atlas entry ${id}`);
assert.deepEqual(source.contract.capacity, [21, 26]);
assert.equal(source.contract.shapeKeysByMeaning, "AEUIO");
assert.equal(source.contract.toneKeysByTone, "IEUAO");
assert.equal(source.contract.toneDigitsByShapeMeaning, "42310");
assert.deepEqual(source.contract.wordAuxiliaryPolicy, {
	word2: "21",
	word3: "12",
	word4: "42",
});
const specFile = join(benchmark, "research/config/toned-2126-qaz7-m15-er.json");
const specBytes = readFileSync(specFile),
	spec = JSON.parse(specBytes.toString("utf8"));
assert.equal(spec.id, id);
const initialMap: Record<string, string> = {};
for (let i = 0; i < spec.atomNames.length; i++)
	initialMap[spec.atomNames[i].replace("zero-", "")] = spec.state.firstKeys[i];
initialMap.YU = initialMap.Y;
const rhymeGroups = source.publication.rhymeGroups.map((g: any, i: number) => ({
	...g,
	keys: spec.state.groupKeys.map((r: string[]) => r[i]),
}));
const referenceTonedCodes: Record<string, string> = {};
for (let py = 0; py < data.pinyin.length; py++)
	for (let tone = 1; tone <= 5; tone++) {
		const code = source.tonedCodes[py][tone - 1];
		if (code) referenceTonedCodes[data.pinyin[py] + tone] = code.toLowerCase();
	}
assert.equal(Object.keys(referenceTonedCodes).length, 1407);
for (let i = 0; i < spec.tokenKeys.length; i++) {
	const p = spec.tokenKeys[i],
		row = spec.contract.toneRowsByTone[p.at(-1)];
	assert.equal(
		referenceTonedCodes[p],
		(
			spec.state.firstKeys[spec.tokenAtoms[i]] +
			spec.state.groupKeys[row][spec.state.partition[spec.tokenRoots[i]]]
		).toLowerCase(),
		p,
	);
}
const previous = JSON.parse(
	readFileSync(rootPath("config/snow-huandao-mapping.json"), "utf8"),
);
const mapping = {
	id,
	name: "冰雪鹮道",
	layoutId: id,
	sourceArtifact: `a7_CKT_R11.html#payload.tonedContractBenchmark.schemes.research.${id}`,
	sourceSha256: createHash("sha256").update(bytes).digest("hex"),
	sourceRepository: {
		path: benchmark,
		commit: execFileSync("git", ["rev-parse", "HEAD"], {
			cwd: benchmark,
			encoding: "utf8",
		}).trim(),
		configuration: "research/config/toned-2126-qaz7-m15-er.json",
		configurationSha256: createHash("sha256").update(specBytes).digest("hex"),
	},
	sourcePublication: {
		research: true,
		parent: source.publication.parent,
		toneRowsByTone: source.publication.toneRowsByTone,
		rhymeGroups: source.publication.rhymeGroups,
		policyAudit: source.publication.policyAudit,
	},
	initialMap,
	toneRowsByTone: source.publication.toneRowsByTone,
	rhymeGroups,
	wordAuxiliaryPolicy: source.contract.wordAuxiliaryPolicy,
	shapeKeysByMeaning: "AEUIO",
	toneKeysByTone: "IEUAO",
	toneDigitsByShapeMeaning: "42310",
	referenceTonedCodes,
};
writeFileSync(
	rootPath("config/snow-huandao-mapping.json"),
	JSON.stringify(mapping, null, 2) + "\n",
);
console.log(
	JSON.stringify({
		id,
		syllables: 1407,
		occupied: new Set(Object.values(referenceTonedCodes)).size,
		changed: Object.entries(referenceTonedCodes).filter(
			([p, c]) => previous.referenceTonedCodes[p] !== c,
		).length,
		sourceSha256: mapping.sourceSha256,
		peakMiB: process.resourceUsage().maxRSS / 1024,
	}),
);
