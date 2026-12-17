"use strict";
const fs = require("node:fs"),
	assert = require("node:assert/strict");
const { powerScores } = require("../research/ckt61-power.js");
const contract = require("../data/ckt61-contract.json");
const out = "output/ckt61-progressive/scores-v3",
	r = JSON.parse(fs.readFileSync(`${out}/scores.json`));
const records = Object.fromEntries(
	r.rows.map((x) => [
		x.id,
		JSON.parse(fs.readFileSync(`${out}/${x.id}.json`)).sample,
	]),
);
const base = [300, 300, 300, 600, 50, 300],
	params = [];
function walk(v) {
	if (v.length === 6) {
		params.push(v);
		return;
	}
	for (const x of [0.5, 1, 2]) walk([...v, x]);
}
walk([]);
params.push(Array(6).fill(0), Array(6).fill(4));
for (let i = 0; i < 6; i++)
	for (const x of [0, 4]) {
		const v = Array(6).fill(1);
		v[i] = x;
		params.push(v);
	}
function costs(multipliers) {
	return Object.fromEntries(
		r.rows.map((x) => [
			x.id,
			records[x.id].tracks.map(
				(t, k) =>
					t.motor / t.mass +
					records[x.id].feeComponents[k].reduce(
						(s, v, j) => s + v * base[j] * multipliers[j],
						0,
					) /
						t.mass,
			),
		]),
	);
}
for (const x of r.rows)
	costs(Array(6).fill(1))[x.id].forEach((v, k) =>
		assert(Math.abs(v - x.costs[k]) < 1e-8),
	);
const ranges = Object.fromEntries(
	r.rows.map((x) => [x.id, { min: Infinity, max: -Infinity }]),
);
const pairs = [
	["兰系", "oc21-shape", "oc21-tone"],
	["鹤系", "rc26-shape", "rc26-tone"],
].map(([name, a, b]) => ({
	name,
	a,
	b,
	shapeBetter: 0,
	toneBetter: 0,
	tied: 0,
}));
for (const p of params) {
	const c = costs(p),
		matrix = Object.fromEntries(
			Object.entries(contract.profiles).map(([g, v]) => [
				g,
				powerScores(c, v.q),
			]),
		);
	const scores = Object.fromEntries(
		r.rows.map((x) => [x.id, matrix[x.profile].scores[x.id]]),
	);
	for (const x of r.rows) {
		ranges[x.id].min = Math.min(ranges[x.id].min, scores[x.id]);
		ranges[x.id].max = Math.max(ranges[x.id].max, scores[x.id]);
	}
	for (const pair of pairs) {
		if (Math.abs(scores[pair.a] - scores[pair.b]) < 1e-12) pair.tied++;
		else if (scores[pair.a] < scores[pair.b]) pair.shapeBetter++;
		else pair.toneBetter++;
	}
}
const timing = JSON.parse(fs.readFileSync(`${out}/timing.json`));
// Historical report: validate its frozen score/timing pair, not today's scorer.
assert.equal(r.definition.version, "ckt61-progressive-annealing-v3");
assert.equal(r.exeHash, timing.exeHash);
for (const x of r.rows) {
	assert.equal(records[x.id].standardFixed, false);
	assert.equal(records[x.id].abaOwnership, false);
	for (const sample of timing.members[x.id].samples)
		assert.deepEqual(sample.tracks, records[x.id].tracks);
}
for (const matrix of Object.values(r.matrix))
	assert(
		Math.abs(
			(matrix.scores["classic-shape"] + matrix.scores["classic-tone"]) / 2 - 10,
		) < 1e-12,
	);
