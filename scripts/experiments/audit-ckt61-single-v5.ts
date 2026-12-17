/** Full scored-character audit; preserve v4 outputs and supplement only new paths/pages. */
import { deserialize } from "bun:jsc";
import {
	readFileSync,
	writeFileSync,
	mkdirSync,
	existsSync,
	appendFileSync,
	readdirSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import { ckt61ErrorProfile } from "./ckt61-error-profile";
const { launch } = require("./benchmark-ckt61-resident.js");
const id = process.argv[2] || "rc26-shape",
	out = resolve(
		process.env.CKT61_SINGLE_OUTPUT || "output/ckt61-prediction-audit/v5",
	),
	input = `output/ckt61-progressive/inputs/${id}.sbs.json`,
	root = "D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
mkdirSync(out, { recursive: true });
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const preparing = process.argv.includes("--prepare"),
	probing = process.argv.includes("--probe-only");
if (!preparing && !probing) {
	execFileSync(process.execPath, [import.meta.path, id, "--prepare"], {
		stdio: "inherit",
		windowsHide: true,
	});
	execFileSync(process.execPath, [import.meta.path, id, "--probe-only"], {
		stdio: "inherit",
		windowsHide: true,
	});
	process.exit(0);
}
const noAlphanumeric =
	require("../data/ckt61-search-approximation.json").options
		.excludeAlphanumeric === true;
const baseline = read(
		`${process.env.CKT61_SINGLE_BASELINE || "output/ckt61-single-main"}/${id}.predictions.json`,
	),
	old = noAlphanumeric
		? null
		: read(`output/ckt61-single-main/${id}.standard.json`);
if (preparing) {
	const names: string[] = deserialize(
		readFileSync(`output/ckt61-base99/templates/${id}.bin`),
	).names;
	let d = read(input);
	const labels: any = {},
		tasks: number[] = [];
	for (let ti = 0; ti < d.targets.length; ti++)
		if (d.taskLengths[ti] === 1) {
			labels[ti] = { text: names[d.targets[ti]], weight: d.weights[ti] };
			tasks.push(ti);
		}
	d = null;
	Bun.gc(true);
	const worker = launch(
		resolve("output/ckt61-speed/rust-target/release/ckt61-stream.exe"),
		[
			input,
			join(root, "tools/ckt_v4_upstream_role_tables.json"),
			ckt61ErrorProfile(root),
			"scripts/data/ckt61-search-approximation.json",
		],
	);
	let result: any;
	try {
		await worker.ready;
		const a = "abcdefghijklmnopqrstuvwxyz";
		result = await worker.request({
			id: "single-v5-audit",
			layout: { initial: a, final: a },
			options: { auditTasks: tasks },
		});
	} finally {
		worker.child.stdin.end();
		if (worker.child.exitCode === null)
			await new Promise((r) => worker.child.once("exit", r));
	}
	const byText = new Map(baseline.cases.map((x: any) => [x.text, x]));
	const cases = result.audit.map((x: any) => ({
		...(byText.get(labels[x.task].text) as any),
		...labels[x.task],
		main: { code: x.outcome[0], rank: x.outcome[1], aux: x.outcome[2] },
		baseline: (byText.get(labels[x.task].text) as any).main,
	}));
	writeFileSync(
		join(out, `${id}.predictions.json`),
		JSON.stringify(
			{
				id,
				schema: baseline.schema,
				policy: read("scripts/data/ckt61-search-approximation.json"),
				inputHash: createHash("sha256")
					.update(readFileSync(input))
					.digest("hex"),
				cases,
			},
			null,
			2,
		),
	);
	process.exit(0);
}
const cases = read(join(out, `${id}.predictions.json`)).cases;
const source = resolve(
		noAlphanumeric
			? "output/ckt61-prediction-audit/v5/single-source"
			: "output/ckt61-single-main/standard-source",
	),
	contract = read(join(source, "audit-contract.json"));
if (
	!noAlphanumeric &&
	JSON.stringify(contract) !== JSON.stringify(old.definition)
)
	throw Error(
		"standard-source contract changed: do not reuse baseline observations",
	);
const cache = resolve(`output/ckt61-single-main/query-cache/${id}/standard`),
	existingFingerprints = new Set(readdirSync(cache));
const oracle = new RimeCandidateOracle([baseline.schema], {
	sourceDirectory: source,
	cacheRoot: cache,
	compiledCacheRoot: resolve("output/ckt61-single-main/compiled"),
	disabledFilters: ["snow.fix"],
});
const fingerprint = oracle.cacheDirectory().split(/[\\/]/).at(-1)!;
const observations: any =
	!noAlphanumeric && existingFingerprints.has(fingerprint)
		? { ...old.observations }
		: {};
if (noAlphanumeric && process.env.CKT61_SINGLE_SEED) {
	const seedFile = join(
		resolve(process.env.CKT61_SINGLE_SEED),
		`${id}.observations.json`,
	);
	if (existsSync(seedFile)) {
		const seed = read(seedFile);
		if (seed.fingerprint === fingerprint)
			Object.assign(observations, seed.observations);
	}
}
const log = join(out, `${id}.${fingerprint}.jsonl`);
if (existsSync(log))
	for (const l of readFileSync(log, "utf8").split(/\r?\n/))
		if (l) {
			const x = JSON.parse(l);
			observations[x.code] = x;
		}
const plan = new Map<string, number>();
for (const x of cases)
	for (const p of [x.main, x.baseline])
		plan.set(p.code, Math.max(plan.get(p.code) || 0, p.rank));
let queried = 0;
try {
	oracle.selectSchema(baseline.schema);
	oracle.setOptions({
		popping: true,
		buffered: false,
		character: false,
		ascii_mode: false,
		traditionalization: false,
	});
	for (const [code, rank] of plan) {
		const o = observations[code],
			needed = Math.ceil(rank / 6);
		if (
			o &&
			(needed === 1 ||
				!o.completed ||
				o.commit ||
				o.pages?.at(-1)?.last ||
				o.pages?.length >= needed)
		)
			continue;
		const prefixes: any[] = [];
		const observation = oracle.observeUncached(code, false, (p, o) =>
			prefixes.push({ code: p, ...o }),
		);
		const pages =
			rank > 6 && observation.completed && !observation.commit
				? oracle.observePages(code, needed - 1).pages
				: [];
		const record = { code, ...observation, prefixes, pages };
		observations[code] = record;
		appendFileSync(log, JSON.stringify(record) + "\n");
		if (++queried % 500 === 0) console.log(JSON.stringify({ id, queried }));
	}
} finally {
	oracle.close();
}
writeFileSync(
	join(out, `${id}.observations.json`),
	JSON.stringify({
		id,
		fingerprint,
		definition: contract,
		dll: oracle.runtimeDll,
		dllHash: createHash("sha256")
			.update(readFileSync(oracle.runtimeDll))
			.digest("hex"),
		peakMiB: process.resourceUsage().maxRSS / 1024,
		observations,
	}),
);
function rank(o: any, text: string) {
	if (!o.completed) return 0;
	if (o.commit) return o.commit === text ? 1 : 0;
	for (const p of o.pages || []) {
		const i = p.candidates.indexOf(text);
		if (i >= 0) return p.page * 6 + i + 1;
	}
	return o.candidates.indexOf(text) + 1;
}
const errors = cases
	.filter((x: any) => rank(observations[x.main.code], x.text) !== x.main.rank)
	.map((x: any) => ({
		...x,
		actualRank: rank(observations[x.main.code], x.text),
		firstPage: observations[x.main.code].candidates,
	}));
writeFileSync(join(out, `${id}.errors.json`), JSON.stringify(errors, null, 2));
console.log(
	JSON.stringify({
		id,
		cases: cases.length,
		errors: errors.length,
		errorMass: errors.reduce((s: number, x: any) => s + x.weight, 0),
		queried,
		examples: errors.slice(0, 12),
	}),
);
