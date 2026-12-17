/** 汇总单字实测；另列共同覆盖子集，避免不同缺字集合扭曲均值对比。 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ALL_BENCHMARK_SCHEMES } from "../lib/benchmark-schemes";
const base = resolve(process.argv[2] ?? "output/single-bench-current");
const reports = ALL_BENCHMARK_SCHEMES.filter((s) =>
	["21x21", "21x26"].includes(s.capacity),
).map((s) =>
	JSON.parse(readFileSync(join(base, s.schemaId, "bench.json"), "utf8")),
);
assert.equal(reports.length, 8);
for (const r of reports) {
	assert.equal(r.sets.normative.total, 8105);
	assert.equal(r.sets.gbIntersection.total, 6638);
}
const common = reports[0].rows
	.filter(
		(r: any) =>
			r.gbIntersection &&
			reports.every((report: any) =>
				report.rows.some((x: any) => x.text === r.text && x.best),
			),
	)
	.map((r: any) => r.text);
const commonSet = new Set(common);
const rows = reports.map((r: any) => {
	const subset = r.rows.filter((x: any) => commonSet.has(x.text));
	const weight = subset.reduce((s: number, x: any) => s + x.frequency, 0);
	return {
		schema: r.schema,
		name: r.name,
		variant: r.variant,
		normative: r.sets.normative,
		gb: r.sets.gbIntersection,
		commonCount: subset.length,
		commonMean:
			subset.reduce((s: number, x: any) => s + x.best.keys, 0) / subset.length,
		commonWeighted:
			subset.reduce((s: number, x: any) => s + x.best.keys * x.frequency, 0) /
			weight,
	};
});
const lines = [
	"# 单字最短首选码 bench",
	"",
	reports[0].contract,
	"",
	"道系列为隔离分配，拼系列为生产规则，不能把本表当作当前生产方案排名。共同覆盖子集保证所有方案在相同字集上比较；但仍包含全部词典读音，不代表日常常用读音速度。",
	"",
	"| 方案 | 部署 | 8105 缺首选 | 6638 缺首选 | 6638 已覆盖均码 | 6638 已覆盖加权均码 |",
	"| --- | --- | ---: | ---: | ---: | ---: |",
	...rows.map(
		(r) =>
			`| ${r.name} | ${r.variant === "production" ? "生产" : "隔离分配"} | ${r.normative.missingCount} | ${r.gb.missingCount} | ${r.gb.meanKeysCovered.toFixed(4)} | ${r.gb.weightedMeanKeysCovered.toFixed(4)} |`,
	),
	"",
	`## 共同覆盖的 ${common.length} 字`,
	"",
	"| 方案 | 等权均码 | 字频加权均码 |",
	"| --- | ---: | ---: |",
	...rows.map(
		(r) =>
			`| ${r.name} | ${r.commonMean.toFixed(4)} | ${r.commonWeighted.toFixed(4)} |`,
	),
	"",
	"## 6638 交集未获首选字",
	"",
	...rows.map((r) => `- ${r.name}：${r.gb.missing.join("、") || "无"}。`),
	"",
];
writeFileSync(join(base, "summary.md"), lines.join("\n"));
writeFileSync(
	join(base, "summary.json"),
	JSON.stringify(
		{ contract: reports[0].contract, commonCharacters: common, rows },
		null,
		2,
	) + "\n",
);
console.log(lines.join("\n"));
