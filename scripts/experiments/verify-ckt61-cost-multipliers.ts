/** Full Rust replay of multiplied completion fees, including both classic references. */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
const { launch } = require("./benchmark-ckt61-resident.js");
const { powerScores } = require("../research/ckt61-power.js");
const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const c21 = process.argv.includes("--2121");
const corrected = process.env.CKT61_PAIR_MERGE === "1";
const policyAt = process.argv.indexOf("--word-policy");
const policyKey = policyAt >= 0 ? process.argv[policyAt + 1] : null;
assert.ok(
	!policyKey || c21,
	"policy replay currently targets wsx4_m15_bp_9175",
);
const policy = policyKey
	? Object.fromEntries(policyKey.split("/").map((p, i) => [`word${i + 2}`, p]))
	: null;
const out = corrected
	? `output/ckt61-pair-merge-v7/${c21 ? "2121" : "2126"}`
	: c21
		? "output/ckt61-samecol-2121-v7"
		: "output/ckt61-samecol-v7";
const data = read(`${out}/${c21 ? "scores" : "neighbors-scores"}.json`);
const config = read("scripts/data/ckt61-search-approximation.json");
const ids = policy
	? ["wsx4_m15_bp_9175"]
	: c21
		? [
				"wsz4_m15_bp_9188",
				"wsx4_m15_bp_9175",
				"wsx5_plm_m15_bp_9188",
				"vsplit5_g8_m15_lowRpSfb_9224",
			]
		: [
				"s8_qaz7_m15_rp34",
				"s8_direct_kC_sP",
				"s8_direct_kC_sP__er_to_0",
				"s8_qaz7_m15_rp34__er_to_0",
			];
const factors = policy ? [1, 2, 3, 5] : [2, 3, 5];
const fees = [
	"firstAuxMs",
	"secondAuxMs",
	"thirdAuxMs",
	"selectionDecisionMs",
	"candidateScanMs",
	"pageActionMs",
];
assert.equal(config.options.selectionActionMs, 0);
const options = (factor: number) =>
	Object.fromEntries(fees.map((f) => [f, factor * config.options[f]]));
const costs = (tracks: any[], factor = 1) =>
	tracks.map((t) => (t.motor + factor * t.cognitive) / t.mass);
const verify = (actual: any[], expected: any[], factor: number) => {
	for (let i = 0; i < 5; i++) {
		for (const [key, value] of Object.entries(expected[i])) {
			const wanted = Number(value) * (key === "cognitive" ? factor : 1);
			assert.ok(
				Math.abs(actual[i][key] - wanted) <=
					Math.max(1e-6, Math.abs(wanted) * 2e-12),
				`${factor}x track ${i}/${key}`,
			);
		}
	}
};
const args = [
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark/tools/ckt_v4_upstream_role_tables.json",
	"output/ckt61-prediction-audit/rebuilt-errors/error-profile-all-roles.json",
	"scripts/data/ckt61-search-approximation.json",
];
const exe = resolve(
	`output/ckt61-speed/${corrected ? "rust-target-pair-merge-v7" : policy ? "rust-target-policy-2121-v7" : "rust-target-samecol-v7"}/release/ckt61-stream.exe`,
);
const refs: any = Object.fromEntries(factors.map((f) => [f, {}]));
for (const id of ["classic-shape", "classic-tone"]) {
	const expected = corrected
		? read("output/ckt61-pair-merge-v7/scores.json").rows.find(
				(r: any) => r.id === id,
			).sample
		: read(`output/ckt61-progressive/scores-v7/${id}.json`).sample;
	const worker = launch(exe, [
		`output/ckt61-progressive/inputs-v7/${id}.sbs.json`,
		...args,
	]);
	try {
		await worker.ready;
		for (const factor of factors) {
			const actual = await worker.request({
				id,
				layout: {
					initial: "abcdefghijklmnopqrstuvwxyz",
					final: "abcdefghijklmnopqrstuvwxyz",
				},
				options: options(factor),
			});
			verify(actual.tracks, expected.tracks, factor);
			refs[factor][id] = costs(actual.tracks);
		}
	} finally {
		worker.child.stdin.end();
		if (worker.child.exitCode === null)
			await new Promise((r) => worker.child.once("exit", r));
	}
}
const worker = launch(exe, [
	`${out}/${policy ? "policy-input" : "atomic-input"}.json`,
	...args,
]);
const records: any[] = [];
try {
	await worker.ready;
	for (const id of ids) {
		const expected = data.records.find((r: any) => r.id === id);
		const expectedSample = policy
			? read(`${out}/word-policies.json`).rows.find(
					(r: any) => r.key === policyKey,
				)
			: expected.sample;
		assert.ok(expectedSample, "policy not scored");
		for (const factor of factors) {
			const references = { q: data.references.q, costs: refs[factor] };
			const actual = await worker.request({
				id,
				layout: expected.layout,
				...(policy ? { wordAuxiliaryPolicy: policy } : {}),
				options: { ...options(factor), references },
			});
			verify(actual.tracks, expectedSample.tracks, factor);
			const analytic = powerScores(
				{ ...refs[factor], [id]: costs(expectedSample.tracks, factor) },
				data.references.q,
			).scores[id];
			assert.ok(
				Math.abs(actual.score - analytic) < 1e-10,
				`${id}/${factor}: analytic replay mismatch`,
			);
			records.push({
				id,
				factor,
				score: actual.score,
				tracks: actual.tracks,
				fees: options(factor),
				analyticScore: analytic,
			});
			console.log(JSON.stringify({ id, factor, score: actual.score }));
		}
	}
} finally {
	worker.child.stdin.end();
	if (worker.child.exitCode === null)
		await new Promise((r) => worker.child.once("exit", r));
}
writeFileSync(
	`${out}/${policy ? "policy-multiplier-replay" : "multiplier-replay"}.json`,
	JSON.stringify(
		{
			factors,
			...(policy ? { policy, policyKey } : {}),
			scaledFees: fees,
			q: data.references.q,
			references: refs,
			records,
			unchangedSelectionStatistics: true,
		},
		null,
		2,
	),
);
