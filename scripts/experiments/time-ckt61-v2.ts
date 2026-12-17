/** Serial warm resident timing of the latest scoring contract. */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const { launch } = require("./benchmark-ckt61-resident.js");
const root =
		process.argv[2] ||
		"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark",
	out =
		process.argv[3] ||
		(require("../data/ckt61-search-approximation.json").version ===
		"ckt61-progressive-annealing-v5"
			? "output/ckt61-progressive/scores-v5"
			: require("../data/ckt61-search-approximation.json").version ===
					"ckt61-progressive-annealing-v4"
				? "output/ckt61-progressive/scores-v4"
				: require("../data/ckt61-search-approximation.json").version ===
						"ckt61-progressive-annealing-v3"
					? "output/ckt61-progressive/scores-v3"
					: "output/ckt61-progressive/scores-v2");
mkdirSync(out, { recursive: true });
const scores = JSON.parse(readFileSync(`${out}/scores.json`, "utf8"));
const alpha = "abcdefghijklmnopqrstuvwxyz",
	layout = { initial: alpha, final: alpha };
const exe = resolve("output/ckt61-speed/rust-target/release/ckt61-stream.exe");
const table = join(root, "tools/ckt_v4_upstream_role_tables.json"),
	errors = join(
		root,
		"research/.cache/ckt-long-code-audit-20261118/error-profile-all-roles.json",
	);
const results: any = {
	definition:
		"serial resident worker; one warmup, five ordinary samples and separate profiling request; Rust request-local cleanup included; initialization excluded; no cached final layout score",
	members: {},
};
async function close(w: any) {
	w.child.stdin.end();
	if (w.child.exitCode === null)
		await new Promise((r) => w.child.once("exit", r));
}
const median = (values: number[]) =>
	[...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
for (const row of scores.rows) {
	const input = `output/ckt61-progressive/inputs/${row.id}.sbs.json`,
		w = launch(exe, [
			input,
			table,
			errors,
			"scripts/data/ckt61-search-approximation.json",
		]);
	try {
		const ready = await w.ready;
		await w.request({ id: "warm", layout });
		const samples = [];
		for (let i = 0; i < 5; i++)
			samples.push(await w.request({ id: String(i), layout }));
		const profile = await w.request({
			id: "profile",
			layout,
			options: { profile: true },
		});
		assert.deepEqual(profile.tracks, samples[0].tracks);
		assert.deepEqual(
			samples[0].tracks,
			JSON.parse(readFileSync(`${out}/${row.id}.json`, "utf8")).sample.tracks,
		);
		results.members[row.id] = { ready, samples, profile };
		console.log(
			JSON.stringify({
				id: row.id,
				seconds: median(samples.map((s) => s.seconds)),
				profile: profile.profile,
				buildMs: profile.buildSeconds * 1000,
			}),
		);
	} finally {
		await close(w);
	}
}
const payload = require(
	join(root, "tools/score_completion_ckt_v4"),
).loadPayload(join(root, "a7_CKT_R11.html"));
const { HEADS, FINALS } = require(join(root, "tools/ckt_v4_scheme_fixture"));
const entry = payload.entries.find(
	(e: any) => e.id === "RC26-39a5bfdc045342cd",
);
const state = [
	...HEADS.map((h: string) => entry.initialMap[h]),
	...FINALS.map((f: string) => entry.finalMap[f]),
].map((k) => k.charCodeAt(0) - 65);
for (const [label, binary] of [
	["plain", "score-untoned-r2-v52-stream.exe"],
	["profile", "ckt52-profile.exe"],
]) {
	const w = launch(resolve("output/ckt61-speed/rust-target/release", binary), [
		join(root, "research/.cache/untoned-r2-v52-templates.json"),
		table,
		errors,
	]);
	try {
		const ready = await w.ready;
		await w.request({ id: "warm", state });
		const samples = [];
		for (let i = 0; i < 5; i++)
			samples.push(await w.request({ id: String(i), state }));
		results[label] = { ready, samples };
	} finally {
		await close(w);
	}
}
assert.deepEqual(
	results.plain.samples[0].modes,
	results.profile.samples[0].modes,
);
results.exeHash = createHash("sha256").update(readFileSync(exe)).digest("hex");
writeFileSync(`${out}/timing.json`, JSON.stringify(results, null, 2));
const old = median(results.plain.samples.map((s: any) => s.seconds));
const pair = (ids: string[]) =>
	ids.reduce(
		(sum, id) =>
			sum + median(results.members[id].samples.map((s: any) => s.seconds)),
		0,
	);
console.log(
	JSON.stringify({
		classicPair: pair(["classic-shape", "classic-tone"]),
		hePair: pair(["rc26-shape", "rc26-tone"]),
		oldPair: old,
		heRatio: pair(["rc26-shape", "rc26-tone"]) / old,
	}),
);
