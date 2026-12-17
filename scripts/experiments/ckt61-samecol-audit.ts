/** Empty-user native DLL spot check of a regrouped research layout; no production writes. */
import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { load, dump } from "js-yaml";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import { auditEndpoint } from "./ckt61-audit-metrics";
const { launch } = require("./benchmark-ckt61-resident.js");
const c21 = process.argv.includes("--2121");
const corrected = process.env.CKT61_PAIR_MERGE === "1";
const schemaId = c21 ? "snow_liandao" : "snow_huandao";
const root = resolve(
	corrected
		? `output/ckt61-pair-merge-v7/${c21 ? "2121" : "2126"}`
		: c21
			? "output/ckt61-samecol-2121-v7"
			: "output/ckt61-samecol-v7",
);
const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const hash = (file: string) =>
	createHash("sha256").update(readFileSync(file)).digest("hex");
const candidates = read(
	join(root, c21 ? "scores.json" : "neighbors-scores.json"),
).records;
const id = process.argv[2] || "s8_direct_kC_sP__er_to_0";
const policyAt = process.argv.indexOf("--word-policy");
const policyKey = policyAt >= 0 ? process.argv[policyAt + 1] : null;
const policy = policyKey
	? Object.fromEntries(policyKey.split("/").map((p, i) => [`word${i + 2}`, p]))
	: null;
const candidate = candidates.find((c: any) => c.id === id);
assert.ok(candidate, "candidate not scored");
const exe = resolve(
	`output/ckt61-speed/${corrected ? "rust-target-pair-merge-v7" : policy ? (c21 ? "rust-target-policy-2121-v7" : "rust-target-policy-v7") : "rust-target-samecol-v7"}/release/ckt61-stream.exe`,
);
const input = join(root, policy ? "policy-input.json" : "atomic-input.json");
const out = join(
	root,
	"native",
	id + (policyKey ? "__policy-" + policyKey.replaceAll("/", "-") : ""),
);
mkdirSync(out, { recursive: true });
const masses = read(join(root, "task-masses.json"));
const alpha = "abcdefghijklmnopqrstuvwxyz";
const lookup =
	candidate.layout.initial +
	candidate.layout.final +
	alpha +
	(candidate.layout.initial + candidate.layout.final + alpha).toUpperCase() +
	candidate.layout.rootFinals;
