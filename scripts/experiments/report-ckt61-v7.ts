/** Publish corrected-model evidence without confusing endpoint agreement with shortestness. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const root = "output/ckt61-prediction-audit/v7";
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const hash = (p: string) =>
	createHash("sha256").update(readFileSync(p)).digest("hex");
const scores = read("output/ckt61-progressive/scores-v7/scores.json");
assert.equal(
	scores.exeHash,
	hash("output/ckt61-speed/rust-target-v7/release/ckt61-stream.exe"),
);
assert.equal(
	scores.configHash,
	hash("scripts/data/ckt61-search-approximation.json"),
);
const members: any[] = [];
const lower = (n: number) => n / (n + 1.959963984540054 ** 2);
for (const row of scores.rows) {
	const planFile = `${root}/${row.id}.plan.json`,
		plan = read(planFile),
		single = read(`${root}/${row.id}.single.json`),
		word = read(`${root}/${row.id}.word.json`),
		commits = read(`${root}/${row.id}.commits.json`);
	assert.equal(plan.exeHash, scores.exeHash);
	assert.equal(plan.inputHash, scores.sources[row.id].inputHash);
	for (const result of [single, word, commits])
		assert.equal(result.planHash, hash(planFile));
	const errors = [...single.cases, ...word.cases].filter(
		(x: any) => x.match !== true,
	);
	const missed = [...single.cases, ...word.cases].filter(
		(x: any) =>
			!x.heldout && x.length <= 4 && (x.missedAnyFirst || x.missedShorterFirst),
	);
	const old = read(
		`output/ckt61-prediction-audit/v6-expanded/${row.id}.single.json`,
	);
	const oldErrors = old.cases.filter((x: any) => x.endpointMatch === false);
	const current = new Map(single.cases.map((x: any) => [x.text, x]));
	const classicExamples = oldErrors.slice(0, 8).map((x: any) => ({
		text: x.text,
		old: x.predicted,
		new: (current.get(x.text) as any).predicted,
	}));
	members.push({
		id: row.id,
		name: row.name,
		score: row.score,
		cases: single.cases.length + word.cases.length,
		singleCount: single.cases.length,
		wordCount: word.cases.length,
		newWords: word.cases.filter((x: any) => x.heldout).length,
		singleErrors: single.cases.filter((x: any) => x.match !== true).length,
		wordErrors: word.cases.filter((x: any) => x.match !== true).length,
		oldSingleErrors: oldErrors.length,
		classicExamples,
		groups: word.groups,
		heldoutGroups: word.heldoutGroups,
		missedFirstInOldStandardScope: missed.length,
		commitChecks: commits.cases.length,
		commitFailures: commits.cases.filter((x: any) => !x.valid).length,
		errors: errors.map((x: any) => ({
			text: x.text,
			length: x.length,
			predicted: x.predicted,
			actualRank: x.rank,
			heldout: x.heldout || false,
		})),
		inputHash: plan.inputHash,
		planHash: hash(planFile),
		nativeFingerprint: word.fingerprint,
	});
}
assert(
	members.every(
		(m) =>
			m.singleErrors === 0 &&
			m.wordErrors === 0 &&
			m.commitFailures === 0 &&
			m.missedFirstInOldStandardScope === 0,
	),
	"unresolved correction or validation failures",
);
const summary = {
	version: scores.definition.version,
	exeHash: scores.exeHash,
	configHash: scores.configHash,
	completed: true,
	members,
	totalCases: members.reduce((n, m) => n + m.cases, 0),
	totalNewWords: members.reduce((n, m) => n + m.newWords, 0),
	totalCommitChecks: members.reduce((n, m) => n + m.commitChecks, 0),
	intervalDescription:
		"Each displayed Wilson interval is a separate two-sided 95% interval; no multiple-comparison adjustment.",
	allHitWilson95Lower: {
		original2048: lower(2048),
		original2047: lower(2047),
		heldout512: lower(512),
		uniform128: lower(128),
	},
};
writeFileSync(`${root}/summary.json`, JSON.stringify(summary, null, 2));
const fmt = (g: any) => `${g.hits}/${g.draws}`;
const lines = [
	"# CKT 6.1 v7：经典入口、漏短标准路径与词轨排序修正",
	"",
	"本轮修改预测模型并重算八方案与经典分母，没有退火，没有修改生产方案或用户词典。四种 q、五轨、四次幂、5.2 总附加费及五／六码风险模型保持；Space／Shift／首键附加仍为零。六槽均匀分页及 120 项分批规则保持。",
	"",
	"## 机制修正",
	"",
	"1. 经典单字保留冻结主读音，但采用生产 Projection 的规范飞键入口；兼容 derive 拼写仍可用于词的兼容输入，不能据此判定单字占桶。`fe` 回收给声声二字词是实际机制，声辅固顶在本口径中已关闭。两经典各 123 字的名次偏差已消除。",
	"2. 标准三声路径补齐 `AAA+B` 的逐级辅码，显式区分第三音节韵码与辅码的角色；同一物理码的两种角色不相互覆盖。每次布局请求按实际音节占桶选择合法分支，避免把当前空桶冻结成字词特例。",
	"3. 竞争频率改为具体读音／具体路径的词典行频率，不让另一兼读的高频无条件转移；评分质量守恒，词频权重不拿候选排序值替换。",
	"4. 长词补全前缀加入竞争；完整 N 音节匹配先于同流更长补全，不再只处理四字这个特例；21×26 显式延长声母绕过补辅后置。自动截短仍只作竞争和诊断，不加入长词目标的省键收益。",
	"5. 同频读音流按原生 chunk 合流；形辅继承合流后顺序，21×21 拼系补调则先查询筛读音，再合流；不同翻译分支分别处理，不将整桶改成统一的同频排列。",
	"6. 从生产 placeholder 过滤表读取伪词，移除被运行时隐藏的「人从」「四但」目标及竞争。本池实际移除「人从」一项、二字词质量 92905，各方案一致，档内重新归一；四种 q 没有重估。",
	"",
	"## 同批扩样复核",
	"",
	"仍使用无英数、无生产固顶及简词归属保护、隔离空用户词典并禁学习的 source 副本，base 筛选、三四字累计 99%。原八方案各 6244 单字全查；二三四五字以上各原 2048 次词频比例抽样及最高频、均匀、长词压力样本。伪词移除后二字词抽样有效分母为 2047。缓存是同物理输入的 native 观测，不是模型答案；查询源与 DLL 通过提交复核指纹桥接并校验，新增终点另行查询。",
	"",
	"| 方案 | 单字名次不符 | 二字词 | 三字词 | 四字词 | 五字以上 | 标准范围漏首选／更短首选 |",
	"| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
	...members.map(
		(m) =>
			`| ${m.name} | ${m.singleErrors}/${m.singleCount} | ${m.groups.map(fmt).join(" | ")} | ${m.missedFirstInOldStandardScope} |`,
	),
	"",
	"漏短检查只针对先前已经枚举、实测过的单字冻结入口二至六码及二三四字标准路径，并和修正后预测终点比较；不声称无限加辅、任意兼读入口或任意位置大写补韵的全局最短。新独立样本用于终点与名次复核，未对其全部替代路径重新穷举。",
	"",
	"## 原样本之外的独立补样",
	"",
	"固定新种子，从原已查任务之外的剩余目标池，每词长独立按频率抽 512 次，并均匀抽 128 项，四轨合并后每方案新增 2495 个不重复任务。512 次估计针对剩余池，不冒充全档独立估计；均匀样本不重复加频率权重。",
	"",
	"| 方案 | 二字词 PPS／均匀 | 三字词 PPS／均匀 | 四字词 PPS／均匀 | 五字以上 PPS／均匀 |",
	"| --- | ---: | ---: | ---: | ---: |",
	...members.map(
		(m) =>
			`| ${m.name} | ${m.heldoutGroups.map((g: any) => `${g.hits}/${g.draws}；${g.uniformHits}/${g.uniform}`).join(" | ")} |`,
	),
	"",
	`八方案合计 ${summary.totalCases} 个字词任务，其中新补词任务 ${summary.totalNewWords} 个。样本 100% 不代表全库 100%；全命中时 Wilson 单项双侧 95% 区间下限：2048 次约 ${(100 * lower(2048)).toFixed(2)}%，512 次约 ${(100 * lower(512)).toFixed(2)}%，128 项约 ${(100 * lower(128)).toFixed(2)}%。不能换算成 CKT 成本误差百分比。`,
	"",
	"## 实际提交与具体例子",
	"",
	`新增样本的首选及编码／名次改变后的首选另以 Space 实际提交，共 ${summary.totalCommitChecks} 项；全部提交完整目标且输入清空。详见逐方案 commits.json；单字原首选提交证据与 v6-expanded 的全量名次证据继续保留。`,
	"",
	"| 例子 | 旧预测／问题 | v7 与 native |",
	"| --- | --- | --- |",
	"| 键道「着」 | `fe` 首选，实际「方式」 | `qe` 首选 |",
	"| 鹤道「公务员」 | `gjwtu` | `gjwu` 首选 |",
	"| 鹤道「李容」 | `lirmeo` | `lirme` 首选 |",
	"| 鹤道「紧急处理」 | `jjxlue` | `jjxl` 首选 |",
	"| 鹤道「省人民政府」 | `vrmsF` 被预测首选 | 第二，前为「市人民政府」 |",
	"| 兰拼「脆皮儿」 | `cprva` 被预测首选 | 第二，前为「四盆儿」；`cprv` 首选为「三盆儿」 |",
	"",
	"## 同政策重算",
	"",
	"各口径都用修正后的经典键道／三拼成本作分母，再使经典主分均值为 10.0。变化来自模型校准，不代表布局退火改善。",
	"",
	"| 方案 | CKT 6.1 v7 |",
	"| --- | ---: |",
	...members.map((m) => `| ${m.name} | ${m.score.toFixed(4)} |`),
	"",
	"## 来源、边界及复现",
	"",
	`评分器 SHA256：${scores.exeHash}。各输入、计划、native 指纹、余差清单及提交原始证据同目录保存；评分完整五轨与四口径交叉矩阵见 ../../ckt61-progressive/scores-v7/。不把代码、菜单或已选路径固化成特定字词答案。`,
	"",
	"依赖已有冻结 v6 输入、模板与 source 副本；先 `just ckt61-v7-namespace`，然后八方案串行 `just ckt61-v7-audit <ID>`，再 `just ckt61-v7-score`、`just ckt61-v7-report`。Rust 用独立 rust-target-v7 编译，v6 二进制和结果保持原样。本机未运行 Mira；DLL 查询与正式性能采样串行，不使用生产用户目录。",
	"",
	"每方案评分、输入准备与 DLL 查询分进程完成，数值数组分块落盘，避免大 JSON 字符串与查询进程叠加。准备阶段比评分阶段占用更多内存；不能用评分进程工作集代替准备峰值。仍未验证所有可能布局、全部词典任务、所有 librime 版本与所有合法扩展路径。",
	"",
];
writeFileSync(`${root}/report.md`, lines.join("\n"));
console.log(
	JSON.stringify({
		completed: true,
		totalCases: summary.totalCases,
		totalNewWords: summary.totalNewWords,
		totalCommitChecks: summary.totalCommitChecks,
		scores: members.map((m) => [m.name, m.score]),
	}),
);
