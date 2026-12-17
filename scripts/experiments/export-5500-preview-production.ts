/** 全量确认分支对照完成后，封存默认查询器的采用证据；历史成绩与原始缓存不变。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ALL_BENCHMARK_SCHEMES } from "../lib/benchmark-schemes";
import { rootPath } from "../lib/paths";

const base = resolve(process.argv[2] ?? "output/current-5500-verified"),
	verification = resolve(
		process.argv[3] ?? "output/preview-production-verification",
	);
const sha = (path: string) =>
		createHash("sha256").update(readFileSync(path)).digest("hex"),
	json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
assert.equal(json(join(verification, "state.json")).stage, "complete");
const production = json(join(base, "production-inputs.json")),
	external = json(join(base, "external-inputs.json"));
const allowed = [
	"scripts/lib/rime-candidate-oracle.ts",
	"scripts/lib/rime-candidate-query.ts",
];
const changed: Array<{ path: string; original: string; current: string }> = [];
for (const [path, expected] of Object.entries(production.files)) {
	const actual = sha(path);
	if (actual === expected) continue;
	assert.ok(
		allowed.some((name) => path.replaceAll("\\", "/").endsWith("/" + name)),
		`无关生产输入变化：${path}`,
	);
	changed.push({ path, original: expected as string, current: actual });
}
assert.equal(changed.length, 2);
for (const [path, hash] of Object.entries(external.files))
	assert.equal(sha(path), hash, `外部来源变化：${path}`);
const ids = [...ALL_BENCHMARK_SCHEMES.map((s) => s.id), "sbxh"];
const oracleSha256 = sha(rootPath(allowed[0])),
	querySha256 = sha(rootPath(allowed[1]));
const results = ids.map((id) => {
	const row = json(join(verification, `${id}.json`));
	assert.equal(row.id, id);
	assert.equal(row.unchanged, true);
	assert.ok(row.tested > 0);
	assert.equal(row.originalSha256, row.optimizedSha256);
	assert.equal(row.oracleSha256, oracleSha256);
	assert.equal(row.querySha256, querySha256);
	return row;
});
const profiles = results
	.filter((row) => row.profile.length)
	.map((row) => {
		const modes = row.profile as Array<{
			round: number;
			reuse: boolean;
			milliseconds: number;
			sha256: string;
		}>;
		assert.equal(modes.length, 8);
		assert.equal(new Set(modes.map((block) => block.sha256)).size, 1);
		for (let round = 0; round < 4; round++)
			assert.deepEqual(
				modes
					.filter((block) => block.round === round)
					.map((block) => block.reuse)
					.sort(),
				[false, true],
			);
		const originalMilliseconds = modes
				.filter((b) => !b.reuse)
				.reduce((n, b) => n + b.milliseconds, 0),
			optimizedMilliseconds = modes
				.filter((b) => b.reuse)
				.reduce((n, b) => n + b.milliseconds, 0);
		return {
			id: row.id,
			checksPerMode: 512,
			originalMilliseconds,
			optimizedMilliseconds,
			reduction: 1 - optimizedMilliseconds / originalMilliseconds,
		};
	});
assert.equal(profiles.length, 2);
const evidence = {
	contract: "preview-confirm-production-v1",
	definition:
		"默认真实查询器确认续按；冻结语料内全部符合条件的字母码预览／确认对与旧观测逐项一致，另验证会话操作失效。仅改变已完整核对的确认分支，候选生成器、求解器、词典和语料不变，原成绩保持。性能仅为确认阶段。",
	sourceResultSha256: sha(join(base, "results.json")),
	sourceInputManifestSha256: sha(join(base, "production-inputs.json")),
	sourceImplementationChanges: changed,
	oracleSha256,
	querySha256,
	totalPairs: results.reduce((n, row) => n + row.tested, 0),
	nativeVerification: results,
	profiles,
	resources: json(join(verification, "state.json")),
};
const target = rootPath(
	"reports/5500字_当前生产方案复测_确认续按采用证据.json",
);
writeFileSync(target, JSON.stringify(evidence, null, 2) + "\n");
const report = rootPath("reports/5500字_当前生产方案复测.md"),
	marker = "\n## 默认查询器的确认续按\n";
const text = readFileSync(report, "utf8").split(marker)[0].trimEnd();
const lines = [
	marker,
	`确认续按已接入默认 bench 查询器。此前表格中标为「仅隔离实验」的是采集时的状态；此次通过真实默认查询器重新核对十一套 Rime 方案的全部 ${evidence.totalPairs} 对符合条件的预览／确认输入，完整候选数组、提交文本和完成状态逐项一致，逐方案结果摘要完全相同。生成器、求解器、词典及语料均未变化，上述成绩保持。来源与所有对照轮次见[确认续按采用证据](./5500字_当前生产方案复测_确认续按采用证据.json)。`,
	"",
	"只保留当前真实会话刚生成、未提交且有候选的纯字母码。下一次真实查询恰为该码加 Space 时续按；翻页、选择、回放、首选确认、方案／开关变更或会话重建即失效，缓存命中不会伪造可复用的引擎状态。只记录一个编码，不扩大候选缓存或内存上限。",
	"",
	"下表通过真实查询器的开关交替测量各四轮，每模式 512 对输入；不再使用注入诊断方法。仅比较预览加确认阶段，不外推为整轮 5500 字提速率。",
	"",
	"| 方案 | 原查询器 ms | 默认续按 ms | 阶段耗时变化 |",
	"| --- | ---: | ---: | ---: |",
];
for (const row of profiles) {
	const name = ALL_BENCHMARK_SCHEMES.find((s) => s.id === row.id)!.shortName;
	lines.push(
		`| ${name} | ${row.originalMilliseconds.toFixed(2)} | ${row.optimizedMilliseconds.toFixed(2)} | ${row.reduction >= 0 ? "减少" : "增加"} ${(Math.abs(row.reduction) * 100).toFixed(2)}% |`,
	);
}
lines.push(
	"",
	"| 方案 | 全量核对输入对 | 候选／提交／完成状态 |",
	"| --- | ---: | --- |",
);
for (const row of results) {
	const name =
		ALL_BENCHMARK_SCHEMES.find((s) => s.id === row.id)?.shortName ?? "声笔小鹤";
	lines.push(`| ${name} | ${row.tested} | 完全一致 |`);
}
writeFileSync(report, text + "\n" + lines.join("\n") + "\n");
console.log(
	`已封存${results.length}套、${evidence.totalPairs}对全量核对与两套真实查询器耗时对照`,
);
