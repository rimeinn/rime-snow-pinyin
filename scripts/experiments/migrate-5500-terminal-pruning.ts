/** 仅迁移已逐方案证明候选池和全句路径相同的完成项；部署及查询器必须字节不变。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { rootPath } from "../lib/paths";

const [oldArg = "output/current-5500", newArg = "output/current-5500-fast"] =
	process.argv.slice(2);
const before = resolve(oldArg),
	after = resolve(newArg);
const sha = (value: string | Buffer) =>
	createHash("sha256").update(value).digest("hex");
const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
assert.ok(
	!existsSync(join(after, "pruning-migration.json")),
	"新批次已存在迁移回执，禁止覆盖",
);
const oldManifest = json(join(before, "production-inputs.json")),
	newManifest = json(join(after, "production-inputs.json"));
assert.deepEqual(
	Object.keys(newManifest.files).sort(),
	Object.keys(oldManifest.files).sort(),
);
const changed = Object.keys(newManifest.files).filter(
	(path) => newManifest.files[path] !== oldManifest.files[path],
);
assert.equal(changed.length, 1, "只能改变结构略码生成器");
assert.match(
	changed[0].replaceAll("\\", "/"),
	/scripts\/generate_full_benchmark_reports\.ts$/u,
);
const generator = readFileSync(
	rootPath("scripts/generate_full_benchmark_reports.ts"),
	"utf8",
);
const baseline = generator.replace(
	/\t{5}\/\/ BEGIN terminal abbreviation pruning\n[\s\S]*?\t{5}\/\/ END terminal abbreviation pruning\n/u,
	"",
);
assert.equal(
	sha(baseline),
	sha(readFileSync(join(before, "original-generator.ts"))),
	"生成器除已审计剪枝块外发生变化",
);
assert.equal(sha(baseline), oldManifest.files[changed[0]]);
const ids = [
	"oc21-shape",
	"oc21-tone",
	"liandao",
	"classic-shape",
	"classic-tone",
	"rc26-shape",
];
const copied: Array<{ file: string; oldSha256: string; newSha256: string }> =
	[];
for (const id of ids) {
	const original = json(
		join(before, `${id}-terminal-abbreviations-original.json`),
	);
	const pruned = json(join(before, `${id}-terminal-abbreviations-pruned.json`));
	assert.equal(pruned.pruned, true);
	for (const field of [
		"observationSha256",
		"checkpointSha256",
		"alternativesSha256",
		"pathsSha256",
		"keys",
		"selections",
	])
		assert.equal(original[field], pruned[field], `${id}/${field}不一致`);
	const summary = json(join(before, `${id}-summary.json`));
	const replay = json(join(before, `${id}-replay-validation.json`));
	assert.deepEqual(replay.failures, []);
	assert.equal(replay.sourceSampleSha256, summary.sampleSha256);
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
		assert.ok(!existsSync(destination), `目标已存在${file}`);
		copyFileSync(source, destination);
		const oldSha256 = sha(readFileSync(source));
		assert.equal(sha(readFileSync(destination)), oldSha256);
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
		copied.push({ file, oldSha256, newSha256: sha(readFileSync(destination)) });
	}
}
for (const file of [
	"resources.json",
	"baseline-audit-nov26.json",
	"baseline-audit-dec03.json",
	"original-generator.ts",
])
	copyFileSync(join(before, file), join(after, file));
const receipt = {
	contract: "terminal-abbreviation-pruning-migration-v1",
	before,
	after,
	oldInputSha256: sha(readFileSync(join(before, "production-inputs.json"))),
	newInputSha256: sha(readFileSync(join(after, "production-inputs.json"))),
	changed,
	completed: ids,
	copied,
	cacheBase: before,
	reason:
		"部署文件、DLL及查询实现不变；六套完成方案原版与剪枝版候选池、逐行路径和目标值完全一致；未完成方案仅复用原始观测，重新生成并独立回放。原批次保留。",
};
writeFileSync(
	join(after, "pruning-migration.json"),
	JSON.stringify(receipt, null, 2) + "\n",
);
console.log(
	`已按逐方案等价证明迁移${ids.length}套完成结果；其余方案仅复用原始观测`,
);
