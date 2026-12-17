import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
const { launch } = require("./benchmark-ckt61-resident.js");
const root =
		process.argv[2] ||
		"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark",
	out = "output/ckt61-progressive";
mkdirSync(out, { recursive: true });
const alpha = "abcdefghijklmnopqrstuvwxyz",
	identity = { initial: alpha, final: alpha };
const swap = (s: string, a: string, b: string) =>
	[...s].map((c) => (c === a ? b : c === b ? a : c)).join("");
const layouts = [
	identity,
	{ initial: swap(alpha, "b", "p"), final: alpha },
	{ initial: alpha, final: swap(alpha, "a", "e") },
	{ initial: swap(alpha, "z", "s"), final: swap(alpha, "i", "o") },
];
const table = join(root, "tools/ckt_v4_upstream_role_tables.json"),
	errors = join(
		root,
		"research/.cache/ckt-long-code-audit-20261118/error-profile-all-roles.json",
	);
async function close(w: any) {
	w.child.stdin.end();
	if (w.child.exitCode === null)
		await new Promise((r) => w.child.once("exit", r));
}
const results: any = {
	definition:
		"serial final binary; each series warmup then 3 identity requests; changing layouts run once each; initialization excluded; cleanup included",
	members: {},
};
for (const id of ["rc26-shape", "rc26-tone"]) {
	const w = launch(
		resolve("output/ckt61-speed/rust-target/release/ckt61-stream.exe"),
		[`output/ckt61-aba/${id}.json`, table, errors],
	);
	const row: any = {};
	try {
		row.ready = await w.ready;
		for (const [name, options] of [
			["exact", {}],
			["progressive", { algorithm: "progressive" }],
			["unbalanced", { algorithm: "progressive", lengthBalance: false }],
		]) {
			await w.request({ id: "warm", layout: identity, options });
			const samples = [];
			for (let i = 0; i < 3; i++)
				samples.push(
					await w.request({ id: `${name}${i}`, layout: identity, options }),
				);
			row[name] = samples;
		}
		row.changed = [];
		for (const layout of layouts.slice(1))
			row.changed.push(
				await w.request({
					id: "changed",
					layout,
					options: { algorithm: "progressive" },
				}),
			);
	} finally {
		await close(w);
	}
	results.members[id] = row;
}
const payload = require(
	join(root, "tools/score_completion_ckt_v4"),
).loadPayload(join(root, "a7_CKT_R11.html"));
const { HEADS, FINALS } = require(join(root, "tools/ckt_v4_scheme_fixture"));
const entry = payload.entries.find(
	(e: any) => e.id === "RC26-39a5bfdc045342cd",
);
const state = (layout: any) =>
	[
		...HEADS.map(
			(h: string) => layout.initial[entry.initialMap[h].charCodeAt(0) - 65],
		),
		...FINALS.map(
			(f: string) => layout.final[entry.finalMap[f].charCodeAt(0) - 65],
		),
	].map((k) => k.charCodeAt(0) - 97);
const old = launch(
	resolve(
		"output/ckt61-speed/rust-target/release/score-untoned-r2-v52-stream.exe",
	),
	[join(root, "research/.cache/untoned-r2-v52-templates.json"), table, errors],
);
try {
	await old.ready;
	await old.request({ id: "warm", state: state(identity) });
	results.ckt52 = [];
	for (let i = 0; i < 3; i++)
		results.ckt52.push(
			await old.request({ id: String(i), state: state(identity) }),
		);
	results.ckt52Changed = [];
	for (const layout of layouts.slice(1))
		results.ckt52Changed.push(
			await old.request({ id: "changed", state: state(layout) }),
		);
} finally {
	await close(old);
}
// Production correction experiment uses separately labelled input, never mixed
// into the baseline timing or its equivalence assertions.
const sbs = `${out}/inputs/rc26-shape.sbs.json`;
if (existsSync(sbs)) {
	const w = launch(
		resolve("output/ckt61-speed/rust-target/release/ckt61-stream.exe"),
		[sbs, table, errors],
	);
	results.production = {};
	try {
		await w.ready;
		for (const [name, options] of [
			["balanced", { algorithm: "progressive", standardFixed: true }],
			[
				"unbalanced",
				{ algorithm: "progressive", standardFixed: true, lengthBalance: false },
			],
		]) {
			await w.request({ id: "warm", layout: identity, options });
			const samples = [];
			for (let i = 0; i < 3; i++)
				samples.push(
					await w.request({
						id: `${name}${i}`,
						layout: identity,
						options: { ...options, auditTasks: [66, 9415] },
					}),
				);
			results.production[name] = samples;
		}
	} finally {
		await close(w);
	}
}
writeFileSync(`${out}/final-timing.json`, JSON.stringify(results, null, 2));
const med = (a: any[]) => a.map((s) => s.seconds).sort((a, b) => a - b)[1];
const pair = (k: string) =>
	Object.values(results.members).reduce(
		(sum: number, r: any) => sum + med(r[k]),
		0,
	);
console.log(
	JSON.stringify({
		exactPair: pair("exact"),
		approxPair: pair("progressive"),
		unbalancedPair: pair("unbalanced"),
		ckt52Pair: med(results.ckt52),
		ratio: pair("progressive") / med(results.ckt52),
		production: results.production
			? {
					balanced: med(results.production.balanced),
					unbalanced: med(results.production.unbalanced),
					audit: results.production.balanced[0].audit,
				}
			: null,
	}),
);
