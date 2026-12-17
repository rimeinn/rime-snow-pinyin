"use strict";
const fs = require("node:fs"),
	assert = require("node:assert/strict");
const crypto = require("node:crypto");
const out = "output/ckt61-prediction-audit/v5",
	wordOut = `${out}/words`;
const ids = ["oc21-shape", "oc21-tone", "rc26-shape", "rc26-tone"];
const names = {
	"oc21-shape": "冰雪兰道",
	"oc21-tone": "冰雪兰拼",
	"rc26-shape": "冰雪鹤道",
	"rc26-tone": "冰雪鹤拼",
};
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const pct = (x) => (100 * x).toFixed(3) + "%";
function rank(o, text) {
	assert(o, "Missing query");
	if (!o.completed) return 0;
	if (o.commit) return o.commit === text ? 1 : 0;
	for (const p of o.pages || []) {
		const i = p.candidates.indexOf(text);
		if (i >= 0) return p.page * 6 + i + 1;
	}
	return o.candidates.indexOf(text) + 1;
}
function wilson(h, n) {
	const z = 1.959963984540054,
		p = h / n,
		q = z * z,
		den = 1 + q / n,
		c = (p + q / (2 * n)) / den,
		d = (z * Math.sqrt((p * (1 - p)) / n + q / (4 * n * n))) / den;
	return [c - d, c + d];
}
function metric(cases, observations, field) {
	let hit = 0,
		mass = 0,
		correctMass = 0;
	for (const x of cases) {
		const p = x[field];
		mass += x.weight;
		if (rank(observations[p.code], x.text) === p.rank) {
			hit++;
			correctMass += x.weight;
		}
	}
	return {
		items: cases.length,
		hit,
		mass,
		correctMass,
		weightedRate: correctMass / mass,
		rate: hit / cases.length,
	};
}
const singles = [],
	singleErrors = [],
	words = [],
	wordErrors = [];
for (const id of ids) {
	const p = read(`${out}/${id}.predictions.json`),
		o = read(`${out}/${id}.observations.json`);
	assert(o.definition.excludeAlphanumeric);
	assert.equal(p.cases.length, 6244);
	const before = metric(p.cases, o.observations, "baseline"),
		after = metric(p.cases, o.observations, "main");
	for (const x of p.cases)
		if (rank(o.observations[x.main.code], x.text) !== x.main.rank)
			singleErrors.push({
				id,
				...x,
				actualRank: rank(o.observations[x.main.code], x.text),
				firstPage: o.observations[x.main.code].candidates,
			});
	singles.push({
		id,
		name: names[id],
		before,
		after,
		queries: Object.keys(o.observations).length,
	});
	const w = read(`${wordOut}/${id}.aligned.json`);
	assert(w.definition.excludeAlphanumeric);
	const byTask = new Map(w.cases.map((x) => [x.task, x]));
	const check = (ti) => {
		const x = byTask.get(ti);
		return rank(w.observations[x.code], x.text) === x.rank;
	};
	for (const g of w.groups) {
		const hit = g.draws.filter(check).length,
			n = g.draws.length,
			interval = wilson(hit, n),
			head = g.head.map((t) => byTask.get(t));
		const headMetric = metric(
			head.map((x) => ({ ...x, main: x })),
			w.observations,
			"main",
		);
		const uniformHit = g.uniform.filter(check).length;
		const shorter = g.draws.filter((t) => {
			const x = byTask.get(t),
				o = w.observations[x.code];
			return o.prefixes.some(
				(p) => p.code.length < x.code.length && rank(p, x.text) === 1,
			);
		}).length;
		words.push({
			id,
			name: names[id],
			length: g.length,
			draws: n,
			hit,
			estimatedWeightedRate: hit / n,
			interval,
			head: headMetric,
			uniform: {
				items: g.uniform.length,
				hit: uniformHit,
				rate: uniformHit / g.uniform.length,
			},
			shorterFirstAlongPredictedPath: shorter / n,
			populationTasks: g.populationTasks,
			populationMass: g.populationMass,
		});
	}
	for (const x of w.cases) {
		const o = w.observations[x.code],
			actualRank = rank(o, x.text);
		if (actualRank !== x.rank)
			wordErrors.push({
				id,
				name: names[id],
				...x,
				actualRank,
				firstPage: o.candidates,
				completed: o.completed,
				commit: o.commit,
				prefixes: o.prefixes,
			});
	}
}
const scores = read("output/ckt61-progressive/scores-v5/scores.json"),
	timing = read("output/ckt61-progressive/scores-v5/timing.json");
