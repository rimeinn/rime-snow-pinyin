import { readFileSync, writeFileSync } from "node:fs";
import { rootPath } from "./lib/paths";

const audit = JSON.parse(
	readFileSync(rootPath("config/shengbi-shortcuts.json"), "utf8"),
) as {
	schemas: Record<
		string,
		{
			characters: Record<string, string>;
			words: Record<string, string>;
			fallbackCharacters: Record<string, string>;
			vacantWordCodes: string[];
		}
	>;
};
const groups = [
	["冰雪兰道", "snow_landao"],
	["冰雪兰拼", "snow_lanpin"],
	["冰雪键道", "snow_jiandao"],
	["冰雪三拼", "snow_sanpin"],
	["冰雪莲道", "snow_liandao"],
] as const;
const names: Record<string, string> = {
	snow_landao: "冰雪兰道",
	snow_lanpin: "冰雪兰拼",
	snow_jiandao: "冰雪键道",
	snow_sanpin: "冰雪三拼",
	snow_liandao: "冰雪莲道",
};
const lines = [
	"# 21×21 声辅字与声辅辅简词",
	"",
	"本页由 `bun scripts/generate-shengbi-doc.ts` 生成；逐码字词与排除依据见[机器审计](../config/shengbi-shortcuts.json)。",
	"",
	"八套双拼按当前布局独立选取一简，不以冰雪四拼或上一版固顶作为默认优先级。先通过通用字词资格，一简仅比较上游本读音的一字词权重，不加功能倍率；声笔系列频率仅作历史参考，不参与生产分配。一简与专用的／了入口先排除，之后安排105个声辅字。",
	"",
	"五套21×21统一按一简→声辅→普通声韵二码分配，较后层级不得抢占较前层级的字。道系声辅字取首位形辅，横竖撇点折对应v/i/u/o/a；拼系取本字实际一二三四声i/v/u/a，轻声o与点起笔竞争，缺调槽按同键首笔补齐。拼系仅在声辅槽之间按加权频率乘积联合去重，普通声韵二码随后独立补位。",
	"",
	"声辅同频按通常前置→自由位置（可前可后）→通常后置排序；位置依字音审阅，例如得dei3／de2／de5分别处理。达到一万字音权重后，前置取4倍，自由位置保留最多2倍的基础功能偏好，后置不加成；不足一万不加倍率，同分仍按位置排序。前置字可以胜过频率稍高的其他字，但不能压过任意大的频率差距。一简不参与这些倍率；声辅分配也不是对实际平均按键成本的最优证明。",
	"",
	"三套现行21×21先分声辅辅，再将剩余二字词分给声声SS及声声辅SSB。道系声辅辅取首字声母及末字前两形辅，拼系二字词取首字声母、末字声调及首笔。二字词优先，词典权重至少一千；达到一万后逻辑连接最多乘2，普通日常词最多乘1.25，广泛连接不是资格硬门槛。",
	"",
	"冰雪兰拼的声辅辅仍有空位时，允许通用三四字词按声₁调₂调₃补位，调键依本地一二三四轻ivuao重映射。的／了结尾项排除，避免与二三字词追加;/重复；多字词不能挤掉合格二字词、重复占码或绕过词频与通用资格。经典冰雪键道、冰雪三拼保留各自的二简先行、630二字词与编码规则，通用资格和有限功能偏好与其余六套一起修正，按经典实码重新分配。",
	"",
	"八套双拼不再因「数字＋单位／日期」可组合就自动授权固顶；「一次、四周、万分」按通用词义显式审阅。功能表达的资格与偏好共用一份[审阅数据](../scripts/lib/functional-vocabulary.ts)：前置搭配广泛的「似乎、与其、恐怕」等取得有限功能偏好，范围指代类「以上、以内、前者」只取普通日常偏好，避免挤走因果和条件表达。来源与取舍见[选词准则](fixed-vocabulary.md)。",
	"",
	"政治、动物分类、金融等领域专用词和专名不因局部词频高而获准固顶；普通自然词典与用户学习保留。单字使用上游本字本读音权重，功能偏好只作用于一简以外的简字路径；二字及多字词继续使用各自词典权重与有限偏好。分配分数不等于经过验证的实际输入概率。",
	"",
	"一简与声辅字在其他单字路径让出首选，原候选保留。SS/SSB/SBB的其他三键非标准入口回收重复简词，多字SBB也回收普通三声短入口；四码以上只让位并保留，标准四码二字词及其补辅保留。没有替代候选或触及100项扫描预算时保留候选，用户手动固顶可覆盖默认分配。",
	"",
	"动态短路径也可能输出三字及以上词；实际按键成本、连接索引、尾字键与自适应×是的边界见[短路径归属](shortcut-ownership.md)，不能仅由一简字推断x[的结果。",
	"",
	"普通简词不要求标准路径让位；少量经过审阅、稳定且高频的尾字或叠字入口可以作为例外，见[易记高频小名单](easy-shortcuts.md)。兰系与莲道的自适应×是保留学习，不据冷态结果作全局强避让。",
	"",
	"声辅字及声辅辅词都能由下一声母顶出；第二辅键细化声辅辅，不顶出声辅字。多字补位沿用相同顶功。生成器、固定表、唯一归属、提示与测试必须同步；真实候选与顶功仅通过GitHub Actions的两个librime版本验证。",
	"",
	"顶功模式下，冰雪兰道、冰雪莲道、冰雪键道的完整声辅辅只读取原生声母桶的前100项，保留固顶器的匹配、用户取消固顶及空位填充语义，避免继续穷举必被词长过滤丢弃的单字；回删到声辅或声母后恢复普通查询。冰雪兰拼与冰雪三拼的辅键在主输入中，仍按完整三码查询并在短片段出现时终止，避免遍历随后必被词长过滤丢弃的单字前缀。",
	"",
	"## 空间审计",
	"",
	"105个声辅字必须唯一且避让一简。525个声辅辅槽按通用资格、真实读音、最低频率与唯一归属选择；没有合格词则留空，不以填满率代替净节键收益。历史#630段名保留供读取器使用。",
	"",
	"| 方案 | 声辅单字 | 二字词 | 三四字词 | 声调笔单字 | 空置声辅辅 |",
	"| --- | ---: | ---: | ---: | ---: | ---: |",
	...Object.entries(audit.schemas).map(
		([schema, data]) =>
			`| ${names[schema]} | ${Object.keys(data.characters).length} | ${Object.values(data.words).filter((w) => [...w].length === 2).length} | ${Object.values(data.words).filter((w) => [...w].length > 2).length} | ${Object.keys(data.fallbackCharacters).length} | ${data.vacantWordCodes.length} |`,
	),
	"",
];
for (const [title, schema] of groups) {
	const tone = schema === "snow_lanpin" || schema === "snow_sanpin";
	lines.push(
		`## ${title}声辅字`,
		"",
		tone
			? "| 首码 | 二声 v | 一声 i | 三声 u | 轻声／点 o | 四声 a |"
			: "| 首码 | 形辅 v | 形辅 i | 形辅 u | 形辅 o | 形辅 a |",
		"| --- | --- | --- | --- | --- | --- |",
	);
	for (const first of [..."bpmfdtnlgkhjqxzcsrywe"].sort())
		lines.push(
			`| ${first} | ${[..."viuoa"].map((second) => audit.schemas[schema].characters[first + second]).join(" | ")} |`,
		);
	lines.push("");
}
lines.push(
	"## 生成与验证",
	"",
	"```powershell",
	"just shengbi",
	"just shengbi --check",
	"bun scripts/生成神韵固顶词.ts --check",
	"bun scripts/验证神韵双拼.ts",
	"bun run --cwd scripts test:corpus",
	"```",
	"",
	"本机仅运行静态、生成、语料及纯 Lua 检查。真实候选、顶功、标准四码不让位与缓冲组词由推送后的 GitHub Actions 在两个 librime 版本验证；不在本机运行 Mira。",
	"",
);
const output = lines.join("\n");
const path = rootPath("docs/shengbi.md");
if (process.argv.includes("--check")) {
	if (readFileSync(path, "utf8").replace(/\r\n/gu, "\n") !== output)
		throw new Error("docs/shengbi.md 未同步");
} else writeFileSync(path, output, "utf8");
