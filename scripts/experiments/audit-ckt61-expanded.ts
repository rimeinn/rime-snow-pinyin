/** Frozen-predictor audit: broad endpoint samples and independent standard-route search. */

import { deserialize } from "bun:jsc";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
	appendFileSync,
	createReadStream,
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import {
	ALL_BENCHMARK_SCHEMES,
	type BenchmarkSchemeId,
	ckt61StandardCodes,
} from "../lib/benchmark-schemes";
import { neutralWordReadings } from "../lib/neutral-readings";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import {
	auditEndpoint,
	auditFirst,
	auditPhysicalKeys as physical,
} from "./ckt61-audit-metrics";
import { ckt61ErrorProfile } from "./ckt61-error-profile";

const { launch } = require("./benchmark-ckt61-resident.js");
const workspace = resolve(".");
const out = resolve("output/ckt61-prediction-audit/v6-expanded");
mkdirSync(out, { recursive: true });
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const hash = (p: string) =>
	createHash("sha256").update(readFileSync(p)).digest("hex");
const catalog = join(out, "word-catalog.jsonl");
if (process.argv.includes("--catalog")) {
	const t = require("../research/ckt61-training.js").trainingWords(
		readFileSync("snow_pinyin.base.dict.yaml", "utf8"),
		read("output/ckt61-base99/templates/eligibility.json"),
		neutralWordReadings(),
		read("scripts/data/ckt61-contract.json").excludedScoringTargets,
	);
	writeFileSync(
		catalog,
		t.tasks.map((x: any) => JSON.stringify(x)).join("\n") + "\n",
	);
	writeFileSync(
		join(out, "catalog-provenance.json"),
		JSON.stringify(
			{
				tasks: t.tasks.length,
				sourceHash: hash("snow_pinyin.base.dict.yaml"),
				eligibilityHash: hash("output/ckt61-base99/templates/eligibility.json"),
				catalogHash: hash(catalog),
			},
			null,
			2,
		),
	);
	console.log(
		JSON.stringify({
			tasks: t.tasks.length,
			peakMiB: process.resourceUsage().maxRSS / 1024,
		}),
	);
	process.exit(0);
}
const id = (process.argv[2] || "rc26-shape") as BenchmarkSchemeId;
const scheme = ALL_BENCHMARK_SCHEMES.find((x) => x.id === id)!;
assert.ok(scheme && ["21x21", "21x26"].includes(scheme.capacity));
const planFile = join(out, `${id}.plan.json`);
const exe = resolve("output/ckt61-speed/rust-target/release/ckt61-stream.exe");
const sourceFor = (kind: string) =>
	resolve(
		kind === "single"
			? "output/ckt61-prediction-audit/v5/single-source"
			: "output/ckt61-prediction-audit/v6/words/source",
	);
