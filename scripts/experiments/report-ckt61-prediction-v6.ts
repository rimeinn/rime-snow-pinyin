/** Report exact endpoint checks separately from sampled path/rank evidence. */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const out = "output/ckt61-prediction-audit/v6";
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const hash = (p: string) =>
	createHash("sha256").update(readFileSync(p)).digest("hex");
const names: Record<string, string> = {
	"oc21-shape": "冰雪兰道",
	"oc21-tone": "冰雪兰拼",
	"rc26-shape": "冰雪鹤道",
	"rc26-tone": "冰雪鹤拼",
};
function rank(o: any, text: string) {
	if (!o.completed) return 0;
	if (o.commit) return Number(o.commit === text);
	for (const p of o.pages || []) {
		const i = p.candidates.indexOf(text);
		if (i >= 0) return p.page * 6 + i + 1;
	}
	return o.candidates.indexOf(text) + 1;
}
function interval(hits: number, n: number) {
	const z = 1.959963984540054,
		p = hits / n,
		d = 1 + (z * z) / n;
	const c = (p + (z * z) / (2 * n)) / d,
		h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
	return [c - h, c + h];
}
const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
const singles: any[] = [],
	shortest: any[] = [],
	words: any[] = [],
	heldout: any[] = [];
const lines = [
	"# CKT 6.1 v6：标准路径与预测机制核查",
	"",
	"本轮未退火。低分更好；经典键道／三拼按同政策重算、主分均值 10.0。精度口径为隔离空用户词典、禁用学习、无英数／生产固顶及简词归属保护、base 筛选范围、三四字累计 99%；保留生产六槽均匀分页。不是生产全菜单跟打测评。",
	"",
	"## 单字终点与最短路径",
	"",
	"冻结 5.2 主声韵入口，允许同一两键入口内引擎接受的读音与标准加辅，检查至六码；不开放其他声韵入口或记忆简码。旧版四键上限使五／六码首选被漏掉，旧 100% 终点名次吻合不能证明路径最短。",
	"",
	"| 方案 | 全部单字终点吻合 | 独立最短路径样本：旧版／本版 |",
	"| --- | ---: | ---: |",
];
for (const [id, name] of Object.entries(names)) {
	const prediction = read(`${out}/${id}.predictions.json`),
		observation = read(`${out}/${id}.observations.json`);
	const errors = prediction.cases.filter(
		(x: any) =>
			rank(observation.observations[x.main.code], x.text) !== x.main.rank,
	);
	assert.deepEqual(errors, read(`${out}/${id}.errors.json`));
	singles.push({
		id,
		cases: prediction.cases.length,
		errors: errors.length,
		fingerprint: observation.fingerprint,
		dllHash: observation.dllHash,
		peakMiB: observation.peakMiB,
	});
	const s = read(`${out}/shortest/${id}.comparison.json`);
	shortest.push({
		id,
		cases: s.cases.length,
		previousMatches: s.previousMatches,
		matches: s.matches,
	});
	lines.push(
		`| ${name} | ${prediction.cases.length - errors.length}/${prediction.cases.length} | ${s.previousMatches}/${s.cases.length} → ${s.matches}/${s.cases.length} |`,
	);
}
lines.push(
	"",
	"最短样本固定取旧版需选重字的高频项和随机项，并补指定例字及原首选字，共 252 字；属于刻意覆盖边界的样本，不能估计全字集错误率。独立 DLL 枚举该入口内全部生成标准路径至六码，依次比较是否选重、物理键数。深菜单最多翻 20 页，超过上限的候选尾部用下界检查，不能击败已找到的最优。四方案样本全部通过，但这仍不是任意布局或无限辅码最短性的证明。",
	"",
	"| 方案／字 | 旧预测 | 修正后预测 | 实测首选 |",
	"| --- | --- | --- | --- |",
);
for (const [id, text] of [
	["oc21-shape", "即"],
	["oc21-shape", "几"],
	["rc26-tone", "主"],
	["oc21-tone", "卟"],
]) {
	const x = read(`${out}/shortest/${id}.comparison.json`).cases.find(
		(x: any) => x.text === text,
	);
	if (x)
		lines.push(
			`| ${names[id]}／${text} | ${x.previousPrediction.code}（第 ${x.previousPrediction.rank}） | ${x.predicted.code}（第 ${x.predicted.rank}） | ${x.best.code} |`,
		);
}
lines.push(
	"",
	"## 词轨修正与同样本对照",
	"",
	"按物理桶重算原生分支质量、简拼可信度和频率；先完成音节的分支与简拼分支不再混用全局频率。分隔符修正的分母使用当前实际输入长度，包括追加辅键。四声母分支的长词补全等待该分支等长候选，之后才与其他分支合流。每个物理前缀保留真实首选历史，已解决词继续留在候选流，前十项后置；计分只取一次最优结果。均匀分页仍先于后置，原算法及 120 项分批未改。",
	"",
	"每词长独立 512 次频率比例有放回抽样，最高权重 100 项与均匀 128 项另列。下表是频率比例抽样的严格名次吻合率估计，不是全库准确率，也不是 CKT 成本误差百分比；100% 样本仍有抽样不确定性。",
	"",
	"| 方案 | 二字词旧→新 | 三字词旧→新 | 四字词旧→新 | 新样本不符项数 |",
	"| --- | ---: | ---: | ---: | ---: |",
);
for (const [id, name] of Object.entries(names)) {
	const now = read(`${out}/words/${id}.aligned.json`),
		old = read(`output/ckt61-prediction-audit/v5/words/${id}.aligned.json`);
	assert.equal(now.fingerprint, old.fingerprint);
	assert.deepEqual(now.groups, old.groups);
	const current = new Map<number, any>(now.cases.map((x: any) => [x.task, x]));
	const previous = new Map<number, any>(old.cases.map((x: any) => [x.task, x]));
	const hit = (x: any, d: any) =>
		rank(d.observations[x.code], x.text) === x.rank;
	const errors = now.cases
		.filter((x: any) => !hit(x, now))
		.map((x: any) => ({
			...x,
			actualRank: rank(now.observations[x.code], x.text),
			firstPage: now.observations[x.code].candidates,
		}));
	writeFileSync(
		`${out}/words/${id}.errors.json`,
		JSON.stringify(errors, null, 2),
	);
	const groups = now.groups.map((g: any) => {
		const hits = g.draws.filter((t: number) => hit(current.get(t), now)).length;
		const oldHits = g.draws.filter((t: number) =>
			hit(previous.get(t), old),
		).length;
		return {
			length: g.length,
			draws: g.draws.length,
			hits,
			oldHits,
			estimate: hits / g.draws.length,
			oldEstimate: oldHits / g.draws.length,
			interval95: interval(hits, g.draws.length),
			headHits: g.head.filter((t: number) => hit(current.get(t), now)).length,
			uniformHits: g.uniform.filter((t: number) => hit(current.get(t), now))
				.length,
		};
	});
	words.push({
		id,
		cases: now.cases.length,
		errors: errors.length,
		groups,
		fingerprint: now.fingerprint,
		peakMiB: now.peakMiB,
	});
	lines.push(
		`| ${name} | ${groups.map((g: any) => `${pct(g.oldEstimate)} → ${pct(g.estimate)}`).join(" | ")} | ${errors.length}/${now.cases.length} |`,
	);
}
lines.push(
	"",
	"置信区间、最高频与均匀样本命中数在 summary.json；每个方案完整剩余偏差在 words/*.errors.json，逐键候选在 words/*.aligned.json。剩余偏差不得以样本比例小就当作已闭合，尤其多读音的路径频率代理仍需区分具体读音。例如「成熟」的 cheng2 shou2 是 1,111，cheng2 shu2 为 500,397；不能把整词最高频率搬给前一种读法。",
	"",
	"## 普适范围与未参与校准的布局",
	"",
	"实现按声母／韵母／辅码角色移动符号，候选来自原始词典及方案机制；没有为上述例字、例词写目标名特判，也没有嵌入 DLL 答案。容量、调辅、部件辅序、标准路径和代理码是机制参数；各族可以有不同规则，不能据此称为任意输入法通用模型。",
	"",
	"换布局核查沿用同一评分二进制，独立修改源副本的拼写代数后部署 DLL；从原码含 b/p 的任务中，每轨固定种子抽取 64 项。第二组独立换韵时部分任务不受影响，changedCases 单列实际换码数量。下列终点／排名命中只检验新布局的预测，不证明所有新布局的最短性。",
	"",
	"| 布局实验 | 方案 | 单字 | 二字词 | 三字词 | 四字词 |",
	"| --- | --- | ---: | ---: | ---: | ---: |",
);
for (const dir of ["heldout", "heldout-roles"])
	for (const [id, name] of Object.entries(names)) {
		const f = `${out}/${dir}/${id}.json`;
		assert.ok(existsSync(f), `missing held-out audit: ${f}`);
		const d = read(f),
			groups = [1, 2, 3, 4].map((length) => {
				const rows = d.cases.filter((x: any) => x.length === length);
				return {
					length,
					cases: rows.length,
					hits: rows.filter((x: any) => x.matches).length,
				};
			});
		assert.equal(
			d.predictorHash,
			hash("output/ckt61-speed/rust-target/release/ckt61-stream.exe"),
		);
		heldout.push({
			experiment: dir,
			id,
			changedCases: d.cases.filter((x: any) => x.code !== x.originalCode)
				.length,
			errors: d.cases.filter((x: any) => !x.matches),
			groups,
			definition: d.definition,
			predictorHash: d.predictorHash,
		});
		lines.push(
			`| ${dir === "heldout" ? "声韵同换 b/p" : "声 b/p、韵 d/t 分换"} | ${name} | ${groups.map((g) => `${g.hits}/${g.cases}`).join(" | ")} |`,
		);
	}
