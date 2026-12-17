"use strict";
const fs = require("node:fs"),
	assert = require("node:assert/strict");
const { powerScores } = require("../research/ckt61-power.js");
const contract = require("../data/ckt61-contract.json");
const out = "output/ckt61-progressive/deep-profile";
const scored = require("../../output/ckt61-progressive/scores-v2/scores.json");
const timing = require("../../output/ckt61-progressive/scores-v2/timing.json");
const ids = ["oc21-shape", "oc21-tone", "rc26-shape", "rc26-tone"];
const records = Object.fromEntries(
	ids.map((id) => [id, JSON.parse(fs.readFileSync(`${out}/${id}.json`))]),
);
const med = (a) => [...a].sort((a, b) => a - b)[Math.floor(a.length / 2)];
const summary = Object.fromEntries(
	ids.map((id) => {
		const r = records[id],
			p = r.samples.map((s) => s.profile);
		const reference = require(
			`../../output/ckt61-progressive/scores-v2/${id}.json`,
		).sample.tracks;
		for (const s of r.samples) {
			assert.deepEqual(s.tracks, reference);
			assert.deepEqual(s.profile.deep.counts, p[0].deep.counts);
		}
		const stages = Object.fromEntries(
			[
				"decodeMs",
				"policyMs",
				"buffersMs",
				"collectMs",
				"sortDedupMs",
				"bucketPolicyMs",
				"rankWriteMs",
			].map((k) => [k, med(p.map((x) => x.deep[k]))]),
		);
		return [
			id,
			{
				...stages,
				balanceMs: med(p.map((x) => x.balanceMs)),
				bucketMs: med(p.map((x) => x.bucketMs)),
				routeMs: med(p.map((x) => x.routeMs)),
				counts: p[0].deep.counts,
				withoutStandardFixedCosts: r.withoutStandardFixed.tracks.map(
					(t) => (t.motor + t.cognitive) / t.mass,
				),
			},
		];
	}),
);
const costs = Object.fromEntries(scored.rows.map((x) => [x.id, x.costs]));
const wordsOnly = {};
for (const [a, b, g] of [
	[ids[0], ids[1], "21x21-untoned"],
	[ids[2], ids[3], "21x26-untoned"],
]) {
	const q = contract.profiles[g].q.map((v, i) =>
		i ? v / (1 - contract.profiles[g].q[0]) : 0,
	);
	const scores = powerScores(costs, q).scores;
	wordsOnly[a] = scores[a];
	wordsOnly[b] = scores[b];
}
const ms = (v) => v.toFixed(1),
	names = Object.fromEntries(scored.rows.map((r) => [r.id, r.name]));
