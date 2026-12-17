/** Read-only audit of the benchmark's historical one-key treatment. */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { deserialize } from "bun:jsc";
const root =
	process.argv[2] ||
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
const out = "output/ckt61-single-policy";
mkdirSync(out, { recursive: true });
const policy = JSON.parse(
	readFileSync("scripts/data/ckt61-single-policy.json", "utf8"),
);
const scorerFile = join(root, "tools/score_completion_ckt_v4.js"),
	source = readFileSync(scorerFile, "utf8");
const old = source.match(
	/const FIXED_ONE_KEY = new Set\(\[\.\.\.'([^']+)'\]\);/,
)?.[1];
if (!old || old !== policy.legacyV52Characters)
	throw Error("legacy exclusion policy changed");
const snapshot = JSON.parse(
	readFileSync(join(root, "tools/ckt_v4_upstream_role_tables.json"), "utf8"),
);
const motor = require(join(root, "tools/ckt_v4_model.js")).upstreamMotor(
	snapshot,
);
if (motor("A") !== null) throw Error("unexpected upstream one-key support");
const freq = new Map<string, number>();
for (const line of readFileSync("scripts/data/tygf-pinyin.tsv", "utf8").split(
	/\r?\n/,
)) {
	const [text, reading, w] = line.split("\t");
	if (reading && Number(w) > 0)
		freq.set(text, (freq.get(text) || 0) + Number(w));
}
const total = [...freq.values()].reduce((s, w) => s + w, 0),
	ids = [
		"oc21-shape",
		"oc21-tone",
		"liandao",
		"classic-shape",
		"classic-tone",
		"rc26-shape",
		"rc26-tone",
		"huandao",
	];
const sets = ids.map((id) => {
	const d = deserialize(
		readFileSync(`output/ckt61-base99/templates/${id}.bin`),
	);
	const values = new Set<string>(d.fixed.map(([, i]: any[]) => d.names[i]));
	values.add("的");
	values.add("了");
	return values;
});
const union = new Set(sets.flatMap((s) => [...s]));
if (
	union.size !== policy.excludedCharacters.length ||
	policy.excludedCharacters.some((c: string) => !union.has(c))
)
	throw Error("frozen one-key union mismatches current production");
const summary = (values: Iterable<string>) => {
	const characters = [...values];
	const mass = characters.reduce((sum, c) => sum + (freq.get(c) || 0), 0);
	return {
		characters,
		count: characters.length,
		mass,
		percent: (100 * mass) / total,
	};
};
const evidenceFiles = [
	"docs/CKT_v3_SPEC.md",
	"docs/CKT_v4_SPEC.md",
	"docs/CKT_v52_SPEC.md",
	"tools/score_completion_ckt_v4.js",
	"tools/ckt_v4_model.js",
	"tools/score_ckt_v52.js",
];
const provenance = Object.fromEntries(
	evidenceFiles.map((p) => [
		p,
		createHash("sha256")
			.update(readFileSync(join(root, p)))
			.digest("hex"),
	]),
);
const result = {
	upstreamOneKeyResult: null,
	old: summary(old),
	currentUnion: summary(union),
	currentMembers: ids.map((id, i) => ({ id, ...summary(sets[i]) })),
	totalSingleMass: total,
	provenance,
};
writeFileSync(`${out}/audit.json`, JSON.stringify(result, null, 2));
const lines = [
	"# 5.2 一键字历史与当前单字合同",
	"",
	"上游运动接口对少于两键输入返回 null（不支持），不是返回零耗时。二至四键表计按键之间的运动／错误风险；它没有从默认手位到首键的独立观测表。本机 6.1 的不足两键返回零与首键 120 ms 是后来扩展，不是 5.2 行为。",
	"",
	"v3 规范明确剔除 25 个固定一简；v4 继续把这些字列为直接提交覆盖，不放入补全成本分母；v5.2 继承原任务合同，只改五六码的错误风险延拓。score_completion_ckt_v4.js buildRows 在读音选路前按文本排除，故的／了的所有读音均不参与单字评分或其字符竞争桶。包含这些字的多字词仍参与词语轨。",
	"",
	`历史固定集合：${old}，${result.old.count} 字，占当前仓库原始单字正权重 ${result.old.percent.toFixed(4)}%。因此『5.2 即使纳入的了也更真实』的前提不成立：它没有纳入。`,
	"",
	`按八生产方案当前一键直出集合的并集冻结 ${union.size} 字（含 ;→的、/→了）：${[...union].join("")}。各方案统一排除同一批字，合计质量 ${result.currentUnion.mass}，占 ${result.currentUnion.percent.toFixed(4)}%；其余单字重新归一。这个集合按实际机制决定，不是任意 Top-N 高频截断，也不是把历史 25 字字面照搬到今天。`,
	"",
	"首键附加改为零，并且一键路径及其对应单字整体移出单字补全目标及字符竞争；不会把这些字成本记为零后继续混入分母。词语目标、四种 q、六槽分页、错误修正和家族双成员主分均值仍保留；经典分母须同政策重算。q 暂沿用冻结的四种词次比例，因此单字轨代表剩余字的条件成本，不声称成为整段真实输入耗时。",
	"",
	"先前单字兼读合并仍可能影响其余字，本改动只对齐一键直出豁免范围，不声称解决所有读音概率。最新重算见 output/ckt61-progressive/scores-v2/report.md。",
	"",
	...evidenceFiles.map((p) => `- ${join(root, p)}`),
	"",
];
writeFileSync(`${out}/report.md`, lines.join("\n"));
console.log(JSON.stringify(result));
