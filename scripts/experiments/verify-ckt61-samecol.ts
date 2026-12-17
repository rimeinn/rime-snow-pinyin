/** Prove the optional phonetic namespace preserves the frozen production v7 results. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
const { launch } = require("./benchmark-ckt61-resident.js");
const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const digest = (value: any) =>
	createHash("sha256").update(JSON.stringify(value)).digest("hex");
const frozen = read("output/ckt61-progressive/scores-v7/scores.json");
const exe = resolve(
	process.argv[2] ||
		"output/ckt61-speed/rust-target-samecol-v7/release/ckt61-stream.exe",
);
const motorArgs = [
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark/tools/ckt_v4_upstream_role_tables.json",
	"output/ckt61-prediction-audit/rebuilt-errors/error-profile-all-roles.json",
	"scripts/data/ckt61-search-approximation.json",
];
let baselineHash = "";
const records: any[] = [];
for (const row of frozen.rows) {
	const expected = read(
		`output/ckt61-progressive/scores-v7/${row.id}.json`,
	).sample;
	const worker = launch(exe, [
		`output/ckt61-progressive/inputs-v7/${row.id}.sbs.json`,
		...motorArgs,
	]);
	try {
		await worker.ready;
		const sample = await worker.request({
			id: row.id,
			layout: {
				initial: "abcdefghijklmnopqrstuvwxyz",
				final: "abcdefghijklmnopqrstuvwxyz",
			},
			options: { allOutcomes: row.id === "huandao" },
		});
		assert.deepEqual(
			sample.tracks,
			expected.tracks,
			`${row.id}: frozen tracks changed`,
		);
		assert.deepEqual(
			sample.feeComponents,
			expected.feeComponents,
			`${row.id}: frozen fees changed`,
		);
		if (row.id === "huandao") baselineHash = digest(sample.allOutcomes);
		records.push({ id: row.id, tracksUnchanged: true });
	} finally {
		worker.child.stdin.end();
		if (worker.child.exitCode === null)
			await new Promise((r) => worker.child.once("exit", r));
	}
	Bun.gc(true);
}
const baseline = read("output/ckt61-samecol-v7/candidates.json").candidates[0];
const worker = launch(exe, [
	"output/ckt61-samecol-v7/atomic-input.json",
	...motorArgs,
]);
let atomicHash = "";
let tasks = 0;
try {
	await worker.ready;
	const sample = await worker.request({
		id: "atomic-baseline",
		layout: baseline.layout,
		options: { allOutcomes: true },
	});
	atomicHash = digest(sample.allOutcomes);
	tasks = sample.allOutcomes.length;
	assert.equal(
		atomicHash,
		baselineHash,
		"atomic encoding changes baseline task paths, ranks or costs",
	);
} finally {
	worker.child.stdin.end();
	if (worker.child.exitCode === null)
		await new Promise((r) => worker.child.once("exit", r));
}
const result = {
	records,
	atomicBaselineTasks: tasks,
	atomicOutcomeHash: atomicHash,
	originalOutcomeHash: baselineHash,
	peakMiB: process.resourceUsage().maxRSS / 1024,
};
writeFileSync(
	"output/ckt61-samecol-v7/compatibility.json",
	JSON.stringify(result, null, 2),
);
console.log(JSON.stringify(result));
