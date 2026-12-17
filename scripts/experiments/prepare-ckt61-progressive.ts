/** Upgrade frozen input metadata without adding memorized terminal paths. */
import { deserialize } from "bun:jsc";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { ALL_BENCHMARK_SCHEMES, sbsCodes } from "../lib/benchmark-schemes";
import { neutralWordReadings } from "../lib/neutral-readings";
import { excludeOneKeyCharacters } from "./ckt61-single-policy";
import { applySingleMain } from "./ckt61-single-main";
import { buildSingleLexicon } from "./ckt61-single-lexicon";
import { ckt61ErrorProfile } from "./ckt61-error-profile";
const { symbolic } = require("../research/ckt61-template.js");
const { abaCode } = require("../research/ckt61-aba.js");
const id = process.argv[2] || "rc26-shape";
const schema = ALL_BENCHMARK_SCHEMES.find((s) => s.id === id)!;
const base = ["rc26-shape", "rc26-tone", "huandao"].includes(id)
	? "output/ckt61-aba/templates"
	: "output/ckt61-base99/templates";
const d = deserialize(readFileSync(`${base}/${id}.compact.bin`));
for (const p of Object.keys(d.motorHashes))
	if (p.endsWith("error-profile-all-roles.json")) {
		const restored = ckt61ErrorProfile(
			"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark",
		);
		const expected = d.motorHashes[p];
		delete d.motorHashes[p];
		d.motorHashes[restored] = expected;
	}
d.abaOwners ??= [];
d.abaPrefixIds ??= [];
const source = deserialize(
	readFileSync(`output/ckt61-base99/templates/${id}.bin`),
);
const nameIds = new Map(source.names.map((n: string, i: number) => [n, i]));
const tokens = (code: string) =>
	[...symbolic(code, code.length, 2)].map((c: any) => c.charCodeAt(0) - 256);
const hashes: any = {};
// Candidate frequency is distinct from task mass and from legacy order slots.
const priorityWeights = new Float64Array(source.names.length);
for (const file of ["snow_pinyin.dict.yaml", "snow_pinyin.base.dict.yaml"]) {
	for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
		const [text, _reading, value] = line.split("\t");
		const ti = nameIds.get(text),
			weight = Number(value);
		if (ti !== undefined && Number.isFinite(weight))
			priorityWeights[ti as number] = Math.max(
				priorityWeights[ti as number],
				weight,
			);
	}
}
d.priorityWeights = priorityWeights;
const readingPolicyFile = "scripts/data/ckt61-single-main-readings.json";
const readingPolicy = JSON.parse(readFileSync(readingPolicyFile, "utf8"));
if (
	readingPolicy.sourceHashes["scripts/data/tygf-pinyin.tsv"] !==
	createHash("sha256")
		.update(readFileSync("scripts/data/tygf-pinyin.tsv"))
		.digest("hex")
)
	throw Error("字频表已变动，请重新导出并审核单字主读音表。");
applySingleMain(d, source.names, readingPolicy);
hashes[readingPolicyFile] = createHash("sha256")
	.update(readFileSync(readingPolicyFile))
	.digest("hex");
hashes["scripts/experiments/ckt61-single-main.ts"] = createHash("sha256")
	.update(readFileSync("scripts/experiments/ckt61-single-main.ts"))
	.digest("hex");
