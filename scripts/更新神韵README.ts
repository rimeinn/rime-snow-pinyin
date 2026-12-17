import { readFileSync, writeFileSync } from "node:fs";
import { updateGiteeReadme } from "./generate-gitee-readme";
import {
	latestCurrentBenchmark,
	benchmarkSummaryLegend,
	renderCurrentOverview,
} from "./lib/current-layout-benchmark";
import { readmeBenchmarkRows } from "./lib/readme-benchmark-rows";
import { updateTonedReadmeDocumentation } from "./lib/toned-readme-documentation";
import {
	readHeatmapReport,
	updateBenchmarkHeatmapReadme,
} from "./lib/benchmark-heatmaps";
import { rootPath } from "./lib/paths";
import { localBenchmarkNotes } from "./lib/benchmark-metric-notes";
import { linkReadmeFiles, linkShenyunTerms } from "./lib/shenyun-markdown";
import { join } from "node:path";

const root = rootPath();
type ReadmeBenchmarkLanguage = "zh" | "en" | "zht";
// 局部文档更新不依赖固顶、键位图等其他生成任务的当前工作状态。
if (process.argv.includes("--benchmark-only")) {
	const file = rootPath("README.md");
	const source = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
	let count = 0;
	const prepared = source
		.replace(/^无调除首道外评星[^\n]*$/m, benchmarkSummaryLegend("zh"))
		.replace(
			/^Stars rank untoned layouts[^\n]*$/m,
			benchmarkSummaryLegend("en"),
		)
		.replace(/^無調除首道外評星[^\n]*$/m, benchmarkSummaryLegend("zht"));
	const output = localBenchmarkNotes(
		prepared.replace(
			/\| (指标|Metric|指標) \|[^\n]+\n[\s\S]*?(?=#### (?:完整测评报告|Complete benchmark reports|完整測評報告))/gu,
			(_match, header: string) => {
				count++;
				const language = { 指标: "zh", Metric: "en", 指標: "zht" }[
					header
				] as ReadmeBenchmarkLanguage;
				return (
					linkShenyunTerms(
						currentReadmeBenchmarkTable(language),
						language,
						"github",
					) + "\n\n"
				);
			},
		),
	);
	if (count !== 3) throw new Error(`预期三个语言表格，实际 ${count}`);
	if (process.argv.includes("--check")) {
		if (output !== source) throw new Error("README benchmark 表需要重新生成");
	} else if (output !== source) writeFileSync(file, output, "utf8");
	updateGiteeReadme(process.argv.includes("--check"));
	process.exit(0);
}
function currentReadmeBenchmarkTable(language: ReadmeBenchmarkLanguage) {
	const snapshot = latestCurrentBenchmark();
	if (!snapshot) throw new Error("缺少当前生产布局 benchmark");
	return renderCurrentOverview(snapshot, readmeBenchmarkRows, language);
}
function finalizeReadme(markdown: string) {
	let output = updateTonedReadmeDocumentation(markdown);
	output = updateBenchmarkHeatmapReadme(output, readHeatmapReport());
	output = linkReadmeFiles(output, "github");
	for (const language of ["zh", "en", "zht"] as const)
		output = linkShenyunTerms(output, language, "github");
	return localBenchmarkNotes(output);
}
type ActiveLayoutDocumentation = {
	initialMap: Record<string, string>;
	finalMap: Record<string, string>;
};

type ActiveLetterDocumentation = {
	letters: Array<{
		letter: string;
		code: string;
	}>;
};

type ActiveNumberDocumentation = {
	status: string;
	numbers: Array<{
		digit: string;
		han: string;
		shapeCode: string;
		toneCode: string;
		tonedShapeCode: string;
	}>;
};

const activeD3Layout = JSON.parse(
	readFileSync(join(root, "config", "shenyun-21x26-mapping.json"), "utf8"),
) as ActiveLayoutDocumentation;
const activeQzLayout = JSON.parse(
	readFileSync(join(root, "config", "shenyun-21x21-mapping.json"), "utf8"),
) as ActiveLayoutDocumentation;
const activeD3Letters = JSON.parse(
	readFileSync(
		join(root, "config", "shenyun-21x26-letter-buckets.json"),
		"utf8",
	),
) as ActiveLetterDocumentation;
const activeD3Numbers = JSON.parse(
	readFileSync(join(root, "config", "shenyun-21x26-number-codes.json"), "utf8"),
) as ActiveNumberDocumentation;

const fixedAliases = (filename: string) =>
	new Map(
		readFileSync(join(root, filename), "utf8")
			.split(/\r?\n/u)
			.filter((line) => line.includes("\t"))
			.map((line) => {
				const [code, candidates = ""] = line.split("\t", 2);
				return [code, candidates.split(" ")] as const;
			}),
	);

const qzJiandaoAliases = fixedAliases("snow_landao.fixed.txt");
const qzSanpinAliases = fixedAliases("snow_lanpin.fixed.txt");
const d3ShapeAliases = fixedAliases("snow_hedao.fixed.txt");
const d3ToneAliases = fixedAliases("snow_hepin.fixed.txt");

// 与运行时一致：同码后行覆盖前行；字母、数字入口中的固定汉字也计入。
const countFixedCharacters = (filename: string, length: number) =>
	[...fixedAliases(filename)].reduce(
		(sum, [code, candidates]) =>
			sum +
			(code.length === length
				? candidates.filter((text) => /^\p{Unified_Ideograph}$/u.test(text))
						.length
				: 0),
		0,
	);

const fixedSectionCounts = (filename: string) => {
	const counts = new Map<string, number>();
	let section = "";
	for (const line of readFileSync(join(root, filename), "utf8").split(
		/\r?\n/u,
	)) {
		const heading = line.match(/^# (.+)$/u)?.[1];
		if (heading) {
			section = heading;
			continue;
		}
		const code = line.split("\t", 1)[0];
		if (!section || !line.includes("\t") || !code) continue;
		const key = `${section}/${code.length}`;
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	return counts;
};

const countFixedRows = (
	counts: Map<string, number>,
	section: string,
	length: number,
) => counts.get(`${section}/${length}`) ?? 0;

const d3FixedCounts = fixedSectionCounts("snow_hedao.fixed.txt");
const d3ToneFixedCounts = fixedSectionCounts("snow_hepin.fixed.txt");
const qzJiandaoFixedCounts = fixedSectionCounts("snow_landao.fixed.txt");
const qzSanpinFixedCounts = fixedSectionCounts("snow_lanpin.fixed.txt");
const d3FirstCodes = countFixedRows(d3FixedCounts, "一级简码", 1);
const d3TwoKeyCharacters = countFixedCharacters("snow_hedao.fixed.txt", 2);
const d3ShapeTwoKeyWords = countFixedRows(d3FixedCounts, "二简词", 2);
const d3ToneTwoKeyWords = countFixedRows(d3ToneFixedCounts, "二简词", 2);
const d3ThreeKeyCharacters = countFixedCharacters("snow_hedao.fixed.txt", 3);
const huandaoThreeKeyCharacters = countFixedCharacters(
	"snow_huandao.fixed.txt",
	3,
);
const qzLandaoTwoKeyCharacters = countFixedCharacters(
	"snow_landao.fixed.txt",
	2,
);
const qzLanpinTwoKeyCharacters = countFixedCharacters(
	"snow_lanpin.fixed.txt",
	2,
);
const qzTwoKeyWords = countFixedRows(qzJiandaoFixedCounts, "二简词", 2);
const qzLandaoSsbWords = countFixedRows(qzJiandaoFixedCounts, "声声辅简词", 3);
const qzLanpinSsbWords = countFixedRows(qzSanpinFixedCounts, "声声辅简词", 3);
const qzTwoKeySixThirty = countFixedRows(qzJiandaoFixedCounts, "630", 2);
const qzLandaoThreeKeySixThirty = countFixedRows(
	qzJiandaoFixedCounts,
	"630",
	3,
);
const qzLanpinThreeKeySixThirty = countFixedRows(qzSanpinFixedCounts, "630", 3);
if (
	d3FirstCodes !== countFixedRows(d3ToneFixedCounts, "一级简码", 1) ||
	d3TwoKeyCharacters !== countFixedCharacters("snow_hepin.fixed.txt", 2) ||
	qzTwoKeyWords !== countFixedRows(qzSanpinFixedCounts, "二简词", 2) ||
	qzTwoKeySixThirty !== countFixedRows(qzSanpinFixedCounts, "630", 2)
)
	throw new Error("同键域两方案的简码／固顶空间不一致。");

const findAliasCode = (aliases: Map<string, string[]>, wanted: string) => {
	const entry = [...aliases].find(([, candidates]) =>
		candidates.includes(wanted),
	);
	if (!entry) throw new Error(`fixed 表缺少候选：${wanted}`);
	return entry[0];
};

function shortcutSummary(language: "zh" | "en" | "zht") {
	return {
		zh: `- 冰雪兰道、冰雪兰拼现含 ${qzLandaoTwoKeyCharacters}／${qzLanpinTwoKeyCharacters} 个二码单字、${qzTwoKeyWords} 个二简词、${qzLandaoSsbWords}／${qzLanpinSsbWords} 个声声辅简词，630 区均含 ${qzTwoKeySixThirty} 个声辅单字与 ${qzLandaoThreeKeySixThirty}／${qzLanpinThreeKeySixThirty} 个声辅辅简词；各路径简码字词完全去重、交集为空，空槽不强填。`,
		en: `- 冰雪兰道 and 冰雪兰拼 currently hold ${qzLandaoTwoKeyCharacters}/${qzLanpinTwoKeyCharacters} two-key characters, ${qzTwoKeyWords} two-key word abbreviations, and ${qzLandaoSsbWords}/${qzLanpinSsbWords} \`SSB\` word abbreviations; each 630 section comprises ${qzTwoKeySixThirty} single-character shortcuts and ${qzLandaoThreeKeySixThirty}/${qzLanpinThreeKeySixThirty} \`SBB\` word shortcuts, with strictly disjoint shortcut sets across all routes.`,
		zht: `- 冰雪兰道、冰雪兰拼現含 ${qzLandaoTwoKeyCharacters}／${qzLanpinTwoKeyCharacters} 個二碼單字、${qzTwoKeyWords} 個二簡詞、${qzLandaoSsbWords}／${qzLanpinSsbWords} 個聲聲輔簡詞，630 區均含 ${qzTwoKeySixThirty} 個聲輔單字與 ${qzLandaoThreeKeySixThirty}／${qzLanpinThreeKeySixThirty} 個聲輔輔簡詞；各路徑簡碼字詞完全去重、交集為空，空槽不強填。`,
	}[language];
}
function wordSummary21x26(language: "zh" | "en" | "zht") {
	return {
		zh: `- 冰雪鹤道、冰雪鹤拼的现行 fixed 表各含 ${d3FirstCodes} 个一级简码、${d3TwoKeyCharacters} 个二码单字、${d3ShapeTwoKeyWords}／${d3ToneTwoKeyWords} 个二简词和 26 个字母入口；二简词只占不与单字音节冲突的码位，两个方案没有 630 区。`,
		en: `- Each current 冰雪鹤道/冰雪鹤拼 fixed table contains ${d3FirstCodes} one-key abbreviations, ${d3TwoKeyCharacters} two-key characters, ${d3ShapeTwoKeyWords}/${d3ToneTwoKeyWords} two-key word abbreviations, and 26 letter entries. Word abbreviations use only codes that do not collide with single-character syllables; neither scheme has a 630 section.`,
		zht: `- 冰雪鶴道、冰雪鹤拼的現行 fixed 表各含 ${d3FirstCodes} 個一級簡碼、${d3TwoKeyCharacters} 個二碼單字、${d3ShapeTwoKeyWords}／${d3ToneTwoKeyWords} 個二簡詞和 26 個字母入口；二簡詞只占不與單字音節衝突的碼位，兩個方案沒有 630 區。`,
	}[language];
}

function shapeSummary21x26(language: "zh" | "en" | "zht") {
	const shape = d3ThreeKeyCharacters.toLocaleString("en-US");
	const tonedShape = huandaoThreeKeyCharacters.toLocaleString("en-US");
	return {
		zh: `- 冰雪鹤道另有 ${shape} 个三级单字固顶，冰雪鹮道另有 ${tonedShape} 个，均为两码主码加第一形辅，与短码固定单字不重复；先筛选通用字与当前读音权重门槛，再按有限偏好排序，四拼短码只作同分参考，见[选字原则](docs/fixed-candidates.md)。`,
		en: `- 冰雪鹤道 additionally fixes ${shape} characters at three keys, and 冰雪鹮道 fixes ${tonedShape}. Each uses the two-key main code plus the first shape auxiliary, without repeating shorter fixed characters. Selection applies the general-use character filter and a current-reading weight threshold, then limited preference scoring; 四拼 short codes only break ties; see the [selection policy](docs/fixed-candidates.md).`,
		zht: `- 冰雪鶴道另有 ${shape} 個三級單字固頂，冰雪鹮道另有 ${tonedShape} 個，均為兩碼主碼加第一形輔，與短碼固定單字不重複；先篩選通用字與目前讀音權重門檻，再按有限偏好排序，四拼短碼只作同分參考，見[選字原則](docs/fixed-candidates.md)。`,
	}[language];
}

// 局部短码修复只更新对应说明，避免连带改写冻结评测与英数字母文档。
if (process.argv.includes("--shortcuts-only")) {
	const path = rootPath("README.md");
	const source = readFileSync(path, "utf8").replaceAll("\r\n", "\n");
	let output = source;
	for (const [language, pattern] of [
		["zh", /^- 冰雪兰道、冰雪兰拼现含 [^\n]*$/mu],
		["en", /^- 冰雪兰道 and 冰雪兰拼 currently hold [^\n]*$/mu],
		["zht", /^- 冰雪兰道、冰雪兰拼現含 [^\n]*$/mu],
	] as const) {
		if (!pattern.test(output)) throw new Error(`缺少 ${language} 短码说明`);
		output = output.replace(pattern, () => shortcutSummary(language));
	}
	for (const [language, pattern] of [
		["zh", /^- 冰雪鹤道、冰雪鹤拼的现行 fixed 表各含 [^\n]*$/mu],
		["en", /^- Each current 冰雪鹤道\/冰雪鹤拼 fixed table contains [^\n]*$/mu],
		["zht", /^- 冰雪鶴道、冰雪鹤拼的現行 fixed 表各含 [^\n]*$/mu],
	] as const) {
		if (!pattern.test(output))
			throw new Error(`缺少 ${language} 21×26短码说明`);
		output = output.replace(pattern, () => wordSummary21x26(language));
	}
	for (const [language, pattern] of [
		["zh", /^- 冰雪鹤道另有 [^\n]*$/mu],
		["en", /^- 冰雪鹤道 additionally fixes [^\n]*$/mu],
		["zht", /^- 冰雪鶴道另有 [^\n]*$/mu],
	] as const) {
		if (!pattern.test(output))
			throw new Error(`缺少 ${language} 21×26三级简字说明`);
		output = output.replace(pattern, () => shapeSummary21x26(language));
	}

	if (process.argv.includes("--check")) {
		if (output !== source) throw new Error("README 短码数量未同步");
	} else if (output !== source) writeFileSync(path, output, "utf8");
	updateGiteeReadme(process.argv.includes("--check"));
	process.exit(0);
}

const d3LetterTable = (
	headers: [string, string, string],
	nativeFirst: string,
) => {
	const preservedFirst = (code: string) => {
		const shape = d3ShapeAliases.get(code),
			tone = d3ToneAliases.get(code);
		if (!shape?.[0] || shape[0] !== tone?.[0])
			throw new Error(`${code} 的两套字母入口首选不一致，应分列说明。`);
		return shape[0] === "∅" ? nativeFirst : shape[0];
	};
	const rows: string[][] = [];
	for (let index = 0; index < 13; index++) {
		const left = activeD3Letters.letters[index];
		const right = activeD3Letters.letters[index + 13];
		if (!left || !right) throw new Error("21×26 字母映射不是完整的 26 项。");
		rows.push([
			left.letter.toUpperCase(),
			`\`${left.code}\``,
			preservedFirst(left.code),
			right.letter.toUpperCase(),
			`\`${right.code}\``,
			preservedFirst(right.code),
		]);
	}
	return [
		`| ${headers.join(" | ")} | ${headers.join(" | ")} |`,
		"| --- | :---: | :---: | --- | :---: | :---: |",
		...rows.map((row) => `| ${row.join(" | ")} |`),
	].join("\n");
};

const d3NumberTable = (headers: [string, string, string]) =>
	[
		`| ${headers.join(" | ")} | 冰雪鹮道 |`,
		"| --- | :---: | :---: | :---: |",
		...activeD3Numbers.numbers.map(
			(number) =>
				`| ${number.han}／${number.digit} | \`${number.shapeCode}\` | \`${number.toneCode}\` | \`${number.tonedShapeCode}\` |`,
		),
	].join("\n");

const qzNumberTable = (headers: [string, string, string]) => {
	const han = [
		"零",
		"一",
		"二",
		"三",
		"四",
		"五",
		"六",
		"七",
		"八",
		"九",
		"十",
	];
	const digits = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"];
	return [
		`| ${headers.join(" | ")} |`,
		"| --- | :---: | :---: |",
		...digits.map(
			(digit, index) =>
				`| ${han[index]}／${digit} | \`${findAliasCode(qzJiandaoAliases, digit)}\` | \`${findAliasCode(qzSanpinAliases, digit)}\` |`,
		),
	].join("\n");
};

const mappingTable = (
	mapping: Record<string, string>,
	headers: [string, string],
) => {
	const entries = Object.entries(mapping);
	const rows: string[][] = [];
	for (let index = 0; index < entries.length; index += 3) {
		const row: string[] = [];
		for (const [source, key] of entries.slice(index, index + 3))
			row.push(`\`${source}\``, `\`${key}\``);
		while (row.length < 6) row.push("");
		rows.push(row);
	}
	return [
		`| ${headers.join(" | ")} | ${headers.join(" | ")} | ${headers.join(" | ")} |`,
		"| --- | :---: | --- | :---: | --- | :---: |",
		...rows.map((row) => `| ${row.join(" | ")} |`),
	].join("\n");
};

type LayoutDocumentationOrder = {
	letterHeading: string;
	rulesHeading: string;
	mappingHeading: string;
	pureHeatHeading: string;
	heatHeading: string;
};

function reorderLayoutDocumentation(
	markdown: string,
	layoutHeading: string,
	nextHeading: string,
	order: LayoutDocumentationOrder,
) {
	const start = markdown.indexOf(`${layoutHeading}\n`);
	const end = markdown.indexOf(
		`${nextHeading}\n`,
		start + layoutHeading.length,
	);
	if (start < 0 || end < 0)
		throw new Error(`README 缺少布局区间：${layoutHeading} → ${nextHeading}`);
	const section = markdown.slice(start, end);
	const letterStart = section.indexOf(order.letterHeading);
	const rulesStart = section.indexOf(order.rulesHeading);
	const mappingStart = section.indexOf(order.mappingHeading);
	const pureHeatStart = section.indexOf(order.pureHeatHeading);
	const heatStart = section.indexOf(order.heatHeading);
	if (
		letterStart < 0 ||
		rulesStart < 0 ||
		mappingStart < 0 ||
		pureHeatStart < 0 ||
		heatStart < 0 ||
		!(
			letterStart < rulesStart &&
			rulesStart < mappingStart &&
			mappingStart < pureHeatStart &&
			pureHeatStart < heatStart
		)
	)
		throw new Error(`README 布局子节结构异常：${layoutHeading}`);
	const prefix = section.slice(0, letterStart);
	const letter = section.slice(letterStart, rulesStart).trimEnd();
	const rules = section.slice(rulesStart, mappingStart).trimEnd();
	const mapping = section.slice(mappingStart, pureHeatStart).trimEnd();
	const pureHeat = section.slice(pureHeatStart, heatStart).trimEnd();
	const suffix = section.slice(heatStart);
	return `${markdown.slice(0, start)}${prefix}${mapping}\n\n${pureHeat}\n\n${rules}\n\n${letter}\n\n${markdown.slice(end)}`;
}

function replaceCurrentLayoutDocumentation(
	markdown: string,
	host: "github" | "gitee",
) {
	const benchmarkRoot =
		host === "gitee"
			? "https://gitee.com/xie-chenzhu/shuangpin-layout-benchmark/blob/main"
			: "https://github.com/more-14-different/shuangpin-layout-benchmark/blob/main";
	const d3Source = `${benchmarkRoot}/research/config/untoned-2126-final-m2-d2-cgx.json`;
	const qzSource = `${benchmarkRoot}/research/config/untoned-2121-wsx4-nv-qr-frontier.json`;
	const zhBenchmark = currentReadmeBenchmarkTable("zh");
	const enBenchmark = currentReadmeBenchmarkTable("en");
	const zhtBenchmark = currentReadmeBenchmarkTable("zht");
	const zhBenchmarkLegend = latestCurrentBenchmark()
		? benchmarkSummaryLegend("zh")
		: "";
	const enBenchmarkLegend = latestCurrentBenchmark()
		? benchmarkSummaryLegend("en")
		: "";
	const zhtBenchmarkLegend = latestCurrentBenchmark()
		? benchmarkSummaryLegend("zht")
		: "";
	const zh = `### FINAL_M2_D2_CGX 21×26 双拼

冰雪鹤道（\`snow_hedao\`）与冰雪鹤拼（\`snow_hepin\`）现共用 [FINAL_M2_D2_CGX 21×26 布局](${d3Source})，仓库标识为 \`FINAL_M2_D2_CGX\`，来源冻结、迁移审计与验证步骤见 [FINAL_M2_D2_CGX 布局说明](docs/hedao.md)。布局在 Common399 上无音节重码，M-R2 \`40\`，全声母／字母声母／传统声母／韵母乱序度 A/I/D/V \`7/4/2/2\`；按 21×26 原生四码封顶、跨词长联合候选池与 \`soft-page-fill-v2\` 计分，方案专属稳健结果为 CKT v5.1 \`9.10183758460684\`、CKT v5.2 \`9.105623130577985\`、CKT 6.1 v7 \`8.81458596404546\`。

五辅语义保持“折横撇竖点→\`AEUIO\`、一二三四轻→\`IEUAO\`”，按形义序观察声调仍为 \`42310\`。冰雪鹤道的二／三／四字词形辅序为 \`12/12/24\`，冰雪鹤拼的调辅序为 \`21/12/21\`；记号表示从各字位依次取辅码，运行规则以方案文件为准。

#### 英数入口

两个 21×26 方案共用同一套字母入口。21 个辅音字母通常使用“字母原键 + \`n\`”，其中 \`D/X/Y\` 分别使用 \`db/xk/yj\`；五个元音字母使用 \`x\` 载体。入口只借用已有汉字候选的占用桶，不消耗空码；原汉字保持首选，大写、小写字母固定为第 2、3 候选。下表的「保留首选」读取当前两份 fixed 表；「原生首选」表示 ∅ 占位，由原生候选填充，不将历史词频快照中的某个字固定为当前首选。字母映射与历史桶审计见 [字母桶配置](config/shenyun-21x26-letter-buckets.json)。

${d3LetterTable(["字母", "输入码", "保留首选"], "原生首选")}

三套 21×26 方案的 0～10 数字固顶别名均已启用。优先复用对应汉字数字已有的最短固顶码；没有三码以内固顶时，使用该字的主码加第一形辅／调辅。已有汉字首选与字母第 2、3 位保持不变，数字追加在其后；不占用声声空桶。

${d3NumberTable(["数字", "冰雪鹤道", "冰雪鹤拼"])}

字母和数字均不侵占 \`ABA\` 的 \`21×5×21=2205\` 个状态，既有 \`AAB\`、\`AAAB\` 路由也保持不变。

三套 21×26 方案共用 [SBS 声辅声混合入口](docs/sbs.md)：二字词按「声₁韵₁声₂」在三码即可选词；三字词按「声₁辅₂声₃」进入，辅序统一为 \`2123\`；第四键为声母时转入四字词「声₁辅₂声₃声₄」，辅序统一为 \`214\`。新增词语与相同输入的二字词混排，最多六码；重复字位取下一形辅，冰雪鹤拼则在声调后取首笔。标准入口继续沿用原辅序。

#### 声韵编码规则

声母及零声母载体使用下列首键：

${mappingTable(activeD3Layout.initialMap, ["声母／载体", "首键"])}

韵母使用下列次键；\`v/van/ve/vn\` 表示 ü 系：

${mappingTable(activeD3Layout.finalMap, ["韵母", "次键"])}

- Common399 的 399 个音节全部拥有唯一双拼码；静态 21×26 键域有 147 个空码。按当前系统词典的实际占用口径运行时有 142 个 \`AU\` 空码，其中 132 个为 \`AA\`、10 个为 \`AB\`。
- 单字主码为 \`AU\`。继续输入声母可进入 \`AUA/AAA\` 等词语路由，辅码只在相应阶段追加；二／三／四字词的方案专属辅序以上文 \`12/12/24\` 与 \`21/12/21\` 为准。
- 冰雪鹤道的形辅键为 \`A/E/U/I/O = 折/横/撇/竖/点\`；冰雪鹤拼的调辅键为 \`I/E/U/A/O = 一/二/三/四/轻\`。空码补字只查询系统词典，不受个人词频影响。

**声母—韵母映射**

![FINAL_M2_D2_CGX 21×26 双拼声韵键盘图](docs/shenyun-final-m2-d2-cgx-keyboard.svg)

**日常八场景文稿纯双拼键频图（含标点）**

![FINAL_M2_D2_CGX 21×26 双拼纯双拼键频图](docs/shenyun-final-m2-d2-cgx-keyboard-heat.svg)

键频图由 benchmark 页面内置的 \`r9MacroHeat\` 从现行布局直接导出，使用 2149 击键的日常八场景文稿，只统计纯双拼与文稿标点，不含五辅键、空格和选重。

**十一场景 5500 字最优路径全按键键频**



当前布局的实际按键与逐场景回放见下方 5500 字评测。

### 10aaf1dda23f 21×21 双拼

冰雪兰道（\`snow_landao\`）与冰雪兰拼（\`snow_lanpin\`）现共用 [10aaf1dda23f 21×21 布局](${qzSource})，仓库标识为 \`10aaf1dda23f\`，来源冻结、迁移审计与验证步骤见 [10aaf1dda23f 布局说明](docs/landao.md)。布局沿用与冰雪莲道同源的 WSX4 声母底盘，指标为 M-R2 \`41\`、全声母／字母声母／传统声母／韵母乱序度 A/I/D/V \`5/2/2/5\`；按传统 21×21 原生路由与方案专属稳健辅序计分，CKT v5.1 \`9.578674234023433\`、CKT v5.2 \`9.579657693775648\`、CKT 6.1 v7 \`9.48758658795866\`。

五辅语义保持「折横撇竖点→\`AVUIO\`、一二三四轻→\`IVUAO\`」，按形义序观察声调同为 \`42310\`。冰雪兰道的二／三／四字词形辅序为 \`12/231/23\`，冰雪兰拼的调辅序为 \`12/213/21\`；三字词保留完整三辅键路由，二字词与四字词共享四码主码候选竞争池。

#### 英数入口

冰雪兰道与冰雪兰拼共用字母基码：21 个辅音字母使用“字母原键 + \`c\`”，五个元音使用 \`A=xw、I=xl、O=xd、U=xh、V=xg\`。冰雪兰道直接使用基码，原汉字保持首选，大写、小写字母为第 2、3 候选；冰雪兰拼在基码后追加轻声键 \`o\`，大写、小写字母为第 1、2 候选。即使字母码与真实音节重合，固定候选顺序也保持不变。

数字与对应汉字共用码位；存在汉字候选时数字追加在其后，不占用额外空码。

${qzNumberTable(["数字", "冰雪兰道", "冰雪兰拼"])}

#### 声韵编码规则

声母及零声母载体使用下列首键：

${mappingTable(activeQzLayout.initialMap, ["声母／载体", "首键"])}

韵母使用下列次键；\`v/van/ve/vn\` 表示 ü 系：

${mappingTable(activeQzLayout.finalMap, ["韵母", "次键"])}

- Common399 形成 355 个唯一码和 43 个重码桶（含三音节桶 \`CL\`），静态键域有 86 个空码；按当前系统词典的实际占用口径运行时有 83 个 \`AA\` 空码，包含保留码 \`qz\`、\`zq\`。
- 冰雪兰道使用形辅键 \`A/V/U/I/O = 折/横/撇/竖/点\`，冰雪兰拼使用调辅键 \`I/V/U/A/O = 一/二/三/四/轻\`；\`j/q/x\` 后的 ü 系按 \`v/van/ve/vn\` 统一编码。
- 两个方案均启用 105 个声辅单字与 \`SS/SSB/SBB\` 联合唯一去重简词（空槽不强填，各路径三键内简码字词交集为空）；大写补韵、动态空桶和多字词辅码按各方案文件中的现行规则运行。

**声母—韵母映射**

![10aaf1dda23f 21×21 双拼声韵键盘图](docs/shenyun-10aaf1dda23f-keyboard.svg)

**日常八场景文稿纯双拼键频图（含标点）**

![10aaf1dda23f 21×21 双拼纯双拼键频图](docs/shenyun-10aaf1dda23f-keyboard-heat.svg)

键频图由 benchmark 页面内置的 \`r9MacroHeat\` 从现行布局直接导出，使用 2149 击键的日常八场景文稿，只统计纯双拼与文稿标点，不含五辅键、空格和选重。

**十一场景 5500 字最优路径全按键键频**



当前布局的实际按键与逐场景回放见下方 5500 字评测。

### 固顶、空桶与逐级简码

普通声辅辅、声声、声声辅简词保留标准二字词路径的首选资格；ABA 沿用词频、学习和动态后置，不额外安排人工首选归属。仅少量高频、易记且输出稳定的标点快捷入口可以跨路径让位，逐码清单见[易记入口](docs/easy-shortcuts.md)，规则边界见[短路径归属](docs/shortcut-ownership.md)。

${wordSummary21x26("zh")}
- 冰雪鹤道另有 ${d3ThreeKeyCharacters.toLocaleString("en-US")} 个三级单字固顶，冰雪鹮道另有 ${huandaoThreeKeyCharacters.toLocaleString("en-US")} 个，均为两码主码加第一形辅，与短码固定单字不重复；先筛选通用字与当前读音权重门槛，再按有限偏好排序，四拼短码只作同分参考，见[选字原则](docs/fixed-candidates.md)。
${shortcutSummary("zh")}
- 冰雪兰道、冰雪兰拼及对应经典方案的大写字母用于三字及以上简拼补韵：前三字可写成 \`A[U]A[U]A[U]\`，第四字起只取声母；已有四个小写声母后，大写字母恢复为下一字声母。

<a id="current-benchmark"></a>

### 现行双拼与原键道 S005、首道 B04 benchmark

下表使用当前四份生产布局的冻结数据，并以原键道 S005、首道 B04 作为外部参照。

${zhBenchmarkLegend}

${zhBenchmark}

#### 完整测评报告

当前生产布局与外部基线的可复算比较见 [当前布局比较报告](reports/shenyun-comparison.md)。

当前测评：[5500 字十二方案真实按键复测](reports/5500字_当前生产方案复测.md)（含按均键排序的完整统计表与提速验证）、[复测原始 JSON](reports/5500字_当前生产方案复测.json)。历史资料：[5500 字图集与场景回放](reports/十一场景_5500字_当前十二方案对比评测.md)、[原 5000 字十二方案](reports/十篇五百字_当前十二方案最优切分及字词比率报告.md)。


`;
	const en = `### FINAL_M2_D2_CGX 21×26 double pinyin

冰雪鹤道 (\`snow_hedao\`) and 冰雪鹤拼 (\`snow_hepin\`) now share the [FINAL_M2_D2_CGX 21×26 layout](${d3Source}), identified in this repository as \`FINAL_M2_D2_CGX\`. It has no Common399 syllable collisions, M-R2 \`40\`, and all/written/traditional-initial/final disorder A/I/D/V \`7/4/2/2\`. Under the native 21×26 four-code-top contract, cross-length candidate pool, and \`soft-page-fill-v2\`, its scheme-specific robust score is CKT v5.1 \`9.10183758460684\`, CKT v5.2 \`9.105623130577985\`, and CKT 6.1 v7 \`8.81458596404546\`.

The five auxiliary semantics remain bend/horizontal/left-falling/vertical/dot→\`AEUIO\` and tones 1/2/3/4/neutral→\`IEUAO\`, yielding \`42310\` in shape-meaning order. 冰雪鹤道 uses shape order \`12/12/24\` and 冰雪鹤拼 uses tone order \`21/12/21\` for two-/three-/four-character words.

#### Letter and number entry

Both 21×26 schemes share one letter-entry map. The 21 consonant letters normally use their own key plus \`n\`; \`D/X/Y\` instead use \`db/xk/yj\`. The five vowels use the \`x\` carrier. These entries reuse occupied Han-character buckets and consume no vacant codes: the existing Han candidate stays first, with uppercase and lowercase in positions 2 and 3. The preserved first candidate below comes from the current fixed tables. Native first candidate denotes the ∅ placeholder, filled by the native candidate rather than a fixed character from a historical frequency snapshot. Letter mappings and historical bucket audits are in the [letter-bucket configuration](config/shenyun-21x26-letter-buckets.json).

${d3LetterTable(["Letter", "Input", "Preserved first"], "Native first candidate")}

All three 21×26 schemes enable fixed numeral aliases from 0 through 10. They reuse the corresponding Han numeral’s shortest fixed code, or its main code plus the first shape or tone auxiliary when no fixed code of at most three keys exists. Existing Han first choices and letter positions 2 and 3 stay in place; digits follow them. No vacant initial-pair bucket is consumed.

${d3NumberTable(["Number", "冰雪鹤道", "冰雪鹤拼"])}

Neither the letters nor the numbers consume the \`21×5×21=2205\` \`ABA\` states; the existing \`AAB\` and \`AAAB\` routes are also preserved.

All three 21×26 schemes share the [SBS mixed entry](docs/sbs.md): two-character words can be selected after the first full syllable and the second initial; three-character words use first initial, second-character auxiliary, third initial, with auxiliary order \`2123\`. A fourth initial switches to four-character words with order \`214\`. These candidates compete with two-character words at the same input, up to six keys. Repeated character positions take the next shape auxiliary, or the first stroke after the tone in 冰雪鹤拼. Standard routes retain their own auxiliary orders.

#### Initial and final coding rules

Initials and zero-initial carriers use these first keys:

${mappingTable(activeD3Layout.initialMap, ["Initial/carrier", "First key"])}

Finals use these second keys; \`v/van/ve/vn\` denote the ü series:

${mappingTable(activeD3Layout.finalMap, ["Final", "Second key"])}

- All 399 Common399 syllables have unique double-pinyin codes. The static 21×26 domain has 147 vacant codes; under the current system-dictionary occupancy rule, 142 \`AU\` codes are vacant at runtime, comprising 132 \`AA\` and 10 \`AB\` codes.
- A single-character main code is \`AU\`. Further initials enter word routes such as \`AUA/AAA\`, and auxiliaries are appended only at the applicable stage; the scheme-specific two-/three-/four-character orders are \`12/12/24\` and \`21/12/21\` above.
- 冰雪鹤道 maps shape auxiliaries as \`A/E/U/I/O = bend/horizontal/left-falling/vertical/dot\`; 冰雪鹤拼 maps tone auxiliaries as \`I/E/U/A/O = 1/2/3/4/neutral\`. Vacant-code fallback queries system dictionaries only and is unaffected by personal frequency.

**Initial–final mapping**

![FINAL_M2_D2_CGX 21×26 initial/final keyboard map](docs/shenyun-final-m2-d2-cgx-keyboard.svg)

**Pure-double-pinyin key-frequency map over the daily eight-scenario corpus (punctuation included)**

![FINAL_M2_D2_CGX 21×26 pure-double-pinyin key-frequency map](docs/shenyun-final-m2-d2-cgx-keyboard-heat.svg)

The map is exported directly from the current layout through the benchmark page's built-in \`r9MacroHeat\`. It uses the 2,149-keystroke daily eight-scenario corpus and includes only double-pinyin keys and corpus punctuation, excluding auxiliaries, spaces, and candidate selection.

**Eleven-scenario optimal-path all-key frequency over 5,500 characters**

![RC26-39a5bfdc045342cd 21×26 optimal-path all-key frequency map over 5,500 Chinese characters](docs/shenyun-rc26-5500-keyboard-heat.svg)

Current 5,500-character replays and all-key frequencies are linked below.

### 10aaf1dda23f 21×21 double pinyin

冰雪兰道 (\`snow_landao\`) and 冰雪兰拼 (\`snow_lanpin\`) now share the [10aaf1dda23f 21×21 layout](${qzSource}), identified as \`10aaf1dda23f\`. It shares the WSX4 initial base with 冰雪莲道, with M-R2 \`41\` and all/written/traditional-initial/final disorder A/I/D/V \`5/2/2/5\`; its traditional native 21×21 routing with scheme-specific robust auxiliary orders scores CKT v5.1 \`9.578674234023433\`, CKT v5.2 \`9.579657693775648\`, and CKT 6.1 v7 \`9.48758658795866\`.

The five auxiliary semantics remain bend/horizontal/left-falling/vertical/dot→\`AVUIO\` and tones 1/2/3/4/neutral→\`IVUAO\`, again yielding \`42310\`. 冰雪兰道 uses shape order \`12/231/23\`, while 冰雪兰拼 uses tone order \`12/213/21\`; three-character words retain the complete three-auxiliary route.

#### Letter and number entry

冰雪兰道 and 冰雪兰拼 share the same letter base codes. The 21 consonants use their own key plus \`c\`; the five vowels use \`A=xw, I=xl, O=xd, U=xh, V=xg\`. 冰雪兰道 uses each base code directly, keeping the original Han candidate first and uppercase/lowercase in positions 2/3. 冰雪兰拼 appends neutral-tone key \`o\`, with uppercase/lowercase in positions 1/2. The fixed order remains intact even when a letter code overlaps a real syllable.

Numbers share the codes of their corresponding Han numerals. When Han candidates exist, the digit follows them instead of consuming a separate vacant code.

${qzNumberTable(["Number", "冰雪兰道", "冰雪兰拼"])}

#### Initial and final coding rules

Initials and zero-initial carriers use these first keys:

${mappingTable(activeQzLayout.initialMap, ["Initial/carrier", "First key"])}

Finals use these second keys; \`v/van/ve/vn\` denote the ü series:

${mappingTable(activeQzLayout.finalMap, ["Final", "Second key"])}

- Common399 forms 355 unique codes and 43 collision buckets (including the 3-way \`CL\` bucket). The static domain has 86 vacant codes; the current system-dictionary occupancy rule leaves 83 runtime-vacant \`AA\` codes, including reserved \`qz\` and \`zq\`.
- 冰雪兰道 maps shape auxiliaries as \`A/V/U/I/O = bend/horizontal/left-falling/vertical/dot\`; 冰雪兰拼 maps tone auxiliaries as \`I/V/U/A/O = 1/2/3/4/neutral\`. The ü series after \`j/q/x\` is normalized to \`v/van/ve/vn\`.
- Both schemes use 105 single-character initial+auxiliary shortcuts and jointly deduplicated \`SS/SSB/SBB\` two-character shortcuts with zero overlap across shortcut routes (vacant slots are left empty rather than force-filled). Uppercase final completion, dynamic vacant buckets, and multi-character auxiliary routes follow the current rules in each schema.

**Initial–final mapping**

![10aaf1dda23f 21×21 initial/final keyboard map](docs/shenyun-10aaf1dda23f-keyboard.svg)

**Pure-double-pinyin key-frequency map over the daily eight-scenario corpus (punctuation included)**

![10aaf1dda23f 21×21 pure-double-pinyin key-frequency map](docs/shenyun-10aaf1dda23f-keyboard-heat.svg)

The map is exported directly from the current layout through the benchmark page's built-in \`r9MacroHeat\`. It uses the 2,149-keystroke daily eight-scenario corpus and includes only double-pinyin keys and corpus punctuation, excluding auxiliaries, spaces, and candidate selection.

**Eleven-scenario optimal-path all-key frequency over 5,500 characters**

Current 5,500-character replays and all-key frequencies are linked below.

### Fixed candidates, vacant buckets, and staged abbreviations

${wordSummary21x26("en")}
- 冰雪鹤道 additionally fixes ${d3ThreeKeyCharacters.toLocaleString("en-US")} characters at three keys, and 冰雪鹮道 fixes ${huandaoThreeKeyCharacters.toLocaleString("en-US")}. Each uses the two-key main code plus the first shape auxiliary, without repeating shorter fixed characters. Selection applies the general-use character filter and a current-reading weight threshold, then limited preference scoring; 四拼 short codes only break ties; see the [selection policy](docs/fixed-candidates.md).
${shortcutSummary("en")}
- In 冰雪兰道, 冰雪兰拼, and their classic counterparts, uppercase letters complete finals only in three-or-more-character jianpin: the first three characters may use \`A[U]A[U]A[U]\`, later characters use initials only, and uppercase reverts to a following initial after four lowercase initials.

### Current double-pinyin layouts versus KeyTao S005 and Shoudao B04

This table uses frozen data for the four current production layouts, with KeyTao S005 and Shoudao B04 as external controls.

${enBenchmarkLegend}

${enBenchmark}

#### Complete benchmark reports

Reproducible current production layout comparisons and external controls are in the [current layout report](reports/shenyun-comparison.md).


`;
	const zht = `### FINAL_M2_D2_CGX 21×26 雙拼

冰雪鶴道（\`snow_hedao\`）與冰雪鹤拼（\`snow_hepin\`）現共用 [FINAL_M2_D2_CGX 21×26 布局](${d3Source})，倉庫標識為 \`FINAL_M2_D2_CGX\`。布局在 Common399 上無音節重碼，M-R2 \`40\`，全聲母／字母聲母／傳統聲母／韻母亂序度 A/I/D/V \`7/4/2/2\`；按 21×26 原生四碼封頂、跨詞長聯合候選池與 \`soft-page-fill-v2\` 計分，方案專屬穩健結果為 CKT v5.1 \`9.10183758460684\`、CKT v5.2 \`9.105623130577985\`、CKT 6.1 v7 \`8.81458596404546\`。

五輔語義保持「折橫撇豎點→\`AEUIO\`、一二三四輕→\`IEUAO\`」，按形義序觀察聲調仍為 \`42310\`。冰雪鶴道的二／三／四字詞形輔序為 \`12/12/24\`，冰雪鹤拼的調輔序為 \`21/12/21\`。

#### 英數入口

兩個 21×26 方案共用同一套字母入口。21 個輔音字母通常使用「字母原鍵 + \`n\`」，其中 \`D/X/Y\` 分別使用 \`db/xk/yj\`；五個母音字母使用 \`x\` 載體。入口只借用已有漢字候選的占用桶，不消耗空碼；原漢字保持首選，大寫、小寫字母固定為第 2、3 候選。下表的「保留首選」讀取目前兩份 fixed 表；「原生首選」表示 ∅ 占位，由原生候選填充，不將歷史詞頻快照中的某個字固定為目前首選。字母映射與歷史桶稽核見[字母桶設定](config/shenyun-21x26-letter-buckets.json)。

${d3LetterTable(["字母", "輸入碼", "保留首選"], "原生首選")}

三套 21×26 方案的 0～10 數字固頂別名均已啟用。優先重用對應漢字數字已有的最短固頂碼；沒有三碼以內固頂時，使用該字的主碼加第一形輔／調輔。已有漢字首選與字母第 2、3 位保持不變，數字追加在其後；不占用聲聲空桶。

${d3NumberTable(["數字", "冰雪鶴道", "冰雪鹤拼"])}

字母和數字均不侵占 \`ABA\` 的 \`21×5×21=2205\` 個狀態，既有 \`AAB\`、\`AAAB\` 路由也保持不變。

三套 21×26 方案共用 [SBS 聲輔聲混合入口](docs/sbs.md)：二字詞按「聲₁韻₁聲₂」在三碼即可選詞；三字詞按「聲₁輔₂聲₃」進入，輔序統一為 \`2123\`；第四鍵為聲母時轉入四字詞「聲₁輔₂聲₃聲₄」，輔序統一為 \`214\`。新增詞語與相同輸入的二字詞混排，最多六碼；重複字位取下一形輔，冰雪鹤拼則在聲調後取首筆。標準入口繼續沿用原輔序。

#### 聲韻編碼規則

聲母及零聲母載體使用下列首鍵：

${mappingTable(activeD3Layout.initialMap, ["聲母／載體", "首鍵"])}

韻母使用下列次鍵；\`v/van/ve/vn\` 表示 ü 系：

${mappingTable(activeD3Layout.finalMap, ["韻母", "次鍵"])}

- Common399 的 399 個音節全部擁有唯一雙拼碼；靜態 21×26 鍵域有 147 個空碼。按目前系統詞典的實際占用口徑執行時有 142 個 \`AU\` 空碼，其中 132 個為 \`AA\`、10 個為 \`AB\`。
- 單字主碼為 \`AU\`。繼續輸入聲母可進入 \`AUA/AAA\` 等詞語路由，輔碼只在相應階段追加；二／三／四字詞的方案專屬輔序以上文 \`12/12/24\` 與 \`21/12/21\` 為準。
- 冰雪鶴道的形輔鍵為 \`A/E/U/I/O = 折/橫/撇/豎/點\`；冰雪鹤拼的調輔鍵為 \`I/E/U/A/O = 一/二/三/四/輕\`。空碼補字只查詢系統詞典，不受個人詞頻影響。

**聲母—韻母映射**

![FINAL_M2_D2_CGX 21×26 雙拼聲韻鍵盤圖](docs/shenyun-final-m2-d2-cgx-keyboard.svg)

**日常八場景文稿純雙拼鍵頻圖（含標點）**

![FINAL_M2_D2_CGX 21×26 雙拼純雙拼鍵頻圖](docs/shenyun-final-m2-d2-cgx-keyboard-heat.svg)

鍵頻圖由 benchmark 頁面內建的 \`r9MacroHeat\` 從現行布局直接匯出，使用 2149 擊鍵的日常八場景文稿，只統計純雙拼與文稿標點，不含五輔鍵、空格及選重。

**十一場景 5500 字最佳路徑全按鍵鍵頻**



目前布局的實際按鍵與逐場景回放見下方 5500 字評測。

### 10aaf1dda23f 21×21 雙拼

冰雪兰道（\`snow_landao\`）與冰雪兰拼（\`snow_lanpin\`）現共用 [10aaf1dda23f 21×21 布局](${qzSource})，倉庫標識為 \`10aaf1dda23f\`。布局沿用與冰雪蓮道同源的 WSX4 聲母底盤，指標為 M-R2 \`41\`、全聲母／字母聲母／傳統聲母／韻母亂序度 A/I/D/V \`5/2/2/5\`；按傳統 21×21 原生路由與方案專屬穩健輔序計分，CKT v5.1 \`9.578674234023433\`、CKT v5.2 \`9.579657693775648\`、CKT 6.1 v7 \`9.48758658795866\`。

五輔語義保持「折橫撇豎點→\`AVUIO\`、一二三四輕→\`IVUAO\`」，按形義序觀察聲調同為 \`42310\`。冰雪兰道的二／三／四字詞形輔序為 \`12/231/23\`，冰雪兰拼的調輔序為 \`12/213/21\`；三字詞保留完整三輔鍵路由。

#### 英數入口

冰雪兰道與冰雪兰拼共用字母基碼：21 個輔音字母使用「字母原鍵 + \`c\`」，五個母音使用 \`A=xw、I=xl、O=xd、U=xh、V=xg\`。冰雪兰道直接使用基碼，原漢字保持首選，大寫、小寫字母為第 2、3 候選；冰雪兰拼在基碼後追加輕聲鍵 \`o\`，大寫、小寫字母為第 1、2 候選。即使字母碼與真實音節重合，固定候選順序也保持不變。

數字與對應漢字共用碼位；存在漢字候選時數字追加在其後，不占用額外空碼。

${qzNumberTable(["數字", "冰雪兰道", "冰雪兰拼"])}

#### 聲韻編碼規則

聲母及零聲母載體使用下列首鍵：

${mappingTable(activeQzLayout.initialMap, ["聲母／載體", "首鍵"])}

韻母使用下列次鍵；\`v/van/ve/vn\` 表示 ü 系：

${mappingTable(activeQzLayout.finalMap, ["韻母", "次鍵"])}

- Common399 形成 355 個唯一碼和 43 個重碼桶（含三音節桶 \`CL\`），靜態鍵域有 86 個空碼；按目前系統詞典的實際占用口徑執行時有 83 個 \`AA\` 空碼，包含保留碼 \`qz\`、\`zq\`。
- 冰雪兰道使用形輔鍵 \`A/V/U/I/O = 折/橫/撇/豎/點\`，冰雪兰拼使用調輔鍵 \`I/V/U/A/O = 一/二/三/四/輕\`；\`j/q/x\` 後的 ü 系按 \`v/van/ve/vn\` 統一編碼。
- 兩個方案均啟用 105 個聲輔單字與 \`SS/SSB/SBB\` 聯合唯一去重簡詞（空槽不強填，各路徑三鍵內簡碼字詞交集為空）；大寫補韻、動態空桶和多字詞輔碼按各方案檔案中的現行規則執行。

**聲母—韻母映射**

![10aaf1dda23f 21×21 雙拼聲韻鍵盤圖](docs/shenyun-10aaf1dda23f-keyboard.svg)

**日常八場景文稿純雙拼鍵頻圖（含標點）**

![10aaf1dda23f 21×21 雙拼純雙拼鍵頻圖](docs/shenyun-10aaf1dda23f-keyboard-heat.svg)

鍵頻圖由 benchmark 頁面內建的 \`r9MacroHeat\` 從現行布局直接匯出，使用 2149 擊鍵的日常八場景文稿，只統計純雙拼與文稿標點，不含五輔鍵、空格及選重。

**十一場景 5500 字最佳路徑全按鍵鍵頻**



目前布局的實際按鍵與逐場景回放見下方 5500 字評測。

### 固頂、空桶與逐級簡碼

${wordSummary21x26("zht")}
- 冰雪鶴道另有 ${d3ThreeKeyCharacters.toLocaleString("en-US")} 個三級單字固頂，冰雪鹮道另有 ${huandaoThreeKeyCharacters.toLocaleString("en-US")} 個，均為兩碼主碼加第一形輔，與短碼固定單字不重複；先篩選通用字與目前讀音權重門檻，再按有限偏好排序，四拼短碼只作同分參考，見[選字原則](docs/fixed-candidates.md)。
${shortcutSummary("zht")}
- 冰雪兰道、冰雪兰拼及對應經典方案的大寫字母用於三字及以上簡拼補韻：前三字可寫成 \`A[U]A[U]A[U]\`，第四字起只取聲母；已有四個小寫聲母後，大寫字母恢復為下一字聲母。

### 現行雙拼與原鍵道 S005、首道 B04 benchmark

下表使用目前四份生產布局的凍結資料，並以原鍵道 S005、首道 B04 作為外部參照。

${zhtBenchmarkLegend}

${zhtBenchmark}

#### 完整測評報告

目前生產布局與外部基線的可複算比較見[目前布局比較報告](reports/shenyun-comparison.md)。


`;
	let replaced = markdown
		.replace(
			/^### (?:RC26-39a5bfdc045342cd|FINAL_M2_D2_CGX) 21×26 双拼\n[\s\S]*?(?=^### (?:英数编码补充|快捷键)$)/mu,
			zh,
		)
		.replace(
			/^### (?:RC26-39a5bfdc045342cd|FINAL_M2_D2_CGX) 21×26 double pinyin\n[\s\S]*?(?=^### Reports and audits$)/mu,
			en,
		)
		.replace(
			/^### (?:RC26-39a5bfdc045342cd|FINAL_M2_D2_CGX) 21×26 雙拼\n[\s\S]*?(?=^### 研究報告與稽核資料$)/mu,
			zht,
		);
	for (const [layoutHeading, nextHeading, order] of [
		[
			"### FINAL_M2_D2_CGX 21×26 双拼",
			"### 10aaf1dda23f 21×21 双拼",
			{
				letterHeading: "#### 英数入口",
				rulesHeading: "#### 声韵编码规则",
				mappingHeading: "**声母—韵母映射**",
				pureHeatHeading: "**日常八场景文稿纯双拼键频图（含标点）**",
				heatHeading: "**十一场景 5500 字最优路径全按键键频**",
			},
		],
		[
			"### 10aaf1dda23f 21×21 双拼",
			"### 固顶、空桶与逐级简码",
			{
				letterHeading: "#### 英数入口",
				rulesHeading: "#### 声韵编码规则",
				mappingHeading: "**声母—韵母映射**",
				pureHeatHeading: "**日常八场景文稿纯双拼键频图（含标点）**",
				heatHeading: "**十一场景 5500 字最优路径全按键键频**",
			},
		],
		[
			"### FINAL_M2_D2_CGX 21×26 double pinyin",
			"### 10aaf1dda23f 21×21 double pinyin",
			{
				letterHeading: "#### Letter and number entry",
				rulesHeading: "#### Initial and final coding rules",
				mappingHeading: "**Initial–final mapping**",
				pureHeatHeading:
					"**Pure-double-pinyin key-frequency map over the daily eight-scenario corpus (punctuation included)**",
				heatHeading:
					"**Eleven-scenario optimal-path all-key frequency over 5,500 characters**",
			},
		],
		[
			"### 10aaf1dda23f 21×21 double pinyin",
			"### Fixed candidates, vacant buckets, and staged abbreviations",
			{
				letterHeading: "#### Letter and number entry",
				rulesHeading: "#### Initial and final coding rules",
				mappingHeading: "**Initial–final mapping**",
				pureHeatHeading:
					"**Pure-double-pinyin key-frequency map over the daily eight-scenario corpus (punctuation included)**",
				heatHeading:
					"**Eleven-scenario optimal-path all-key frequency over 5,500 characters**",
			},
		],
		[
			"### FINAL_M2_D2_CGX 21×26 雙拼",
			"### 10aaf1dda23f 21×21 雙拼",
			{
				letterHeading: "#### 英數入口",
				rulesHeading: "#### 聲韻編碼規則",
				mappingHeading: "**聲母—韻母映射**",
				pureHeatHeading: "**日常八場景文稿純雙拼鍵頻圖（含標點）**",
				heatHeading: "**十一場景 5500 字最佳路徑全按鍵鍵頻**",
			},
		],
		[
			"### 10aaf1dda23f 21×21 雙拼",
			"### 固頂、空桶與逐級簡碼",
			{
				letterHeading: "#### 英數入口",
				rulesHeading: "#### 聲韻編碼規則",
				mappingHeading: "**聲母—韻母映射**",
				pureHeatHeading: "**日常八場景文稿純雙拼鍵頻圖（含標點）**",
				heatHeading: "**十一場景 5500 字最佳路徑全按鍵鍵頻**",
			},
		],
	] as const)
		replaced = reorderLayoutDocumentation(
			replaced,
			layoutHeading,
			nextHeading,
			order,
		);
	return replaced;
}

const file = rootPath("README.md");
const source = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
const output = finalizeReadme(
	replaceCurrentLayoutDocumentation(source, "github"),
).replaceAll("\r\n", "\n");
if (process.argv.includes("--check")) {
	if (output !== source) throw new Error("README.md 需要重新生成");
	console.log("README 校验通过。");
} else if (output !== source) writeFileSync(file, output, "utf8");
updateGiteeReadme(process.argv.includes("--check"));