const equivalence = JSON.parse(
	fs.readFileSync("output/ckt61-progressive/optimization-v3/equivalence.json"),
);
const examples = JSON.parse(fs.readFileSync(`${out}/examples.json`));
const old = JSON.parse(
	fs.readFileSync("output/ckt61-progressive/scores-v2/comparison.json"),
);
const med = (a) => [...a].sort((a, b) => a - b)[Math.floor(a.length / 2)];
const seconds = (id) => med(timing.members[id].samples.map((s) => s.seconds));
const oldPair = med(timing.plain.samples.map((s) => s.seconds));
const newPair = seconds("rc26-shape") + seconds("rc26-tone");
const names = Object.fromEntries(r.rows.map((x) => [x.id, x.name]));
const lines = [
	"# CKT 6.1 v3：无生产固顶、5.2 总附加费与等价性能优化",
	"",
	"本轮未运行退火；仅改变实验评分器和配置，没有修改输入法路由、映射或词典。统一一键字排除、base＋99%、五轨、四种 q、错误风险修正及四次幂归一保持。经典两成员使用同政策重算，并将主分均值定为 10。低分更好。",
	"",
	"## 政策",
	"",
	"关闭标准单字生产固顶和 ABA 简词归属保护，普通字词按冻结仓库频率及平衡页序竞争。5.2 本来不加载生产 fixed 表，也不使用这项 ABA 归属保护；其历史 25 个一简排除属于任务集合政策，不是候选固顶。",
	"",
	"5.2 的第一／第二／第三辅、选重决策、逐候选扫描、翻页参数是整项附加耗时，不能断言只含认知而再统一补物理动作。v3 删除额外每动作 150 ms；中心参数依次为 300／300／300／600／50／300，首键、Space、Shift 附加仍为零。第 3 辅参数也作用于 6.1 明确支持的后续辅位。历史 v2 的『未另计』只表示旧版没有额外叠加项，不能解释成旧版没计选重／翻页。",
	"",
	"## 八方案",
	"",
	"| 方案 | 5.2 历史 | 6.1 v3 | 当前秒／次 | 费率敏感性范围 |",
	"| --- | ---: | ---: | ---: | ---: |",
	...r.rows.map(
		(x) =>
			`| ${x.name} | ${old.rows.find((y) => y.id === x.id).ckt52.toFixed(4)} | ${x.score.toFixed(4)} | ${seconds(x.id).toFixed(3)} | ${ranges[x.id].min.toFixed(4)}–${ranges[x.id].max.toFixed(4)} |`,
	),
	"",
	...pairs.map(
		(p) =>
			`${p.name}共享布局两成员主分均值：${((r.rows.find((x) => x.id === p.a).score + r.rows.find((x) => x.id === p.b).score) / 2).toFixed(4)}。`,
	),
	"",
	`敏感性为 ${params.length} 个固定路径重计费情景：六项参数各 0.5／1／2 倍全组合，加整体零／四倍和单参数零／四倍；每个情景同步重算两经典分母。属于工程参数敏感性，不是概率或置信区间。${pairs.map((p) => `${p.name}形辅胜出 ${p.shapeBetter} 次，调辅胜出 ${p.toneBetter} 次，平局 ${p.tied} 次`).join("；")}。`,
	"",
	"## 性能与验证",
	"",
	`正式新政策下串行预热后五次普通请求中位数：鹤系双成员 ${newPair.toFixed(3)} 秒，旧 5.2 同布局双成员 ${oldPair.toFixed(3)} 秒，约 ${(newPair / oldPair).toFixed(2)} 倍。普通请求包含请求析构，不包括启动和模板解析，不缓存最终布局得分。`,
	"",
	"为把提速与政策变化分开，下表固定旧政策，分别运行旧二进制和优化二进制：",
	"",
	"| 方案 | 优化前秒 | 优化后秒 | 提速比例 |",
	"| --- | ---: | ---: | ---: |",
	...Object.entries(equivalence.members).map(
		([id, x]) =>
			`| ${names[id]} | ${x.oldSeconds.toFixed(3)} | ${x.newSeconds.toFixed(3)} | ${((1 - x.newSeconds / x.oldSeconds) * 100).toFixed(1)}% |`,
	),
	"",
	"八方案各在原布局、声韵换位及非双射合并布局核对每目标七字段与五轨，累计 61,623,072 个结果字段完全一致。逆向索引按文本和码长预编译，解决文本不再访问后续边；频率优先级顺序建桶消除通用排序，并合并同文本物理码重复。编码直接打包、选路使用栈缓冲，桶使用整数链和可复用候选缓冲，避免每桶创建 Vec。内存仍串行限制在一个评分进程，不并发八成员。",
	"",
	"## 具体例子：旧 5.2、补 ABA 的 5.2 与当前 6.1",
	"",
	"每项写『码／排名』；存在不同读音行时分别列出。这些是各模型结果，不把它们当作空用户引擎的真实候选。",
	"",
	"| 目标 | 5.2 原版 | 5.2 补 ABA、无归属保护 | 6.1 v3 |",
	"| --- | --- | --- | --- |",
	...[
		"模式",
		"实施",
		"实时",
		"事实",
		"试试",
		"时区",
		"比",
		"好",
		"输入法",
		"人工智能",
	].map(
		(text) =>
			`| ${text} | ${[examples.legacy, examples.legacyAba, examples.current].map((list) => [...new Set(list.filter((x) => x.text === text).map((x) => `${x.code}／${x.rank}`))].join("、") || "未入选").join(" | ")} |`,
	),
	"",
	"当前逐档算法已采用 5.2 风格，不处理完整的前缀后置菜单。本次十例中，补 ABA、去归属保护后的 5.2 与 6.1 有九例同码同排名；例外是『比』：5.2 的 bi 与此前空用户 DLL 一致，6.1 仍被单字兼读代理引到 pie。这是新版的明确反例，未在本轮用未经约定的单字频率政策掩盖。建桶更慢本身不产生额外准确度；覆盖差别来自明确的路径、竞争入口、文本去重／多读音组和长词轨。SBS 竞争能反映旧池缺失的三四字候选，但不能据此宣称每个目标更准；版本分数不能代替真实回放。",
	"",
	"## abaU 覆盖边界",
	"",
	"这里按仓库记号，a 为声母，b 为五辅，U 为任意韵键占位，不表示按 Shift。二字 aba 可选，abaU 是完整二字词声韵码，其继续加辅路径已计分；三字 abaB、四字 abaS 的声辅声分支及后置辅码目前只参加候选竞争，没有把其短码收益纳入终结路径。这是明确的范围边界，不宣称已全面计入。它们是规则路径，若要纳入常规输入目标，应另行定义第二键嵌入辅的计费并重算基准，不能仅将竞争入口误标成已计分路径。",
	"",
	...examples.coverage.map(
		(x) =>
			`${x.text}：标准 ${x.standard.map((r) => r.code).join("、")}；SBS ${x.sbs.map((r) => `${r.code}（${r.selectable ? "可选" : "仅竞争"}）`).join("、")}。`,
	),
	"",
	"复现：先准备八份 sbs 输入并编译 release；score-ckt61-progressive.ts、time-ckt61-v2.ts、audit-ckt61-v3-examples.ts、report-ckt61-v3.js 依次运行。等价核对使用 validate-ckt61-optimization.ts 和 output 下冻结的 baseline-v2.exe、baseline-options.json。",
	"",
];
fs.writeFileSync(
	`${out}/summary.json`,
	JSON.stringify(
		{
			rows: r.rows,
			sensitivity: { scenarios: params.length, ranges, pairs },
			familyScores: Object.fromEntries(
				pairs.map((p) => [
					p.name,
					(r.rows.find((x) => x.id === p.a).score +
						r.rows.find((x) => x.id === p.b).score) /
						2,
				]),
			),
			runtime: { newPair, oldPair, ratio: newPair / oldPair },
		},
		null,
		2,
	),
);
fs.writeFileSync(`${out}/comparison.md`, lines.join("\n"));
console.log(
	`Wrote ${out}/comparison.md; ${params.length} sensitivity scenarios.`,
);