const addSbs = process.argv.includes("--sbs-competition");
let addedSbs = 0;
if (addSbs && d.capacity === "21x26") {
	const contract = JSON.parse(
		readFileSync("scripts/data/ckt61-contract.json", "utf8"),
	);
	const eligibility = JSON.parse(
		readFileSync("output/ckt61-base99/templates/eligibility.json", "utf8"),
	);
	const training = require("../research/ckt61-training.js").trainingWords(
		readFileSync("snow_pinyin.base.dict.yaml", "utf8"),
		eligibility,
		neutralWordReadings(),
		contract.excludedScoringTargets,
	);
	const signatures: string[] = Array.from(
		{ length: d.signatureOffsets.length - 1 },
		(_, s) =>
			String.fromCharCode(
				...d.tokens.slice(d.signatureOffsets[s], d.signatureOffsets[s + 1]),
			),
	);
	const signatureIds = new Map(signatures.map((s, i) => [s, i]));
	const competitors: number[][] = Array.from(
		{ length: signatures.length },
		(_, s) => [
			...d.competitorIds.slice(
				d.competitorOffsets[s],
				d.competitorOffsets[s + 1],
			),
		],
	);
	for (const t of training.competitors) {
		if (t.length !== 3 && t.length !== 4) continue;
		const target = nameIds.get(t.text);
		if (target === undefined) throw Error("missing SBS competitor");
		for (const reading of t.readings)
			for (const route of sbsCodes(id as any, t.text, reading.split(" "))) {
				// SBS positions 1,3,4 are initials; position 2 and appended keys are aux.
				const encoded = [...route.code].map(
					(c, i) =>
						c.charCodeAt(0) -
						97 +
						(i === 0 || i === 2 || (t.length === 4 && i === 3) ? 0 : 52),
				);
				const key = String.fromCharCode(...encoded);
				let s = signatureIds.get(key);
				if (s === undefined) {
					s = signatures.length;
					signatureIds.set(key, s);
					signatures.push(key);
					competitors.push([]);
				}
				competitors[s].push(target as number);
				addedSbs++;
			}
	}
	const offsets = [0],
		flat: number[] = [],
		tokensFlat: number[] = [],
		tokenOffsets = [0];
	for (let s = 0; s < signatures.length; s++) {
		for (const id of new Set(competitors[s])) flat.push(id);
		offsets.push(flat.length);
		for (const c of signatures[s]) tokensFlat.push(c.charCodeAt(0));
		tokenOffsets.push(tokensFlat.length);
	}
	d.signatureOffsets = Uint32Array.from(tokenOffsets);
	d.tokens = Uint8Array.from(tokensFlat);
	d.competitorOffsets = Uint32Array.from(offsets);
	d.competitorIds = Uint32Array.from(flat);
}
if (d.capacity === "21x26") {
	const file = `lua/snow/shortcut_owners/${schema.schemaId}.txt`,
		content = readFileSync(file, "utf8");
	d.abaOwners = [];
	for (const line of content.split(/\r?\n/)) {
		const [code, word, cost] = line.split("\t");
		if (!code || !nameIds.has(word) || Number(cost) > 4) continue;
		d.abaOwners.push([nameIds.get(word), abaCode(code) ? tokens(code) : null]);
	}
	hashes[file] = createHash("sha256").update(content).digest("hex");
}
// Only retain pins on a target's existing two-key, zero-aux standard route.
// This excludes extra two-key shengbi/shape shortcuts and adds no new paths.
const lookup =
	"abcdefghijklmnopqrstuvwxyz".repeat(3) +
	"ABCDEFGHIJKLMNOPQRSTUVWXYZ".repeat(3);
const main = new Set<string>();
for (let ti = 0; ti < d.targets.length; ti++) {
	if (d.taskLengths[ti] !== 1) continue;
	for (let ri = d.taskOffsets[ti]; ri < d.taskOffsets[ti + 1]; ri++) {
		const s = d.routeIds[ri];
		if (
			d.routeAux[ri] ||
			d.signatureOffsets[s + 1] - d.signatureOffsets[s] !== 2
		)
			continue;
		const code = [
			...d.tokens.slice(d.signatureOffsets[s], d.signatureOffsets[s + 1]),
		]
			.map((t) => lookup[t])
			.join("");
		main.add(`${d.targets[ti]}\t${code}`);
	}
}
const fixed = readFileSync(schema.fixedFile, "utf8");
d.standardFixed = [];
for (const line of fixed.split(/\r?\n/)) {
	const [code, word] = line.split("\t");
	if (!/^[a-z]{2}$/.test(code) || !word || [...word].length !== 1) continue;
	const target = nameIds.get(word);
	if (target !== undefined && main.has(`${target}\t${code}`))
		d.standardFixed.push([tokens(code), target]);
}
hashes[schema.fixedFile] = createHash("sha256").update(fixed).digest("hex");
const singlePolicyFile = "scripts/data/ckt61-single-policy.json";
const singlePolicy = JSON.parse(readFileSync(singlePolicyFile, "utf8"));
excludeOneKeyCharacters(d, source.names, singlePolicy);
if (
	require("../data/ckt61-search-approximation.json").options.singlePredictor ===
	"lexical-prefix"
) {
	d.singleLexicon = buildSingleLexicon(d, source.names);
	Object.assign(hashes, d.singleLexicon.sourceHashes);
}
hashes[singlePolicyFile] = createHash("sha256")
	.update(readFileSync(singlePolicyFile))
	.digest("hex");
d.progressiveInput = {
	version: "progressive-input-v1",
	hashes,
	definition:
		"strict ABA token validation; optional existing standard two-key character pins; no new shortcut paths",
	competitionExtensions: addSbs ? ["SBS"] : [],
	addedSbs,
};
mkdirSync("output/ckt61-progressive/inputs", { recursive: true });
writeFileSync(
	`output/ckt61-progressive/inputs/${id}${addSbs ? ".sbs" : ""}.json`,
	JSON.stringify(d, (_k, v) =>
		ArrayBuffer.isView(v) ? Array.from(v as any) : v,
	),
);
console.log(
	JSON.stringify({
		id,
		standardFixed: d.standardFixed.length,
		abaOwners: d.abaOwners.length,
		addedSbs,
		removedSingleTasks: d.singlePolicy.removedTasks,
		removedSingleMass: d.singlePolicy.removedMass,
		taskHash: d.taskHash,
	}),
);