assert.equal(scores.exeHash, timing.exeHash);
for (const r of scores.rows) {
	const current = read(
			`output/ckt61-progressive/scores-v5/${r.id}.json`,
		).sample.tracks.slice(1),
		old = read(
			`output/ckt61-progressive/scores-v4/${r.id}.json`,
		).sample.tracks.slice(1);
	assert.deepEqual(current, old);
}
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const seconds = (id) =>
	median(timing.members[id].samples.map((x) => x.seconds));
const oldSeconds = median(timing.plain.samples.map((x) => x.seconds)),
	heSeconds = seconds("rc26-shape") + seconds("rc26-tone");
const lines = [
	"# CKT 6.1 v5：无英数、无固顶的单字修正与词轨核查",
	"",
	"本轮只修改实验评分器，没有修改生产方案、词典或运行时 Lua，没有启动退火。按照用户指定，核查目标是无英数、无生产固顶及简词归属保护的标准码条件。字母和数字候选不参与评分或竞争；原样生产环境的英数干扰不在本轮精度目标内。",
	"",
	"## 单字：同口径前后对比",
	"",
	"每方案完整 6244 字，整字权重来自仓库原始 TSV。旧 v4 与新 v5 的预测编码均在同一无英数源副本、新建空用户目录、禁用学习的本机 DLL 环境重新核查，不能把上一轮含英数的旧百分比直接充当本表前值。每个不同编码重新逐键输入，保留沿途前缀；超过首页的预测名次用真实 PageDown 补齐。",
	"",
	"| 方案 | 同口径 v4 不符字数 | v5 不符字数 | v4 字频加权名次吻合 | v5 字频加权名次吻合 |",
	"| --- | ---: | ---: | ---: | ---: |",
	...singles.map(
		(s) =>
			`| ${s.name} | ${s.before.items - s.before.hit} | ${s.after.items - s.after.hit} | ${pct(s.before.weightedRate)} | ${pct(s.after.weightedRate)} |`,
	),
	"",
	"吻合指编码可完整执行且实际候选名次等于预测。即使为 100%，也只代表这四个冻结布局、当前字典及这个受控条件的预测终点与名次，不是任意布局、生产菜单或全局最短性的证明。带调两方案及两经典方案已计分，但本轮未对它们做同样的全部单字 DLL 核查。",
	"",
	"## 单字修正内容",
	"",
	"1. 冻结每字的 5.2 主声韵入口，避免零频兼读代替整字任务；同一入口内用真实词典频率及读音流决定候选读音，而非沿用旧冻结同频读音的任意取舍。保留其他读音作为真实竞争者，并纳入不在评分字集的汉字和笔画符号；它们不额外贡献评分权重。",
	"2. 按读音流合并词典候选，复现本机版本的同频合并次序。兰拼的调码属于原生音节编码，先按调码筛选再去重；鹤拼先取当前音码候选的实际读音再过滤调辅。这一区别解决了倒／岛及量等例子。",
	"3. 单字前缀后置按每条声韵入口独立维护，保留已经出过首选的候选；完整笔画匹配、前缀匹配及无记录放行分别排序，包含丶等符号的真实竞争。",
	"4. 在二至四码有限树内，严格按一次选重与否、包含翻页的按键数、运动成本选择；所有档都需选重时允许回选更短档。比如鹤拼主可从 su 的第五候选选择，不能因为后续都不是首选而一律走到 suuo。不恢复完整词语前缀回放。",
	"",
	"模型由仓库词典、辅码和机制编译得到；没有读取 DLL 观测答案作为评分查表，没有硬编码具体字的修正名次。合并机制参考 [librime 1.13.1 dictionary.cc](https://github.com/rime/librime/blob/1.13.1/src/rime/dict/dictionary.cc)，当前 DLL 指纹见各 observations.json。不同 librime 版本的同频次序可能改变，必须重新核查。",
	"",
	"## 二三四字词：按频率抽样的名次吻合率估计",
	"",
	"当前 v5 的四条词轨与 v4 所有原始统计字段完全相同，因此这些结果也反映本轮保留的词轨预测。四方案逐词长分别固定种子抽样：100 个最高权重任务、512 次按评分频率有放回抽样、128 个均匀无放回任务。PPS 估计按抽中的次数计数，不再重复乘词频。任务单位遵循评分器的读音组，不能把它们全称作不同词。",
	"",
	"核查词典只保留评分器选中的 base 竞争范围、三四字累计 99%；ext／tencent／user 不另加竞争；英数、固顶和简词归属保护关闭。此表是受控标准目标的抽样估计，非全库精确率。括号为按抽样次数计算的 95% Wilson 区间，反映抽样不确定性，不表示 CKT 成本误差。",
	"",
	"| 方案 | 二字词 | 三字词 | 四字词 |",
	"| --- | ---: | ---: | ---: |",
	...ids.map(
		(id) =>
			`| ${names[id]} | ${[2, 3, 4]
				.map((n) => {
					const w = words.find((x) => x.id === id && x.length === n);
					return `${pct(w.estimatedWeightedRate)}（${pct(w.interval[0])}–${pct(w.interval[1])}）`;
				})
				.join(" | ")} |`,
	),
	"",
	"| 方案 | 二字高频前100命中 | 三字高频前100命中 | 四字高频前100命中 |",
	"| --- | ---: | ---: | ---: |",
	...ids.map(
		(id) =>
			`| ${names[id]} | ${[2, 3, 4].map((n) => `${words.find((x) => x.id === id && x.length === n).head.hit}/100`).join(" | ")} |`,
	),
	"",
	"均匀尾部抽样结果、每轨总体任务数和权重、沿预测路径可提前首选的比例另存 summary.json。上述抽样之外，另查模式、实施、实时、时区、输入法、人工智能、门户网站、市场经济、经验值、浙江省等机制例子，不将额外例子混入抽样分母。未把未查页中的缺失断言为全菜单不存在。",
	"",
	"## 词轨仍存在的具体偏差",
	"",
	"主要问题包括完整二字词声韵分支与三／四字简拼分支的实际质量优先级、已解决词在真实后置菜单中继续出现，以及低频尾部的排序与兼读竞争。均匀分页会保留分支间原始相对顺序，单纯按全局频率排序再分页不能复现全部原生次序。以下只列已经实查的模型错误，不用抽象推测代替例子。",
	"",
	"| 方案 | 词 | 模型编码／名次 | 实际名次 | 实际首页 |",
	"| --- | --- | --- | ---: | --- |",
	...[
		["oc21-shape", "门户网站"],
		["oc21-shape", "市场经济"],
		["rc26-shape", "经验值"],
		["rc26-shape", "浙江省"],
	]
		.map(([id, text]) => {
			const x = wordErrors.find((x) => x.id === id && x.text === text);
			return x
				? `| ${names[id]} | ${text} | ${x.code}／${x.rank} | ${x.actualRank} | ${x.firstPage.join("、")} |`
				: null;
		})
		.filter(Boolean),
	"",
	"本轮已经修正单字，未借机改变词轨费用、词长比例或加入记忆简码。词轨三字／四字的这些误差尚未修复，当前主分必须连同此已知偏差理解，不能由单字的高吻合率推断整套评分器都同样准确。",
	"",
	"## 当前八方案分数与性能",
	"",
	"各口径仍为五轨四次幂、两经典主分平均 10.0。词轨未变，分数变化来自单字修正及同政策经典基准重算，不能称为布局进化。",
	"",
	"| 方案 | CKT 6.1 v5 | 普通一次计算 ms |",
	"| --- | ---: | ---: |",
	...scores.rows.map(
		(r) =>
			`| ${r.name} | ${r.score.toFixed(4)} | ${(seconds(r.id) * 1000).toFixed(1)} |`,
	),
	"",
	`同轮串行常驻计时，一次预热、五次普通请求中位数：鹤系双成员合计 ${heSeconds.toFixed(3)} 秒，5.2 同布局双成员 ${oldSeconds.toFixed(3)} 秒，倍率 ${(heSeconds / oldSeconds).toFixed(2)}。单成员评分进程峰值 ${Math.min(...scores.rows.map((r) => timing.members[r.id].samples[0].memory.peakMiB)).toFixed(0)}–${Math.max(...scores.rows.map((r) => timing.members[r.id].samples[0].memory.peakMiB)).toFixed(0)} MiB。初始化不计，临时结构析构计入，不缓存最终布局得分。`,
	"",
	"## 数据与复现",
	"",
	"single-source/ 是单字的无英数源副本，words/source/ 另外限制词典范围并关闭简词归属；均不修改生产文件。单字各方案 predictions.json／observations.json／errors.json 保存预测与逐码观测；remaining-single-mismatches.tsv 为完整剩余字清单。words/ 各方案 plan.json／aligned.json 保存固定抽样、全部前缀与候选页，word-mismatches.tsv 为样本中的全部不符记录。",
	"",
	"复现依次运行 prepare-standard-single-source.ts --no-alphanumeric、score-ckt61-progressive.ts、四次 audit-ckt61-single-v5.ts、audit-ckt61-words.ts 的 source／prepare／查询三步、time-ckt61-v2.ts、report-ckt61-prediction-audit.js。词轨通过 CKT61_AUDIT_OUTPUT=output/ckt61-prediction-audit/v5/words、CKT61_SINGLE_AUDIT_SOURCE=output/ckt61-prediction-audit/v5/single-source、CKT61_AUDIT_DRAWS=512 固定本轮目标；词轨 scorer.exe/options.json 为 v4 冻结副本，其词轨与 v5 逐字段核对。所有 DLL 核查和正式计时串行；预测准备与 DLL 查询分成独立进程，避免同时持有大模板和 DLL。临时完整源副本不含现用 userdb 和 custom，学习禁用；本机不调用 Mira。",
	"",
	"早期包含英数的诊断保留在 v4/ 和 v5 的其他指纹日志，不混入本报告。某次早期 DLL 查询进程崩溃后已改为独立准备／查询进程及会话内清空逐键重输，未消费失败记录；本报告要求全部必需查询完成。",
	"",
];
fs.writeFileSync(
	`${out}/summary.json`,
	JSON.stringify(
		{
			sourceHashes: Object.fromEntries(
				ids
					.flatMap((id) => [
						`${out}/${id}.predictions.json`,
						`${out}/${id}.observations.json`,
						`${wordOut}/${id}.plan.json`,
						`${wordOut}/${id}.aligned.json`,
					])
					.concat([
						"output/ckt61-progressive/scores-v5/scores.json",
						"output/ckt61-progressive/scores-v5/timing.json",
					])
					.map((p) => [
						p,
						crypto
							.createHash("sha256")
							.update(fs.readFileSync(p))
							.digest("hex"),
					]),
			),
			singles,
			words,
			scores: scores.rows,
			timing: {
				newPair: heSeconds,
				oldPair: oldSeconds,
				ratio: heSeconds / oldSeconds,
			},
		},
		null,
		2,
	),
);
const tsv = (header, rows) =>
	"\ufeff" + [header, ...rows].map((r) => r.join("\t")).join("\n") + "\n";
