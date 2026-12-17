"use strict";
const fs = require("node:fs"),
	path = require("node:path");
const ids = [
	"oc21-shape",
	"oc21-tone",
	"liandao",
	"classic-shape",
	"classic-tone",
	"rc26-shape",
	"rc26-tone",
	"huandao",
];
const names = [
	"冰雪兰道",
	"冰雪兰拼",
	"冰雪莲道",
	"冰雪键道",
	"冰雪三拼",
	"冰雪鹤道",
	"冰雪鹤拼",
	"冰雪鹮道",
];
const rows = ids.map((id, i) => ({
	name: names[i],
	...JSON.parse(fs.readFileSync(`output/ckt-equivalence/${id}/summary.json`)),
}));
const pct = (n, d) => ((100 * n) / d).toFixed(3) + "%";
const lines = [
	"# 全库同口径选路等价性审计",
	"",
	"结论：不完全等价，不满足无特例直接替换的条件。每个方案覆盖当前训练库全部 366830 个评分任务，包含 6273 单字及二、三、四、五字以上词；不代表仓库所有未纳入训练的低频词。八个生产布局分别审计，不声称穷尽全部退火布局。",
	"",
	"同口径实验使用 6.1 当前任务、文本去重竞争集合、固定权重、可选读音组、标准码及加辅、ABA 可选路径、运动公式与计费。A：只换成 5.2 的停止规则（首个首选档，否则最后档；档内最小排名再运动成本），保持每条路径的 6.1 排名不变。B：再应用逐档移除竞争者。B 为统一任务上的 5.2 风格适配，不是旧 5.2 原始任务评分器的输出；多个读音任务同属一个文本时，等全部读音组完成才移除文本，以免先解决一个读音就删掉其他读音的竞争者。只竞争不计分的文本仍参与推进；长词补全桶不作为其终结路径。",
	"",
	"差异判定：逐目标选码、排名、含提交键的按键数或运动＋认知成本任一不同；浮点成本容差 1e-8。正式 6.1 未替换、未更改评分参数。",
	"",
	"| 方案 | A：只换停止规则 | B：逐档移除适配 | B 占任务比例 |",
	"| --- | ---: | ---: | ---: |",
	...rows.map(
		(r) =>
			`| ${r.name} | ${r.comparisons["stop-only"].different} | ${r.comparisons.progressive.different} | ${pct(r.comparisons.progressive.different, r.tasks)} |`,
	),
	"",
	"## 鹤道分项",
	"",
	"| 词长 | 任务数 | A 差异 | B 差异 | B 差异权重占本轨 |",
	"| --- | ---: | ---: | ---: | ---: |",
	...rows[5].comparisons.progressive.tracks.map(
		(t, i) =>
			`| ${i === 4 ? "五字以上" : `${i + 1}字`} | ${t.tasks} | ${rows[5].comparisons["stop-only"].tracks[i].different} | ${t.different} | ${pct(t.differentMass, t.mass)} |`,
	),
	"",
	"## 鹤道特殊集合（集合有交集，不可求和）",
	"",
	"| 集合 | 任务数 | A 差异 | B 差异 |",
	"| --- | ---: | ---: | ---: |",
	...[
		["nonFirst", "至少一边非首选"],
		["multiGroup", "同文本多个读音组"],
		["multipleMainCodes", "多个无辅主码（也含三声／三声韵）"],
		["sameLengthAlternatives", "同码长多路径"],
	].map(([key, title]) => {
		const a = rows[5].comparisons["stop-only"].subsets[key],
			b = rows[5].comparisons.progressive.subsets[key];
		return `| ${title} | ${b.tasks} | ${a.different} | ${b.different} |`;
	}),
	"",
	"『多个无辅主码』不能直接等同于多音字；『同文本多个读音组』表示任务被明确分组，并非在组间任选便宜路径。单字沿用当前合同的读音候选集合，不能将多读音代理误称真实语义概率。",
	"",
	"## 最直接反例：时区",
	"",
	"在两边完全相同的候选排名下，时区的 vif／vifp／vifpo／vifpoe 排名为 12／5／3／3。6.1 选 vifp，第五候选，4 编码＋1 选重＝5 键；5.2 停止规则选 vifpoe，第三候选，6 编码＋1 选重＝7 键。两边均一次选重，多打两键违反『同等选重先最少按键』。这不依赖多读音、候选删除或词库口径差异，单凭此例就否定完全等价。",
	"",
	"逐档移除适配下，时区选择 vifpoe 第二候选；仍需 7 键。『谁又』的一个独立读音任务，6.1 选 vewyo 首选，适配版选 vewyoa 首选，分别 6／7 键。单字『比』在同码长多路径中，6.1 选 bie 首选；适配版选 pie 首选，而 pie 在参考菜单中是第二候选。说明跨读音共享竞争的移除会改排名及运动成本。以上均是冻结静态模型的反例，不是实际引擎菜单承诺。",
	"",
	"## 后续算法边界",
	"",
	"不能原样替换。可复用逐档处理的组织方式，但必须保留已解决目标对其他候选的竞争影响；首选路径确认后，只有剩余路径的按键下界不可能更优、且同等按键档位的运动平局已检查，才能停止。若所有路径均需选重，必须比较各档按键数，不能直接选择最后档。",
	"",
	"本审计携带完整逐目标结果和诊断分配，耗时不是优化内核性能基准。各方案目录中的 stop-only.tsv／progressive.tsv 是全部差异清单（含文本、权重、读音组标记、双方选码与成本）；summary.json 含高权重反例及参考每条路径排名；reference.bin 和各变体 bin 为 Bun 可反序列化原始结果。",
	"",
];
fs.writeFileSync("output/ckt-equivalence/report.md", lines.join("\n"));
console.log(lines.join("\n"));
