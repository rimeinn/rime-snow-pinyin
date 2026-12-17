import {
	shortcutPreference,
	shortcutScore,
	functionalTier,
} from "./lib/shortcut-preference";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { connectorShortcutPlan } from "./lib/connector-shortcuts";
import { rootPath } from "./lib/paths";

const directory = rootPath("output/connector-shortcuts");
mkdirSync(directory, { recursive: true });
const report: string[] = [
	"# 大写连接与各级简词联合分配",
	"",
	"按实际按键计：大写连接 S+Shift+键为三键，一至两码核心＋[ 为两至三键；确定单字追加 ] 叠字、核心追加 ;/ 尾字各只计一次触发键。SS+空格为三键，SSB 后由下一声母顶屏为三键；SSBB、三字简拼与三码 SBS+空格为四键。标准声韵词码及补辅保留，不声称这些四键简拼比标准四码省键。连接索引的默认选词同样要求通用资格与至少一千词频。",
	"",
	"更短路径优先，同成本先连接词，再补普通简词；唯一归属也包含三字及以上词。ABA 与混合 SBS 不安排人工首选归属，普通 ABA 二字词保留自然排序；标准路径仅对易记高频小名单让位。未分配的可用路径通常与已有归属共用候选，继续保留自然排序，不等于缺失音节或声辅辅空槽。分配是确定性的稀缺桶优先匹配，不声称全局最优或真实语料收益；个人学习与任意临时选字形成的路径不作全局穷举。",
	"",
	"|方案|短路径归属|多字连接词|多字普通简词|未分配的可用路径|逻辑表达|日常词|",
	"|---|---:|---:|---:|---:|---:|---:|",
];
for (const [schema, name] of [
	["snow_hedao", "冰雪鹤道"],
	["snow_hepin", "冰雪鹤拼"],
	["snow_huandao", "冰雪鹮道"],
]) {
	const ones = new Map<string, string>();
	const reserved = new Set<string>();
	let section = "";
	for (const line of readFileSync(
		rootPath(`${schema}.fixed.txt`),
		"utf8",
	).split(/\r?\n/u)) {
		if (line.startsWith("#")) {
			section = line.slice(1).trim();
			continue;
		}
		if (!line.includes("\t")) continue;
		const [code, value] = line.split("\t");
		if (code.length === 1) ones.set(code, value.split(" ")[0]);
		if (["单字", "字母"].includes(section)) reserved.add(code);
	}
	const plan = connectorShortcutPlan(schema, ones, reserved);
	const payload = {
		schema,
		covered: Object.fromEntries(plan.covered),
		selected: plan.selected.map((entry) => ({
			...entry,
			category: shortcutPreference(entry.word),
			functionalLabel: functionalTier(entry.word, entry.weight),
			score: shortcutScore(entry.word, entry.weight),
		})),
		empty: plan.empty,
		zeroGainSbs: plan.zeroGainSbs,
	};
	writeFileSync(
		`${directory}/${schema}.json`,
		JSON.stringify(payload, null, 2) + "\n",
	);
	report.push(
		`|${name}|${plan.selected.length}|${plan.selected.filter((entry) => entry.route === "connector" && [...entry.word].length > 2).length}|${plan.selected.filter((entry) => entry.route === "multi").length}|${plan.empty.length}|${plan.selected.filter((entry) => shortcutPreference(entry.word) === "logical").length}|${plan.selected.filter((entry) => shortcutPreference(entry.word) === "everyday").length}|`,
	);
	writeFileSync(
		`${directory}/${schema}.tsv`,
		"code\tword\tweight\troute\tphysicalKeys\tcategory\tscore\n" +
			plan.selected
				.map(
					(entry) =>
						`${entry.code}\t${entry.word}\t${entry.weight}\t${entry.route}\t${entry.cost}\t${shortcutPreference(entry.word)}\t${shortcutScore(entry.word, entry.weight)}`,
				)
				.join("\n") +
			"\n",
	);
	console.log(schema, plan.covered.size, plan.selected.length);
}
writeFileSync(`${directory}/report.md`, report.join("\n") + "\n");
