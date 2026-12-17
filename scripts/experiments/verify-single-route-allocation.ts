/** 隔离验证受限分配；仅重排实际候选，不注入合成字、不修改生产文件。 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import { rootPath } from "../lib/paths";
import {
	prepareAllocationSource,
	installAllocationFilter,
	queryAllocation,
	allocationOptions,
} from "../lib/single-allocation-trial";
const [schema, planFile, outputRoot, controlPage] = process.argv.slice(2);
const base = rootPath("output/single-repair-v4");
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const plan = read(
	planFile
		? resolve(planFile)
		: join(base, "route-allocation-preserve-length.json"),
).result.find((r: any) => r.schema === schema);
assert.ok(plan, "需要五个道系列 schema_id");
const output = resolve(
		outputRoot ?? "output/single-allocation-verified",
		schema,
	),
	source = join(output, "source");
prepareAllocationSource(source);
const changes = new Map<string, string>();
for (const w of plan.witnesses)
	for (const c of w.changes) changes.set(c.text, c.after);
const audit = read(join(base, "run", schema, "audit.json")).results[0]
	.characters;
for (const row of audit) {
	if (changes.get(row.text) === row.choice?.code) changes.delete(row.text);
}
for (const guard of plan.guards ?? []) changes.set(guard.text, guard.code);
const schemaPath = join(source, `${schema}.schema.yaml`);
const originalSchema = readFileSync(schemaPath, "utf8");
if (controlPage === "--deep-control") {
	assert.ok(!/^menu:/m.test(originalSchema));
	appendFileSync(schemaPath, "\nmenu:\n  page_size: 100\n");
}
const control = new RimeCandidateOracle([schema], {
	sourceDirectory: source,
	cacheRoot: join(output, "control-cache"),
	compiledCacheRoot: rootPath("output/oracle-comparison/compiled"),
});
const controlRows = [];
let controlFingerprint = "";
try {
	control.selectSchema(schema);
	control.setOptions(allocationOptions);
	controlFingerprint = control.cacheDirectory().split(/[\\/]/).at(-1)!;
	for (const [text, code] of changes) {
		const row = queryAllocation(control, text, code);
		assert.ok(
			row.result.completed &&
				!row.result.commit &&
				row.result.candidates.includes(text),
			`当前候选中缺少目标 ${text}/${code}`,
		);
		controlRows.push(row);
	}
} finally {
	control.close();
}
writeFileSync(schemaPath, originalSchema);
installAllocationFilter(source, changes);
const oracle = new RimeCandidateOracle([schema], {
	sourceDirectory: source,
	cacheRoot: join(output, "trial-cache"),
	compiledCacheRoot: rootPath("output/oracle-comparison/compiled"),
});
try {
	oracle.selectSchema(schema);
	oracle.setOptions(allocationOptions);
	const chainRows = [...changes].map(([text, code]) =>
		queryAllocation(oracle, text, code),
	);
	const retained: any[] = [],
		regressions: any[] = [];
	// 每个原有首选字至少复核原最短路线；分配改道时同时核查新路线，不能遗漏受前缀影响的其他字。
	for (const row of audit.filter((r: any) => r.choice)) {
		const old = queryAllocation(oracle, row.text, row.choice.code);
		if (retained.length % 1000 === 0) {
			assert.deepEqual(
				queryAllocation(oracle, row.text, row.choice.code, true),
				old,
				"复用与独立会话观测不一致",
			);
		}
		let best = old.choice;
		const assigned = chainRows.find((r) => r.text === row.text)?.choice;
		if (assigned && (!best || assigned.keys < best.keys)) best = assigned;
		const alternative = plan.retainedRoutes?.[row.text];
		if (alternative && alternative !== row.choice.code) {
			const checked = queryAllocation(oracle, row.text, alternative).choice;
			if (checked && (!best || checked.keys < best.keys)) best = checked;
		}
		const record = { text: row.text, before: row.choice, after: best };
		retained.push(record);
		if (!best || best.keys > row.choice.keys)
			regressions.push({ ...record, originalRoute: old });
		if (retained.length % 2000 === 0)
			console.log(`${schema}: ${retained.length} 原有首选已核验`);
	}
	const missing = new Set(
		audit.filter((r: any) => r.rank > 0 && !r.choice).map((r: any) => r.text),
	);
	const gained = chainRows.filter((r) => missing.has(r.text) && r.choice);
	const failed = chainRows.filter((r) => !r.choice);
	const report = {
		schema,
		contract:
			"候选前置在原首选后置之前执行；不跨固顶、词语或学习词；扫描上限100。核验原最短路线、分配路线及计划提供的替代路线，失败不等于所有替代路径均不可达。",
		controlFingerprint,
		fingerprint: oracle.cacheDirectory().split(/[\\/]/).at(-1),
		controlRows,
		chainRows,
		retained,
		regressions,
		gained,
		failed,
	};
	writeFileSync(
		join(output, "report.json"),
		JSON.stringify(report, null, 2) + "\n",
	);
	console.log(
		JSON.stringify({
			schema,
			planned: changes.size,
			gained: gained.map((r) => r.text),
			failed: failed.map((r) => r.text),
			verified: retained.length,
			regressions: regressions.map((r) => r.text),
		}),
	);
	if (planFile) {
		assert.equal(failed.length, 0, "分配目标未获首选，已保存报告");
		assert.equal(regressions.length, 0, "原首选退化，已保存报告");
	}
} finally {
	oracle.close();
}
