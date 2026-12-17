/** 默认标点路径必须逐行不变；声笔按实际顿号键重新求解与回放。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { optimizeBenchmarkLine } from "../lib/benchmark-paths";
const before = resolve(process.argv[2] ?? "output/current-5500-final"),
	after = resolve(process.argv[3] ?? "output/current-5500-verified");
const sha = (path: string) =>
		createHash("sha256").update(readFileSync(path)).digest("hex"),
	json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
assert.ok(!existsSync(join(after, "punctuation-migration.json")));
const oldManifest = json(join(before, "production-inputs.json")),
	newManifest = json(join(after, "production-inputs.json"));
assert.deepEqual(
	Object.keys(oldManifest.files).sort(),
	Object.keys(newManifest.files).sort(),
);
const changed = Object.keys(oldManifest.files).filter(
	(path) => oldManifest.files[path] !== newManifest.files[path],
);
assert.deepEqual(
	changed
		.map((path) => path.replaceAll("\\", "/").split("/scripts/")[1])
		.sort(),
	["experiments/benchmark-long-corpus.ts", "lib/benchmark-paths.ts"],
);
assert.deepEqual(
	json(join(before, "external-inputs.json")),
	json(join(after, "external-inputs.json")),
);
const oldExecution = json(join(before, "execution-inputs.json")),
	newExecution = json(join(after, "execution-inputs.json"));
for (const [path, hash] of Object.entries(oldExecution))
	if (path !== "scripts/benchmark-sbxh-5000.ts")
		assert.equal(newExecution[path], hash);
const ids = [
	"oc21-shape",
	"oc21-tone",
	"liandao",
	"classic-shape",
	"classic-tone",
	"rc26-shape",
	"rc26-tone",
	"huandao",
	"sipin",
	"qingyun",
];
process.env.BENCHMARK_PHYSICAL = "1";
process.env.BENCHMARK_SHORTEST = "0";
const copied: Array<{ file: string; oldSha256: string; newSha256: string }> =
	[];
for (const id of ids) {
	const summary = json(join(before, `${id}-summary.json`)),
		saved = json(join(before, `${id}-validated-alternatives.json`)),
		replay = json(join(before, `${id}-replay-validation.json`));
	assert.deepEqual(replay.failures, []);
	assert.equal(replay.tested, 200);
	const alternatives = new Map<string, any[]>(saved.alternatives);
	const rows = readFileSync(join(before, `${id}-paths.jsonl`), "utf8")
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line));
	for (const row of rows) {
		const path = optimizeBenchmarkLine(row.text, alternatives);
		for (const field of Object.keys(path))
			assert.deepEqual(
				path[field as keyof typeof path],
				row[field],
				`${id}/${row.group}/${row.index}/${field}`,
			);
	}
	for (const suffix of [
		"summary.json",
		"paths.jsonl",
		"paths.tsv",
		"replay-validation.json",
		"validated-alternatives.json",
	]) {
		const file = `${id}-${suffix}`,
			source = join(before, file),
			destination = join(after, file);
		assert.ok(!existsSync(destination));
		copyFileSync(source, destination);
		assert.equal(sha(source), sha(destination));
		if (suffix === "validated-alternatives.json") {
			const checkpoint = json(destination);
			checkpoint.contract = createHash("sha256")
				.update(readFileSync(join(after, "production-inputs.json")))
				.update(
					JSON.stringify([id, summary.evidence.cache, "1", "0", "mixed5500"]),
				)
				.digest("hex");
			writeFileSync(destination, JSON.stringify(checkpoint));
		}
		copied.push({ file, oldSha256: sha(source), newSha256: sha(destination) });
	}
}
for (const file of [
	"resources.json",
	"baseline-audit-nov26.json",
	"baseline-audit-dec03.json",
	"pruning-migration.json",
	"sbxh-readonly-migration.json",
	"original-generator.ts",
])
	copyFileSync(join(before, file), join(after, file));
writeFileSync(
	join(after, "punctuation-migration.json"),
	JSON.stringify(
		{
			contract: "scheme-punctuation-migration-v1",
			before,
			after,
			changed,
			oldInputSha256: sha(join(before, "production-inputs.json")),
			newInputSha256: sha(join(after, "production-inputs.json")),
			completed: ids,
			defaultPathsCompared: ids.length * 200,
			copied,
			reason:
				"求解器增加显式标点键映射，内部十套默认路径逐行完全一致；声笔修正顿号键后重新求解和独立回放，不接受先前失败结果。部署和查询器不变，可复用同只读指纹原始观测。",
		},
		null,
		2,
	) + "\n",
);
console.log("十套内部方案2000行路径全部一致，已按哈希迁移；声笔重新求解");
