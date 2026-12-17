/** Compare corrected predictions against frozen native observations, then query new endpoints. */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
	appendFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import {
	auditEndpoint,
	auditFirst,
	auditPhysicalKeys,
} from "./ckt61-audit-metrics";

const { launch } = require("./benchmark-ckt61-resident.js");
const id = process.argv[2] || "rc26-shape",
	out = resolve("output/ckt61-prediction-audit/v7");
mkdirSync(out, { recursive: true });
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const hash = (p: string) =>
	createHash("sha256").update(readFileSync(p)).digest("hex");
const oldRoot = resolve("output/ckt61-prediction-audit/v6-expanded");
if (process.argv.includes("--prepare")) {
	const old = read(join(oldRoot, `${id}.plan.json`));
	let d: any = read(`output/ckt61-progressive/inputs-v7/${id}.sbs.json`);
	const migration = new Map(
		d.originalTaskIds.map((old: number, i: number) => [old, i]),
	);
	const labels: any[] = old.cases
		.filter((x: any) => migration.has(x.task))
		.map((x: any) => ({ ...x, oldTask: x.task, task: migration.get(x.task) }));
	const names: string[] = read("output/ckt61-fix-v7/names-rc26-shape.json");
	const selected = new Set(labels.map((x) => x.task)),
		heldoutGroups: any[] = [];
	let state = 0x71e5a901;
	const random = () => {
		state ^= state << 13;
		state ^= state >>> 17;
		state ^= state << 5;
		return (state >>> 0) / 4294967296;
	};
	for (const length of [2, 3, 4, 5]) {
		const population: number[] = [];
		for (let ti = 0; ti < d.targets.length; ti++)
			if (Math.min(d.taskLengths[ti], 5) === length && !selected.has(ti))
				population.push(ti);
		let mass = 0;
		const cumulative = population.map((ti) => (mass += d.weights[ti]));
		const draws = Array.from({ length: 512 }, () => {
			const v = random() * mass;
			let lo = 0,
				hi = population.length - 1;
			while (lo < hi) {
				const mid = (lo + hi) >>> 1;
				if (cumulative[mid] > v) hi = mid;
				else lo = mid + 1;
			}
			return population[lo];
		});
		const uniform: number[] = [];
		for (let i = 0; i < 128; i++) {
			const j = i + Math.floor(random() * (population.length - i));
			[population[i], population[j]] = [population[j], population[i]];
			uniform.push(population[i]);
		}
		heldoutGroups.push({
			length,
			populationTasks: population.length,
			populationMass: mass,
			draws,
			uniform,
		});
		for (const ti of new Set([...draws, ...uniform])) {
			selected.add(ti);
			labels.push({
				task: ti,
				oldTask: d.originalTaskIds[ti],
				text: names[d.targets[ti]],
				length: d.taskLengths[ti],
				weight: d.weights[ti],
				paths: [],
				heldout: true,
				predicted: null,
			});
		}
	}
	const exe = resolve(
		"output/ckt61-speed/rust-target-v7/release/ckt61-stream.exe",
	);
	d = null;
	Bun.gc(true);
	const w = launch(exe, [
		`output/ckt61-progressive/inputs-v7/${id}.sbs.json`,
		"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark/tools/ckt_v4_upstream_role_tables.json",
		"output/ckt61-prediction-audit/rebuilt-errors/error-profile-all-roles.json",
		"scripts/data/ckt61-search-approximation.json",
	]);
	let r: any;
	try {
		await w.ready;
		r = await w.request({
			id,
			layout: {
				initial: "abcdefghijklmnopqrstuvwxyz",
				final: "abcdefghijklmnopqrstuvwxyz",
			},
			options: { auditTasks: labels.map((x: any) => x.task) },
		});
	} finally {
		w.child.stdin.end();
		if (w.child.exitCode === null)
			await new Promise((r) => w.child.once("exit", r));
	}
	const byTask = new Map(r.audit.map((x: any) => [x.task, x]));
	const cases = labels.map((x: any) => {
		const a: any = byTask.get(x.task);
		return {
			...x,
			previous: x.predicted,
			predicted: { code: a.outcome[0], rank: a.outcome[1], aux: a.outcome[2] },
		};
	});
	writeFileSync(
		join(out, `${id}.plan.json`),
		JSON.stringify(
			{
				id,
				schema: old.schema,
				exeHash: hash(exe),
				inputHash: hash(`output/ckt61-progressive/inputs-v7/${id}.sbs.json`),
				oldPlanHash: hash(join(oldRoot, `${id}.plan.json`)),
				groups: old.groups,
				heldoutGroups,
				cases,
			},
			null,
			2,
		),
	);
	console.log(
		JSON.stringify({
			id,
			stage: "prepare",
			cases: cases.length,
			seconds: r.seconds,
			peakMiB: r.memory.peakMiB,
		}),
	);
	process.exit(0);
}
const plan = read(join(out, `${id}.plan.json`)),
	kind = process.argv.includes("--single") ? "single" : "word";
