/** Static CKT 6.1 pilot. Explicitly estimates candidate ranks; never invokes librime. */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { serialize } from "bun:jsc";
import { augment } from "./augment-ckt61-aba";
import { neutralWordReadings } from "../lib/neutral-readings";
import {
	ALL_BENCHMARK_SCHEMES,
	ckt61StandardCodes,
} from "../lib/benchmark-schemes";
import { rootPath } from "../lib/paths";
const { wordTasks } = require("../research/ckt_v6_production.js");
const { loadMotor } = require("../research/ckt_v6_motor_adapter.js");
const {
	scenarios,
	choose,
	summarize,
	postponed,
	searchParameters,
} = require("../research/ckt61-core.js");
const contract = JSON.parse(
	readFileSync(rootPath("scripts/data/ckt61-contract.json"), "utf8"),
);
const [
	id,
	outputArg = "output/ckt61-static-v1",
	benchmark = "D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark",
] = process.argv.slice(2);
const scheme = ALL_BENCHMARK_SCHEMES.find((s) => s.id === id);
if (!scheme || ["sipin", "qingyun"].includes(id))
	throw Error("eight-scheme id required");
const output = resolve(outputArg);
mkdirSync(output, { recursive: true });
const began = Date.now();
const compileOnly = process.env.CKT61_COMPILE === "1";
const base99 = process.env.CKT61_FULL_COMPETITION !== "1";
const prepared = process.env.CKT61_INPUTS || output;
const { symbolic } = require("../research/ckt61-template.js");
const { abaCode, protectAba } = require("../research/ckt61-aba.js");
const layout = process.env.CKT61_LAYOUT
	? JSON.parse(process.env.CKT61_LAYOUT)
	: null;
if (layout) require("../research/ckt61-template.js").validateLayout(layout);
if (compileOnly && layout)
	throw Error(
		"compile the production layout before applying candidate sound-group mappings",
	);
const templates = new Map<string, number[]>();
const hashes: Record<string, string> = {};
function read(file: string) {
	const raw = readFileSync(rootPath(file));
	hashes[file] = createHash("sha256").update(raw).digest("hex");
	return raw.toString("utf8");
}
// Freeze source identity, including uncommitted research adapters used by this run.
for (const file of execFileSync(
	"git",
	["ls-files", "-co", "--exclude-standard"],
	{ cwd: rootPath(), encoding: "utf8" },
)
	.trim()
	.split(/\r?\n/)
	.filter((f) =>
		/^(config\/|lua\/snow\/|scripts\/lib\/|scripts\/固顶|scripts\/data\/ckt61-contract.json|scripts\/research\/ckt61-core.js|scripts\/research\/ckt_v6_(motor_adapter|production).js|scripts\/experiments\/score-ckt61-static.ts|snow_.*schema.yaml|snow_shenyun_common.yaml)/u.test(
			f,
		),
	))
	read(file);
const baseContent = read("snow_pinyin.base.dict.yaml");
const eligibilityPath = join(prepared, "eligibility.json");
const eligibility = base99
	? JSON.parse(readFileSync(eligibilityPath, "utf8"))
	: null;
if (base99) {
	read("scripts/research/ckt61-training.js");
	read("scripts/data/neutral-word-readings.tsv");
	read("scripts/lib/neutral-readings.ts");
}
if (base99)
	hashes[eligibilityPath] = createHash("sha256")
		.update(readFileSync(eligibilityPath))
		.digest("hex");
const training = base99
	? require("../research/ckt61-training.js").trainingWords(
			baseContent,
			eligibility,
			neutralWordReadings(),
			contract.excludedScoringTargets,
		)
	: null;
if (training)
	writeFileSync(
		join(output, `${id}-training.json`),
		JSON.stringify(
			{ audit: training.audit, readingAudit: training.readingAudit },
			null,
			2,
		),
	);
const tasks: any[] = training
	? training.tasks
	: wordTasks(baseContent).filter(
			(t: any) =>
				!(t.length === 2 && t.text.endsWith("是")) &&
				!contract.excludedScoringTargets.exactTexts.includes(t.text),
		);
const chars = new Map<string, any>();
for (const line of read("scripts/data/tygf-pinyin.tsv").split(/\r?\n/)) {
	const [text, reading, w] = line.split("\t");
	if (!reading || !/^\p{Script=Han}$/u.test(text)) continue;
	const t = chars.get(text) ?? {
		id: text,
		text,
		length: 1,
		weight: 0,
		readings: [],
	};
	t.weight += Number(w) || 0;
	if (!t.readings.includes(reading)) t.readings.push(reading);
	chars.set(text, t);
}
// Text tasks use raw TSV weights, but may use currently supported dictionary readings.
// In particular 嗯/呒/呣 have non-syllabic historical readings in the raw weight table.
for (const line of read("snow_pinyin.dict.yaml").split(/\r?\n/)) {
	const [text, reading] = line.split("\t");
	const t = chars.get(text);
	if (t && reading && !reading.startsWith("~") && !t.readings.includes(reading))
		t.readings.push(reading);
}
tasks.push(...[...chars.values()].filter((t) => t.weight > 0));
tasks.sort(
	(a, b) =>
		a.length - b.length || b.weight - a.weight || (a.text < b.text ? -1 : 1),
);
const fixed = new Map<string, string>(),
	one = new Map<string, string>();
