import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { deserialize } from "bun:jsc";
const { powerScores } = require("../research/ckt61-power.js");
const contract = require("../data/ckt61-contract.json");
const out = "output/ckt61-aba";
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const ids = ["rc26-shape", "rc26-tone", "huandao"];
const records = Object.fromEntries(
	ids.map((id) => [id, read(`${out}/${id}-result.json`)]),
);
const original = read("output/ckt61-current/scores-profile.json");
const costs = Object.fromEntries(
	original.rows.map((r: any) => {
		const s =
			records[r.id]?.samples[0] ||
			read(`output/ckt61-current/${r.id}.json`).samples[0];
		return [r.id, s.tracks.map((t: any) => (t.motor + t.cognitive) / t.mass)];
	}),
);
const scores = original.rows.map((r: any) => ({
	...r,
	previous: r.score,
	score: powerScores(costs, contract.profiles[r.profile].q).scores[r.id],
}));
const { names } = deserialize(
	readFileSync("output/ckt61-base99/templates/rc26-shape.bin"),
);
const examples = records["rc26-shape"].bun.audit.targets.map((t: any) => ({
	...t,
	text: names[t.target],
}));
writeFileSync(`${out}/examples.json`, JSON.stringify(examples, null, 2));
const median = (a: number[]) =>
	[...a].sort((a, b) => a - b)[Math.floor(a.length / 2)];
const time = (samples: any[]) => median(samples.map((s) => s.seconds));
const old = read(`${out}/ckt52-timing.json`),
	oldTime = time(old);
if (!existsSync(`${out}/ckt52-examples.json`)) {
	console.log(
		"examples.json written; run node scripts/experiments/audit-ckt52-routes.js, then rerun this report",
	);
	process.exit(0);
}
const oldExamples = read(`${out}/ckt52-examples.json`);
const pair = time(records[ids[0]].samples) + time(records[ids[1]].samples);
const summary = {
	scores,
	oldTime,
	pair,
	ratio: pair / oldTime,
	examples: examples.map((r: any) => ({
		...r,
		ckt52: oldExamples.filter((o: any) => o.text === r.text),
	})),
};
writeFileSync(`${out}/summary.json`, JSON.stringify(summary, null, 2));
const lines = [
	"# ABA 中间前缀修正与算法对照",
	"",
	"ABA（代码中称 AUA）仅进入中间竞争菜单，不加入任何目标的可选打法。词库、任务数、权重、评分路径和经典归一基准保持原合同；三个 21×26 方案记录生产短词归属对 ABA 首选的让位。短词归属在本轮冻结，不声称重新求解每个退火布局的最优简码分配。",
	"",
	"本报告替代此前『实时三档均需选重』的错误例子。全部为静态模型核对，未运行 librime；不把模型候选当作所有用户环境的实测候选。",
	"",
	"## 具体例子：同一鹤道布局",
	"",
	"| 字词 | 原版 5.2 选择／自身预测排名 | 修正后 6.1 选择／自身预测排名 |",
	"| --- | --- | --- |",
	...summary.examples
		.filter((r: any) => ["实时", "实施", "模式", "北京"].includes(r.text))
		.map(
			(r: any) =>
				`| ${r.text} | ${r.ckt52.map((o: any) => `${o.code.toLowerCase()}／${o.rank}`).join("；")} | ${r.bestCode}／${r.bestRank} |`,
		),
	"",
	"5.2 结果来自原版 resolveCompetition 的真实逐档淘汰流程，保留其 base 准入、文本＋读音和跨词长桶；不是把 6.1 排名套进 5.2 停止规则。对非抽样词省略运动计算只改变已解决任务的运动平局选择，不改变移出阶段与后续竞争。两模型任务口径还有既有差异，不能把所有差别只归于 ABA。",
	"",
	"实时的 6.1 三档为 vivi 第四、vivio 第三、vivioo 第一，因此选择六码免选重。实施的三档为 vivi 第二、vivio 第二、vivioo 第三，因此选择四码一次选重；若在同一组排名上强制走到末档，会多两键。『实施』在 viv 已为首选，故其标准路径后置；虽用户仍只按标准码打词，输入经过的中间菜单必须记录。",
	"",
	"结论：当前生产前缀规则的表达以修正后 6.1 更完整，计算效率仍是 5.2 更好。完整枚举不是保留语义的必要条件，可停止求值已确定最优的目标，但不能同时从别的目标竞争池删除它。",
	"",
	"## 计算耗时",
	"",
	"普通请求预热后三次中位数；剖析另跑，不用带计时点的总时长冒充普通吞吐。菜单缓存和分配会受系统状态影响，本轮数值不与早期批次直接相除。",
	"",
	"| 方案 | ABA 开启 | 同内核关闭 ABA | 剖析总时长 | 菜单收集／去重／排序等 | 前缀查询／后置／缓存收尾 | ABA 菜单（子集） |",
	"| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
	...ids.map((id) => {
		const r = records[id],
			p = r.profile.profile;
		return `| ${scores.find((s: any) => s.id === id).name} | ${(time(r.samples) * 1000).toFixed(1)} ms | ${(time(r.disabled) * 1000).toFixed(1)} ms | ${(r.profile.seconds * 1000).toFixed(1)} ms | ${p.menuBaseMs.toFixed(1)} ms | ${p.prefixMs.toFixed(1)} ms（${(p.prefixMs / (r.profile.seconds * 10)).toFixed(1)}%） | ${p.abaMs.toFixed(1)} ms |`;
	}),
	"",
	`5.2 Rust 双成员中位数 ${(oldTime * 1000).toFixed(1)} ms，修正 6.1 Rust 双成员合计 ${(pair * 1000).toFixed(1)} ms，倍率 ${(pair / oldTime).toFixed(2)}。这里没有削减新长词轨或更改公式。`,
	"",
	"前缀后置不是大部分耗时：剖析中约占整次请求的一成；ABA 菜单本身更小。普通开关对照也只增加几十毫秒。base 与 prefix 为不重叠统计；ABA 为其中子集、包括其更短前缀，不可再次相加。其余时间包括建桶、逐目标路径遍历与排名查找、运动计算、分配及析构。",
	"",
	"## 更新后的 CKT 6.1",
	"",
	"| 方案 | 修正前 | 修正后 |",
	"| --- | ---: | ---: |",
	...scores.map(
		(r: any) =>
			`| ${r.name} | ${r.previous.toFixed(4)} | ${r.score.toFixed(4)} |`,
	),
	"",
	"三份 21×26 模板的任务哈希完全未变；关闭新增 ABA 菜单恢复旧版五轨统计，修正后 Bun 与 Rust 全轨一致（相对容差 1e-10）。21×21 本次不改。修正会让一些较低频词得到首选，也会让曾在 ABA 出过首选的高频词在标准路径后置；因此常规码总评分会上升，不应择优保留旧分数。",
	"",
];
writeFileSync(`${out}/report.md`, lines.join("\n"));
console.log(lines.join("\n"));