const old = read(join(oldRoot, `${id}.${kind}.json`));
const cases = plan.cases.filter(
	(x: any) => (x.length === 1) === (kind === "single"),
);
// Reusing native evidence is independent of the scoring executable: identical schema/runtime
// sources and physical input produce the same frozen, no-learning native menu.
const observations = new Map<string, any>(Object.entries(old.observations));
const oracle = new RimeCandidateOracle([plan.schema], {
	sourceDirectory: resolve(
		kind === "single"
			? "output/ckt61-prediction-audit/v5/single-source"
			: "output/ckt61-prediction-audit/v6/words/source",
	),
	cacheRoot: join(out, "cache", id, kind),
	compiledCacheRoot: resolve(
		kind === "single"
			? "output/ckt61-single-main/compiled"
			: "output/ckt61-prediction-audit/v6/words/compiled/aligned",
	),
	disabledFilters: ["snow.fix"],
});
const fingerprint = oracle.cacheDirectory().split(/[\\/]/).at(-1);
const bridge = read(
	join(
		oldRoot,
		`${id}.${kind === "single" ? "single-commits" : "commits"}.json`,
	),
);
assert.equal(
	bridge.fingerprint,
	fingerprint,
	"native runtime changed since the audited source snapshot",
);
assert.equal(bridge.dllHash, hash(oracle.runtimeDll));
const log = join(out, `${id}.${kind}.${fingerprint}.jsonl`);
if (existsSync(log))
	for (const l of readFileSync(log, "utf8").split(/\r?\n/))
		if (l) {
			const x = JSON.parse(l);
			observations.set(x.code, x);
		}
let queried = 0;
try {
	oracle.selectSchema(plan.schema);
	oracle.setOptions({
		popping: true,
		buffered: false,
		character: false,
		ascii_mode: false,
		traditionalization: false,
	});
	for (const x of cases) {
		const code = x.predicted.code,
			expected = x.predicted.rank;
		let o = observations.get(code);
		if (o && auditEndpoint(o, x.text, expected).match !== null) continue;
		const value = oracle.observeUncached(code, false);
		const pages =
			expected > 6 && value.completed && !value.commit
				? oracle.observePages(code, Math.min(32, Math.ceil(expected / 6) - 1))
						.pages
				: [];
		o = { code, ...value, pages };
		observations.set(code, o);
		appendFileSync(log, JSON.stringify(o) + "\n");
		if (++queried % 500 === 0)
			console.log(JSON.stringify({ id, kind, queried }));
	}
} finally {
	oracle.close();
}
const results = cases.map((x: any) => {
	const status = auditEndpoint(
		observations.get(x.predicted.code),
		x.text,
		x.predicted.rank,
	);
	const firsts = [...new Set<string>([...x.paths, x.predicted.code])].filter(
		(code) => auditFirst(observations.get(code), x.text),
	);
	firsts.sort(
		(a, b) => auditPhysicalKeys(a) - auditPhysicalKeys(b) || a.localeCompare(b),
	);
	const bestFirst = firsts[0] ?? null;
	return {
		...x,
		...status,
		bestFirst,
		missedShorterFirst:
			bestFirst !== null &&
			auditPhysicalKeys(bestFirst) < auditPhysicalKeys(x.predicted.code),
		missedAnyFirst: bestFirst !== null && status.rank !== 1,
		firstPage: observations.get(x.predicted.code).candidates,
	};
});
const byOld = new Map(results.map((x: any) => [x.oldTask, x]));
const groups =
	kind === "single"
		? []
		: plan.groups.map((g: any) => {
				const draws = g.draws
					.filter((t: number) => byOld.has(t))
					.map((t: number) => byOld.get(t));
				return {
					length: g.length,
					draws: draws.length,
					hits: draws.filter((x: any) => x.match === true).length,
					unknown: draws.filter((x: any) => x.match === null).length,
				};
			});
const byTask = new Map(results.map((x: any) => [x.task, x]));
const heldoutGroups =
	kind === "single"
		? []
		: plan.heldoutGroups.map((g: any) => {
				const draws = g.draws.map((t: number) => byTask.get(t));
				const uniform = g.uniform.map((t: number) => byTask.get(t));
				return {
					length: g.length,
					draws: draws.length,
					hits: draws.filter((x: any) => x.match === true).length,
					unknown: draws.filter((x: any) => x.match === null).length,
					uniform: uniform.length,
					uniformHits: uniform.filter((x: any) => x.match === true).length,
				};
			});
writeFileSync(
	join(out, `${id}.${kind}.json`),
	JSON.stringify(
		{
			id,
			kind,
			fingerprint,
			dllHash: hash(oracle.runtimeDll),
			planHash: hash(join(out, `${id}.plan.json`)),
			groups,
			heldoutGroups,
			nativeEvidence: {
				priorFile: join(oldRoot, `${id}.${kind}.json`),
				priorHash: hash(join(oldRoot, `${id}.${kind}.json`)),
				queryLog: log,
				bridgeHash: hash(
					join(
						oldRoot,
						`${id}.${kind === "single" ? "single-commits" : "commits"}.json`,
					),
				),
			},
			cases: results,
			observations: Object.fromEntries(observations),
		},
		null,
		2,
	),
);
writeFileSync(
	join(out, `${id}.${kind}.errors.json`),
	JSON.stringify(
		results.filter((x: any) => x.match !== true),
		null,
		2,
	),
);
console.log(
	JSON.stringify({
		id,
		kind,
		queried,
		errors: results.filter((x: any) => x.match === false).length,
		unknown: results.filter((x: any) => x.match === null).length,
		missedShorter: results.filter(
			(x: any) => x.length <= 4 && x.missedShorterFirst,
		).length,
		missedAny: results.filter((x: any) => x.length <= 4 && x.missedAnyFirst)
			.length,
		groups,
		heldoutGroups,
	}),
);
