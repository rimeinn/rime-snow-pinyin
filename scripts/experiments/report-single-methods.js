"use strict";
const fs = require("node:fs"),
	assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const out = "output/ckt61-single-methods",
	ids = ["oc21-shape", "oc21-tone", "rc26-shape", "rc26-tone"];
const names = {
	"oc21-shape": "冰雪兰道",
	"oc21-tone": "冰雪兰拼",
	"rc26-shape": "冰雪鹤道",
	"rc26-tone": "冰雪鹤拼",
};
function rank(observation, text) {
	if (!observation.completed) return 0;
	if (observation.commit) return observation.commit === text ? 1 : 0;
	const candidates = observation.pages?.length
		? observation.pages.flatMap((p) => p.candidates)
		: observation.candidates;
	return candidates.indexOf(text) + 1;
}
const summaries = [],
	details = {};
for (const id of ids) {
	const d = JSON.parse(fs.readFileSync(`${out}/${id}.json`)),
		q = JSON.parse(fs.readFileSync(`${out}/${id}.observations.json`));
	assert.equal(
		q.metadata.inputHash,
		createHash("sha256")
			.update(fs.readFileSync(`${out}/${id}.json`))
			.digest("hex"),
	);
	assert.equal(q.count, q.metadata.plannedQueries);
	assert.equal(Object.keys(q.observations).length, q.count);
	const summary = {
		id,
		name: names[id],
		common: d.commonCharacters,
		differences: d.differences.length,
		differenceMassFraction: d.differenceMass / d.totalMass,
		queries: q.count,
		legacyMatches: 0,
		currentMatches: 0,
		both: 0,
		neither: 0,
		legacyOnly: 0,
		currentOnly: 0,
		mass: 0,
		legacyCorrectMass: 0,
		currentCorrectMass: 0,
		legacyPresentMass: 0,
		currentPresentMass: 0,
		changedReading: {
			n: 0,
			legacy: 0,
			current: 0,
			mass: 0,
			legacyMass: 0,
			currentMass: 0,
		},
	};
	const cases = [];
	for (const x of d.differences) {
		assert.equal(
			x.legacy.length,
			1,
			"separate pronunciation rows need a separate comparison denominator",
		);
		const a = x.legacy[0],
			b = x.current,
			oa = q.observations[a.code],
			ob = q.observations[b.code];
		assert(oa && ob);
		const ar = rank(oa, x.text),
			br = rank(ob, x.text),
			am = ar === a.rank,
			bm = br === b.rank;
		summary.legacyMatches += am;
		summary.currentMatches += bm;
		summary.both += am && bm;
		summary.neither += !am && !bm;
		summary.legacyOnly += am && !bm;
		summary.currentOnly += bm && !am;
		summary.mass += x.weight;
		summary.legacyCorrectMass += x.weight * am;
		summary.currentCorrectMass += x.weight * bm;
		summary.legacyPresentMass += x.weight * (ar > 0);
		summary.currentPresentMass += x.weight * (br > 0);
		const changedReading = a.code.slice(0, 2) !== b.code.slice(0, 2);
		if (changedReading) {
			const r = summary.changedReading;
			r.n++;
			r.legacy += am;
			r.current += bm;
			r.mass += x.weight;
			r.legacyMass += x.weight * am;
			r.currentMass += x.weight * bm;
		}
		const traces = [...oa.prefixes, ...ob.prefixes].filter(
			(v) => v.code.length >= 2 && rank(v, x.text) === 1,
		);
		const minObservedFirstLength = traces.length
			? Math.min(...traces.map((v) => v.code.length))
			: null;
		cases.push({
			text: x.text,
			weight: x.weight,
			reading: a.reading,
			changedReading,
			legacy: {
				...a,
				actualRank: ar,
				matched: am,
				firstPage: oa.candidates,
				commit: oa.commit,
				completed: oa.completed,
			},
			current: {
				...b,
				actualRank: br,
				matched: bm,
				firstPage: ob.candidates,
				commit: ob.commit,
				completed: ob.completed,
			},
			minObservedFirstLength,
		});
	}
	assert.equal(
		summary.legacyMatches + summary.currentOnly + summary.neither,
		summary.differences,
	);
	summary.legacyRate = summary.legacyMatches / summary.differences;
	summary.currentRate = summary.currentMatches / summary.differences;
	summary.legacyWeightedRate = summary.legacyCorrectMass / summary.mass;
	summary.currentWeightedRate = summary.currentCorrectMass / summary.mass;
	summaries.push(summary);
	details[id] = cases;
}
const percent = (x) => (x * 100).toFixed(2) + "%";
const lines = [
	"# 单字方法实测：5.2 主读音与 6.1 兼读择优",
	"",
	"四方案逐一使用本机 librime.dll、隔离空用户目录、禁用学习，并去掉 snow.fix 固顶过滤器；未修改生产方案和词典。每个不同编码都重新逐键输入，记录完整性、意外上屏、候选页、需要时的真实 PageDown 以及逐键前缀。只查两模型预测不同的共同字符，查询所有差异字，不按结果挑样本。",
	"",
	"本次 5.2 单字冻结表中每字恰一条主读音行；6.1 则将仓库补入的兼读作为同一整字任务的可选路径，共享整字质量。比较的是两套当前方法整体，并非只替换读音变量的因果实验；字集、竞争池和辅码上限仍有差别。",
	"",
	"## 全部差异字的编码及名次预测吻合率",
	"",
	"严格命中：该编码输入完整，且实际候选名次等于模型预测；最终直接上屏同一字按首选处理，中途上屏视为该完整编码不可执行。以下分母均为『该方案两模型有差异的共同字』，不代表全字集或整篇输入准确率。加权列使用同一份当前仓库整字频率，不分别取两个模型各自分母。",
	"",
	"| 方案 | 差异字 | 5.2 命中 | 6.1 命中 | 5.2 字频加权 | 6.1 字频加权 |",
	"| --- | ---: | ---: | ---: | ---: | ---: |",
	...summaries.map(
		(s) =>
			`| ${s.name} | ${s.differences} | ${s.legacyMatches}（${percent(s.legacyRate)}） | ${s.currentMatches}（${percent(s.currentRate)}） | ${percent(s.legacyWeightedRate)} | ${percent(s.currentWeightedRate)} |`,
	),
	"",
	"| 方案 | 共同字符 | 差异字占共同字频 | 换了声韵基码的差异字 | 独立编码查询 |",
	"| --- | ---: | ---: | ---: | ---: |",
	...summaries.map(
		(s) =>
			`| ${s.name} | ${s.common} | ${percent(s.differenceMassFraction)} | ${s.changedReading.n} | ${s.queries} |`,
	),
	"",
	"要区分主读音路径与候选名次两个问题。兰系旧法也有明显排名偏差，例如兰道说的 km 实际第二而非预测首选，但目标字仍出现在该正确读音的候选中；6.1 的 kx 实际第五。两套方法都不能直接宣称严格最短首选预测无误。",
	"",
	"| 方案 | 5.2 编码中能看到目标字：字频加权 | 6.1 编码中能看到目标字：字频加权 |",
	"| --- | ---: | ---: |",
	...summaries.map(
		(s) =>
			`| ${s.name} | ${percent(s.legacyPresentMass / s.mass)} | ${percent(s.currentPresentMass / s.mass)} |`,
	),
	"",
	"这里『能看到』仅指完整输入后的已查候选页，不将未查深页的缺失断言为全菜单不存在。",
	"",
	"## 高频具体例子",
	"",
	"以鹤道为例，『实际名次 0』表示在已查询候选页中未出现，不代表不存在更深页的候选；对于模型预测首选，已足以证明其预测不符。",
	"",
	"| 字 | 5.2 编码／预测名次 | 实际名次 | 6.1 编码／预测名次 | 实际名次 |",
	"| --- | --- | ---: | --- | ---: |",
	...details["rc26-shape"]
		.filter((x) =>
			["比", "也", "会", "那", "吧", "给", "被", "还", "又"].includes(x.text),
		)
		.map(
			(x) =>
				`| ${x.text} | ${x.legacy.code}／${x.legacy.rank} | ${x.legacy.actualRank} | ${x.current.code}／${x.current.rank} | ${x.current.actualRank} |`,
		),
	"",
	"结论：当前标准单字目标应采用 5.2 的主读音办法，不能让零频／极低频兼读承载整字权重并挑选廉价路径。5.2 也并非全对，实际翻译质量、完整字集、逐档移除及辅码细节仍会产生差异；但这不能成为继续保留已被实测否定的兼读择优的理由。本轮核查没有悄然切换正式评分公式或重算旧报告。",
	"",
	"核查覆盖全部差异字的预测编码及逐键前缀，不声称穷举所有读音、形辅和输入动作的全局最短路径。相同预测的字不在本轮分母内，不能据此推算整个字集的绝对准确率。",
	"",
	"## 三四字声辅声分支",
	"",
	"当前 6.1 的三四字 SBS 入口及加辅只参与桶内候选竞争和词长平衡，不加入该目标的终结候选路径，因此不会将 abaU／声辅声桶与标准主码桶比较后选更短者。一个词仍从标准主码、支持的三声入口及其加辅路径逐档选择。这对应暂不把 SBS 当成标准三四字编码的政策；二字 ABA 已另行作为可选路径，不与此混淆。",
	"",
	"比如输入法的 vuf／vufe／vufeo／vufeoa，人工智能的 resn／resni／resnia，目前不贡献省键收益。若以后改成规则性常规路径，应明确启用可选终结路径、嵌入辅的计费，再与标准路径共同选路和重算经典基准。",
	"",
	"复现：先由 audit-ckt61-v3-examples.ts 准备 5.2 原版审计端，再运行 bun scripts/experiments/audit-single-methods.ts；串行运行 probe-single-methods.ts 的 oc21-shape、oc21-tone、rc26-shape、rc26-tone 四次；node scripts/experiments/report-single-methods.js。原始每码观测在 *.observations.json／jsonl，逐字双方法对照在 comparison-details.json。",
	"",
];
fs.writeFileSync(`${out}/summary.json`, JSON.stringify(summaries, null, 2));
fs.writeFileSync(
	`${out}/comparison-details.json`,
	JSON.stringify(details, null, 2),
);
fs.writeFileSync(`${out}/report.md`, lines.join("\n"));
console.log(
	JSON.stringify(
		summaries.map((s) => ({
			id: s.id,
			n: s.differences,
			legacy: s.legacyMatches,
			current: s.currentMatches,
			weightedLegacy: s.legacyWeightedRate,
			weightedCurrent: s.currentWeightedRate,
		})),
	),
);
