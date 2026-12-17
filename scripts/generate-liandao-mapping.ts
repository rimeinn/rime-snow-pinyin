import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { rootPath } from "./lib/paths";
import { loadVacancyFallbackSyllables } from "./lib/runtime-vacancy";

const read = (file: string) => readFileSync(rootPath(file), "utf8");
const frozen = JSON.parse(read("docs/liandao-wsx4-source.json"));
const source = frozen.config;
const regions = ["upper", "home", "lower"];
const firstKeys = Object.fromEntries(
	Object.entries(frozen.firstByKey).flatMap(([key, heads]) =>
		(heads as string[]).map((head) => [head, key]),
	),
);
const toneRegions = Object.fromEntries(
	Object.entries(source.toneRowsByTone).map(([tone, row]) => [
		tone,
		regions[row as number],
	]),
);
const rhymeGroups = frozen.rhymeAtoms.map((group: any, i: number) => ({
	id: group.name,
	label: group.roots.join("/"),
	finals: group.finals,
	keys: Object.fromEntries(
		regions.map((region, row) => [region, source.state.groupKeys[row][i]]),
	),
}));
const referenceTonedCodes = Object.fromEntries(
	frozen.pinyin.flatMap((syllable: string, index: number) =>
		frozen.tonedCodes[index].flatMap((code: string | null, i: number) =>
			code ? [[syllable + (i + 1), code.toLowerCase()]] : [],
		),
	),
) as Record<string, string>;
// 从语义解析本地扩展读音；独立发布码表仍逐条验证，不能由此函数生成期望值。
const yw: Record<string, string> = {
	yi: "i",
	ya: "ia",
	yao: "iao",
	ye: "ie",
	you: "iou",
	yan: "ian",
	yin: "in",
	yang: "iang",
	ying: "ing",
	yong: "iong",
	yo: "io",
	yu: "v",
	yue: "ve",
	yuan: "van",
	yun: "vn",
	wu: "u",
	wa: "ua",
	wai: "uai",
	wei: "uei",
	wan: "uan",
	wen: "uen",
	wang: "uang",
	weng: "ueng",
	wo: "uo",
};
function encode(reading: string): string {
	const match = reading.match(/^([a-zü]+)([1-5])$/u);
	if (!match) return "";
	let [, syllable, tone] = match;
	if (syllable === "r") syllable = "er";
	let head: string, final: string;
	if (yw[syllable]) {
		head = `zero-${syllable[0].toUpperCase()}`;
		final = yw[syllable];
	} else if (/^[aeo]/u.test(syllable)) {
		head = `zero-${syllable[0].toUpperCase()}`;
		final = syllable;
	} else {
		const initial = syllable.match(/^(zh|ch|sh|[bpmfdtnlgkhjqxrzcs])/u)?.[0];
		if (!initial) return "";
		head = initial;
		final = syllable.slice(initial.length);
		if (/[jqx]/u.test(head)) final = final.replace(/^u/u, "v");
		final =
			({ ui: "uei", iu: "iou", un: "uen", ue: "ve" } as Record<string, string>)[
				final
			] ?? final;
	}
	const group = rhymeGroups.find((group: any) => group.finals.includes(final));
	return firstKeys[head] && group
		? (firstKeys[head] + group.keys[toneRegions[tone]]).toLowerCase()
		: "";
}
assert.equal(Object.keys(referenceTonedCodes).length, 1407);
for (const [reading, expected] of Object.entries(referenceTonedCodes))
	assert.equal(encode(reading), expected, reading);
const fallback = loadVacancyFallbackSyllables();
const occupied = new Set<string>();
for (const line of read("snow_pinyin.dict.yaml").split(/\r?\n/u)) {
	const [word, reading] = line.split("\t");
	if (
		!reading ||
		!/^\p{Script=Han}$/u.test(word) ||
		fallback.has(reading.replace(/[1-5]$/u, ""))
	)
		continue;
	const code = encode(reading);
	if (code) occupied.add(code);
}
const soundKeys = "QWERTYPSDFGHJKLZXCBNM";
const runtimeVacantCodes = [...soundKeys.toLowerCase()]
	.flatMap((a) => [...soundKeys.toLowerCase()].map((b) => a + b))
	.filter((code) => !occupied.has(code))
	.sort();
const mapping = {
	id: frozen.id,
	name: "冰雪莲道",
	sourceRepository: frozen.sourceRepository,
	sourceCommit: frozen.sourceCommit,
	sourceFiles: frozen.sourceFiles,
	sourceSnapshot: "docs/liandao-wsx4-source.json",
	capacity: [21, 21],
	tonedSyllableInventory: 1407,
	occupiedBuckets: frozen.researchSummary.occupiedBuckets,
	memoryLower: source.memory.lower,
	memoryGuard: source.memory.guard,
	ordinaryInitialDisplacements: source.memory.D,
	cktV51ShapeOnly: 9.201277222470289,
	cktV52ShapeOnly: 9.203474545326815,
	cktV61ShapeOnly: source.ckt61.score,
	shapeKeysByMeaning: source.shapeKeysByMeaning,
	toneKeysByTone: source.toneKeysByTone,
	toneDigitsByShapeMeaning: source.toneDigitsByShapeMeaning,
	soundKeys,
	toneRegions,
	firstKeys,
	rhymeGroups,
	wordAuxiliaryPolicy: source.wordAuxiliaryPolicy,
	referenceTonedCodes,
	previousLayoutAudit: frozen.previousLayoutAudit,
	runtimeVacantCodes,
};
const path = rootPath("config/snow-jiandao-toned-mapping.json");
const output = `${JSON.stringify(mapping, null, 2)}\n`;
if (process.argv.includes("--check"))
	assert.equal(
		readFileSync(path, "utf8").replace(/\r\n/gu, "\n"),
		output,
		"冰雪莲道配置需重新生成",
	);
else writeFileSync(path, output);
console.log(
	`${mapping.id}：研究占桶 ${mapping.occupiedBuckets}/441，运行时空桶 ${runtimeVacantCodes.length}：${runtimeVacantCodes.join("/")}`,
);