const all = summary[ids[2]].counts.reduce(
	(a, x) => ({
		scanned: a.scanned + x.scanned,
		retained: a.retained + x.retained,
	}),
	{ scanned: 0, retained: 0 },
);
const n6 = summary[ids[2]].counts.find((x) => x.length === 6);
const lines = [
	"# CKT 6.1：竞争扫描、编码准备、建桶分项与道拼差异",
	"",
	"本报告不改变正式评分政策。诊断副本放在 output，生产 Rust 源码及普通吞吐二进制保持原样。为避免逐桶数百万次计时调用的开销，将互相独立的桶操作批量分阶段；每个桶的文本排名赋值和边回写仍在一起。四方案各三次剖析，五轨逐字段与正式分数核对一致。阶段重排会改变缓存局部性，以下仅定位量级，不替代 scores-v2/timing.json 的普通吞吐或直接与旧分项相减。",
	"",
	"## 竞争扫描指什么",
	"",
	"5.2 从按优先级排列的 active 任务当前档直接建桶；6.1 从当前码长的全部符号签名扫描 competitorIds，用 remaining[text]>0 过滤，再将映射到同一物理码的内容合并。竞争边是『一个符号签名包含一个文本候选』，不是增加了 ext/tencent/user 词库。两个算法都排除已经解决的文本。",
	"",
	`例如鹤道『模式』在 mov 首选结束。其标准长路径仍有 ${records[ids[2]].modeRoutes.join("、")}；6.1 在后续码长依然读到这些签名和模式的 ID，再发现 remaining=0 而过滤。它不会重新把模式作为候选加入桶；若 5.2 同样补入 ABA 档，已结束行就不再遍历。`,
	"",
	`鹤道一次共扫描 ${all.scanned} 条边，留下 ${all.retained} 次候选追加，约 ${((1 - all.retained / all.scanned) * 100).toFixed(1)}% 扫描被过滤。仅六码扫描 ${n6.scanned} 条，留下 ${n6.retained} 条。该区别主要是当前表示和遍历的实现成本，不是 6.1 公式必须如此。多读音组保留、长词前缀和声辅声入口仍需保留正确竞争语义，不能直接把它们全删掉来追平时间。`,
	"",
	"## 编码及桶分项",
	"",
	"单位 ms；三次剖析中位数。",
	"",
	"| 项目 | 兰道 | 兰拼 | 鹤道 | 鹤拼 |",
	"| --- | ---: | ---: | ---: | ---: |",
	...[
		["解码并打包全部签名", "decodeMs"],
		["归属及固顶准备", "policyMs"],
		["分配请求数组", "buffersMs"],
		["扫描、过滤、合并建桶", "collectMs"],
		["桶内排序去重", "sortDedupMs"],
		["均匀分页", "balanceMs"],
		["ABA 归属及固顶调整", "bucketPolicyMs"],
		["排名赋值及竞争边回写", "rankWriteMs"],
	].map(
		([label, key]) =>
			`| ${label} | ${ids.map((id) => ms(summary[id][key])).join(" | ")} |`,
	),
	"",
	"准备阶段主要是全签名解码。5.2 用栈上 [u8;6] 解码再打包；6.1 每签名创建临时 Vec，随后重新遍历打包为支持 30 键和大小写的三 u64 键。旧鹤道模板约 94.2 万码，新版约 106.9 万签名，数量只多约 13.5%，不能将约四倍的准备耗时仅归于路径增加。标准固顶和 ABA 归属准备不到 1 ms，数组分配约几 ms。",
	"",
	"5.2 的 active 一直保持频率优先级，建桶按此顺序追加，所以没有当前 6.1 这样的每桶通用排序；6.1 按签名追加，需要排序和同文本去重。排名也多了一层：先写文本排名，再沿该桶签名将排名写回竞争边，选路时通过边索引取值。旧版可直接写当前活动路径的排名。耗时最大的建桶子项是扫描和合并，分页不是全部原因。",
	"",
	"可优化方向是按仍存活文本的优先级及其竞争入口建桶、预编译反向边索引，并消除逐签名临时 Vec。应保留声辅声等仅竞争入口、未完成读音组和去重，逐字段验证结果一致；无需先改变评分公式。",
	"",
	"## 道／拼差异来自哪一轨",
	"",
	"以下为当前正式评分中每目标的频率加权平均成本，单位为模型 ms；不是整篇跟打速度。",
	"",
	"| 目标 | 兰道 | 兰拼 | 鹤道 | 鹤拼 |",
	"| --- | ---: | ---: | ---: | ---: |",
	...["单字", "二字词", "三字词", "四字词", "五字以上"].map(
		(label, k) =>
			`| ${label} | ${ids.map((id) => ms(costs[id][k])).join(" | ")} |`,
	),
	"",
	`只保留多字词轨、将 q 重新归一并重新锚定经典均值为 10，兰道／兰拼为 ${wordsOnly[ids[0]].toFixed(4)}／${wordsOnly[ids[1]].toFixed(4)}，鹤道／鹤拼为 ${wordsOnly[ids[2]].toFixed(4)}／${wordsOnly[ids[3]].toFixed(4)}。这是隔离单字影响的诊断，不是另一个正式目标。兰道正式主分落后来自单字；鹤道则四条短词轨都略优，长词轨两成员相同。`,
	"",
	"## 固顶政策诊断",
	"",
	"保持其余配置，单独关闭 standardFixed 的单字轨：",
	"",
	"| 方案 | 正式：保留生产固顶 | 诊断：按频率排序 |",
	"| --- | ---: | ---: |",
	...ids.map(
		(id) =>
			`| ${names[id]} | ${ms(costs[id][0])} | ${ms(summary[id].withoutStandardFixedCosts[0])} |`,
	),
	"",
	"例如『好』：兰道标准 hz 固顶为『耗』，好使用 hza，运动约 311.3 加一辅认知 300，合计 611.3 ms；兰拼 hz 固顶就是好，合计 62.3 ms。生产兰道另有声笔 ha→好，但标准码评分不计 ha。也类似：声笔 ya→也不计，ys 让位给夜。故当前评分承受简码分工造成的标准桶让位，却未获得这些简码的收益。关掉该固顶后兰道单字也优于兰拼，说明不能把当前总分差归因为形辅天然不如调辅。",
	"",
	"这不是改变了正式分数，而是指出优化目标的政策选择：若优化『只打标准码』，应考虑按标准码目标重排桶／重选固顶；若保留当前生产分工，就应明确这是生产固定表约束下的标准码成本。真实长文仍需独立 bench，不能从上述主分直接断言。",
	"",
];
fs.writeFileSync(`${out}/report.md`, lines.join("\n"));
fs.writeFileSync(
	`${out}/summary.json`,
	JSON.stringify(
		{ summary, wordsOnly, ordinaryTimingSource: "../scores-v2/timing.json" },
		null,
		2,
	),
);
console.log(`Wrote ${out}/report.md; validated three profiles per scheme.`);
