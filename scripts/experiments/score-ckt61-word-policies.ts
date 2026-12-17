/** Full standard word auxiliary-order sweep; fixed single/long tracks and SBS competition. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
const { launch } = require("./benchmark-ckt61-resident.js");
const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const c21 = process.argv.includes("--2121");
const corrected = process.env.CKT61_PAIR_MERGE === "1";
const out = corrected
	? `output/ckt61-pair-merge-v7/${c21 ? "2121" : "2126"}`
	: c21
		? "output/ckt61-samecol-2121-v7"
		: "output/ckt61-samecol-v7";
const id = c21 ? "wsx4_m15_bp_9175" : "s8_qaz7_m15_rp34__er_to_0";
const scored = read(`${out}/${c21 ? "scores" : "neighbors-scores"}.json`);
const candidate = scored.records.find((r: any) => r.id === id);
const references = scored.references;
const baselinePolicy = c21
	? { word2: "21", word3: "231", word4: "14" }
	: { word2: "21", word3: "12", word4: "23" };
const args = [
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark/tools/ckt_v4_upstream_role_tables.json",
	"output/ckt61-prediction-audit/rebuilt-errors/error-profile-all-roles.json",
	"scripts/data/ckt61-search-approximation.json",
];
const exe = resolve(
	`output/ckt61-speed/${corrected ? "rust-target-pair-merge-v7" : c21 ? "rust-target-policy-2121-v7" : "rust-target-policy-v7"}/release/ckt61-stream.exe`,
);
const digest = (v: any) =>
	createHash("sha256").update(JSON.stringify(v)).digest("hex");
const sourceHashes = Object.fromEntries(
	[
		exe,
		`${out}/policy-input.json`,
		"scripts/data/ckt61-search-approximation.json",
		"scripts/data/ckt61-contract.json",
	].map((file) => [
		file,
		createHash("sha256").update(readFileSync(file)).digest("hex"),
	]),
);
let baselineHash = "";
const baseline = launch(exe, [`${out}/atomic-input.json`, ...args]);
try {
	await baseline.ready;
	const r = await baseline.request({
		id,
		layout: candidate.layout,
		options: { allOutcomes: true, references },
	});
	assert.ok(Math.abs(r.score - candidate.sample.score) < 1e-12);
	baselineHash = digest(r.allOutcomes);
} finally {
	baseline.child.stdin.end();
	if (baseline.child.exitCode === null)
		await new Promise((r) => baseline.child.once("exit", r));
}
Bun.gc(true);
const pairs = (n: number) =>
	Array.from({ length: n }, (_, i) => i + 1).flatMap((a) =>
		Array.from({ length: n }, (_, i) => i + 1)
			.filter((b) => a !== b)
			.map((b) => `${a}${b}`),
	);
const policies = [
	baselinePolicy,
	...pairs(2).flatMap((word2) =>
		(c21
			? pairs(3).map((p) => p + [1, 2, 3].find((i) => !p.includes(String(i))))
			: pairs(3)
		).flatMap((word3) => pairs(4).map((word4) => ({ word2, word3, word4 }))),
	),
].filter(
	(p, i, a) =>
		a.findIndex((q) => JSON.stringify(q) === JSON.stringify(p)) === i,
);
assert.equal(policies.length, 144);
const worker = launch(exe, [`${out}/policy-input.json`, ...args]);
const rows: any[] = [];
try {
	console.log(JSON.stringify({ ready: await worker.ready }));
	for (const policy of policies) {
		const r = await worker.request({
			id,
			layout: candidate.layout,
			wordAuxiliaryPolicy: policy,
			options: { references, allOutcomes: rows.length === 0 },
		});
		if (rows.length === 0) {
			assert.equal(
				digest(r.allOutcomes),
				baselineHash,
				"expanded auxiliary namespace changes baseline outcomes",
			);
			assert.ok(Math.abs(r.score - candidate.sample.score) < 1e-12);
		}
		if (c21)
			for (const track of [0, 4])
				assert.deepEqual(
					r.tracks[track],
					candidate.sample.tracks[track],
					`fixed track ${track} changed`,
				);
		const row = {
			policy,
			key: Object.values(policy).join("/"),
			score: r.score,
			tracks: r.tracks,
			feeComponents: r.feeComponents,
			feeComponentOrder: r.feeComponentOrder,
			seconds: r.seconds,
			peakMiB: r.memory.peakMiB,
		};
		rows.push(row);
		writeFileSync(
			`${out}/word-policies.json`,
			JSON.stringify(
				{
					id,
					layout: candidate.layout,
					references,
					baselineHash,
					baselinePolicy: Object.values(baselinePolicy).join("/"),
					sourceHashes,
					scope: c21
						? "21x21 standard 2/3/4 first-shape orders (2/3/2 keys); frozen single/long; each request rebuilds buckets and routes"
						: "standard 2/3/4 first-shape order; frozen single/long and SBS competition; each request rebuilds buckets and routes",
					rows,
				},
				null,
				2,
			),
		);
		console.log(
			JSON.stringify({
				done: rows.length,
				policy: row.key,
				score: r.score,
				seconds: r.seconds,
				peakMiB: r.memory.peakMiB,
			}),
		);
	}
} finally {
	worker.child.stdin.end();
	if (worker.child.exitCode === null)
		await new Promise((r) => worker.child.once("exit", r));
}
