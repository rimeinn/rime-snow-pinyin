/** 汇总已完成的双内核筛选；缺测或未验证的生产调整不能写成通过。 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
const directory = resolve(
	process.argv[2] ?? "output/connector-review-complete",
);
const model = JSON.parse(readFileSync(join(directory, "model.json"), "utf8"));
const reportMap = process.argv[3]
	? JSON.parse(readFileSync(resolve(process.argv[3]), "utf8"))
	: {};
const segmentLengths = new Map<string, number>(
	model.domains.flatMap((domain: any) =>
		domain.segments.map((text: string, index: number) => [
			`${domain.id}/${index}`,
			[...text].length,
		]),
	),
);
const corpusCharacters = [...segmentLengths.values()].reduce(
	(a, b) => a + b,
	0,
);
const names: Record<string, string> = {
	snow_hedao: "冰雪鹤道",
	snow_hepin: "冰雪鹤拼",
	snow_huandao: "冰雪鹮道",
	snow_landao: "冰雪兰道",
	snow_lanpin: "冰雪兰拼",
	snow_liandao: "冰雪莲道",
	snow_jiandao: "冰雪键道",
	snow_sanpin: "冰雪三拼",
};
const rows: any[] = [];
const same = (a: unknown, b: unknown) =>
	JSON.stringify(a) === JSON.stringify(b);
const buckets = (key: any) =>
	key.buckets ??
	(key.ordered
		? key.roles.map((r: any) => [r.char])
		: [key.roles.map((r: any) => r.char)]);
for (const schema of Object.keys(model.schemas)) {
	const reports: any = {};
	for (const runtime of ["1.13.1", "1.17.0"]) {
		const file = reportMap[schema]?.[runtime]
			? resolve(reportMap[schema][runtime])
			: join(directory, `analysis-${runtime}`, `${schema}.json`);
		if (!existsSync(file)) continue;
		const report = JSON.parse(readFileSync(file, "utf8"));
		assert.equal(report.schema, schema);
		assert.equal(report.runtime, runtime);
		assert.equal(
			report.sessionPolicy,
			"isolated-per-request",
			"旧复用会话评分已撤回，须重新独立采集",
		);
		assert.equal(report.calibrationMismatches, 0);
		assert.equal(report.contract, "explicit-confirmation-short-core-screen-v1");
		assert.deepEqual(report.sourceFingerprint, model.sources);
		assert.equal(report.corpusSha256, model.corpusSha256);
		for (const id of report.excluded)
			assert(segmentLengths.has(id), `未知片段：${id}`);
		report.reviewReportFile = file;
		reports[runtime] = report;
	}
	const first = reports["1.13.1"],
		second = reports["1.17.0"];
	const commonCoverage =
		!!first &&
		!!second &&
		same([...first.excluded].sort(), [...second.excluded].sort());
	rows.push({
		schema,
		name: names[schema],
		commonCoverage,
		sameProposal: !!first && !!second && same(first.proposal, second.proposal),
		productionReady: false,
		runtimes: Object.fromEntries(
			Object.entries(reports).map(([runtime, r]: [string, any]) => [
				runtime,
				{
					reportFile: r.reviewReportFile,
					before: r.domains.reduce((n: number, d: any) => n + d.before, 0),
					gain: r.domains.reduce((n: number, d: any) => n + d.gain, 0),
					worstDomainGain: Math.min(...r.domains.map((d: any) => d.gain)),
					excluded: r.excluded.length,
					coveredCharacters:
						corpusCharacters -
						r.excluded.reduce(
							(n: number, id: string) => n + segmentLengths.get(id)!,
							0,
						),
					changedInputs: r.changedEntries?.length ?? null,
					changes: Object.entries(r.proposal).flatMap(
						([key, setting]: [string, any]) => {
							const old = model.schemas[schema].keys[key];
							return same(
								[buckets(old), old.default],
								[buckets(setting), setting.default],
							)
								? []
								: [
										{
											key,
											before: buckets(old),
											after: buckets(setting),
											defaultBefore: old.default,
											defaultAfter: setting.default,
										},
									];
						},
					),
				},
			]),
		),
	});
}
const md = [
	"# 当前连接字桶筛选进度",
	"",
	"本表只汇总短核心、逐词显式空格确认的筛选成绩。缺测片段统一排除后才能作双内核对照；不将其他长核心、后继边界或整段回放结果混入本表，生产配置未调整。交叉验证后选定的共同提案可显式通过第二个参数传入报告路径映射，JSON 保留各报告来源。",
	"",
	"| 方案 | 1.13.1 试算省键 | 1.17.0 试算省键 | 同一覆盖片段 | 同一提案 |",
	"| --- | ---: | ---: | --- | --- |",
	...rows.map(
		(row) =>
			`| ${row.name} | ${row.runtimes["1.13.1"]?.gain ?? "待采集／分析"} | ${row.runtimes["1.17.0"]?.gain ?? "待采集／分析"} | ${row.commonCoverage ? "是" : "尚未齐备或未统一"} | ${row.sameProposal ? "是" : "尚未齐备或不同"} |`,
	),
	"",
	"实际键数包括 Shift 和空格；全部 19 组样本参与选优，不能称为未见语料成绩。普通路径只有首选和已确认的直接输出；未证明它是所有编码、选重与连续输入下的全局最短。",
	"",
	"## 已出现的候选调整",
	"",
];
for (const row of rows)
	for (const [runtime, r] of Object.entries(row.runtimes) as Array<
		[string, any]
	>) {
		md.push(
			`- ${row.name}／${runtime}：基线 ${r.before} 键，试算少 ${r.gain} 键（${((100 * r.gain) / r.before).toFixed(3)}%），改变 ${r.changedInputs ?? "未知"} 个短入口首选，排除 ${r.excluded} 个片段，实际比较 ${r.coveredCharacters} 汉字。`,
		);
		for (const c of r.changes)
			md.push(
				`  - \`${c.key}\`：${c.before.map((b: string[]) => b.join("／")).join(" → ")} 改为 ${c.after.map((b: string[]) => b.join("／")).join(" → ")}；默认追加「${c.defaultBefore}」${c.defaultBefore === c.defaultAfter ? "保留" : `拟改为「${c.defaultAfter}」`}。`,
			);
	}
md.push(
	"",
	"用户已允许单字 `[` 的其他后置字参与按收益重筛；大写连接字桶与默认追加独立审查。研究提案是否完成实现与迁移，仍须查阅对应试验分支的功能、长核心及整段回放证明，不能由本表的显式确认成绩直接推断。",
	"",
);
writeFileSync(
	join(directory, "screening-summary.json"),
	JSON.stringify(
		{
			corpusSha256: model.corpusSha256,
			sourceFingerprint: model.sources,
			contract: "screen-only-not-production",
			rows,
		},
		null,
		2,
	) + "\n",
);
writeFileSync(join(directory, "screening-summary.md"), md.join("\n"));
console.log(
	`已汇总 ${rows.filter((r) => Object.keys(r.runtimes).length === 2).length} 套双内核筛选；生产可发布数 0`,
);
