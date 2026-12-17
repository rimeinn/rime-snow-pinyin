import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { deserialize } from "bun:jsc";
const { launch } = require("./benchmark-ckt61-resident.js");
const root =
		process.argv[2] ||
		"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark",
	out = "output/ckt61-progressive/lian-lan";
mkdirSync(out, { recursive: true });
const outcomes: any = {};
let names: string[], weights: number[], lengths: number[];
for (const id of ["oc21-shape", "liandao"]) {
	const input = `output/ckt61-progressive/inputs/${id}.sbs.json`,
		data = JSON.parse(readFileSync(input, "utf8"));
	if (data.singlePolicy)
		throw Error(
			"historical lian-lan comparison requires v1 inputs without one-key exclusion; current v2 scores are in scores-v2/report.md",
		);
	if (!names!) {
		names = deserialize(
			readFileSync("output/ckt61-base99/templates/oc21-shape.bin"),
		).names;
		weights = data.weights;
		lengths = data.taskLengths;
	}
	const w = launch(
		resolve("output/ckt61-speed/rust-target/release/ckt61-stream.exe"),
		[
			input,
			join(root, "tools/ckt_v4_upstream_role_tables.json"),
			join(
				root,
				"research/.cache/ckt-long-code-audit-20261118/error-profile-all-roles.json",
			),
			"scripts/data/ckt61-search-approximation.json",
		],
	);
	try {
		await w.ready;
		const alpha = "abcdefghijklmnopqrstuvwxyz";
		const r = await w.request({
			id,
			layout: { initial: alpha, final: alpha },
			options: { allOutcomes: true },
		});
		outcomes[id] = r.allOutcomes;
		if (id === "oc21-shape")
			writeFileSync(`${out}/targets.json`, JSON.stringify(data.targets));
	} finally {
		w.child.stdin.end();
		if (w.child.exitCode === null)
			await new Promise((r) => w.child.once("exit", r));
	}
}
const targets = JSON.parse(readFileSync(`${out}/targets.json`, "utf8"));
const examples = outcomes.liandao.slice(0, 6273).map((b: any, ti: number) => {
	const a = outcomes["oc21-shape"][ti];
	return {
		text: names![targets[ti]],
		weight: weights![ti],
		lan: a,
		lian: b,
		weightedDelta: weights![ti] * (b[4] + b[5] - a[4] - a[5]),
		weightedAuxDelta: weights![ti] * (b[2] - a[2]),
	};
});
const result = {
	definition:
		"both current progressive configuration; top contributors to single-character track cost difference",
	worse: [...examples]
		.sort((a, b) => b.weightedDelta - a.weightedDelta)
		.slice(0, 15),
	better: [...examples]
		.sort((a, b) => a.weightedDelta - b.weightedDelta)
		.slice(0, 15),
};
writeFileSync(`${out}/examples.json`, JSON.stringify(result, null, 2));
const scores = JSON.parse(
	readFileSync("output/ckt61-progressive/scores/scores.json", "utf8"),
);
const lan = scores.rows.find((r: any) => r.id === "oc21-shape"),
	lian = scores.rows.find((r: any) => r.id === "liandao");
const lines = [
	"# 莲道与兰道当前近似目标分解",
	"",
	"各自 q 的总分为兰道 9.5748、莲道 9.5922；同用无调 q 为 9.5748／9.5902，同用带调 q 为 9.5724／9.5922。比例口径不是反转的主要原因。模型小分差不是实际输入速度差，也不等同于纯布局优势。",
	"",
	"| 轨 | 兰道平均成本 | 莲道平均成本 | 莲道减兰道 |",
	"| --- | ---: | ---: | ---: |",
	...lan.costs.map(
		(v: number, i: number) =>
			`| ${i === 4 ? "五字以上" : `${i + 1}字`} | ${v.toFixed(2)} ms | ${lian.costs[i].toFixed(2)} ms | ${(lian.costs[i] - v).toFixed(2)} ms |`,
	),
	"",
	"单字差异主要是平均补辅数 0.3086→0.3656，按每辅认知费 300 ms 计，认知部分增 17.11 ms，运动增 2.02 ms。二字词认知成本相反降低，四次幂和 q 聚合后总分几乎抵消。这里的 ms 是模型当量，不是实测用户反应时间。",
	"",
	"| 高权重单字 | 兰道模型路径 | 莲道模型路径 | 词频权重 |",
	"| --- | --- | --- | ---: |",
	...result.worse
		.slice(0, 5)
		.map(
			(r: any) =>
				`| ${r.text} | ${r.lan[0]}／辅 ${r.lan[2]} | ${r.lian[0]}／辅 ${r.lian[2]} | ${r.weight} |`,
		),
	"",
	"的的权重为 8280176，占单字总权重约 11.32%；该字本身造成单字轨约 ＋43.07 ms 成本，其他字的正负贡献再抵消到净 ＋19.12 ms。了则反向：兰道模型 lsa＋一辅，莲道 ln＋零辅。当前任务把兼读和冻结固顶也纳入路径，不能把这些差别全归为双拼声韵布局。的／了的 ;／/ 尾字键未纳入当前标准路径合同，不应将本表解释为生产必须使用这些模型路径。",
	"",
	"本机空学习 DLL 进一步发现：莲道 dfu 首页为「敌、笛、狄、氐、邸、籴」，与近似模型的『的首选』不符。dfu 实际来自的的 di2 兼读路径，常用 de5 为 dn／dnu；仓库 de5 权重 8280176，而 di1／di2／di4 在原始字频 TSV 权重均为 0、生成词典中仅为 2。模型把这些兼读合并为最优可选路径，并共享整字频率，会放大差异。因此上述逐字结果只是模型诊断，不支持宣称莲道实际更慢；需先校正单字读音／候选质量政策再判断。两方案的 ;／/ 在空学习 DLL 中都直接输出的／了，进一步说明常用生产打法不等同于当前标准路径代理。原始事实在 dll-examples.json。",
	"",
	"## 共享布局目标",
	"",
	"对同一候选声韵布局 θ，形辅和调辅成员分别算 CKT 后等权平均：J(θ)＝[CKT形(θ)＋CKT调(θ)]／2。当前兰系 9.7276、鹤系 8.9330、经典系 10.0000。成员使用同一 θ；各成员辅码、固定表和输入政策需按冻结合同处理。先各自四次幂评分、再平均主分，不把两成员原始成本先混合后做四次幂。q 和经典参考冻结，不将每个候选家族自己归一到 10。带调单成员莲道尚无同合同配对成员，不能当作双成员综合目标。",
	"",
	"首键 120 ms 是每个字词输入事件统一加一次的工程估计；上游运动表计 n−1 段键间成本，另加此项表示开始输入的第一键，也避免一键路径成为零运动成本。它不是每键加 120 ms，也不是 Space，不是上游实测参数。同一次任务所有路径同加该项，通常不改变选路，但会改变归一成本比。",
	"",
];
writeFileSync(`${out}/report.md`, lines.join("\n"));
console.log(
	JSON.stringify({
		sameProfile: scores.matrix["21x21-untoned"].scores.liandao,
		examples: result.worse.slice(0, 3),
	}),
);
