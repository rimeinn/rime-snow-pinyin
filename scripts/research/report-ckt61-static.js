"use strict";
const fs = require("node:fs"),
	path = require("node:path");
const { SCHEMES } = require("./ckt_v6_production.js");
const contract = require("../data/ckt61-contract.json");
const OWN = {
	"oc21-shape": "21x21-untoned",
	"oc21-tone": "21x21-untoned",
	"classic-shape": "21x21-untoned",
	"classic-tone": "21x21-untoned",
	liandao: "21x21-toned",
	"rc26-shape": "21x26-untoned",
	"rc26-tone": "21x26-untoned",
	huandao: "21x26-toned",
};
function report(base) {
	const records = Object.fromEntries(
		SCHEMES.map((id) => [
			id,
			JSON.parse(fs.readFileSync(path.join(base, id + ".json"), "utf8")),
		]),
	);
	const taskHashes = new Set(Object.values(records).map((r) => r.taskHash));
	if (taskHashes.size !== 1) throw Error("mixed task contracts");
	const sources = new Map();
	for (const r of Object.values(records))
		for (const [file, hash] of Object.entries({
			...r.sourceHashes,
			...r.motorHashes,
		})) {
			if (sources.has(file) && sources.get(file) !== hash)
				throw Error("mixed source " + file);
			sources.set(file, hash);
		}
	const names = Object.keys(records["classic-shape"].scenarios);
	const matrix = {};
	for (const scenario of names) {
		const columns = {};
		for (const g of Object.keys(contract.profiles)) {
			const costs = Object.fromEntries(
				SCHEMES.map((id) => {
					const p = records[id].scenarios[scenario].profiles[g];
					if (!p) throw Error("missing class");
					return [id, p.motor + p.cognitive];
				}),
			);
			const baseline = (costs["classic-shape"] + costs["classic-tone"]) / 2;
			const scores = Object.fromEntries(
				SCHEMES.map((id) => [id, (10 * costs[id]) / baseline]),
			);
			if (
				Math.abs((scores["classic-shape"] + scores["classic-tone"]) / 2 - 10) >
				1e-10
			)
				throw Error("anchor mismatch");
			columns[g] = { baseline, costs, scores };
		}
		matrix[scenario] = columns;
	}
	const rows = SCHEMES.map((id) => {
		const r = records[id],
			g = OWN[id],
			p = r.scenarios.central.profiles[g];
		const values = names.map((n) => matrix[n][g].scores[id]);
		return {
			id,
			name: r.name,
			profile: g,
			score: matrix.central[g].scores[id],
			sensitivity: [Math.min(...values), Math.max(...values)],
			motor: p.motor,
			cognitive: p.cognitive,
			keysPerHan: p.keys,
			coverage: r.coverage,
			missing: r.missing,
		};
	});
	const fullCoverage = rows.every((r) => !r.missing.length);
	const result = {
		version: "CKT6.1-static-pilot-1",
		status: fullCoverage
			? "complete-static-proxy-not-runtime-benchmark"
			: "incomplete-static-proxy",
		fullCoverage,
		taskHash: [...taskHashes][0],
		rows,
		matrix,
		sourceHashes: Object.fromEntries(sources),
		limitations: records["liandao"].limitations,
	};
	const fmt = (n) => n.toFixed(3);
	const md = [
		"# 八方案 CKT 6.1 静态初评",
		"",
		`状态：${result.status}。分数越低越好，每个口径、每个参数情景都以经典键道／三拼的平均成本归一到 10。20 组参数敏感性范围不是统计置信区间。`,
		"",
		"按用户最新约定，除一简外，不计需记忆短码的固顶和让位；标准码正常竞争。采用静态词典权重排序和前缀后置近似，不声称复现 librime quality、动态学习或完整顶功。此结果是常规编码代理，不能直接当作人类打字速度。",
		"",
		"| 方案 | 自身口径 | 中心分 | 参数范围 | 运动当量 ms/字 | 认知当量 ms/字 | 键/字 |",
		"| --- | --- | ---: | --- | ---: | ---: | ---: |",
		...rows.map(
			(r) =>
				`| ${r.name} | ${r.profile} | ${fmt(r.score)} | ${fmt(r.sensitivity[0])}–${fmt(r.sensitivity[1])} | ${fmt(r.motor)} | ${fmt(r.cognitive)} | ${fmt(r.keysPerHan)} |`,
		),
		"",
		"## 同口径交叉比较",
		"",
		"| 方案 | 21×21 无调比例 | 21×21 带调比例 | 21×26 无调比例 | 21×26 带调比例 |",
		"| --- | ---: | ---: | ---: | ---: |",
		...rows.map(
			(r) =>
				`| ${r.name} | ${Object.keys(contract.profiles)
					.map((g) => fmt(matrix.central[g].scores[r.id]))
					.join(" | ")} |`,
		),
		"",
		"## 布局聚合",
		"",
		"| 布局 | 口径 | 成员中心分平均 |",
		"| --- | --- | ---: |",
		...[
			["兰", "21x21-untoned", ["oc21-shape", "oc21-tone"]],
			["莲", "21x21-toned", ["liandao"]],
			["鹤", "21x26-untoned", ["rc26-shape", "rc26-tone"]],
			["鹮", "21x26-toned", ["huandao"]],
		].map(
			([label, g, ids]) =>
				`| ${label}${ids.length === 1 ? "（单成员）" : ""} | ${g} | ${fmt(ids.reduce((s, id) => s + matrix.central[g].scores[id], 0) / ids.length)} |`,
		),
		"",
		"## 覆盖与边界",
		"",
		...rows.map(
			(r) =>
				`- ${r.name}：缺失 ${r.missing.length} 项；各档权重覆盖 ${r.coverage.map((c) => (100 * c.massCoverage).toFixed(6) + "%").join("、")}。`,
		),
		"",
		"单字权重来自原 TSV；可用读音并入当前生产单字词典，以免把成音节鼻音记法差异当作缺字。新增读音不增加权重。全部 8105 字保留竞争，6273 个正权重字参与主分。二字目标排除 118 个「×是」，长词目标隔离两个异常权重项；这些文本仍参与普通码竞争。",
		"",
		"每个目标的允许路径按选重、物理键数、运动当量选取；确认固定为一个 Space 或选择动作，明确计入大写的 Shift。没有按连续正文后继键免确认。短路径不会重复增加频率。",
		"",
		"完整词频清单与所有敏感性数值在同目录 summary.json 和各方案 JSON；逐词中心路径在 <id>-paths.jsonl。若出现缺失任务，表格只表示已覆盖质量上的条件估计，不作为完整分数。",
		"",
		"静态近似边界：同文本候选排序使用生产词典中的最大权重，而非 librime 的读音质量与补全质量；常规前缀后置按前十个候选模拟；未枚举所有大写韵母扩展消歧路径，未运行真实引擎。完整 CKT 6 采集保持暂停。",
		"",
	];
	fs.writeFileSync(
		path.join(base, "summary.json"),
		JSON.stringify(result, null, 2) + "\n",
	);
	fs.writeFileSync(path.join(base, "summary.md"), md.join("\n"));
	return result;
}
module.exports = { report };
if (require.main === module) {
	const r = report(path.resolve(process.argv[2] || "output/ckt61-static-v3"));
	console.log(
		JSON.stringify(
			{
				fullCoverage: r.fullCoverage,
				rows: r.rows.map(({ id, score, sensitivity, missing }) => ({
					id,
					score,
					sensitivity,
					missing: missing.length,
				})),
			},
			null,
			2,
		),
	);
}
