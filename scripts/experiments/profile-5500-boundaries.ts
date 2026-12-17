/** 同一部署交替测量原算法与首键基准复用；只报告边界检查阶段，不外推全程。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { ALL_BENCHMARK_SCHEMES } from "../lib/benchmark-schemes";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";

const [id = "oc21-shape", directory = "output/current-5500"] =
	process.argv.slice(2);
const base = resolve(directory),
	scheme = ALL_BENCHMARK_SCHEMES.find((item) => item.id === id)!;
assert.ok(scheme);
const saved = JSON.parse(
	readFileSync(join(base, `${id}-validated-alternatives.json`), "utf8"),
);
const cases: Array<[string, string, string]> = [];
for (const [word, paths] of saved.alternatives)
	for (const path of paths) {
		if (path.instant || !/^[a-zA-Z[\];/]+$/u.test(path.displayCode)) continue;
		for (const key of new Set([
			...(path.popBefore ?? "").slice(0, 2),
			"b",
			"a",
			",",
		]))
			cases.push([path.displayCode, key, word]);
	}
const digest = (value: unknown) =>
	createHash("sha256").update(JSON.stringify(value)).digest("hex");
const sample = cases
	.sort((a, b) => digest(a).localeCompare(digest(b)))
	.slice(0, 256);
assert.equal(sample.length, 256);
const oracle = new RimeCandidateOracle([scheme.schemaId], {
	cacheRoot: join(base, "profile-cache", id),
	compiledCacheRoot: join(base, "compiled", id),
});
const blocks: Array<{
	round: number;
	optimized: boolean;
	milliseconds: number;
	outputs: boolean[];
}> = [];
try {
	const summary = JSON.parse(
		readFileSync(join(base, `${id}-summary.json`), "utf8"),
	);
	assert.equal(
		basename(oracle.cacheDirectory()),
		basename(summary.evidence.cache),
		"对照部署与采集部署指纹不一致",
	);
	oracle.selectSchema(scheme.schemaId);
	oracle.setOptions({
		popping: true,
		buffered: false,
		character: false,
		ascii_mode: false,
		full_shape: false,
		traditionalization: false,
	});
	for (const item of sample.slice(0, 16)) oracle.boundaryMatches(...item);
	for (let round = 0; round < 4; round++)
		for (const optimized of round % 2 ? [true, false] : [false, true]) {
			const start = performance.now();
			const outputs = sample.map(([input, key, word]) =>
				oracle.boundaryMatches(input, key, word, optimized),
			);
			blocks.push({
				round,
				optimized,
				milliseconds: performance.now() - start,
				outputs,
			});
		}
	for (let round = 0; round < 4; round++)
		assert.deepEqual(
			blocks.filter((b) => b.round === round)[0].outputs,
			blocks.filter((b) => b.round === round)[1].outputs,
		);
} finally {
	oracle.close();
}
const total = (optimized: boolean) =>
	blocks
		.filter((b) => b.optimized === optimized)
		.reduce((sum, b) => sum + b.milliseconds, 0);
const result = {
	id,
	sampleCount: sample.length,
	sampleSha256: digest(sample),
	checksPerMode: sample.length * 4,
	unchanged: true,
	originalMilliseconds: total(false),
	optimizedMilliseconds: total(true),
	boundaryOnlyReduction: 1 - total(true) / total(false),
	blocks,
};
writeFileSync(
	join(base, `${id}-boundary-profile.json`),
	JSON.stringify(result, null, 2) + "\n",
);
console.log(JSON.stringify({ ...result, blocks: undefined }, null, 2));
