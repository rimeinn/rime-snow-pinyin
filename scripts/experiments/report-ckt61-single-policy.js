"use strict";
const fs = require("node:fs"),
	path = require("node:path");
const root = "output/ckt61-progressive/scores-v2",
	r = JSON.parse(fs.readFileSync(`${root}/scores.json`));
const audit = JSON.parse(
	fs.readFileSync("output/ckt61-single-policy/audit.json"),
);
const mean = (ids) =>
	ids.reduce((sum, id) => sum + r.rows.find((x) => x.id === id).score, 0) /
	ids.length;
const family = {
	lan: mean(["oc21-shape", "oc21-tone"]),
	he: mean(["rc26-shape", "rc26-tone"]),
	classic: mean(["classic-shape", "classic-tone"]),
};
for (const row of r.rows) {
	const t = JSON.parse(fs.readFileSync(`${root}/${row.id}.json`)).sample.tracks;
	if (t[0].tasks !== 6247 || t[0].mass !== 29061427 || t[0].oneMass !== 0)
		throw Error("single policy did not apply");
}
const lines = [
	"# CKT 6.1：移出统一一键字、去掉首键附加后的八方案评分",
	"",
	"当前近似配置 ckt61-progressive-annealing-v2。首键附加 0 ms；不把一键字作为零成本目标混入单字分母，统一移出一键字的全部读音和单字竞争。仍保持 base＋99%、当前四种 q、词语读音组守恒、ABA、标准两键单字优先、声辅声纯竞争、六槽分页、错误风险修正、四次幂和经典双成员均值 10。没有启动退火。",
	"",
	`八方案统一排除当前一键直出并集 ${audit.currentUnion.count} 字：${audit.currentUnion.characters.join("")}。合计单字权重 ${audit.currentUnion.mass}，占原单字质量 ${audit.currentUnion.percent.toFixed(4)}%。剩余 6247 单字、质量 29061427，连同多字词共 366804 个评分任务。`,
	"",
	"这是补全目标的条件成本：各轨内部重归一，但四种 q 暂保持冻结比例，不声称构成整篇输入的绝对耗时。历史 5.2 也是统一集合排除，但当时是另一份固定 25 字，不能把它的字面名单照搬来代表当前生产的一键字。",
	"",
	"| 方案 | 比例口径 | CKT 6.1 |",
	"| --- | --- | ---: |",
	...r.rows.map((x) => `| ${x.name} | ${x.profile} | ${x.score.toFixed(4)} |`),
	"",
	"| 共享布局家族 | 两成员主分均值 |",
	"| --- | ---: |",
	`| 兰系 | ${family.lan.toFixed(4)} |`,
	`| 鹤系 | ${family.he.toFixed(4)} |`,
	`| 经典系 | ${family.classic.toFixed(4)} |`,
	"",
	"每一组成员使用同一声韵布局；归一基准为经典两方案，不能每个候选家族自己归一到十。各方案自己的 q 对应所属键域及主码带调状态，跨 q 数字不解释为纯布局差异。",
	"",
	"相对经典同轨平均成本：",
	"",
	"| 方案 | 单字 | 二字词 | 三字词 | 四字词 | 五字以上 |",
	"| --- | ---: | ---: | ---: | ---: | ---: |",
	...r.rows.map(
		(x) =>
			`| ${x.name} | ${x.relativeTrackCost.map((v) => (v * 100).toFixed(2) + "%").join(" | ")} |`,
	),
	"",
	"本次移出 26 个字符、重做分母，并取消统一首键成本，数值不能直接与先前包含它们的分数对比为布局进步。多字词的已选路径不变，其各轨成本减少同一 120 ms；剩余单字因字符池移除也会改变排名和补辅，所以不是仅从旧总分扣常数。的／了的整字兼读干扰已退出单字目标，其他多读音字的概率代理仍需审计。",
	"",
	"上游处理的证据见 output/ckt61-single-policy/report.md；机器可读结果、四口径交叉矩阵、来源哈希见 scores.json，单方案原始五轨见各 ID JSON。复现：bun scripts/experiments/audit-ckt52-onekeys.ts；bun scripts/experiments/score-ckt61-progressive.ts；node scripts/experiments/report-ckt61-single-policy.js。",
	"",
];
fs.writeFileSync(`${root}/report.md`, lines.join("\n"));
fs.writeFileSync(`${root}/family.json`, JSON.stringify(family, null, 2));
console.log(
	JSON.stringify({ family, rows: r.rows.map((x) => [x.name, x.score]) }),
);