if (process.argv.includes("--prepare")) {
	assert.equal(
		read(join(out, "catalog-provenance.json")).sourceHash,
		hash("snow_pinyin.base.dict.yaml"),
		"word catalog is stale",
	);
	let frozen: any = deserialize(
		readFileSync(`output/ckt61-base99/templates/${id}.bin`),
	);
	const names: string[] = frozen.names;
	frozen = null;
	Bun.gc(true);
	let d: any = read(`output/ckt61-progressive/inputs/${id}.sbs.json`);
	const selected = new Set<number>(),
		groups: any[] = [];
	let state = 0xa61e2026;
	const random = () => {
		state ^= state << 13;
		state ^= state >>> 17;
		state ^= state << 5;
		return (state >>> 0) / 4294967296;
	};
	const sample = (pool: number[], n: number) => {
		const a = [...pool];
		for (let i = 0; i < Math.min(n, a.length); i++) {
			const j = i + Math.floor(random() * (a.length - i));
			[a[i], a[j]] = [a[j], a[i]];
		}
		return a.slice(0, n);
	};
	for (let ti = 0; ti < d.targets.length; ti++)
		if (d.taskLengths[ti] === 1) selected.add(ti);
	for (const length of [2, 3, 4, 5]) {
		const population: number[] = [];
		for (let ti = 0; ti < d.targets.length; ti++)
			if (Math.min(d.taskLengths[ti], 5) === length) population.push(ti);
		const head = [...population]
			.sort((a, b) => d.weights[b] - d.weights[a] || a - b)
			.slice(0, 200);
		const uniform = sample(population, 512);
		let mass = 0;
		const cumulative = population.map((ti) => (mass += d.weights[ti]));
		const draws = Array.from({ length: 2048 }, () => {
			const value = random() * mass;
			let lo = 0,
				hi = population.length - 1;
			while (lo < hi) {
				const mid = (lo + hi) >>> 1;
				if (cumulative[mid] > value) hi = mid;
				else lo = mid + 1;
			}
			return population[lo];
		});
		groups.push({
			length,
			populationTasks: population.length,
			populationMass: mass,
			head,
			uniform,
			draws,
		});
		for (const ti of [...head, ...uniform, ...draws]) selected.add(ti);
	}
	// Long lengths and multiple readings receive separate stress samples,
	// without changing the independently drawn frequency estimate.
	const stress: any[] = [];
	for (const length of [5, 6, 7, 8, 9, 10]) {
		const population: number[] = [];
		for (let ti = 0; ti < d.targets.length; ti++)
			if (Math.min(d.taskLengths[ti], 10) === length) population.push(ti);
		const uniform = sample(population, 128);
		stress.push({
			label: length === 10 ? "10+" : String(length),
			population: population.length,
			tasks: uniform,
		});
		for (const ti of uniform) selected.add(ti);
	}
	const labels = new Map<number, any>();
	const lookup =
		"abcdefghijklmnopqrstuvwxyz".repeat(3) +
		"ABCDEFGHIJKLMNOPQRSTUVWXYZ".repeat(3);
	for (const ti of selected) {
		const compiled: string[] = [];
		for (let ri = d.taskOffsets[ti]; ri < d.taskOffsets[ti + 1]; ri++) {
			const s = d.routeIds[ri];
			const code = d.tokens
				.slice(d.signatureOffsets[s], d.signatureOffsets[s + 1])
				.map((t: number) => lookup[t])
				.join("");
			compiled.push(code);
			if (
				scheme.capacity === "21x26" &&
				d.taskLengths[ti] === 2 &&
				d.routeAux[ri] === 0 &&
				/^[^aeiou][aeiou][^aeiou][a-z]$/.test(code)
			)
				compiled.push(code.slice(0, 3));
		}
		labels.set(ti, {
			task: ti,
			text: names[d.targets[ti]],
			length: d.taskLengths[ti],
			weight: d.weights[ti],
			compiled: [...new Set(compiled)],
		});
	}
	const singleRows = new Map<string, string[]>();
	for (const line of readFileSync("snow_pinyin.dict.yaml", "utf8").split(
		/\r?\n/,
	)) {
		const [text, p] = line.split("\t");
		if (!p || [...text].length !== 1) continue;
		const a = singleRows.get(text) || [];
		a.push(p);
		singleRows.set(text, a);
	}
	const selectedTexts = new Set(
		[...labels.values()].filter((x) => x.length > 1).map((x) => x.text),
	);
	const catalogRows = new Map<string, any[]>();
	for await (const line of createInterface({
		input: createReadStream(catalog),
		crlfDelay: Infinity,
	})) {
		if (!line) continue;
		const x = JSON.parse(line);
		if (selectedTexts.has(x.text)) {
			const rows = catalogRows.get(x.text) || [];
			rows.push(x);
			catalogRows.set(x.text, rows);
		}
	}
	for (const row of labels.values())
		if (row.length > 1) {
			const matches = (catalogRows.get(row.text) || []).filter(
				(x) => Math.abs(x.weight - row.weight) < 1e-7,
			);
			assert.ok(matches.length, `missing reading group: ${row.text}`);
			const routes = matches.map((x) => ({
				...x,
				generated: new Set<string>(
					x.readings.flatMap((r: string) =>
						ckt61StandardCodes(id, row.text, r.split(" ")).map((c) => c.code),
					),
				),
			}));
			for (const x of routes)
				x.overlap = row.compiled.filter((c: string) =>
					x.generated.has(c),
				).length;
			const max = Math.max(...routes.map((x) => x.overlap));
			const best = routes.filter((x) => x.overlap === max);
			row.readings = [...new Set(best.flatMap((x) => x.readings))];
			row.readingIdentityAmbiguous =
				best.length > 1 &&
				new Set(best.map((x) => [...x.generated].sort().join("|"))).size > 1;
		}
	const metadata = {
		id,
		schema: scheme.schemaId,
		capacity: scheme.capacity,
		inputHash: hash(`output/ckt61-progressive/inputs/${id}.sbs.json`),
		exeHash: hash(exe),
		configHash: hash("scripts/data/ckt61-search-approximation.json"),
		catalogHash: hash(catalog),
		groups,
		stress,
	};
	const occupied = new Set<string>(
		(d.singleLexicon?.entries || []).map((e: any) =>
			String.fromCharCode(97 + e.sound[0], 97 + e.sound[1] - 26),
		),
	);
	d = null;
	Bun.gc(true);
	const benchmark =
		"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
	const worker = launch(exe, [
		`output/ckt61-progressive/inputs/${id}.sbs.json`,
		join(benchmark, "tools/ckt_v4_upstream_role_tables.json"),
		ckt61ErrorProfile(benchmark),
		"scripts/data/ckt61-search-approximation.json",
	]);
	let prediction: any;
	try {
		await worker.ready;
		const a = "abcdefghijklmnopqrstuvwxyz";
		prediction = await worker.request({
			id: "expanded",
			layout: { initial: a, final: a },
			options: { auditTasks: [...selected] },
		});
	} finally {
		worker.child.stdin.end();
		if (worker.child.exitCode === null)
			await new Promise((r) => worker.child.once("exit", r));
	}
	const cases = prediction.audit.map((x: any) => {
		const row = labels.get(x.task),
			code = x.outcome[0],
			paths = new Set<string>(row.compiled);
		paths.add(code);
		for (const reading of row.length === 1
			? singleRows.get(row.text) || []
			: row.readings) {
			const routes = ckt61StandardCodes(id, row.text, reading.split(" "));
			for (const route of routes) {
				if (
					row.length === 1 &&
					(!route.code.startsWith(code.slice(0, 2)) || route.code.length > 6)
				)
					continue;
				paths.add(route.code);
				if (
					scheme.capacity === "21x26" &&
					row.length === 3 &&
					route.mainLength === 4 &&
					route.auxiliaryLength > 0
				) {
					const code = route.code.slice(0, 3) + route.code.slice(4);
					if (!occupied.has(code.slice(2, 4))) paths.add(code);
				}
				if (
					scheme.capacity === "21x26" &&
					row.length === 2 &&
					route.mainLength === 4 &&
					route.auxiliaryLength === 0 &&
					/^[^aeiou][aeiou][^aeiou][a-z]$/.test(route.code)
				)
					paths.add(route.code.slice(0, 3));
				if (
					scheme.capacity === "21x26" &&
					row.length >= 5 &&
					route.auxiliaryLength === 0
				)
					for (let n = 4; n < route.code.length; n++)
						paths.add(route.code.slice(0, n));
			}
		}
		return {
			...row,
			predicted: { code, rank: x.outcome[1], keys: physical(code) },
			paths: [...paths].sort(
				(a, b) => physical(a) - physical(b) || a.localeCompare(b),
			),
		};
	});
	writeFileSync(
		planFile,
		JSON.stringify(
			{
				...metadata,
				definition:
					"All scored singles; per word track: top 200, independent PPS 2048, uniform 512; extra 128 uniform per long length. Enumerate compiled routes and independently regenerated standard routes; no memorized shortcuts. Singles frozen primary sound through six keys; 21x26 long completion prefixes from four initials are included.",
				cases,
			},
			null,
			2,
		),
	);
	console.log(
		JSON.stringify({
			id,
			cases: cases.length,
			paths: new Set(cases.flatMap((x: any) => x.paths)).size,
			peakMiB: process.resourceUsage().maxRSS / 1024,
		}),
	);
	process.exit(0);
}
const plan = read(planFile);
assert.equal(plan.exeHash, hash(exe), "predictor changed during audit");
const kind = process.argv.includes("--single") ? "single" : "word";
const cases = plan.cases.filter(
	(x: any) => (x.length === 1) === (kind === "single"),
);
const oracle = new RimeCandidateOracle([plan.schema], {
	sourceDirectory: sourceFor(kind),
	cacheRoot: join(out, "cache", kind, id),
	compiledCacheRoot: resolve(
		kind === "single"
			? "output/ckt61-single-main/compiled"
			: "output/ckt61-prediction-audit/v6/words/compiled/aligned",
	),
	disabledFilters: ["snow.fix"],
});
const fingerprint = oracle.cacheDirectory().split(/[\\/]/).at(-1);
const log = join(out, `${id}.${kind}.${fingerprint}.jsonl`),
	observations = new Map<string, any>();
