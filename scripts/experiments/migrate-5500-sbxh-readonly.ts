/** 学习隔离修正只影响未完成的声笔小鹤；十套完成结果按哈希迁移。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const before = resolve(process.argv[2] ?? "output/current-5500-fast"),
	after = resolve(process.argv[3] ?? "output/current-5500-final");
const sha = (path: string) =>
	createHash("sha256").update(readFileSync(path)).digest("hex");
const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
assert.ok(!existsSync(join(after, "sbxh-readonly-migration.json")));
const oldManifest = json(join(before, "production-inputs.json")),
	newManifest = json(join(after, "production-inputs.json"));
for (const [path, hash] of Object.entries(oldManifest.files))
	assert.equal(newManifest.files[path], hash, `完成方案输入改变：${path}`);
const added = Object.keys(newManifest.files).filter(
	(path) => !(path in oldManifest.files),
);
assert.equal(added.length, 1);
assert.match(
	added[0].replaceAll("\\", "/"),
	/scripts\/lib\/sbxh-benchmark-source\.ts$/u,
);
assert.deepEqual(
	json(join(before, "external-inputs.json")),
	json(join(after, "external-inputs.json")),
);
const oldExecution = json(join(before, "execution-inputs.json")),
	newExecution = json(join(after, "execution-inputs.json"));
for (const [path, hash] of Object.entries(oldExecution))
	if (
		![
			"scripts/benchmark-sbxh-5000.ts",
			"scripts/experiments/current-5500-external-inputs.ts",
		].includes(path)
	)
		assert.equal(newExecution[path], hash, `无关执行文件改变：${path}`);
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
const copied: Array<{ file: string; oldSha256: string; newSha256: string }> =
	[];
for (const id of ids) {
	const summary = json(join(before, `${id}-summary.json`)),
		replay = json(join(before, `${id}-replay-validation.json`));
	assert.deepEqual(replay.failures, []);
	assert.equal(replay.tested, 200);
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
		assert.ok(!existsSync(destination));
		copyFileSync(source, destination);
		assert.equal(sha(source), sha(destination));
		if (suffix === "validated-alternatives.json") {
			const saved = json(destination);
			saved.contract = createHash("sha256")
				.update(readFileSync(join(after, "production-inputs.json")))
				.update(
					JSON.stringify([id, summary.evidence.cache, "1", "0", "mixed5500"]),
				)
				.digest("hex");
			writeFileSync(destination, JSON.stringify(saved));
		}
		copied.push({ file, oldSha256: sha(source), newSha256: sha(destination) });
	}
}
for (const file of [
	"resources.json",
	"baseline-audit-nov26.json",
	"baseline-audit-dec03.json",
	"pruning-migration.json",
	"original-generator.ts",
])
	copyFileSync(join(before, file), join(after, file));
writeFileSync(
	join(after, "sbxh-readonly-migration.json"),
	JSON.stringify(
		{
			contract: "sbxh-readonly-migration-v1",
			before,
			after,
			oldInputSha256: sha(join(before, "production-inputs.json")),
			newInputSha256: sha(join(after, "production-inputs.json")),
			added,
			oldExecution,
			newExecution,
			completed: ids,
			copied,
			reason:
				"十套内部方案的生产输入、查询器和部署不变，完成结果逐文件核验后迁移。声笔旧候选缓存因学习污染弃用，新只读部署生成独立指纹；外部反查码表缓存仍可复用。",
		},
		null,
		2,
	) + "\n",
);
console.log(`已迁移${ids.length}套通过独立回放的完成结果；声笔候选重新采集`);