let section = "";
for (const line of read(scheme.fixedFile).split(/\r?\n/)) {
	if (line.startsWith("#")) {
		section = line;
		continue;
	}
	const [code, value] = line.split("\t");
	const text = value?.split(" ")[0];
	if (!code || !text || section.includes("字母")) continue;
	if (/^[a-z]$/.test(code) && [...text].length === 1) {
		one.set(text, code);
		fixed.set(code, text);
	}
}
const calibrationPath = join(prepared, "motor-calibration.json");
const calibration = existsSync(calibrationPath)
	? JSON.parse(readFileSync(calibrationPath, "utf8"))
	: null;
if (base99 && eligibility.htmlHash !== calibration?.htmlHash)
	throw Error("eligibility and motor calibration must share a source snapshot");
const model = loadMotor(benchmark, { blockError: true, calibration });
const old = require(join(benchmark, "tools/ckt_v4_model.js"));
const names: string[] = [],
	wordId = new Map<string, number>(),
	weights: number[] = [];
function intern(text: string, weight = 0) {
	let i = wordId.get(text);
	if (i === undefined) {
		i = names.length;
		names.push(text);
		wordId.set(text, i);
		weights.push(weight);
	} else weights[i] = Math.max(weights[i], weight);
	return i;
}
const buckets = new Map<string, number[]>();
function add(code: string, text: string, weight: number, mainLength = 0) {
	if (!/^[a-zA-Z]+$/.test(code)) return;
	if (compileOnly) {
		const key = symbolic(code, mainLength, [...text].length);
		const i = intern(text, weight),
			prior = templates.get(key);
		if (prior) prior.push(i);
		else templates.set(key, [i]);
		return;
	}
	const i = intern(text, weight),
		v = buckets.get(code);
	if (v) v.push(i);
	else buckets.set(code, [i]);
}
const standard = (text: string, reading: string) => {
	const routes = ckt61StandardCodes(scheme.id, text, reading.split(" "));
	if (!layout) return routes;
	const { decode } = require("../research/ckt61-template.js");
	return routes.map((r) => ({
		...r,
		code: decode(symbolic(r.code, r.mainLength, [...text].length), layout),
	}));
};
const abaOwnerText =
	scheme.capacity === "21x26"
		? read(`lua/snow/shortcut_owners/${scheme.schemaId}.txt`)
		: "";
const abaStaticCodes = new Set<string>();
const competitorsFor = (text: string, reading: string) => {
	const routes = standard(text, reading);
	if (!compileOnly && scheme.capacity === "21x26" && [...text].length === 2) {
		for (const r of [...routes])
			if (
				r.mainLength === 4 &&
				r.auxiliaryLength === 0 &&
				abaCode(r.code.slice(0, 3))
			) {
				const code = r.code.slice(0, 3);
				abaStaticCodes.add(code);
				routes.push({ ...r, code, mainLength: 3 });
			}
	}
	return routes;
};
// Current production dictionaries supply competitors, including excluded scoring targets.
const sources = base99
	? []
	: [
			"snow_pinyin.dict.yaml",
			"snow_pinyin.base.dict.yaml",
			"snow_pinyin.ext.dict.yaml",
			"snow_pinyin.tencent.dict.yaml",
			"snow_pinyin.user.dict.yaml",
		];
for (const file of sources) {
	let entries = 0;
	for (const line of read(file).split(/\r?\n/)) {
		const [text, reading, w] = line.split("\t");
		if (!reading || !/^\p{Script=Han}+$/u.test(text) || reading.startsWith("~"))
			continue;
		const weight = Math.max(0, Number(w) || 0);
		const routes = competitorsFor(text, reading);
		for (const r of routes) {
			add(r.code, text, weight, r.mainLength);
			// 21x26 long words may compete as completions in the four-initial pool.
			if (
				scheme.capacity === "21x26" &&
				[...text].length >= 5 &&
				r.auxiliaryLength === 0
			)
				for (let n = 4; n < r.code.length; n++)
					add(r.code.slice(0, n), text, weight, n);
		}
		entries++;
	}
	console.log(
		JSON.stringify({
			id,
			file,
			entries,
			buckets: buckets.size,
			seconds: (Date.now() - began) / 1000,
		}),
	);
	Bun.gc(true);
}
// Preserve all 8105 characters (including zero-weight members) and allowed task readings.
for (const t of [
	...chars.values(),
	...(training ? training.competitors : tasks.filter((t) => t.length > 1)),
])
	for (const reading of t.readings)
		for (const r of competitorsFor(t.text, reading)) {
			add(r.code, t.text, t.weight, r.mainLength);
			if (
				base99 &&
				scheme.capacity === "21x26" &&
				t.length >= 5 &&
				r.auxiliaryLength === 0
			)
				for (let n = 4; n < r.code.length; n++)
					add(r.code.slice(0, n), t.text, t.weight, n);
		}
