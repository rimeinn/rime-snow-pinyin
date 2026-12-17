"use strict";
const fs = require("node:fs"),
	assert = require("node:assert/strict");
const out = "output/ckt61-single-main";
const ids = ["oc21-shape", "oc21-tone", "rc26-shape", "rc26-tone"];
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const names = {
	"oc21-shape": "冰雪兰道",
	"oc21-tone": "冰雪兰拼",
	"rc26-shape": "冰雪鹤道",
	"rc26-tone": "冰雪鹤拼",
};
function rank(o, text) {
	assert(o, `missing observation for ${text}`);
	if (!o.completed) return 0;
	if (o.commit) return o.commit === text ? 1 : 0;
	for (const p of o.pages || []) {
		const i = p.candidates.indexOf(text);
		if (i >= 0) return p.page * 6 + i + 1;
	}
	return o.candidates.indexOf(text) + 1;
}
function metric(cases, observations, field) {
	let mass = 0,
		matchedMass = 0,
		count = 0;
	for (const x of cases) {
		const p = field === "legacy" ? x.legacy[0] : x[field];
		assert(p, `${field}: missing ${x.text}`);
		mass += x.weight;
		if (rank(observations[p.code], x.text) === p.rank) {
			count++;
			matchedMass += x.weight;
		}
	}
	return {
		items: cases.length,
		mass,
		matched: count,
		matchedMass,
		weightedRate: matchedMass / mass,
		unweightedRate: count / cases.length,
	};
}
const summaries = [],
	details = {};
for (const id of ids) {
	const p = read(`${out}/${id}.predictions.json`),
		standard = read(`${out}/${id}.standard.json`),
		production = read(`${out}/${id}.production.json`);
	assert.equal(p.cases.length, 6244);
	const cohort = p.cases.filter((x) => x.inOriginalDifference);
	const beforePriority = fs.existsSync(`${out}/${id}.before-priority.json`)
		? read(`${out}/${id}.before-priority.json`)
		: null;
	const s = {
		id,
		name: names[id],
		standard: metric(p.cases, standard.observations, "main"),
		production: metric(p.cases, production.observations, "main"),
		cohort: {
			legacy: metric(cohort, production.observations, "legacy"),
			v3: metric(cohort, production.observations, "current"),
			v4: metric(cohort, production.observations, "main"),
		},
		beforePriority: beforePriority
			? metric(beforePriority.cases, standard.observations, "main")
			: null,
	};
	summaries.push(s);
	details[id] = p.cases.map((x) => ({
		...x,
		standardRank: rank(standard.observations[x.main.code], x.text),
		productionRank: rank(production.observations[x.main.code], x.text),
		standardFirstPage: standard.observations[x.main.code].candidates,
	}));
}
const scores = read("output/ckt61-progressive/scores-v4/scores.json"),
	timing = read("output/ckt61-progressive/scores-v4/timing.json");
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const seconds = (id) =>
	median(timing.members[id].samples.map((x) => x.seconds));
const old = median(timing.plain.samples.map((x) => x.seconds)),
	pair = seconds("rc26-shape") + seconds("rc26-tone");
