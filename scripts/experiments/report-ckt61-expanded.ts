/** Expanded frozen-model evidence; do not silently repair scores during an audit. */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { auditHasFailure } from "./ckt61-audit-metrics";

const out = "output/ckt61-prediction-audit/v6-expanded";
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const hash = (p: string) =>
	createHash("sha256").update(readFileSync(p)).digest("hex");
const scores = read("output/ckt61-progressive/scores-v6/scores.json");
assert.equal(
	hash("output/ckt61-speed/rust-target/release/ckt61-stream.exe"),
	scores.exeHash,
	"predictor changed during audit",
);
const partial = process.argv.includes("--partial");
const pct = (x: number) => `${(100 * x).toFixed(2)}%`;
function wilson(hits: number, n: number) {
	if (!n) return [0, 1];
	const z = 1.959963984540054,
		p = hits / n,
		d = 1 + (z * z) / n;
	const c = (p + (z * z) / (2 * n)) / d,
		h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
	return [c - h, c + h];
}
const members: any[] = [];
for (const row of scores.rows) {
	const files = [
		`${out}/${row.id}.single.json`,
		`${out}/${row.id}.word.json`,
		`${out}/${row.id}.plan.json`,
	];
	if (partial && files.some((f) => !existsSync(f))) continue;
	for (const f of files) assert.ok(existsSync(f), `missing audit: ${f}`);
	const [single, word, plan] = files.map(read);
	assert.equal(plan.exeHash, scores.exeHash);
	assert.equal(
		plan.inputHash,
		hash(`output/ckt61-progressive/inputs/${row.id}.sbs.json`),
	);
	assert.equal(
		plan.configHash,
		hash("scripts/data/ckt61-search-approximation.json"),
	);
	assert.equal(single.planHash, hash(files[2]));
	assert.equal(word.planHash, hash(files[2]));
	assert.equal(word.dllHash, single.dllHash);
	assert.equal(
		plan.cases.filter((x: any) => x.readingIdentityAmbiguous).length,
		0,
		"reading groups must have unambiguous route identity",
	);
	const cases = [...single.cases, ...word.cases],
		byTask = new Map<number, any>(cases.map((x) => [x.task, x]));
	const exact = single.cases.reduce(
		(a: any, x: any) => {
			a.tasks++;
			a.mass += x.weight;
			a.errors += Number(x.endpointMatch === false);
			a.unknown += Number(x.endpointMatch === null);
			a.errorMass += x.endpointMatch === false ? x.weight : 0;
			a.missedShorter += Number(x.missedShorterFirst);
			a.missedAnyFirst += Number(x.missedAnyFirst);
			a.noFirst += Number(x.bestFirst === null);
			return a;
		},
		{
			tasks: 0,
			mass: 0,
			errors: 0,
			unknown: 0,
			errorMass: 0,
			missedShorter: 0,
			missedAnyFirst: 0,
			noFirst: 0,
		},
	);
	const groups = plan.groups.map((g: any) => {
		const draws = g.draws.map((t: number) => byTask.get(t));
		const hits = draws.filter((x: any) => x.endpointMatch === true).length;
		const unknown = draws.filter((x: any) => x.endpointMatch === null).length;
		const misses = draws.filter(
			(x: any) => x.missedAnyFirst || x.missedShorterFirst,
		).length;
		const selected = word.cases.filter(
			(x: any) => Math.min(x.length, 5) === g.length,
		);
		return {
			length: g.length,
			unique: selected.length,
			draws: draws.length,
			hits,
			unknown,
			estimate: hits / draws.length,
			estimateUpper: (hits + unknown) / draws.length,
			interval95: wilson(hits, draws.length),
			shorterFirstDraws: draws.filter((x: any) => x.missedShorterFirst).length,
			missedFirstDraws: misses,
			missedFirstRate: misses / draws.length,
			endpointErrors: selected.filter((x: any) => x.endpointMatch === false)
				.length,
			shorterFirstCases: selected.filter((x: any) => x.missedShorterFirst)
				.length,
			missedAnyFirstCases: selected.filter((x: any) => x.missedAnyFirst).length,
			head: g.head.length,
			headHits: g.head.filter(
				(t: number) => byTask.get(t).endpointMatch === true,
			).length,
			uniform: g.uniform.length,
			uniformHits: g.uniform.filter(
				(t: number) => byTask.get(t).endpointMatch === true,
			).length,
		};
	});
	const commitFile = `${out}/${row.id}.commits.json`,
		singleCommitFile = `${out}/${row.id}.single-commits.json`;
	const commitAudit = existsSync(commitFile) ? read(commitFile) : null;
	const singleCommitAudit = existsSync(singleCommitFile)
		? read(singleCommitFile)
		: null;
	for (const audit of [commitAudit, singleCommitAudit]) {
		if (!audit) continue;
		assert.equal(audit.planHash, hash(files[2]), "stale commit audit");
		assert.equal(audit.dllHash, single.dllHash);
		for (const x of audit.cases) {
			const raw = byTask.get(x.task);
			assert.equal(x.text, raw.text);
			assert.deepEqual(x.predicted, raw.predicted);
			assert.equal(x.bestFirst, raw.bestFirst);
		}
	}
	const commitByTask = new Map<number, any>(
		[...(commitAudit?.cases || []), ...(singleCommitAudit?.cases || [])].map(
			(x: any) => [x.task, x],
		),
	);
	for (const x of cases)
		if (commitByTask.has(x.task)) x.commitAudit = commitByTask.get(x.task);
	if (commitAudit && singleCommitAudit) {
		for (const x of cases) {
			if (
				x.length >= 5 ||
				x.missedAnyFirst ||
				x.missedShorterFirst ||
				x.endpointMatch === false
			)
				assert.ok(
					commitByTask.has(x.task),
					`missing commit case: ${row.id}/${x.task}`,
				);
		}
		for (const x of commitByTask.values()) {
			if (x.bestFirst) assert.notEqual(x.bestCommitValid, null);
			if (x.actualRank === 1) assert.notEqual(x.predictedCommitValid, null);
		}
	}
	const commits = {
		complete: Boolean(commitAudit && singleCommitAudit),
		fingerprints: {
			word: commitAudit?.fingerprint ?? null,
			single: singleCommitAudit?.fingerprint ?? null,
		},
		singleChecked: (singleCommitAudit?.cases || []).filter(
			(x: any) => x.bestCommitValid !== null,
		).length,
		singleInvalid: (singleCommitAudit?.cases || []).filter(
			(x: any) => x.bestCommitValid === false,
		).length,
		longOriginalChecked: (commitAudit?.cases || []).filter(
			(x: any) =>
				x.length >= 5 && x.actualRank === 1 && x.predictedCommitValid !== null,
		).length,
		longOriginalInvalid: (commitAudit?.cases || []).filter(
			(x: any) =>
				x.length >= 5 && x.actualRank === 1 && x.predictedCommitValid === false,
		).length,
		alternateInvalid: (commitAudit?.cases || []).filter(
			(x: any) => x.bestCommitValid === false,
		).length,
		invalidExamples: (commitAudit?.cases || [])
			.filter(
				(x: any) =>
					x.bestCommitValid === false ||
					(x.actualRank === 1 && x.predictedCommitValid === false),
			)
			.slice(0, 20),
	};
	const errors = cases
		.filter(auditHasFailure)
		.sort((a, b) => a.length - b.length || b.weight - a.weight);
	writeFileSync(
		`${out}/${row.id}.errors.json`,
		JSON.stringify(errors, null, 2),
	);
	const stress = plan.stress.map((g: any) => ({
		label: g.label,
		tasks: g.tasks.length,
		hits: g.tasks.filter((t: number) => byTask.get(t).endpointMatch === true)
			.length,
		missedFirst: g.tasks.filter(
			(t: number) =>
				byTask.get(t).missedAnyFirst || byTask.get(t).missedShorterFirst,
		).length,
	}));
	members.push({
		id: row.id,
		name: row.name,
		singles: exact,
		commits,
		groups,
		stress,
		errors: errors.length,
		cases: cases.length,
		queries: single.queries + word.queries,
		dllHash: single.dllHash,
		fingerprints: { single: single.fingerprint, word: word.fingerprint },
		inputHash: plan.inputHash,
		planHash: hash(files[2]),
		peakMiB: Math.max(single.peakMiB, word.peakMiB),
		examples: errors.filter((x) => x.length <= 4).slice(0, 12),
		longExamples: errors.filter((x) => x.length >= 5).slice(0, 12),
	});
}
const summary = {
	definition:
		"Frozen CKT 6.1 v6; broader endpoint and shortest-first standard-path audit. Frequency-proportional draws are counted once; top and uniform samples have separate denominators. No annealing or score/kernel change.",
	members,
	exeHash: scores.exeHash,
	completed:
		members.length === scores.rows.length &&
		members.every((m) => m.commits.complete),
};
writeFileSync(
	`${out}/${partial ? "partial-summary" : "summary"}.json`,
	JSON.stringify(summary, null, 2),
);
const lines = [
	"# CKT 6.1 v6 扩样与免选重最短标准路径核查",
	"",
	`状态：${summary.completed ? "八方案名次、路径与提交复核均已完成。" : "尚未完成全部复核；未检查项显示的零不能视为通过。"}`,
	"",
	"本轮冻结评分器及全部参数，检查预测可靠性；没有用实测答案修补模型、没有改变均匀分页、没有重新退火或重算分数。目标条件仍为无英数、无生产固顶／简词归属保护、隔离空用户词典和禁学习；词轨只保留 base 选中范围、三四字累计 99%。",
	"",
	"## 核查范围",
	"",
	"八方案全部评分单字；每个二、三、四、五字以上词轨分别取最高频 200 项、独立 2048 次词频比例有放回抽样和 512 项均匀无放回抽样。另按实际词长 5、6、7、8、9、10+ 各补 128 项均匀样本。抽样只用仓库字词频，不加入外部语料。",
	"",
	"路径检查分两步：先实际验证原预测终点及名次；若它确为首选，按物理键数上界检查全部更短标准路径，较长路径不可能推翻最短性；若它并非首选，则查询本轮枚举的全部标准路径，寻找免选重替代。没有仅凭预测首选就剪枝。普通单字限定冻结主声韵入口、二至六码；经典同一主读音的多拼写分支另外保留线性模板别码作入口适配对照；词语枚举已编译路径，并另从读音组及机制重新生成，补查 21×26 三声空桶加辅；长词从四声母起的补全前缀单列为当前评分合同外的机械收益，不将其混称为合同内漏标准码。记忆简码、声辅声词及其他未约定入口不作终结收益。",
	"",
	"21×21 任意位置的大写补韵组合未纳入冻结主码合同，本轮也没有穷举这类扩展；同样不证明所有兼读入口或不限深度加辅的全局最短性。",
	"",
	"物理键数含每段连续大写一次 Shift 和统一一次确认；这里验证是否存在更短的免选重标准路径，不验证所有选重兜底间的运动／费用最优。本节原始名次检查以候选首选或末键提交为依据；另用 Space 实际确认，检查完整提交与残余输入，见提交复核表。中途上屏后只剩尾段的伪候选无效。深菜单最多翻 32 页；不足以确定精确名次时单列未知，不能算命中。",
	"",
	"## 全部单字",
	"",
	"| 方案 | 单字数 | 名次不符 | 漏更短首选 | 漏任意首选 | 范围内无首选路径 |",
	"| --- | ---: | ---: | ---: | ---: | ---: |",
	...members.map(
		(m) =>
			`| ${m.name} | ${m.singles.tasks} | ${m.singles.errors} | ${m.singles.missedShorter} | ${m.singles.missedAnyFirst} | ${m.singles.noFirst} |`,
	),
	"",
	"## 各词长预测终点／名次",
	"",
	"下表为各词长 2048 次词频比例抽样的严格名次命中率估计。样本 100% 不代表全库 100%；完整 Wilson 单项 95% 区间、未知数、最高频与均匀样本命中数均在 summary.json。不能将名次吻合率当成 CKT 成本误差百分比。",
	"",
	"| 方案 | 二字词 | 三字词 | 四字词 | 五字以上 |",
	"| --- | ---: | ---: | ---: | ---: |",
	...members.map(
		(m) =>
			`| ${m.name} | ${m.groups.map((g: any) => `${pct(g.estimate)}${g.unknown ? `（${g.unknown} 未知）` : ""}`).join(" | ")} |`,
	),
	"",
	"## 二三四字词漏掉候选首选最优路径的频率比例抽样估计",
	"",
	"计数包括原预测并非真实首选但存在首选替代，以及原预测已为首选但存在更少按键的首选。两者合并去重。当前范围内没有任何首选的任务不计作漏首选。",
	"",
	"| 方案 | 二字词 | 三字词 | 四字词 |",
	"| --- | ---: | ---: | ---: |",
	...members.map(
		(m) =>
			`| ${m.name} | ${m.groups
				.filter((g: any) => g.length < 5)
				.map(
					(g: any) =>
						`${g.missedFirstDraws}/${g.draws}（${pct(g.missedFirstRate)}）`,
				)
				.join(" | ")} |`,
	),
	"",
	"## 长词自动补全的合同外收益",
	"",
	"原合同排除任意前缀截短，因此此列是机械补全潜力诊断，不是标准合同内漏码率。只是查到候选首选的原始统计，完整提交失败者另列，不据此直接改写 CKT 分数。",
	"",
	"| 方案 | 五字以上样本中存在更短首选路径 |",
	"| --- | ---: |",
	...members.map((m) => {
		const g = m.groups.find((g: any) => g.length === 5);
		return `| ${m.name} | ${g.shorterFirstDraws}/${g.draws} |`;
	}),
	"",
	"## 实际提交复核",
	"",
	"每方案核查全部长词样本中原首选／最短首选、二三四字词全部选路反例及每轨最高频 100 与均匀 128 项，单字另取最高频 200、均匀 256 及全部偏差项。只有提交完整目标且输入清空才有效；候选文本存在不足以证明编码合法。下表原长词检查数只包含实际菜单首选等于目标的原预测编码。",
	"",
	"| 方案 | 已核对单字首选 | 单字提交失败 | 已核对原长词首选 | 长词提交失败 | 备用首选提交失败 |",
	"| --- | ---: | ---: | ---: | ---: | ---: |",
	...members.map(
		(m) =>
			`| ${m.name} | ${m.commits.singleChecked} | ${m.commits.singleInvalid} | ${m.commits.longOriginalChecked} | ${m.commits.longOriginalInvalid} | ${m.commits.alternateInvalid} |`,
	),
	"",
	"## 具体反例",
	"",
	"原路径实际名次为『首页外』时，已足以证明声称的首页名次不成立，但没有穷尽全部后续候选；不要把它写成词不存在。『无』只表示枚举范围内没有免选重替代。",
	"",
	"| 方案 | 字词 | 原预测编码／名次 | 实际名次 | 更优首选路径 |",
	"| --- | --- | --- | ---: | --- |",
];
for (const m of members)
	for (const x of [...m.examples.slice(0, 5), ...m.longExamples.slice(0, 5)])
		lines.push(
			`| ${m.name} | ${x.text} | ${x.predicted.code}／${x.predicted.rank} | ${x.actualRank === null ? "首页外" : x.actualRank} | ${x.bestFirst || "无"} |`,
		);
