/** Fixed-seed, bounded-memory DLL audit of the standard two/three/four-word tracks. */
import { deserialize } from "bun:jsc";
import {
	readFileSync,
	writeFileSync,
	mkdirSync,
	existsSync,
	cpSync,
	readdirSync,
	appendFileSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import { neutralWordReadings } from "../lib/neutral-readings";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import { ckt61ErrorProfile } from "./ckt61-error-profile";
const { launch } = require("./benchmark-ckt61-resident.js");
const root = resolve("."),
	out = resolve(
		process.env.CKT61_AUDIT_OUTPUT || "output/ckt61-prediction-audit/v4",
	);
const drawsPerTrack = Number(process.env.CKT61_AUDIT_DRAWS || 1024);
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const hash = (p: string) =>
	createHash("sha256").update(readFileSync(p)).digest("hex");
const schemas: any = {
	"oc21-shape": "snow_landao",
	"oc21-tone": "snow_lanpin",
	"rc26-shape": "snow_hedao",
	"rc26-tone": "snow_hepin",
};
mkdirSync(out, { recursive: true });
if (process.argv.includes("--source")) {
	const source = join(out, "source");
	mkdirSync(source, { recursive: true });
	cpSync(
		resolve(
			process.env.CKT61_SINGLE_AUDIT_SOURCE ||
				"output/ckt61-single-main/standard-source",
		),
		source,
		{
			recursive: true,
		},
	);
	const eligibility = read("output/ckt61-base99/templates/eligibility.json"),
		contract = read("scripts/data/ckt61-contract.json");
	const training = require("../research/ckt61-training.js").trainingWords(
		readFileSync("snow_pinyin.base.dict.yaml", "utf8"),
		eligibility,
		neutralWordReadings(),
		contract.excludedScoringTargets,
	);
	const allowed = new Map(
		training.competitors.map((x: any) => [x.text, new Set(x.readings)]),
	);
	const base = readFileSync("snow_pinyin.base.dict.yaml", "utf8").split(
		/\r?\n/,
	);
	const marker = base.indexOf("...");
	if (marker < 0) throw Error("dictionary header missing");
	const selected = base.slice(marker + 1).filter((l) => {
		const [t, p] = l.split("\t");
		return (allowed.get(t) as Set<string>)?.has(p);
	});
	writeFileSync(
		join(source, "snow_pinyin.base.dict.yaml"),
		[...base.slice(0, marker + 1), ...selected, ""].join("\n"),
	);
	for (const name of readdirSync(source))
		if (/^snow_pinyin\.(?:ext|tencent|user)\.dict\.yaml$/.test(name)) {
			const rows = readFileSync(join(source, name), "utf8").split(/\r?\n/),
				end = rows.indexOf("...");
			if (end < 0) throw Error(name);
			writeFileSync(
				join(source, name),
				rows.slice(0, end + 1).join("\n") + "\n",
			);
		}
	const owners = join(source, "lua/snow/shortcut_owners");
	if (existsSync(owners))
		for (const name of readdirSync(owners))
			if (name.endsWith(".txt")) writeFileSync(join(owners, name), "");
	writeFileSync(
		join(source, "audit-contract.json"),
		JSON.stringify(
			{
				definition:
					"Standard-code objective counterfactual: frozen base-selected competitors only; ext/tencent/user empty; empty fixed and shortcut-ownership tables; no one-key prefix history; actual character dictionary readings retained except excluded texts. Not production accuracy.",
				excludeAlphanumeric: !readFileSync(
					join(source, "snow_pinyin.dict.yaml"),
					"utf8",
				)
					.split(/\r?\n/)
					.some((line) => /^[A-Za-z0-9]+\t/.test(line)),
				trainingAudit: training.audit,
				competitors: training.competitors.length,
				selectedRows: selected.length,
				sourceHashes: {
					"snow_pinyin.base.dict.yaml": hash("snow_pinyin.base.dict.yaml"),
					"scripts/research/ckt61-training.js": hash(
						"scripts/research/ckt61-training.js",
					),
				},
			},
			null,
			2,
		),
	);
	console.log(
		JSON.stringify({
			source,
			selectedRows: selected.length,
			competitors: training.competitors.length,
		}),
	);
	process.exit(0);
}
const id = process.argv[2] || "rc26-shape";
if (!schemas[id]) throw Error(id);
const file = `output/ckt61-progressive/inputs/${id}.sbs.json`,
	planFile = join(out, `${id}.plan.json`);
if (process.argv.includes("--prepare")) {
	const names: string[] = deserialize(
		readFileSync(`output/ckt61-base99/templates/${id}.bin`),
	).names;
	let d: any = read(file);
	const labels: any = {},
		groups: any[] = [];
	let seed = 0x6a09e667;
	const random = () => {
		seed ^= seed << 13;
		seed ^= seed >>> 17;
		seed ^= seed << 5;
		return (seed >>> 0) / 4294967296;
	};
	for (const length of [2, 3, 4]) {
		const candidates = d.targets
			.map((_: any, ti: number) => ti)
			.filter((ti: number) => d.taskLengths[ti] === length);
		const sorted = [...candidates].sort(
				(a, b) => d.weights[b] - d.weights[a] || a - b,
			),
			head = sorted.slice(0, 100),
			uniform: number[] = [];
		const pool = [...candidates];
		for (let i = 0; i < 128; i++) {
			const j = i + Math.floor(random() * (pool.length - i));
			[pool[i], pool[j]] = [pool[j], pool[i]];
			uniform.push(pool[i]);
		}
		let total = 0;
		const cumulative = candidates.map((ti: number) => (total += d.weights[ti]));
		const draws: number[] = [];
		for (let i = 0; i < drawsPerTrack; i++) {
			const p = random() * total;
			let lo = 0,
				hi = cumulative.length - 1;
			while (lo < hi) {
				const mid = (lo + hi) >>> 1;
				if (cumulative[mid] > p) hi = mid;
				else lo = mid + 1;
			}
			draws.push(candidates[lo]);
		}
		groups.push({
			length,
			populationTasks: candidates.length,
			populationMass: total,
			head,
			uniform,
			draws,
			definition: `100 highest-weight tasks; independent ${drawsPerTrack} frequency-proportional draws with replacement; 128 uniform tasks without replacement. PPS multiplicity, not a second frequency weight, estimates track mass accuracy.`,
		});
		for (const ti of new Set([...head, ...uniform, ...draws]))
			labels[ti] = {
				task: ti,
				text: names[d.targets[ti]],
				weight: d.weights[ti],
				length,
			};
	}
	// Named mechanism checks supplement the fixed sample; they do not enter
	// its frequency estimate, uniform estimate, or highest-weight denominator.
	const diagnosticTexts = new Set([
		"模式",
		"实施",
		"实时",
		"时区",
		"输入法",
		"人工智能",
		"门户网站",
		"市场经济",
		"经验值",
		"浙江省",
	]);
	for (let ti = 0; ti < d.targets.length; ti++)
		if (
			d.taskLengths[ti] >= 2 &&
			d.taskLengths[ti] <= 4 &&
			diagnosticTexts.has(names[d.targets[ti]])
		) {
			labels[ti] ??= {
				task: ti,
				text: names[d.targets[ti]],
				weight: d.weights[ti],
				length: d.taskLengths[ti],
				diagnosticOnly: true,
			};
		}
	const inputHash = hash(file);
	d = null;
	Bun.gc(true);
	const bench =
		"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
	const w = launch(join(out, "scorer.exe"), [
		file,
		join(bench, "tools/ckt_v4_upstream_role_tables.json"),
		ckt61ErrorProfile(bench),
		join(out, "options.json"),
	]);
	let result: any;
	try {
		await w.ready;
		const a = "abcdefghijklmnopqrstuvwxyz";
		result = await w.request({
			id: "word-audit-plan",
			layout: { initial: a, final: a },
			options: { auditTasks: Object.keys(labels).map(Number) },
		});
	} finally {
		w.child.stdin.end();
		if (w.child.exitCode === null)
			await new Promise((r) => w.child.once("exit", r));
	}
	const cases = result.audit.map((x: any) => ({
		...labels[x.task],
		code: x.outcome[0],
		rank: x.outcome[1],
		aux: x.outcome[2],
	}));
	writeFileSync(
		planFile,
		JSON.stringify(
			{
				id,
				schema: schemas[id],
				inputHash,
				config: read(join(out, "options.json")),
				exeHash: hash(join(out, "scorer.exe")),
				groups,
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
			groups: groups.map((g) => ({ length: g.length, draws: g.draws.length })),
		}),
	);
	process.exit(0);
}
const plan = read(planFile),
	production = process.argv.includes("--production"),
	variant = production ? "production-unfixed" : "aligned";
const oracle = new RimeCandidateOracle([plan.schema], {
	sourceDirectory: production ? undefined : join(out, "source"),
	cacheRoot: join(out, "cache", variant, id),
	compiledCacheRoot: join(out, "compiled", variant),
	disabledFilters: ["snow.fix"],
});
const fingerprint = oracle.cacheDirectory().split(/[\\/]/).at(-1),
	log = join(out, `${id}.${variant}.${fingerprint}.jsonl`),
	observations: any = {};
if (process.env.CKT61_WORD_SEED) {
	const seedFile = join(
		resolve(process.env.CKT61_WORD_SEED),
		`${id}.${variant}.json`,
	);
	if (existsSync(seedFile)) {
		const seed = read(seedFile);
		if (seed.fingerprint === fingerprint)
			Object.assign(observations, seed.observations);
	}
}
if (existsSync(log))
	for (const l of readFileSync(log, "utf8").split(/\r?\n/))
		if (l) {
			const x = JSON.parse(l);
			observations[x.code] = x;
		}
const wanted = new Map<string, number>();
const chosen = production
	? plan.cases.filter((x: any) =>
			plan.groups.some((g: any) => g.head.includes(x.task)),
		)
	: plan.cases;
for (const x of chosen)
	wanted.set(x.code, Math.max(wanted.get(x.code) || 0, x.rank));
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
	console.log(
		JSON.stringify({
			id,
			variant,
			cases: chosen.length,
			codes: wanted.size,
			status: "query",
		}),
	);
	for (const [code, requiredRank] of wanted) {
		if (observations[code] && observations[code].requiredRank >= requiredRank)
			continue;
		const prefixes: any[] = [];
		const observation = oracle.observeUncached(code, false, (p, o) =>
			prefixes.push({ code: p, ...o }),
		);
		const pages =
			requiredRank > 6 && observation.completed && !observation.commit
				? oracle.observePages(code, Math.ceil(requiredRank / 6) - 1).pages
				: [];
		const record = { code, requiredRank, ...observation, prefixes, pages };
		observations[code] = record;
		appendFileSync(log, JSON.stringify(record) + "\n");
		if (++queried % 250 === 0)
			console.log(JSON.stringify({ id, variant, queried, total: wanted.size }));
	}
} finally {
	oracle.close();
}
writeFileSync(
	join(out, `${id}.${variant}.json`),
	JSON.stringify(
		{
			id,
			variant,
			fingerprint,
			dll: oracle.runtimeDll,
			dllHash: hash(oracle.runtimeDll),
			definition: production
				? "Current production dictionaries, snow.fix disabled, no live user history; only top-100 tasks per length"
				: read(join(out, "source/audit-contract.json")),
			cases: chosen,
			peakMiB: process.resourceUsage().maxRSS / 1024,
			groups: plan.groups,
			observations,
		},
		null,
		2,
	),
);
console.log(JSON.stringify({ id, variant, queried, status: "complete" }));