fs.writeFileSync(
	`${out}/remaining-single-mismatches.tsv`,
	tsv(
		["方案", "字", "权重", "编码", "预测名次", "实际名次", "首页"],
		singleErrors.map((x) => [
			names[x.id],
			x.text,
			x.weight,
			x.main.code,
			x.main.rank,
			x.actualRank,
			x.firstPage.join("／"),
		]),
	),
);
fs.writeFileSync(
	`${out}/word-mismatches.tsv`,
	tsv(
		[
			"方案",
			"字数",
			"词",
			"权重",
			"编码",
			"预测名次",
			"实际名次",
			"首页",
			"输入完整",
			"上屏",
		],
		wordErrors.map((x) => [
			x.name,
			x.length,
			x.text,
			x.weight,
			x.code,
			x.rank,
			x.actualRank,
			x.firstPage.join("／"),
			x.completed,
			x.commit,
		]),
	),
);
fs.writeFileSync(`${out}/report.md`, lines.join("\n"));
console.log(
	JSON.stringify({
		singles: singles.map((s) => ({
			id: s.id,
			before: s.before.items - s.before.hit,
			after: s.after.items - s.after.hit,
		})),
		words: words.map((x) => ({
			id: x.id,
			length: x.length,
			pps: x.estimatedWeightedRate,
		})),
		runtime: { newPair: heSeconds, oldPair: oldSeconds },
	}),
);
