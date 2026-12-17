import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { singleRouteCosts } from "../lib/single-route-cost";

const directory = resolve(process.argv[2] ?? "output/single-bench-static");
const schemas = [
	"snow_landao",
	"snow_lanpin",
	"snow_hedao",
	"snow_hepin",
	"snow_liandao",
	"snow_huandao",
	"snow_jiandao",
	"snow_sanpin",
	"snow_sipin",
	"snow_qingyun",
	"flypy",
	"sbxh",
];
const reports = schemas.map((schema) => {
	const report = JSON.parse(
		readFileSync(join(directory, schema, "bench.json"), "utf8"),
	);
	assert.match(report.contract, /^static-single-v2-first-choice-priority/);
	assert.equal(report.rows.length, 8105);
	assert.equal(report.rows.filter((r: any) => r.gbIntersection).length, 6638);
	for (const row of report.rows) {
		for (const strategy of ["best", "globalBest"])
			for (const track of ["encoding", "stream"] as const) {
				const chosen = row[strategy][track];
				if (!chosen) continue;
				assert.equal(
					chosen.keys,
					singleRouteCosts(chosen.route, {
						spaceEveryCharacter: schema === "flypy",
					})[track],
				);
				if (strategy === "best" && !row.selectionFallback) {
					assert.equal(chosen.route.selectionKeys, 0);
					assert.equal(chosen.route.pageKeys, 0);
				}
			}
		for (const track of ["encoding", "stream"])
			if (row.best[track])
				assert.ok(row.globalBest[track].keys <= row.best[track].keys);
	}
	return report;
});
const lines = [
	"# 十二方案静态单字 bench",
	"",
	"主结果逐字优先无选重最短路径，仅无无选重路径时使用选重兜底；全局最短另列。两轨均计翻页和选重；单字流轨不可顶加一空格，小鹤每字加一。清韵使用单字模式。等权与冻结字频加权分列。",
	"",
	"各方案冻结来源及实验分配状态以各自 bench.json 为准；实验分配不代表已经修改生产方案。预算内未解决的字不得视为真实缺字；小鹤为官方码表静态排序，其余为隔离 Rime 候选采集。",
	"",
];
for (const [set, title] of [
	["normative", "规范汉字 8105"],
	["gbIntersection", "GB2312 与规范汉字交集 6638"],
]) {
	lines.push(`## ${title}`, "");
	for (const [strategy, heading] of [
		["best", "无选重优先（主结果）"],
		["globalBest", "含选重全局最短（对照）"],
	]) {
		lines.push(
			`### ${heading}`,
			"",
			"| 方案 | 覆盖／总字数 | 选重兜底字数 | 纯编码等权 | 纯编码加权 | 单字流等权 | 单字流加权 |",
			"| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
		);
		for (const report of reports) {
			const selected = report.rows.filter(
				(r: any) => set === "normative" || r.gbIntersection,
			);
			const covered = selected.filter(
				(r: any) => r[strategy].encoding && r[strategy].stream,
			);
			const frequency = covered.reduce(
				(s: number, r: any) => s + r.frequency,
				0,
			);
			const metrics = ["encoding", "stream"].flatMap((track) => [
				covered.reduce((s: number, r: any) => s + r[strategy][track].keys, 0) /
					covered.length,
				covered.reduce(
					(s: number, r: any) => s + r.frequency * r[strategy][track].keys,
					0,
				) / frequency,
			]);
			lines.push(
				`| ${report.name} | ${covered.length}/${selected.length} | ${selected.filter((r: any) => r.selectionFallback).length} | ${metrics.map((n) => n.toFixed(4)).join(" | ")} |`,
			);
		}
		lines.push("");
	}
}
writeFileSync(join(directory, "summary.md"), lines.join("\n") + "\n");
console.log(lines.join("\n"));
