/** Re-score exact historical same-column candidates with the frozen v7 contract. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const { launch } = require("./benchmark-ckt61-resident.js");
const c21 = process.argv.includes("--2121");
const corrected = process.env.CKT61_PAIR_MERGE === "1";
const out = corrected
	? `output/ckt61-pair-merge-v7/${c21 ? "2121" : "2126"}`
	: c21
		? "output/ckt61-samecol-2121-v7"
		: "output/ckt61-samecol-v7";
const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const label =
	process.argv.slice(2).find((a) => !a.startsWith("--")) || "candidates";
const portfolio = read(`${out}/${label}.json`);
if (!c21 && portfolio.candidates[0].id !== "baseline_huandao_ec60a3637a99")
	portfolio.candidates.unshift(read(`${out}/candidates.json`).candidates[0]);
const frozen = read(
	corrected
		? "output/ckt61-pair-merge-v7/scores.json"
		: "output/ckt61-progressive/scores-v7/scores.json",
);
const contract = read("scripts/data/ckt61-contract.json");
const references = {
	q: contract.profiles[c21 ? "21x21-toned" : "21x26-toned"].q,
	costs: Object.fromEntries(
		["classic-shape", "classic-tone"].map((id) => [
			id,
			frozen.rows.find((row: any) => row.id === id).costs,
		]),
	),
};
const exe = resolve(
	`output/ckt61-speed/${corrected ? "rust-target-pair-merge-v7" : "rust-target-samecol-v7"}/release/ckt61-stream.exe`,
);
let baselineHash = "";
const originalId = c21 ? "liandao" : "huandao";
if (c21 || corrected) {
	const control = launch(exe, [
		`output/ckt61-progressive/inputs-v7/${originalId}.sbs.json`,
		"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark/tools/ckt_v4_upstream_role_tables.json",
		"output/ckt61-prediction-audit/rebuilt-errors/error-profile-all-roles.json",
		"scripts/data/ckt61-search-approximation.json",
	]);
	try {
		await control.ready;
		const r = await control.request({
			id: "control",
			layout: {
				initial: "abcdefghijklmnopqrstuvwxyz",
				final: "abcdefghijklmnopqrstuvwxyz",
			},
			options: { allOutcomes: true },
		});
		baselineHash = createHash("sha256")
			.update(JSON.stringify(r.allOutcomes))
			.digest("hex");
	} finally {
		control.child.stdin.end();
		if (control.child.exitCode === null)
			await new Promise((r) => control.child.once("exit", r));
	}
	Bun.gc(true);
}
const worker = launch(exe, [
	`${out}/atomic-input.json`,
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark/tools/ckt_v4_upstream_role_tables.json",
	"output/ckt61-prediction-audit/rebuilt-errors/error-profile-all-roles.json",
	"scripts/data/ckt61-search-approximation.json",
]);
const records: any[] = [];
try {
	console.log(JSON.stringify({ ready: await worker.ready }));
	for (const candidate of portfolio.candidates) {
		const sample = await worker.request({
			id: candidate.id,
			layout: candidate.layout,
			options: {
				references,
				allOutcomes: (c21 || corrected) && records.length === 0,
			},
		});
		const costs = sample.tracks.map(
			(t: any) => (t.motor + t.cognitive) / t.mass,
		);
		if (records.length === 0) {
			const expected = frozen.rows.find((row: any) => row.id === originalId);
			if (c21 || corrected) {
				const atomicHash = createHash("sha256")
					.update(JSON.stringify(sample.allOutcomes))
					.digest("hex");
				assert.equal(
					atomicHash,
					baselineHash,
					"all baseline paths, ranks and costs differ",
				);
				sample.allOutcomesHash = atomicHash;
				sample.baselineControlHash = baselineHash;
				sample.allOutcomes = null;
			}
			writeFileSync(
				`${out}/baseline-control.json`,
				JSON.stringify({ expected, sample, costs }, null, 2),
			);
			for (let i = 0; i < costs.length; i++)
				assert.ok(
					Math.abs(costs[i] - expected.costs[i]) < 1e-8,
					`baseline track ${i}: ${costs[i]} vs ${expected.costs[i]}`,
				);
			assert.ok(
				Math.abs(sample.score - expected.score) < 1e-10,
				"baseline score",
			);
		}
		records.push({ ...candidate, sample, costs });
		writeFileSync(
			`${out}/${label === "candidates" ? "scores" : label + "-scores"}.json`,
			JSON.stringify(
				{
					references,
					exeHash: createHash("sha256").update(readFileSync(exe)).digest("hex"),
					records,
				},
				null,
				2,
			),
		);
		console.log(
			JSON.stringify({
				id: candidate.id,
				score: sample.score,
				costs,
				seconds: sample.seconds,
			}),
		);
	}
} finally {
	worker.child.stdin.end();
	if (worker.child.exitCode === null)
		await new Promise((r) => worker.child.once("exit", r));
}
