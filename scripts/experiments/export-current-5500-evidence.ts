/** 汇总后封存小体积来源证据；完整观测和逐行路径仍留在本地批次。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ALL_BENCHMARK_SCHEMES } from "../lib/benchmark-schemes";
import { rootPath } from "../lib/paths";

const base = resolve(process.argv[2] ?? "output/current-5500");
const bytes = (path: string) => readFileSync(path);
const sha = (path: string) =>
	createHash("sha256").update(bytes(path)).digest("hex");
const json = (path: string) => JSON.parse(bytes(path).toString("utf8"));
const results = json(join(base, "results.json"));
assert.equal(results.contract, "mixed-5500-physical-v1");
const ids = [
	...ALL_BENCHMARK_SCHEMES.map((scheme) => scheme.id),
	"sbxh",
	"flypy",
];
assert.deepEqual(Object.keys(results.schemes), ids);
const artifacts = Object.fromEntries(
	ids.map((id) => {
		const summary = json(join(base, `${id}-summary.json`));
		assert.equal(summary.sampleSha256, results.schemes[id].sampleSha256);
		assert.equal(
			summary.summaries.reduce(
				(n: number, scene: any) => n + scene.characters,
				0,
			),
			5500,
		);
		assert.ok(
			summary.summaries.every((scene: any) => scene.excluded.length === 0),
		);
		const replay =
			id === "flypy"
				? undefined
				: json(join(base, `${id}-replay-validation.json`));
		if (replay) {
			assert.deepEqual(replay.failures, []);
			assert.equal(replay.sourceSampleSha256, summary.sampleSha256);
		}
		return [
			id,
			{
				summarySha256: sha(join(base, `${id}-summary.json`)),
				pathsSha256: sha(join(base, `${id}-paths.jsonl`)),
				independentReplay: replay && {
					tested: replay.tested,
					failures: replay.failures.length,
					sha256: sha(join(base, `${id}-replay-validation.json`)),
				},
				engineEvidence: summary.evidence,
			},
		];
	}),
);
const internalIds = ALL_BENCHMARK_SCHEMES.map((scheme) => scheme.id);
const profiles = internalIds.flatMap((id) =>
	["boundary", "preview"].flatMap((kind) => {
		const path = join(base, `${id}-${kind}-profile.json`);
		return existsSync(path) ? [{ kind, sha256: sha(path), ...json(path) }] : [];
	}),
);
assert.ok(
	profiles.some((profile) => profile.kind === "boundary"),
	"先完成独立耗时对照",
);
assert.ok(
	profiles.some((profile) => profile.kind === "preview"),
	"先完成预览续按实验",
);
assert.ok(profiles.every((profile) => profile.unchanged === true));
const production = json(join(base, "production-inputs.json"));
const terminalAbbreviationAudits = internalIds.flatMap((id) => {
	const path = join(base, `${id}-terminal-abbreviations-pruned.json`);
	if (!existsSync(path)) return [];
	const pruned = json(path),
		original = json(join(base, `${id}-terminal-abbreviations-original.json`));
	for (const field of [
		"observationSha256",
		"checkpointSha256",
		"alternativesSha256",
		"pathsSha256",
		"keys",
		"selections",
	])
		assert.equal(pruned[field], original[field], `剪枝对照改变${id}/${field}`);
	return [{ id, original, pruned }];
});
assert.equal(
	sha(join(base, "production-inputs.json")),
	results.inputManifestSha256,
);
const evidence = {
	contract: "mixed-5500-evidence-v1",
	productionCommit: results.sourceCommit,
	resultSha256: sha(join(base, "results.json")),
	definition:
		"十二套同语料摘要；十一套真实Rime完整回放；清风版为静态官方码表模型。性能对照不与采集并行，全部轮次保留，不外推全程。",
	productionInputManifestSha256: results.inputManifestSha256,
	productionInputManifest: production,
	executionInputManifest: json(join(base, "execution-inputs.json")),
	externalInputManifest: json(join(base, "external-inputs.json")),
	artifacts,
	profiles,
	terminalAbbreviationAudits,
	pruningMigration: existsSync(join(base, "pruning-migration.json"))
		? json(join(base, "pruning-migration.json"))
		: undefined,
	sbxhReadOnlyMigration: existsSync(join(base, "sbxh-readonly-migration.json"))
		? json(join(base, "sbxh-readonly-migration.json"))
		: undefined,
	punctuationMigration: existsSync(join(base, "punctuation-migration.json"))
		? json(join(base, "punctuation-migration.json"))
		: undefined,
	prefixInferenceAudit: json(join(base, "prefix-inference-audit.json")),
	baselineAudits: [
		"baseline-audit-nov26.json",
		"baseline-audit-dec03.json",
	].map((name) => ({
		name,
		sha256: sha(join(base, name)),
		...json(join(base, name)),
	})),
};
writeFileSync(
	rootPath("reports/5500字_当前生产方案复测_来源与提速证据.json"),
	JSON.stringify(evidence, null, 2) + "\n",
);
const reportPath = rootPath("reports/5500字_当前生产方案复测.md");
const marker = "\n## 来源与提速对照\n";
const previousReport = readFileSync(reportPath, "utf8");
const report = previousReport.split(marker)[0].trimEnd();
const adoptionMarker = "\n## 默认查询器的确认续按\n";
const adoptionTail = previousReport.split(adoptionMarker)[1];
const adoptionPath = rootPath(
	"reports/5500字_当前生产方案复测_确认续按采用证据.json",
);
let preservedAdoption = "";
if (adoptionTail && existsSync(adoptionPath)) {
	const adoption = json(adoptionPath);
	if (
		adoption.sourceResultSha256 === evidence.resultSha256 &&
		adoption.oracleSha256 ===
			sha(rootPath("scripts/lib/rime-candidate-oracle.ts")) &&
		adoption.querySha256 ===
			sha(rootPath("scripts/lib/rime-candidate-query.ts"))
	)
		preservedAdoption = adoptionMarker + adoptionTail;
}
const speedLines = [
	marker,
	`生产源码锚点为 \`${results.sourceCommit}\`，与其他工作树后续改动隔离。评测实现、DLL、发布文件及语料的 SHA-256 见[封存证据](./5500字_当前生产方案复测_来源与提速证据.json)。独立 DLL 回放用于此次评测；Mira 候选回归仅在 GitHub Actions 执行。`,
	"",
	"同一隔离部署先预热 16 个输入，再交替执行原算法和实验算法各四轮，保留全部轮次，不择优。下面只比较对应阶段的累计耗时，不能外推为完整 5500 字流程的提速率；两种算法的结果逐项一致。",
	"",
	"| 方案 | 对照阶段 | 每种算法检查数 | 原算法 ms | 复用版 ms | 阶段耗时变化 |",
	"| --- | --- | ---: | ---: | ---: | ---: |",
];
if (evidence.sbxhReadOnlyMigration)
	speedLines.splice(
		3,
		0,
		"声笔小鹤的原生 translator 学习开关未覆盖 Lua 的 extended Memory；前缀一致性检查发现选重会改变候选，因此停止该方案。新评测副本显式设置 translator/stop_change=true、extended/enable_user_dict=false，并在真实选重回归中确认候选不变。旧声笔观测未复用；十套已完成内部方案输入和查询器不变，按文件哈希迁移，仍保留原始批次与迁移证明。",
		"",
	);
if (evidence.punctuationMigration)
	speedLines.splice(
		3,
		0,
		"声笔顿号来自其原配置的 / 键，通用求解器现按显式方案映射枚举，后继边界也使用 /。修正前17行独立回放失败的结果未被接受；内部十套默认路径重新求解的2000行与冻结结果逐项一致，迁移回执随证据保存。",
		"",
	);
if (evidence.pruningMigration)
	speedLines.splice(
		3,
		0,
		"首次迁移针对严格支配剪枝：六套已完成方案经原版／剪枝版完整缓存对照，候选池与逐行路径完全一致后迁入新批次；原批次继续保留。该次迁移的输入清单仅改变生成器中的剪枝块，部署、词典、DLL和查询实现未改，未完成方案只复用同部署、同查询器的原始观测并重新生成和独立回放。后续声笔学习隔离、标点映射修正分别记录独立迁移回执，一并封存。",
		"",
	);
for (const profile of profiles) {
	const scheme = ALL_BENCHMARK_SCHEMES.find((item) => item.id === profile.id)!;
	const optimized =
		profile.kind === "boundary"
			? profile.optimizedMilliseconds
			: profile.continuePreviewMilliseconds;
	const change = 1 - optimized / profile.originalMilliseconds;
	speedLines.push(
		`| ${scheme.shortName} | ${profile.kind === "boundary" ? "后继首键基准复用（本轮已采用）" : "预览后续按确认（仅隔离实验）"} | ${profile.checksPerMode ?? profile.comparisonsPerMode} | ${profile.originalMilliseconds.toFixed(2)} | ${optimized.toFixed(2)} | ${change >= 0 ? "减少" : "增加"} ${(Math.abs(change) * 100).toFixed(2)}% |`,
	);
}
speedLines.push(
	"",
	"首键基准只在同方案、同开关的只读状态内复用，切换或设置开关即清空，长跑每千次命中重查；每套采集前 64 个边界另与原算法对照。完整前词加后继键仍逐次实查，整行独立回放保留。预览续按实验只验证当前会话中刚生成且未上屏的候选；没有接入本轮冻结查询器，也不据样本一致宣称可以任意跨请求复用状态。",
	"",
	"清风版重复的第十一场景与十篇原文共享排序缓存，仍按十一场景计入；反查与官方码表按真实来源、语料及缓存合同匹配，不重新导出相同数据。外部发布数据与历史清单逐项一致；冰雪四拼存在候选过滤变化需要重测，冰雪清韵固顶内容未变（LF／CRLF 导致原始哈希不同），但为验证当前完整配置也做了重新采集。",
	"",
	"提前上屏的真前缀可用于快速拒绝剩余输入。下表是逐条只读审计的可推导记录数，包含缓存记录而非独立请求，不能等同于省去的实际引擎调用或耗时；本轮未将该实验接入冻结查询器。",
	"",
	"| 方案 | 可由此前观测推导的拒绝记录 | 冲突 |",
	"| --- | ---: | ---: |",
);
for (const row of evidence.prefixInferenceAudit.results) {
	const scheme = ALL_BENCHMARK_SCHEMES.find((item) => item.id === row.id)!;
	speedLines.push(
		`| ${scheme.shortName} | ${row.caches.reduce((n: number, cache: any) => n + cache.inferable, 0)} | ${row.caches.reduce((n: number, cache: any) => n + cache.conflicts, 0)} |`,
	);
}
speedLines.push(
	"",
	"继续提速应优先验证有效预览的确认续按、提前提交前缀推导及跨运行的分阶段恢复。不能按种子词已有短码直接裁剪词长直选探针，因为同一码可能直选另一个目标词；本仓库已有此反例回归。也不能跳过中间候选页、缩小候选范围或减少读音来换速度。",
	"",
);
if (terminalAbbreviationAudits.length) {
	speedLines.push(
		"严格支配剪枝另做只读生成器对照：对结构略码的末端派生，仅在同词、同首键、同选重数下，已有已验证路径的显式确认上界严格小于新路径最低成本时跳过提交查询；选重优先时也允许已有更少选重的已验证路径支配。可能继续派生目标尾字的路径保留。下列原版和试验版的完整候选池、逐行路径、总键数与选重数 SHA-256／数值均一致；只报告少发的回调请求，不能等同于少调用引擎或全程耗时收益。" +
			(evidence.pruningMigration
				? "六套完成方案通过对照后，新批次将该裁剪接入未完成方案；已完成项按等价证明迁移。"
				: "本轮冻结采集未接入。"),
		"",
		"| 方案 | 原提交回调 | 试验提交回调 | 跳过派生 | 有效路径与全句结果 |",
		"| --- | ---: | ---: | ---: | --- |",
	);
	for (const row of terminalAbbreviationAudits) {
		const scheme = ALL_BENCHMARK_SCHEMES.find((item) => item.id === row.id)!;
		speedLines.push(
			`| ${scheme.shortName} | ${row.original.commits} | ${row.pruned.commits} | ${row.pruned.skipped} | 完全一致 |`,
		);
	}
	speedLines.push("");
}
writeFileSync(
	reportPath,
	report + "\n" + speedLines.join("\n") + preservedAdoption,
);
console.log(`已封存十二套来源、回放、${profiles.length} 组耗时对照及前缀审计`);
