"use strict";
const fs = require("node:fs"),
	crypto = require("node:crypto");
const assert = require("node:assert/strict");
const out = "output/ckt61-progressive/scores-v2",
	r = JSON.parse(fs.readFileSync(`${out}/scores.json`)),
	timing = JSON.parse(fs.readFileSync(`${out}/timing.json`));
const contract = require("../data/ckt61-contract.json"),
	replay = require("../../reports/current-layout-replay.json"),
	snapshot = require("../../reports/shenyun-comparison.json");
assert.equal(timing.exeHash, r.exeHash, "timing and scoring binaries differ");
assert.equal(
	r.definition.version,
	"ckt61-progressive-annealing-v2",
	"historical v2 inputs required",
);
for (const row of r.rows) {
	const expected = JSON.parse(fs.readFileSync(`${out}/${row.id}.json`)).sample
		.tracks;
	const member = timing.members[row.id];
	assert.equal(member.samples.length, 5);
	for (const sample of [...member.samples, member.profile]) {
		assert.equal(sample.taskHash, r.taskHash);
		assert.deepEqual(sample.tracks, expected);
	}
}
for (const sample of [...timing.plain.samples, ...timing.profile.samples]) {
	assert.deepEqual(sample.modes, timing.plain.samples[0].modes);
}
const oldMap = {
	"oc21-shape": ["OC21", "keytao"],
	"oc21-tone": ["OC21", "sanpin"],
	"classic-shape": ["S005", "keytao"],
	"classic-tone": ["S005", "sanpin"],
	"rc26-shape": ["RC26", "keytao"],
	"rc26-tone": ["RC26", "sanpin"],
};
const oldScore = (id) => {
	if (oldMap[id]) {
		const [a, b] = oldMap[id];
		return replay.schemes[a].v52.memberScores[b];
	}
	const t =
		snapshot.details[id === "liandao" ? "Liandao" : "Huandao"].v52Scores.keytao;
	return (
		((t.character ** 4 + 3 * t.word2 ** 4 + t.word3 ** 4 + t.word4 ** 4) / 6) **
		0.25
	);
};
const median = (values) =>
	[...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const time = (id) => median(timing.members[id].samples.map((s) => s.seconds));
const oldTime = median(timing.plain.samples.map((s) => s.seconds));
const rows = r.rows.map((x) => ({
	id: x.id,
	name: x.name,
	profile: x.profile,
	ckt52: oldScore(x.id),
	ckt61: x.score,
	seconds: time(x.id),
}));
const families = [
	["兰系", "oc21-shape", "oc21-tone"],
	["鹤系", "rc26-shape", "rc26-tone"],
	["经典系", "classic-shape", "classic-tone"],
].map(([name, a, b]) => ({
	name,
	ckt61:
		(r.rows.find((x) => x.id === a).score +
			r.rows.find((x) => x.id === b).score) /
		2,
}));
const profile = (i, k) =>
	median(timing.profile.samples.map((s) => s.profile[i][k]));
const lines = [
	"# 历史快照：CKT 5.2 与 6.1 v2 的分数、公式和计算开销",
	"",
	"此表冻结 v2 历史结果，当前目标已更新为无生产固顶、取消叠加动作费的 v3，见 ../scores-v3/comparison.md。5.2 列取生产布局的冻结历史快照，6.1 列为 ckt61-progressive-annealing-v2。两版各自归一，不能作为同口径的实测速度百分比。",
	"",
	"## 分数与当前 6.1 耗时",
	"",
	"| 方案 | 比例口径 | 5.2 历史快照 | 6.1 当前 | 6.1 秒／次中位数 |",
	"| --- | --- | ---: | ---: | ---: |",
	...rows.map(
		(x) =>
			`| ${x.name} | ${x.profile} | ${x.ckt52.toFixed(4)} | ${x.ckt61.toFixed(4)} | ${x.seconds.toFixed(3)} |`,
	),
	"",
	...families.map(
		(f) => `${f.name}共享布局的 6.1 两成员主分均值：${f.ckt61.toFixed(4)}。`,
	),
	"",
	"## 单目标和词长轨成本",
	"",
	"令 M(code) 为含错误风险修正的运动当量，a 为辅码数，r 为最终排名，s=1[r>1]，p=floor((r−1)/6)。旧 5.2 的形／调辅附加费按其路线可用的第 1／2／3 辅依次各 300 ms 计，新版按实际辅码数每辅 300 ms 计。",
	"",
	"```text",
	"E5.2 = M5.2(code) + A5.2(a) + s × [600 + 50×(r−1) + 300×p]",
	"A5.2(a) = 300×min(a, 该历史路线计费的辅码档数)",
	"E6.1 = M6.1(code) + 300×a + s×[600 + 50×(r−1) + 300×p] + 150×(s+p)",
	"T[s,k] = Σ任务 权重×E / Σ任务 权重",
	"```",
	"",
	"更正计费解释：5.2 的选重和翻页参数是整项附加耗时，不能断言只含认知动作。历史 v2 曾在末项叠加每动作 150 ms，这项已在 v3 取消；上表公式仅追踪 v2。首键／Space／Shift 附加均为零。两版保留五／六码错误风险修正，长串延拓仍属模型扩展。",
	"",
	"## 主分聚合",
	"",
	"5.2 单成员：",
	"",
	"```text",
	"S5.2(s,m) = 10 × {Σk w[k] × [T(s,m,k)/T(经典同模式,m,k)]^4 / 6}^(1/4)",
	"w = [1,3,1,1]，k = 单字、二字、三字、四字",
	"```",
	"",
	"旧版无调双成员布局总分是在上述归一比值的四次幂和中各半再开四次方，不是两个最终成员分数的算术平均。表中分成员显示，避免把旧系综值混入单成员。",
	"",
	"6.1：",
	"",
	"```text",
	"B[k] = [T(经典键道,k)+T(经典三拼,k)]/2",
	"R(s,g) = {Σk q[g,k] × [T(s,k)/B[k]]^4}^(1/4)",
	"S6.1(s,g) = 10 × R(s,g) / {[R(经典键道,g)+R(经典三拼,g)]/2}",
	"J共享布局(θ,g) = [S6.1(形辅成员θ,g)+S6.1(调辅成员θ,g)]/2",
	"```",
	"",
	"当前按用户确定的共享布局目标，两个成员先各自四次幂评分，再取主分算术平均。候选声韵布局 θ 相同，q 和经典基准冻结。",
	"",
	"## 词长比例（单／二／三／四／五字以上）",
	"",
	"| 口径 | 单字 | 二字词 | 三字词 | 四字词 | 五字以上 |",
	"| --- | ---: | ---: | ---: | ---: | ---: |",
	"| 5.2 全口径 | 16.667% | 50.000% | 16.667% | 16.667% | 0% |",
	...Object.entries(contract.profiles).map(
		([id, p]) =>
			`| 6.1 ${id} | ${p.q.map((v) => (v * 100).toFixed(3) + "%").join(" | ")} |`,
	),
	"",
	"## 路线与任务范围",
	"",
	"| 项目 | 5.2 快照 | 当前 6.1 |",
	"| --- | --- | --- |",
	"| 单字直出排除 | 固定历史 25 字 | 八生产方案当前一键直出并集 26 字，全部方案统一排除 |",
	"| 的／了 | 已排除单字评分及字符桶 | 已排除全部单字读音及字符桶；含它们的词语继续计分 |",
	"| 单字任务 | 形辅 6233、调辅 6238（本次原版计时模板） | 6247 字，两成员相同任务集 |",
	"| 多读音 | 多字按文本＋读音行保留，权重可累加 | 先按文本守恒，再分读音组；明确轻声兼读合并，单字其他兼读仍有代理偏差 |",
	"| 二／三／四字词 | 各自原合同，二字全量、三四字累计 99% | 同样 base 筛选范围、三四字累计 99%，分组去重带来小数量差异 |",
	"| 三字词 | 按域原路线；21×26 已有 AAA→AAAU | 保留 AAA／AAAU 等实际路线及各方案加辅 |",
	"| 五字以上 | 不计主分 | 77263 个带权任务；显式长词，Shift 时间费为零 |",
	"| ABA 三码二字词 | 旧快照没有新补入的 ABA 档 | 作为逐档可选阶段 |",
	"| 声辅声 | 旧快照不含当前生产扩展竞争 | 21×26 训练范围三四字仅进竞争，不新增可选终结省键路径 |",
	"| 标准两键单字固顶 | 以历史候选合同为准 | 恢复已有标准路径的生产固顶，额外声笔短码不加路径 |",
	"| 均匀分页 | 21×26 原软长度均衡合同 | 六槽／120 候选批次，单一词长组直接跳过重排 |",
	"| 选路计算 | 逐档首选结束，否则最后档；解决后移出竞争 | 采用 5.2 风格逐档退火近似，同文本全部读音组结束才移除；不等价于完整最少按键模型 |",
	"",
	"## 同轮运行时间与热点",
	"",
	`本机串行常驻，预热一次后五次普通请求中位数，逐档近似带分页；初始化不计，临时集合析构计入，不缓存最终布局得分。鹤道＋鹤拼双成员合计 ${(1000 * (time("rc26-shape") + time("rc26-tone"))).toFixed(1)} ms；旧 5.2 双成员 ${(oldTime * 1000).toFixed(1)} ms，倍率 ${((time("rc26-shape") + time("rc26-tone")) / oldTime).toFixed(2)}。本轮经典键道＋三拼双成员 ${(1000 * (time("classic-shape") + time("classic-tone"))).toFixed(1)} ms。旧 5.2 计时是同一鹤系声韵布局的形／调辅成员；未测全部旧版布局，不能为每个方案虚构精确倍率。`,
	"",
	"详细剖析另跑，含计时点开销；5.2 分项取五次剖析中位数，6.1 为独立剖析请求。因此不能把下表分项相加后冒充普通吞吐。",
	"",
	"| 阶段 | 5.2 形辅成员 | 5.2 调辅成员 | 6.1 鹤道 | 6.1 鹤拼 |",
	"| --- | ---: | ---: | ---: | ---: |",
	`| 编码／初始准备 | ${profile(0, "codeMs").toFixed(1)} ms | ${profile(1, "codeMs").toFixed(1)} ms | ${(timing.members["rc26-shape"].profile.buildSeconds * 1000).toFixed(1)} ms | ${(timing.members["rc26-tone"].profile.buildSeconds * 1000).toFixed(1)} ms |`,
	`| 建桶＋排序及排名写入 | ${(profile(0, "bucketBuildMs") + median(timing.profile.samples.map((s) => s.profile[0].rankMsCharWords.reduce((a, b) => a + b, 0)))).toFixed(1)} ms | ${(profile(1, "bucketBuildMs") + median(timing.profile.samples.map((s) => s.profile[1].rankMsCharWords.reduce((a, b) => a + b, 0)))).toFixed(1)} ms | ${timing.members["rc26-shape"].profile.profile.bucketMs.toFixed(1)} ms | ${timing.members["rc26-tone"].profile.profile.bucketMs.toFixed(1)} ms |`,
	`| 其中均匀分页（子集） | 未单独拆出 | 未单独拆出 | ${timing.members["rc26-shape"].profile.profile.balanceMs.toFixed(1)} ms | ${timing.members["rc26-tone"].profile.profile.balanceMs.toFixed(1)} ms |`,
	`| 逐目标选路＋运动计算 | ${median(timing.profile.samples.map((s) => s.profile[0].routeMsByLength.reduce((a, b) => a + b, 0))).toFixed(1)} ms | ${median(timing.profile.samples.map((s) => s.profile[1].routeMsByLength.reduce((a, b) => a + b, 0))).toFixed(1)} ms | ${timing.members["rc26-shape"].profile.profile.routeMs.toFixed(1)} ms | ${timing.members["rc26-tone"].profile.profile.routeMs.toFixed(1)} ms |`,
	"",
	"两边分项语义并非完全相同：5.2 先建活动任务的桶，6.1 还扫描当前剩余文本竞争边，保留多读音组状态并添加新的竞争入口；6.1 也新增 77263 长词任务。故建桶与选路仍比旧版重，分页只是其中几十毫秒；本近似已不构造完整前缀后置菜单。其余开销包括聚合、分配与析构。",
	"",
	"scores.json／各方案 JSON 保存得分原始值；timing.json 保存全部普通计时和剖析；本表的 5.2 得分来源于 reports/current-layout-replay.json 与 reports/shenyun-comparison.json。复现：bun scripts/experiments/time-ckt61-v2.ts；node scripts/experiments/report-ckt52-vs-ckt61.js。",
	"",
];
fs.writeFileSync(`${out}/comparison.md`, lines.join("\n"));
fs.writeFileSync(
	`${out}/comparison.json`,
	JSON.stringify(
		{
			rows,
			families,
			oldPairSeconds: oldTime,
			hePairSeconds: time("rc26-shape") + time("rc26-tone"),
			sourceHashes: Object.fromEntries(
				[
					"reports/current-layout-replay.json",
					"reports/shenyun-comparison.json",
				].map((p) => [
					p,
					crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex"),
				]),
			),
		},
		null,
		2,
	),
);
console.log(
	`Wrote ${out}/comparison.md and comparison.json; validated all timing samples against scored tracks.`,
);