for (const [code, text] of fixed) add(code, text, 0);
if (compileOnly) {
	const signatures = [...templates.keys()];
	const signatureId = new Map(signatures.map((s, i) => [s, i]));
	const compiledTasks = tasks.map((t) => {
		const routes = new Map<string, [number, number]>();
		for (const reading of t.readings)
			for (const r of standard(t.text, reading)) {
				const signature = signatureId.get(
					symbolic(r.code, r.mainLength, t.length),
				);
				if (signature === undefined) throw Error(`uncompiled ${t.text}`);
				routes.set(`${signature}:${r.auxiliaryLength}`, [
					signature,
					r.auxiliaryLength,
				]);
			}
		return {
			target: wordId.get(t.text),
			weight: t.weight,
			length: t.length,
			routes: [...routes.values()],
			fixed: one.get(t.text),
		};
	});
	const data = {
		version: 1,
		id,
		capacity: scheme.capacity,
		signatures,
		competitors: [...templates.values()].map((v) =>
			Uint32Array.from(new Set(v)),
		),
		names,
		weights: Float64Array.from(weights),
		tasks: compiledTasks,
		fixed: [...fixed].map(([code, text]) => [code, wordId.get(text)]),
		sourceHashes: hashes,
		motorHashes: model.hashes,
		training: training
			? { audit: training.audit, readingAudit: training.readingAudit }
			: null,
		taskHash: createHash("sha256").update(JSON.stringify(tasks)).digest("hex"),
	};
	augment(data, abaOwnerText);
	writeFileSync(join(output, `${id}.bin`), serialize(data));
	writeFileSync(
		join(output, "motor-calibration.json"),
		JSON.stringify(model.calibration),
	);
	console.log(
		JSON.stringify({
			compiled: id,
			tasks: tasks.length,
			templates: signatures.length,
			seconds: (Date.now() - began) / 1000,
		}),
	);
	process.exit(0);
}
const abaOwners = new Map<number, string | null>(),
	abaSelected = new Map<string, number>();
for (const line of abaOwnerText.split(/\r?\n/)) {
	const [code, text, cost] = line.split("\t");
	const target = wordId.get(text);
	if (target === undefined || !code || Number(cost) > 4) continue;
	let physical: string | null = abaCode(code) ? code : null;
	if (physical !== null && layout)
		physical = require("../research/ckt61-template.js").decode(
			symbolic(physical, 3, 2),
			layout,
		);
	abaOwners.set(target, physical);
	if (physical !== null) abaSelected.set(physical, target);
}
for (const [code, values] of buckets) {
	let unique = [...new Set(values)];
	unique.sort(
		(a, b) => weights[b] - weights[a] || (names[a] < names[b] ? -1 : 1),
	);
	if (scheme.capacity === "21x26" && code.length >= 4 && /^[a-z]+$/.test(code))
		unique = old
			.lengthBalanceRows(
				unique.map((i) => ({ text: names[i], id: i })),
				{ pageSize: 6, maximumCandidates: 120 },
			)
			.map((v: any) => v.id);
	const owner = wordId.get(fixed.get(code) ?? "");
	if (abaStaticCodes.has(code))
		unique = protectAba(unique, code, abaOwners, abaSelected);
	if (owner !== undefined)
		unique = [owner, ...unique.filter((i) => i !== owner)];
	buckets.set(code, unique);
}
console.log(
	JSON.stringify({
		id,
		phase: "rank",
		words: names.length,
		buckets: buckets.size,
		seconds: (Date.now() - began) / 1000,
	}),
);
const menus = new Map<string, number[]>();
function menu(code: string): number[] {
	const cached = menus.get(code);
	if (cached) return cached;
	const known = new Map<number, number>();
	// Approximate prefix first-choice postponement. Explicit long initial extension bypasses it.
	if (!(/[A-Z]/.test(code) && code.length >= 5))
		for (let n = 1; n < code.length; n++) {
			const prefix = code.slice(0, n);
			if (!buckets.has(prefix)) continue;
			const first = menu(prefix)[0];
			if (first !== undefined) known.set(first, n);
		}
	let result = postponed(
		buckets.get(code) ?? [],
		known,
		wordId.get(fixed.get(code) ?? ""),
	);
	if (abaStaticCodes.has(code))
		result = protectAba(result, code, abaOwners, abaSelected);
	menus.set(code, result);
	return result;
}
const variants =
	base99 || process.env.CKT61_SEARCH_COSTS === "1"
		? { central: searchParameters() }
		: scenarios();