const pct = (x) => (100 * x).toFixed(3) + "%";
const lines = [
	"# CKT 6.1 v4：单字回迁 5.2 主读音，并校正候选排名",
	"",
	"没有启动退火，没有修改生产词典、布局、Lua 或用户目录。单字使用冻结 5.2 每字一条主读音、二至四码逐档补全；不再让极低频兼读携带整字权重择廉价路径。评分质量仍取仓库原始 TSV 同字读音权重之和；候选排序另取原始读音行频率最大值，不把整字质量当成某一读音的候选频率。主读音表及其原表哈希纳入来源校验。",
	"",
	"为减小简单移植的排名偏差，仅在单字桶内保留已经解决的首选作为后置候选，按生产的前十项和较近前缀优先顺序处理；不重新评分已解决目标，不建立完整词语前缀菜单。修正是布局可重算的通用规则，不读取本机实测答案。二字至长词四条轨道的所有原始统计字段均逐方案断言与 v3 相等。",
	"",
	"## 全部单字的预测终点及名次核查",
	"",
	"四个代表方案各核查完整 6244 个评分单字，用同一本机 DLL、隔离空用户目录并禁用学习。标准目标口径使用单独复制的源目录：清空副本中的 fixed 表，移除统一排除的 26 字及嗯／呒／呣，禁止一键前缀建立后置历史，其余词典读音和权重不变。这样可消除生产短码分工与标准码评估政策的冲突。原生产口径仅关闭 snow.fix，仍保留生产让位与后置，另列结果。两种口径不可混作同一准确率。",
	"",
	"严格命中要求输入完整、无中途意外上屏，且实际候选名次等于预测；最终直接上屏同一字算首选。这里检验预测终点的可执行性与排名，不是穷举所有路径的最短性证明，也不是 CKT 成本误差百分比。未出现在已查页的名次记 0；没有断言更深页不存在。",
	"",
	"| 方案 | 标准目标命中字数／6244 | 标准目标字频加权命中 | 保留生产让位的字频加权命中 |",
	"| --- | ---: | ---: | ---: |",
	...summaries.map(
		(s) =>
			`| ${s.name} | ${s.standard.matched} | ${pct(s.standard.weightedRate)} | ${pct(s.production.weightedRate)} |`,
	),
	"",
	"## 与旧方法在固定差异字子集上比较",
	"",
	"以下只取上轮 5.2 与旧 6.1 预测不同、且仍在本轮范围的共同字；全部使用原生产口径和同一字频权重。分母不是全部 6244 字。",
	"",
	"| 方案 | 本轮保留的差异字 | 原 5.2 加权命中 | 旧 6.1 v3 加权命中 | 新 6.1 v4 加权命中 |",
	"| --- | ---: | ---: | ---: | ---: |",
	...summaries.map(
		(s) =>
			`| ${s.name} | ${s.cohort.v4.items} | ${pct(s.cohort.legacy.weightedRate)} | ${pct(s.cohort.v3.weightedRate)} | ${pct(s.cohort.v4.weightedRate)} |`,
	),
	"",
	"单独的候选排序修正也做了保留前后预测的比较；此前后的主读音、后置规则、字集及核查词典相同。若复现目录没有保存修正前快照，则前值标为 —，不从当前得分反推。",
	"",
	"| 方案 | 使用整字总频率排序 | 改用原读音行最大频率排序 |",
	"| --- | ---: | ---: |",
	...summaries.map(
		(s) =>
			`| ${s.name} | ${s.beforePriority ? pct(s.beforePriority.weightedRate) : "—"} | ${pct(s.standard.weightedRate)} |`,
	),
	"",
	"## 当前八方案评分",
	"",
	"仍使用四种冻结词长比例、五轨、四次幂和同政策下经典键道／三拼平均 10.0 的归一。低分更好；首键、Space、Shift 附加均为 0，5.2 整项加辅／选重／翻页费不重复加物理动作费。三四字声辅声分支继续只参与竞争，未增加省键终结路径。",
	"",
	"| 方案 | CKT 6.1 v4 | 单字平均成本（ms 工程当量） |",
	"| --- | ---: | ---: |",
	...scores.rows.map(
		(r) => `| ${r.name} | ${r.score.toFixed(4)} | ${r.costs[0].toFixed(3)} |`,
	),
	"",
	`当前兰系双成员平均 ${(scores.rows.find((r) => r.id === "oc21-shape").score / 2 + scores.rows.find((r) => r.id === "oc21-tone").score / 2).toFixed(4)}，鹤系双成员平均 ${(scores.rows.find((r) => r.id === "rc26-shape").score / 2 + scores.rows.find((r) => r.id === "rc26-tone").score / 2).toFixed(4)}。族内共享声韵布局时，下降目标仍取两成员已归一主分的算术平均。不同 q 口径的单方案分数不是纯布局比较。`,
	"",
	"## 耗时和内存",
	"",
	"同轮串行常驻 Rust，一次预热、五次普通请求中位数；初始化排除，请求临时结构析构计入，不缓存最终布局得分。剖析另发请求，避免把剖析耗时当普通耗时。",
	"",
	`同一鹤系布局：6.1 两成员合计 ${pair.toFixed(3)} 秒，5.2 两成员合计 ${old.toFixed(3)} 秒，倍率 ${(pair / old).toFixed(2)}。单成员范围 ${Math.min(...scores.rows.map((r) => seconds(r.id))).toFixed(3)}–${Math.max(...scores.rows.map((r) => seconds(r.id))).toFixed(3)} 秒；普通评分进程峰值 ${Math.min(...scores.rows.map((r) => timing.members[r.id].samples[0].memory.peakMiB)).toFixed(0)}–${Math.max(...scores.rows.map((r) => timing.members[r.id].samples[0].memory.peakMiB)).toFixed(0)} MiB。`,
	"",
	"| 方案 | 普通中位数 ms | 编码准备 ms | 建桶及排名 ms | 其中均匀分页 ms | 逐档解决 ms |",
	"| --- | ---: | ---: | ---: | ---: | ---: |",
	...scores.rows.map((r) => {
		const p = timing.members[r.id].profile;
		return `| ${r.name} | ${(seconds(r.id) * 1000).toFixed(1)} | ${(p.buildSeconds * 1000).toFixed(1)} | ${p.profile.bucketMs.toFixed(1)} | ${p.profile.balanceMs.toFixed(1)} | ${p.profile.routeMs.toFixed(1)} |`;
	}),
	"",
	"剖析阶段与普通样本不同次，表中阶段不相加拟合普通中位数；建桶项包含均匀分页，剩余时间还含运动成本及费用累计、结果整理和析构。",
	"",
	"## 剩余边界与复现",
	"",
	"统一排除一键直出并集 26 字的政策保持；原主读音为 ng／m、不能进入 5.2 标准音节轨的嗯／呒／呣另列移出，移出权重 59,824，占原剩余单字权重约 0.206%。当前单字 6244 字、总权重 29,001,603。没有用这些字的备用读音悄然兜底。词轨包含这些字的词仍正常计分；冻结 q 本轮未重估。",
	"",
	"剩余不符仍涉及英文字母入口、主读音之外的实际候选、特殊符号及原生翻译排序。没有把核查得到的候选页反写进评分器；此近似可用于布局搜索，最终包含记忆简码的完整评测仍另做。带调莲道／鹮道和两经典方案已重新计分并检查词轨不变，本轮 DLL 全字核查覆盖兰道／兰拼／鹤道／鹤拼四方案。",
	"",
	"鹤道的代表字（实际名次 0 仅表示已查页不见）：",
	"",
	"| 字 | 新预测编码／名次 | 标准目标实际名次 |",
	"| --- | --- | ---: |",
	...details["rc26-shape"]
		.filter((x) =>
			["比", "也", "给", "还", "几", "切", "且", "扒", "酱"].includes(x.text),
		)
		.map(
			(x) =>
				`| ${x.text} | ${x.main.code}／${x.main.rank} | ${x.standardRank} |`,
		),
	"",
	"复现依次运行 export-ckt52-main-readings.js（仅源表更新时）、score-ckt61-progressive.ts、prepare-standard-single-source.ts、四方案各一次 validate-single-main.ts 及 --production 变体，最后 time-ckt61-v2.ts 和 report-single-main.js。所有部署、候选核查和性能测量串行；本机不调用 Mira。原始预测、核查页和逐字差异在本目录；八方案 scores.json、timing.json 在 ../ckt61-progressive/scores-v4/。before-priority.json 是本轮保留的排序修正前快照。",
	"",
];
fs.writeFileSync(
	`${out}/summary.json`,
	JSON.stringify(
		{
			summaries,
			scores: scores.rows,
			timing: { newPair: pair, oldPair: old, ratio: pair / old },
		},
		null,
		2,
	),
);
fs.writeFileSync(`${out}/details.json`, JSON.stringify(details, null, 2));
fs.writeFileSync(`${out}/report.md`, lines.join("\n"));
console.log(
	JSON.stringify(
		summaries.map((s) => ({
			id: s.id,
			standard: s.standard.weightedRate,
			production: s.production.weightedRate,
			beforePriority: s.beforePriority?.weightedRate,
		})),
	),
);