const scores = read("output/ckt61-progressive/scores-v6/scores.json");
assert.equal(
	scores.exeHash,
	hash("output/ckt61-speed/rust-target/release/ckt61-stream.exe"),
);
lines.push(
	"",
	"## 当前布局重新计分",
	"",
	"本表是修正后的标准码近似分数；与 v5 的差异包含算法修正和经典分母重算，不是键位本身进步。四种 q、五轨、四次幂、5.2 的加辅／选重／翻页总费用保持；首键、Space、Shift 附加仍为零。五字及以上轨本轮未做同规模 DLL 精度核查。",
	"",
	"| 方案 | CKT 6.1 v6 |",
	"| --- | ---: |",
	...scores.rows.map((r: any) => `| ${r.name} | ${r.score.toFixed(4)} |`),
);
const timingFile = `${out}/timing.json`;
if (existsSync(timingFile)) {
	const timing = read(timingFile);
	lines.push(
		"",
		"## 串行性能与内存",
		"",
		timing.definition,
		"",
		"| 方案 | 本版中位数／秒 | 同输入 v5 选项中位数／秒 | 倍率 | 本版峰值 MiB |",
		"| --- | ---: | ---: | ---: | ---: |",
	);
	for (const x of timing.members)
		lines.push(
			`| ${names[x.id]} | ${x.current.median.toFixed(3)} | ${x.baseline.median.toFixed(3)} | ${(x.current.median / x.baseline.median).toFixed(2)} | ${x.current.peakMiB.toFixed(0)} |`,
		);
}
lines.push(
	"",
	"## 来源与复现",
	"",
	"冻结五／六码错误风险参数的旧缓存已移入离线冷存；本轮在 output 独立重建，SHA256 与历史引用完全相同：4a1b9a67327915c2dd74ec6251867d80c7ac410a71c3e247d0f30c7e1fcbd70c。没有使用零参数替代，也没有运行归档原件。可用 CKT61_ERROR_PROFILE 指定同哈希副本。",
	"",
	"先编译 ckt61-rust，依次运行 score-ckt61-progressive.ts；四方案 audit-ckt61-single-v5.ts（设置 CKT61_SINGLE_OUTPUT=v6 路径及 v5 基线）；audit-ckt61-shortest.ts 的枚举及 --compare；audit-ckt61-words.ts 的 source、prepare、查询；audit-ckt61-heldout.ts（默认与 CKT61_HELDOUT_ROLES=1 各一轮）；time-ckt61-predictor.ts；最后运行本报告脚本。候选查询与性能计时串行，使用隔离目录，本机未调用 Mira；生产方案和用户词典未修改。",
);
const result = {
	definition:
		"Endpoint ranks, bounded shortest-path samples and frequency-proportional word samples have distinct denominators; no annealing.",
	singles,
	shortest,
	words,
	heldout,
	exeHash: scores.exeHash,
	configHash: hash("scripts/data/ckt61-search-approximation.json"),
};
writeFileSync(`${out}/summary.json`, JSON.stringify(result, null, 2));
writeFileSync(`${out}/report.md`, lines.join("\n") + "\n");
console.log(JSON.stringify(result));
