"use strict";
const fs = require("node:fs"),
	crypto = require("node:crypto");
const { powerScores } = require("../research/ckt61-power");
const contract = require("../data/ckt61-contract.json");
// Freeze the historical 120-ms comparison instead of mixing it with v2.
const base = "output/ckt61-progressive/scores-v1-summary",
	r = JSON.parse(fs.readFileSync(`${base}/scores.json`));
const replay = JSON.parse(
	fs.readFileSync("reports/current-layout-replay.json"),
);
const snapshot = JSON.parse(fs.readFileSync("reports/shenyun-comparison.json"));
const inputCosts = Object.fromEntries(r.rows.map((x) => [x.id, x.costs]));
const oldMap = {
	"oc21-shape": ["OC21", "keytao"],
	"oc21-tone": ["OC21", "sanpin"],
	"rc26-shape": ["RC26", "keytao"],
	"rc26-tone": ["RC26", "sanpin"],
	"classic-shape": ["S005", "keytao"],
	"classic-tone": ["S005", "sanpin"],
};
const oldScore = (id) => {
	const [layout, mode] = oldMap[id] || [];
	if (layout) return replay.schemes[layout].v52.memberScores[mode];
	const tracks =
		snapshot.details[id === "liandao" ? "Liandao" : "Huandao"].v52Scores.keytao;
	return Math.pow(
		(Math.pow(tracks.character, 4) +
			3 * Math.pow(tracks.word2, 4) +
			Math.pow(tracks.word3, 4) +
			Math.pow(tracks.word4, 4)) /
			6,
		0.25,
	);
};
const ablations = {};
for (const name of ["current", "no-first-key", "old-q", "no-long"]) {
	const costs =
		name === "no-first-key"
			? Object.fromEntries(
					r.rows.map((x) => [x.id, x.costs.map((v) => v - 120)]),
				)
			: inputCosts;
	ablations[name] = Object.fromEntries(
		r.rows.map((x) => {
			let q = [...contract.profiles[x.profile].q];
			if (name === "old-q") q = [1 / 6, 3 / 6, 1 / 6, 1 / 6, 0];
			if (name === "no-long") {
				q[4] = 0;
				const sum = q.reduce((a, b) => a + b);
				q = q.map((v) => v / sum);
			}
			return [x.id, powerScores(costs, q).scores[x.id]];
		}),
	);
}
const examples = r.rows.filter((x) =>
	["oc21-shape", "rc26-shape", "rc26-tone", "huandao"].includes(x.id),
);
const lines = [
	"# 为什么新版 CKT 6.1 的分数与 10 的距离不同",
	"",
	"两版都标为经典参考 10，不代表完全相同的量尺。旧 5.2 各模式分别对其经典参考，四轨 1∶3∶1∶1；6.1 用两经典方案的共同分轨平均成本、四种 q、五轨与四次幂聚合，再把两经典主分均值定到 10。主分不是毫秒，也不能把 9.5 直接解释成真实打字快 5%。",
	"",
	"## 新分轨比值",
	"",
	"| 方案 | 单字 | 二字词 | 三字词 | 四字词 | 长词 | 主分 |",
	"| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
	...examples.map(
		(x) =>
			`| ${x.name} | ${x.relativeTrackCost.map((v) => (v * 100).toFixed(2) + "%").join(" | ")} | ${x.score.toFixed(4)} |`,
	),
	"",
	"每轨成本比低于 100% 才是这一轨优于经典平均。某些轨明显更好，某些接近或超过经典，最终四次幂合成会限制总优势。这些生产布局原本按 5.x 目标筛选，本轮还未针对 6.1 退火，不能预设它们也已经达到新目标下的低谷。",
	"",
	"## 隔离部分公式因素",
	"",
	"以下只重算已有五轨成本，不改变布局、候选或已选择的路径；每列均重算经典分母并保持经典均值 10。『去首键』从所有目标成本中扣除统一的 120 ms，仅作定价消融，不声称重演无首键费用时的路径选择。各项改变不线性可加，也不是重现旧版 5.2。",
	"",
	"| 方案 | 当前 | 扣除统一首键 120 ms | 换回旧 1∶3∶1∶1 权重 | 不计长词轨 |",
	"| --- | ---: | ---: | ---: | ---: |",
	...examples.map(
		(x) =>
			`| ${x.name} | ${["current", "no-first-key", "old-q", "no-long"].map((k) => ablations[k][x.id].toFixed(4)).join(" | ")} |`,
	),
	"",
	"首键的统一常数会拉近同轨成本比：例如原先候选 A 为 400、参考为 450，成本比为 88.89%；同时加 120 后变 520／570＝91.23%。Space 已为零，不能把这个效应归到 Space。此参数是否保留属于下一步公式取舍，本轮没有自行调整。",
	"",
	"## 旧版快照的实际比较",
	"",
	"| 方案 | 旧 5.2 快照 | 当前 6.1 近似 |",
	"| --- | ---: | ---: |",
	...r.rows.map(
		(x) =>
			`| ${x.name} | ${Number.isFinite(oldScore(x.id)) ? oldScore(x.id).toFixed(4) : "见旧报告布局综合值"} | ${x.score.toFixed(4)} |`,
	),
	"",
	"旧报告的 RC26／UED 展示值还含形／调辅两成员系综；这里尽量取各成员值比较。参考两版评分范围、单字一简及标准固顶、读音分组、ABA、长词、声辅声竞争及分页均有变动，不能把分数差全部解释成新公式变差或布局退步。新增竞争项与页面重排会改变需要补辅／选重的词，严格拆解需保持其他政策不变的重评；本报告没有用未测数据为这些因素硬分摊贡献。",
	"",
	"建议先冻结这一版输入合同和评分口径，用同一函数比较新退火候选；对主分接近的候选保留完整模型复评。若要让主分更聚焦手指运动，可讨论把统一首键成本剥离到绝对耗时诊断，而不是为了拉大分差临时调参。",
	"",
];
const payload = {
	ablations,
	oldScores: Object.fromEntries(r.rows.map((x) => [x.id, oldScore(x.id)])),
	oldSources: {
		replaySha256: crypto
			.createHash("sha256")
			.update(fs.readFileSync("reports/current-layout-replay.json"))
			.digest("hex"),
		snapshotSha256: crypto
			.createHash("sha256")
			.update(fs.readFileSync("reports/shenyun-comparison.json"))
			.digest("hex"),
	},
};
fs.writeFileSync(`${base}/explanation.json`, JSON.stringify(payload, null, 2));
fs.writeFileSync(`${base}/explanation.md`, lines.join("\n"));
console.log(lines.join("\n"));