const tracks = Object.fromEntries(
	Object.keys(variants).map((k) => [
		k,
		Array.from({ length: 5 }, () => ({
			mass: 0,
			tasks: 0,
			motor: 0,
			cognitive: 0,
			keys: 0,
			selections: 0,
			aux: 0,
			length: 0,
			oneMass: 0,
		})),
	]),
);
const missing: any[] = [],
	chosen: any[] = [];
const totals = Array.from({ length: 5 }, () => ({
	tasks: 0,
	mass: 0,
	length: 0,
}));
for (const t of tasks) {
	const category = Math.min(t.length, 5) - 1;
	totals[category].tasks++;
	totals[category].mass += t.weight;
	totals[category].length += t.weight * t.length;
	const target = wordId.get(t.text);
	const paths = new Map<string, any>();
	for (const reading of t.readings)
		for (const r of standard(t.text, reading)) {
			const rank = menu(r.code).indexOf(target!) + 1;
			if (!rank) continue;
			const intervals =
				r.code.length > 1 ? model.projected(r.code.toUpperCase())?.upperMs : 0;
			if (!Number.isFinite(intervals)) throw Error(`motor ${r.code}`);
			const key = r.code + "\t" + r.auxiliaryLength;
			paths.set(key, {
				code: r.code,
				aux: r.auxiliaryLength,
				rank,
				intervals,
				fixed: false,
			});
		}
	const shortcut = one.get(t.text);
	if (shortcut)
		paths.set(shortcut, {
			code: shortcut,
			aux: 0,
			rank: 1,
			intervals: 0,
			fixed: true,
		});
	if (!paths.size) {
		missing.push({
			text: t.text,
			weight: t.weight,
			length: t.length,
			readings: t.readings,
		});
		continue;
	}
	let central: any;
	for (const [name, parameters] of Object.entries(variants)) {
		const p = choose([...paths.values()], parameters),
			a = tracks[name][category];
		a.tasks++;
		a.mass += t.weight;
		a.length += t.weight * t.length;
		for (const key of ["motor", "cognitive", "keys", "selections", "aux"])
			a[key] += t.weight * p[key];
		if (p.fixed) a.oneMass += t.weight;
		if (name === "central") central = p;
	}
	chosen.push({ text: t.text, weight: t.weight, length: t.length, ...central });
}
const profiles = Object.fromEntries(
	Object.entries(variants).map(([v, parameters]) => [
		v,
		{
			parameters,
			tracks: tracks[v],
			profiles: Object.fromEntries(
				Object.entries(contract.profiles).map(([g, p]: any) => [
					g,
					summarize(tracks[v], p.q),
				]),
			),
		},
	]),
);
const taskHash = createHash("sha256")
	.update(JSON.stringify(tasks))
	.digest("hex");
const result = {
	version: "CKT6.1-static-pilot-2-block-error",
	status: "approximate-static-ranking-not-production-verified",
	id,
	name: scheme.shortName,
	capacity: scheme.capacity,
	layout,
	sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], {
		encoding: "utf8",
	}).trim(),
	taskHash,
	sourceHashes: hashes,
	motorHashes: model.hashes,
	motorDefinition: model.definition,
	totalTasks: tasks.length,
	totals,
	missing,
	coverage: totals.map((t, i) => ({
		tasks: tracks.central[i].tasks,
		mass: tracks.central[i].mass,
		totalMass: t.mass,
		massCoverage: tracks.central[i].mass / t.mass,
	})),
	scenarios: profiles,
	limitations: [
		"static dictionary-weight ranking, not librime quality",
		"prefix postponement approximation; complete shortcut-protection and composition rules not ported",
		"standard full main codes; no exhaustive alternate uppercase disambiguation",
		"standalone confirmation assumed for all conventional codes; no popping replay",
		"missing tasks retained in audit; displayed estimates condition on covered mass",
	],
	seconds: (Date.now() - began) / 1000,
};
writeFileSync(
	join(output, `${id}.json`),
	JSON.stringify(result, null, 2) + "\n",
);
writeFileSync(
	join(output, `${id}-paths.jsonl`),
	chosen.map((v) => JSON.stringify(v)).join("\n") + "\n",
);
console.log(
	JSON.stringify({
		id,
		seconds: result.seconds,
		missing: missing.length,
		coverage: result.coverage,
	}),
);