function ingest(
	file: string,
	field: string | null,
	fingerprintRequired = true,
) {
	// The native oracle temporarily switches cwd to its isolated deployment.
	file = resolve(workspace, file);
	if (!existsSync(file)) return;
	const d = read(file);
	if (fingerprintRequired && d.fingerprint !== fingerprint) return;
	for (const [code, o] of Object.entries<any>(field ? d[field] : d))
		observations.set(code, {
			code,
			candidates: o.candidates,
			completed: o.completed,
			commit: o.commit,
			pages: o.pages || [],
		});
}
if (kind === "single")
	ingest(
		`output/ckt61-prediction-audit/v6/${id}.observations.json`,
		"observations",
	);
else
	ingest(
		`output/ckt61-prediction-audit/v6/words/${id}.aligned.json`,
		"observations",
	);
if (existsSync(log))
	for (const line of readFileSync(log, "utf8").split(/\r?\n/))
		if (line) {
			const x = JSON.parse(line);
			observations.set(x.code, x);
		}
const wanted = new Map<string, number>();
for (const x of cases)
	wanted.set(
		x.predicted.code,
		Math.max(wanted.get(x.predicted.code) || 1, x.predicted.rank),
	);
let queried = 0;
function queryWanted() {
	for (const [code, required] of wanted) {
		const needed = Math.min(32, Math.ceil(required / 6) - 1),
			o = observations.get(code);
		if (
			o &&
			(needed === 0 ||
				!o.completed ||
				o.commit ||
				o.pages?.at(-1)?.last ||
				o.pages?.length > needed)
		)
			continue;
		const value = oracle.observeUncached(code, false);
		const pages =
			needed > 0 && value.completed && !value.commit
				? oracle.observePages(code, needed).pages
				: [];
		const record = { code, ...value, pages };
		observations.set(code, record);
		appendFileSync(log, JSON.stringify(record) + "\n");
		if (++queried % 1000 === 0)
			console.log(
				JSON.stringify({
					id,
					kind,
					queried,
					planned: wanted.size,
					peakMiB: process.resourceUsage().maxRSS / 1024,
				}),
			);
	}
}
try {
	oracle.selectSchema(plan.schema);
	oracle.setOptions({
		popping: true,
		buffered: false,
		character: false,
		ascii_mode: false,
		traditionalization: false,
	});
	// Verify the claimed endpoint before using its key count as a bound.
	queryWanted();
	for (const x of cases) {
		const o = observations.get(x.predicted.code);
		const verifiedFirst = auditFirst(o, x.text);
		for (const code of x.paths)
			if (!verifiedFirst || physical(code) < x.predicted.keys)
				wanted.set(
					code,
					Math.max(
						wanted.get(code) || 1,
						code === x.predicted.code ? x.predicted.rank : 1,
					),
				);
	}
	queryWanted();
} finally {
	oracle.close();
}
const results = cases.map((x: any) => {
	const endpoint = observations.get(x.predicted.code);
	const status = auditEndpoint(endpoint, x.text, x.predicted.rank),
		actual = status.rank;
	const firsts = x.paths.filter((code: string) => {
		const o = observations.get(code);
		return (
			o?.completed &&
			(o.commit ? o.commit === x.text : o.candidates[0] === x.text)
		);
	});
	firsts.sort(
		(a: string, b: string) => physical(a) - physical(b) || a.localeCompare(b),
	);
	const best = firsts[0] || null;
	return {
		...x,
		testedPaths: x.paths.filter((code: string) => wanted.has(code)),
		pruning:
			actual === 1
				? "Verified first-choice bound: only strictly fewer physical keys can improve."
				: "All enumerated standard routes queried for first choice.",
		actualRank: actual,
		endpointMatch: status.match,
		bestFirst: best,
		bestFirstKeys: best ? physical(best) : null,
		missedShorterFirst: best !== null && physical(best) < x.predicted.keys,
		missedAnyFirst: best !== null && actual !== 1,
		firstOptimal:
			best === null
				? null
				: actual === 1 && physical(best) === x.predicted.keys,
		bestMissingFromCompiled: best !== null && !x.compiled.includes(best),
		firstPage: observations.get(x.predicted.code).candidates,
	};
});
writeFileSync(
	join(out, `${id}.${kind}.json`),
	JSON.stringify({
		id,
		kind,
		fingerprint,
		dllHash: hash(oracle.runtimeDll),
		planHash: hash(planFile),
		definition: plan.definition,
		peakMiB: process.resourceUsage().maxRSS / 1024,
		queries: wanted.size,
		queried,
		cases: results,
		observations: Object.fromEntries(
			[...wanted.keys()].map((c) => [c, observations.get(c)]),
		),
	}),
);
console.log(
	JSON.stringify({
		id,
		kind,
		cases: results.length,
		endpointErrors: results.filter((x: any) => x.endpointMatch === false)
			.length,
		endpointUnknown: results.filter((x: any) => x.endpointMatch === null)
			.length,
		missedShorterFirst: results.filter((x: any) => x.missedShorterFirst).length,
		missedAnyFirst: results.filter((x: any) => x.missedAnyFirst).length,
		firstOptimal: results.filter((x: any) => x.firstOptimal).length,
		noFirst: results.filter((x: any) => x.bestFirst === null).length,
		peakMiB: process.resourceUsage().maxRSS / 1024,
	}),
);
