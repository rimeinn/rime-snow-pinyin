"use strict";
const fs = require("node:fs");
const { powerScores } = require("../research/ckt61-power");
const contract = require("../data/ckt61-contract.json");
const schemes = require("../../output/ckt61-current/scores-profile.json").rows;
const rows = schemes.map((r) => ({
	...r,
	audit: JSON.parse(
		fs.readFileSync(`output/ckt-equivalence/${r.id}/summary.json`),
	),
}));
const modes = ["reference", "stop-only", "progressive"];
const costs = Object.fromEntries(
	modes.map((mode) => [
		mode,
		Object.fromEntries(
			rows.map((r) => [
				r.id,
				r.audit.comparisons[
					mode === "reference" ? "stop-only" : mode
				].tracks.map(
					(t) =>
						(mode === "reference" ? t.referenceCost : t.alternativeCost) /
						t.mass,
				),
			]),
		),
	]),
);
const scored = rows.map((r) => ({
	...r,
	scores: Object.fromEntries(
		modes.map((mode) => [
			mode,
			powerScores(costs[mode], contract.profiles[r.profile].q).scores[r.id],
		]),
	),
}));
const range = (values) =>
	`${Math.min(...values).toFixed(3)}%–${Math.max(...values).toFixed(3)}%`;
const labels = ["单字", "二字词", "三字词", "四字词", "五字以上"];
const lines = [
	"# 逐档算法作为退火近似的误差量级",
	"",
	"这里评价统一输入实验中的加权差异，不是宣布两算法等价，也不代表真实引擎误差。参考与近似均允许 ABA 作为最终路径，因而分数不能混用正式标准码合同分数。三四字只含当前训练前 99% 的权重范围。",
	"",
	"## 按词长加权",
	"",
	"| 词长 | 只换停止规则：差异权重占该轨 | 再逐档移除：差异权重占该轨 | 再逐档移除：该轨平均成本变化 |",
	"| --- | ---: | ---: | ---: |",
	...labels.map(
		(label, i) =>
			`| ${label} | ${range(
				rows.map((r) => {
					const t = r.audit.comparisons["stop-only"].tracks[i];
					return (100 * t.differentMass) / t.mass;
				}),
			)} | ${range(
				rows.map((r) => {
					const t = r.audit.comparisons.progressive.tracks[i];
					return (100 * t.differentMass) / t.mass;
				}),
			)} | ${range(
				rows.map((r) => {
					const t = r.audit.comparisons.progressive.tracks[i];
					return 100 * (t.alternativeCost / t.referenceCost - 1);
				}),
			)} |`,
	),
	"",
	"范围为八个生产布局的最小值和最大值，各轨分母不同，不能直接把百分比相加。低频任务数量的差异比例不等于加权影响。五字以上仅经典两方案有权重 2 的一项极小成本差异，四舍五入显示为零。",
	"",
	"鹤道逐档移除适配的各轨差异权重：单字 1.167%、二字 0.367%、三字 0.854%、四字 0.367%、五字以上 0%。对应平均成本变化：−1.494%、＋0.280%、＋0.544%、＋0.291%、0%。成本变化可因候选被删除而降低，不能解释为真实输入改善。",
	"",
	"## 主分敏感性",
	"",
	"各算法分别重算经典两方案的分轨基准并归一均值为 10；四次幂和各方案所属 q 不变。这会抵消所有方案共同承担的偏差，因此还必须结合上表的原始轨成本变化判断。",
	"",
	"| 方案 | 共同输入参考 | 只换停止规则 | 再逐档移除 | 后者分差 |",
	"| --- | ---: | ---: | ---: | ---: |",
	...scored.map(
		(r) =>
			`| ${r.name} | ${r.scores.reference.toFixed(5)} | ${r.scores["stop-only"].toFixed(5)} | ${r.scores.progressive.toFixed(5)} | ${(r.scores.progressive - r.scores.reference).toFixed(5)} |`,
	),
	"",
	`八个生产方案的按自身口径分数顺序未因本次近似改变；逐档移除的最大主分绝对变化约 ${Math.max(...scored.map((r) => Math.abs(r.scores.progressive - r.scores.reference))).toFixed(5)}，只换停止规则的最大变化约 ${Math.max(...scored.map((r) => Math.abs(r.scores["stop-only"] - r.scores.reference))).toFixed(5)}。前者较小部分来自误差抵消，不保证新布局或十分接近的候选仍保持顺序，也不是置信区间。`,
	"",
	"因此，可以考虑把 5.2 风格逐档流程用作退火近似，最终候选用保留候选的完整模型复评；没有必要先要求全库逐项等价才允许探索近似。但新增 ABA 后的 Rust 实现还没有做等工作量的速度对照，不能用旧 0.602 秒宣称新实现已获得相同吞吐。若实施，单字轨仍应独立处理，因为其模型与生产固顶及多音字口径的偏差最明显，且不属于主要运行热点。",
	"",
	"## 生产例子纠正",
	"",
	"snow_hedao.fixed.txt 第 33 行明确固定 bi→比，生产输入无须用用户学习解释。当前 CKT 合同只保留一简固顶，并将 snow_pinyin.dict.yaml 的所有支持读音并为单字可选集合，导致比允许 bi3／bi4／bi1／pi2／pi3，并忽略 bi 的固顶。bie／pie 仅是此代理模型产生的路径，不能作为实际方案应如此打字的例子。正式单字口径本次不擅自改动，旧反例可证明模型算法不等价，不能证明生产菜单如此。",
	"",
	"旧静态 vifp 池只有二字词，其词长平衡前后相同，但此推断不能代表生产。后续经用户明确授权的本机空学习 DLL 诊断已确认：默认 vifp 首页没有时区，关闭均匀分页则时区为第五，vifpo 默认第三。缺失竞争来自声辅声入口的四字词。最新证据与修正后的输入见 output/ckt61-progressive/report.md。此前要求只能 CI 才能判断的实施安排已被用户的本机 DLL 指示替代。",
	"",
	"menus.json 包含原始排序、平衡后排序、前缀首选及最终排序，可复查具体处理。复现：bun scripts/experiments/audit-ckt61-production-examples.ts；node scripts/experiments/report-ckt-approximation.js。",
	"",
];
fs.mkdirSync("output/ckt-approximation", { recursive: true });
fs.writeFileSync("output/ckt-approximation/report.md", lines.join("\n"));
fs.writeFileSync(
	"output/ckt-approximation/scores.json",
	JSON.stringify(
		scored.map(({ audit, ...r }) => r),
		null,
		2,
	),
);
console.log(lines.join("\n"));