lines.push(
	"",
	"每个方案完整剩余清单在同目录 `<方案ID>.errors.json`；全部标准路径、查询过的路径、最优首选、原预测、原始候选页在 `<方案ID>.single.json` 与 `<方案ID>.word.json`。线性任务路由表没有的路径不一定是模型遗漏：单字另有词典前缀模型；需结合真实改进标记判断。",
	"",
	"## 长词逐长度压力样本",
	"",
	"此表是均匀样本，不能替代五字以上轨的词频比例估计。",
	"",
	"| 方案 | 5 字 | 6 字 | 7 字 | 8 字 | 9 字 | 10 字以上 |",
	"| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
	...members.map(
		(m) =>
			`| ${m.name} | ${m.stress.map((g: any) => `${g.hits}/${g.tasks}`).join(" | ")} |`,
	),
	"",
	"## 来源与复现",
	"",
	`评分器 SHA256：${scores.exeHash}。各方案输入哈希、两类独立源副本指纹、DLL 哈希及查询进程峰值内存在 summary.json。查询分单字／词轨及方案串行运行，缓存仅按同源指纹复用。目录索引生成与预测准备各用独立进程，避免与 DLL 内存叠加。`,
	"",
	"复现：`bun scripts/experiments/audit-ckt61-expanded.ts --catalog`；八方案分别运行 `--prepare`、`--single`、`--word`；再运行 `audit-ckt61-commit-check.ts <方案ID>`，最后 `bun scripts/experiments/report-ckt61-expanded.ts`。运行目录为仓库根目录；本机未使用 Mira，所有实测均用隔离 DLL 环境。结果是声明范围内的验证，仍不能证明任意布局、任意路径或其他 librime 版本都准确。",
);
writeFileSync(
	`${out}/${partial ? "partial-report" : "report"}.md`,
	lines.join("\n") + "\n",
);
console.log(
	JSON.stringify({
		completed: summary.completed,
		members: members.map((m) => ({
			id: m.id,
			singles: m.singles,
			words: m.groups.map((g: any) => ({
				length: g.length,
				hits: g.hits,
				draws: g.draws,
				missedFirst: g.missedFirstDraws,
			})),
		})),
	}),
);
