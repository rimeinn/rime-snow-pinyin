import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { rootPath, ROOT } from "./lib/paths";
import { latestCurrentBenchmark } from "./lib/current-layout-benchmark";

const path = rootPath("reports/shenyun-comparison.json");
const before = JSON.parse(readFileSync(path, "utf8"));
const snapshot = latestCurrentBenchmark()!;
if (!snapshot.comparisonHistory?.[0]?.snapshot) {
	// 8a30dbf 是本轮三份新布局迁移前的完整比较；恢复其原文与原始值，
	// 沿用 121b95c 的整组追加方式，不再采用 37508c1 的历史覆盖策略。
	const sourceCommit = "8a30dbfeba4a00f5baa413a60ecb8bf48aca0aea";
	const markdown = execFileSync(
		"git",
		["show", `${sourceCommit}:reports/shenyun-comparison.md`],
		{ cwd: ROOT, encoding: "utf8" },
	).replaceAll("\r\n", "\n");
	const old = JSON.parse(
		execFileSync(
			"git",
			["show", `${sourceCommit}:reports/shenyun-comparison.json`],
			{ cwd: ROOT, encoding: "utf8" },
		),
	);
	snapshot.comparisonHistory = [
		{
			sourceCommit,
			layoutIds: old.layoutIds,
			markdownSha256: createHash("sha256").update(markdown).digest("hex"),
			markdown,
			snapshotSha256: createHash("sha256")
				.update(JSON.stringify(old))
				.digest("hex"),
			snapshot: old,
		},
	];
}
// v7 与由当前逐轨／音节域推导的旧总览量可以同步；既有 5.2 测值保持冻结。
const derivedMetrics = new Set([
	"common399CollisionExcess",
	"aggregateSelectionRate",
	"aggregateFirstAuxRate",
	"aggregateSecondAuxRate",
]);
for (const [key, values] of Object.entries(before.metrics))
	if (!key.startsWith("cktV61") && !derivedMetrics.has(key))
		assert.deepEqual(snapshot.metrics[key], values, key);
const output = JSON.stringify(snapshot, null, 2) + "\n";
if (process.argv.includes("--check"))
	assert.equal(
		readFileSync(path, "utf8").replaceAll("\r\n", "\n"),
		output,
		"当前比较数据需重新生成",
	);
else writeFileSync(path, output);
