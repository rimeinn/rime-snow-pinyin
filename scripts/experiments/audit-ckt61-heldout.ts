/** Held-out sound-key permutation: independent schema deployment, unchanged predictor. */
import { readFileSync, writeFileSync, mkdirSync, cpSync } from "node:fs";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import { load, dump } from "js-yaml";
import { deserialize } from "bun:jsc";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import { ckt61ErrorProfile } from "./ckt61-error-profile";
const { launch } = require("./benchmark-ckt61-resident.js");
const roleSpecific = process.env.CKT61_HELDOUT_ROLES === "1";
const out = resolve(
		`output/ckt61-prediction-audit/v6/${roleSpecific ? "heldout-roles" : "heldout"}`,
	),
	source = join(out, "source");
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const hash = (p: string) =>
	createHash("sha256").update(readFileSync(p)).digest("hex");
const alphabet = "abcdefghijklmnopqrstuvwxyz";
const permute = (s: string) =>
	s.replace(/[bp]/g, (c) => (c === "b" ? "p" : "b"));
const layout = {
	initial: permute(alphabet),
	final: roleSpecific
		? alphabet.replace(/[dt]/g, (c) => (c === "d" ? "t" : "d"))
		: permute(alphabet),
};
mkdirSync(out, { recursive: true });
if (process.argv.includes("--source")) {
	cpSync(resolve("output/ckt61-prediction-audit/v6/words/source"), source, {
		recursive: true,
	});
	for (const [file, key] of [
		["snow_lanpin.schema.yaml", "sanpin_algebra"],
		["snow_shenyun_common.yaml", "shenyun_algebra"],
	]) {
		const p = join(source, file),
			d: any = load(readFileSync(p, "utf8"));
		const rules = d[key];
		const additions = roleSpecific
			? [
					"xform/^b/P/",
					"xform/^p/B/",
					"xform/^([A-Za-z])d/$1T/",
					"xform/^([A-Za-z])t/$1D/",
					"xlit/PBTD/pbtd/",
				]
			: ["xlit/bp/pb/"];
		if (Array.isArray(rules)) rules.push(...additions);
		else (rules.__append ??= []).push(...additions);
		writeFileSync(p, dump(d, { lineWidth: -1 }));
	}
	writeFileSync(
		join(source, "heldout-contract.json"),
		JSON.stringify(
			{
				layout,
				definition: `${roleSpecific ? "Initial b/p and final d/t independent permutations" : "Global b/p sound-key permutation in both roles"}; auxiliary keys unchanged; isolated no-alphanumeric, no-fixed, empty-user, base-selected source; production uniform paging retained.`,
			},
			null,
			2,
		),
	);
	process.exit(0);
}
const id = process.argv[2] || "rc26-shape",
	planFile = join(out, `${id}.plan.json`);
if (process.argv.includes("--prepare")) {
	const single = read(
		`output/ckt61-prediction-audit/v6/${id}.predictions.json`,
	);
	const words = read(`output/ckt61-prediction-audit/v6/words/${id}.plan.json`);
	const d = read(`output/ckt61-progressive/inputs/${id}.sbs.json`);
	const names: string[] = deserialize(
		readFileSync(`output/ckt61-base99/templates/${id}.bin`),
	).names;
	const selected = new Map<number, any>();
	let state = 0x613927;
	const random = () => {
		state ^= state << 13;
		state ^= state >>> 17;
		state ^= state << 5;
		return (state >>> 0) / 4294967296;
	};
	for (const length of [1, 2, 3, 4]) {
		const rows =
			length === 1
				? single.cases.map((x: any) => ({ ...x, code: x.main.code }))
				: words.cases.filter((x: any) => x.length === length);
		const changed = rows.filter((x: any) => /[bp]/.test(x.code));
		for (let i = 0; i < Math.min(64, changed.length); i++) {
			const j = i + Math.floor(random() * (changed.length - i));
			[changed[i], changed[j]] = [changed[j], changed[i]];
			const x = changed[i];
			const ti =
				x.task ??
				d.targets.findIndex(
					(t: number, ti: number) =>
						d.taskLengths[ti] === 1 && names[t] === x.text,
				);
			if (ti < 0) throw Error("missing held-out target");
			selected.set(ti, {
				task: ti,
				text: x.text,
				length,
				originalCode: x.code,
			});
		}
	}
	const bench =
		"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
	const worker = launch(
		resolve("output/ckt61-speed/rust-target/release/ckt61-stream.exe"),
		[
			`output/ckt61-progressive/inputs/${id}.sbs.json`,
			join(bench, "tools/ckt_v4_upstream_role_tables.json"),
			ckt61ErrorProfile(bench),
			"scripts/data/ckt61-search-approximation.json",
		],
	);
	let result: any;
	try {
		await worker.ready;
		result = await worker.request({
			id: "heldout",
			layout,
			options: { auditTasks: [...selected.keys()] },
		});
	} finally {
		worker.child.stdin.end();
		if (worker.child.exitCode === null)
			await new Promise((r) => worker.child.once("exit", r));
	}
	const cases = result.audit.map((x: any) => ({
		...selected.get(x.task),
		code: x.outcome[0],
		rank: x.outcome[1],
	}));
	writeFileSync(
		planFile,
		JSON.stringify(
			{
				id,
				schema: single.schema,
				layout,
				cases,
				predictorHash: hash(
					"output/ckt61-speed/rust-target/release/ckt61-stream.exe",
				),
			},
			null,
			2,
		),
	);
	process.exit(0);
}
const plan = read(planFile);
const oracle = new RimeCandidateOracle([plan.schema], {
	sourceDirectory: source,
	cacheRoot: join(out, "cache", id),
	compiledCacheRoot: join(out, "compiled"),
	disabledFilters: ["snow.fix"],
});
const observations: any = {};
const required = new Map<string, number>();
for (const x of plan.cases)
	required.set(x.code, Math.max(required.get(x.code) || 0, x.rank));
try {
	oracle.selectSchema(plan.schema);
	oracle.setOptions({
		popping: true,
		buffered: false,
		character: false,
		ascii_mode: false,
		traditionalization: false,
	});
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
const cases = plan.cases.map((x: any) => {
	const o = observations[x.code];
	let actual = !o.completed
		? 0
		: o.commit
			? Number(o.commit === x.text)
			: o.candidates.indexOf(x.text) + 1;
	for (const p of o.pages) {
		const i = p.candidates.indexOf(x.text);
		if (i >= 0) {
			actual = p.page * 6 + i + 1;
			break;
		}
	}
	return { ...x, actual, matches: actual === x.rank };
});
const result = {
	...plan,
	definition: read(join(source, "heldout-contract.json")),
	fingerprint: oracle.cacheDirectory().split(/[\\/]/).at(-1),
	dllHash: hash(oracle.runtimeDll),
	cases,
	observations,
	peakMiB: process.resourceUsage().maxRSS / 1024,
};
writeFileSync(join(out, `${id}.json`), JSON.stringify(result, null, 2));
console.log(
	JSON.stringify({
		id,
		tracks: [1, 2, 3, 4].map((length) => ({
			length,
			cases: cases.filter((x: any) => x.length === length).length,
			errors: cases.filter((x: any) => x.length === length && !x.matches)
				.length,
		})),
	}),
);