if (
	process.argv.includes("--prepare") ||
	process.argv.includes("--loads-only")
) {
	const selected = new Set<number>();
	let randomState = 0x614731;
	const random = () => {
		randomState ^= randomState << 13;
		randomState ^= randomState >>> 17;
		randomState ^= randomState << 5;
		return (randomState >>> 0) / 4294967296;
	};
	for (let length = 1; length <= 5; length++) {
		const population = masses.taskLengths.flatMap((n: number, i: number) =>
			Math.min(n, 5) === length ? [i] : [],
		);
		population.sort(
			(a: number, b: number) => masses.weights[b] - masses.weights[a] || a - b,
		);
		for (const ti of population.splice(0, 64)) selected.add(ti);
		for (let i = 0; i < 64; i++) {
			const j = i + Math.floor(random() * (population.length - i));
			[population[i], population[j]] = [population[j], population[i]];
			selected.add(population[i]);
		}
	}
	const worker = launch(exe, [
		input,
		"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark/tools/ckt_v4_upstream_role_tables.json",
		"output/ckt61-prediction-audit/rebuilt-errors/error-profile-all-roles.json",
		"scripts/data/ckt61-search-approximation.json",
	]);
	let result: any;
	try {
		await worker.ready;
		result = await worker.request({
			id,
			layout: candidate.layout,
			...(policy ? { wordAuxiliaryPolicy: policy } : {}),
			options: { allOutcomes: true },
		});
	} finally {
		worker.child.stdin.end();
		if (worker.child.exitCode === null)
			await new Promise((r) => worker.child.once("exit", r));
	}
	const keyMass = Array.from({ length: 5 }, () => new Array(26).fill(0));
	for (let ti = 0; ti < result.allOutcomes.length; ti++) {
		const track = Math.min(masses.taskLengths[ti], 5) - 1;
		for (const key of result.allOutcomes[ti][0].toLowerCase()) {
			const i = key.charCodeAt(0) - 97;
			if (i >= 0 && i < 26) keyMass[track][i] += masses.weights[ti];
		}
	}
	const keyLoads = keyMass.map((row) =>
		row.map((v) => v / row.reduce((a, b) => a + b, 0)),
	);
	const cases = [...selected]
		.sort((a, b) => a - b)
		.map((ti) => ({
			task: ti,
			text: masses.names[masses.targets[ti]],
			length: masses.taskLengths[ti],
			code: result.allOutcomes[ti][0],
			rank: result.allOutcomes[ti][1],
		}));
	writeFileSync(
		join(out, "plan.json"),
		JSON.stringify(
			{
				id,
				layout: candidate.layout,
				policy,
				exeHash: hash(exe),
				inputHash: hash(input),
				cases,
				keyLoads,
				rightPinkyByTrack: keyLoads.map((row) => row[15]),
			},
			null,
			2,
		),
	);
	if (process.argv.includes("--loads-only")) {
		console.log(
			JSON.stringify({ id, rightPinkyByTrack: keyLoads.map((row) => row[15]) }),
		);
		process.exit(0);
	}
	const sounds = read(join(root, "atomic-sounds.json"));
	for (const kind of ["single", "word"]) {
		const source = join(out, kind, "source");
		cpSync(
			resolve(
				kind === "single"
					? "output/ckt61-prediction-audit/v5/single-source"
					: "output/ckt61-prediction-audit/v6/words/source",
			),
			source,
			{ recursive: true },
		);
		const file = join(
			source,
			c21 ? "snow_liandao_common.yaml" : "snow_huandao.schema.yaml",
		);
		const schema: any = load(readFileSync(file, "utf8"));
		// Uppercase sentinels bypass the old phonetic transforms and are lowercased by
		// the schema's existing final xlit. Abbreviations, auxiliaries and paging stay native.
		const rules = Object.entries(sounds).map(
			([p, tokens]: any) =>
				`xform/(^| )${p}(?= |$)/$1${tokens.map((t: number) => lookup[t].toUpperCase()).join("")}/`,
		);
		(c21 ? schema.jiandao_toned_algebra : schema.shenyun_algebra).splice(
			1,
			0,
			...rules,
		);
		if (policy) {
			// 21x21 algebra lives in the shared fragment, while translator patches live in the schema.
			const policyFile = c21 ? join(source, `${schemaId}.schema.yaml`) : file;
			const policySchema: any = c21
				? load(readFileSync(policyFile, "utf8"))
				: schema;
			for (const [key, field] of [
				["word2", "word_auxiliary_order"],
				["word3", "three_word_auxiliary_order"],
				["word4", "four_word_auxiliary_order"],
			])
				policySchema.patch[`translator/${field}`] = policy[key];
			if (c21) writeFileSync(policyFile, dump(policySchema, { lineWidth: -1 }));
		}
		writeFileSync(file, dump(schema, { lineWidth: -1 }));
	}
	console.log(
		JSON.stringify({
			id,
			cases: cases.length,
			rightPinkyByTrack: keyLoads.map((row) => row[15]),
		}),
	);
	process.exit(0);
}
const plan = read(join(out, "plan.json"));
assert.deepEqual(
	plan.policy || null,
	policy,
	"auxiliary policy changed since audit preparation",
);
assert.deepEqual(
	plan.layout,
	candidate.layout,
	"candidate changed since audit preparation",
);
assert.equal(
	plan.exeHash,
	hash(exe),
	"predictor changed since audit preparation",
);
assert.equal(
	plan.inputHash,
	hash(input),
	"input changed since audit preparation",
);
for (const kind of ["single", "word"]) {
	const cases = plan.cases.filter(
		(c: any) => (c.length === 1) === (kind === "single"),
	);
	const oracle = new RimeCandidateOracle([schemaId], {
		sourceDirectory: join(out, kind, "source"),
		cacheRoot: join(out, kind, "cache"),
		compiledCacheRoot: join(out, "compiled"),
		disabledFilters: ["snow.fix"],
	});
	const observations: Record<string, any> = {};
	try {
		oracle.selectSchema(schemaId);
		oracle.setOptions({
			popping: true,
			buffered: false,
			character: false,
			ascii_mode: false,
			traditionalization: false,
		});
		const required = new Map<string, number>();
		for (const c of cases)
			required.set(c.code, Math.max(required.get(c.code) || 0, c.rank));
		for (const [code, rank] of required) {
			const o = oracle.observeUncached(code, false);
			observations[code] = {
				...o,
				pages:
					rank > 6 && o.completed && !o.commit
						? oracle.observePages(code, Math.ceil(rank / 6) - 1).pages
						: [],
			};
		}
	} finally {
		oracle.close();
	}
	const rows = cases.map((c: any) => {
		const status = auditEndpoint(observations[c.code], c.text, c.rank);
		return { ...c, actualRank: status.rank, match: status.match };
	});
	const result = {
		id,
		kind,
		fingerprint: oracle.cacheDirectory().split(/[\\/]/).at(-1),
		schemaHash: hash(join(out, kind, "source", `${schemaId}.schema.yaml`)),
		...(c21
			? {
					algebraHash: hash(join(out, kind, "source/snow_liandao_common.yaml")),
				}
			: {}),
		dllHash: hash(oracle.runtimeDll),
		cases: rows,
		observations,
		mismatches: rows.filter((c: any) => c.match !== true),
	};
	writeFileSync(join(out, `${kind}.json`), JSON.stringify(result, null, 2));
	console.log(
		JSON.stringify({
			id,
			kind,
			cases: rows.length,
			mismatches: result.mismatches.length,
		}),
	);
}
