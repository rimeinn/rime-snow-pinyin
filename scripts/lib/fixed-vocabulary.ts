import { readFileSync } from "node:fs";
import { rootPath } from "./paths";
import { functionalFixedWords } from "./functional-vocabulary";
import { isSsbFallbackEligible } from "./ssb-fallback";

export function isGeneralFixedFile(name: string): boolean {
	return /^snow_(?:landao|lanpin|jiandao|sanpin|hedao|hepin|huandao|liandao)\.fixed(?:\.\d+)?\.txt$/u.test(
		name,
	);
}

// 用户审阅的跨场景单字优先级；仅在本方案同一合法声韵桶内比较，
// 不改读音、声调、声笔槽位，也不裁剪自然候选。
const broadCharacters = new Set(["毛", "够", "话", "数"]);
export function generalCharacterPriority(word: string): number {
	return broadCharacters.has(word) ? 1 : 0;
}

// 不参与二简、三级单字固顶频率比较的候选硬黑名单；词典与自然输入仍保留。
export const excludedShortcutCharacters = new Set(["爹", "豆"]);
export function isExcludedShortcutCharacter(word: string): boolean {
	return excludedShortcutCharacters.has(word);
}

// 软过滤名单（同桶梯队降级，绝不腾空）：偏具体对象、亲属称谓、方言偏科、低独立率单字，
// 以及在数理/工程常用但不宜在二简中挤占高频日常字的候选；
// 同桶存在其他正常白名单字时自动让出，无替代或三级无冲突时照常占位。
export const softFilteredShortcutCharacters = new Set([
	..."俺悲木雾泥叹姐妹",
	..."娘爷姑夫",
	..."牙盆袖帽桌古喷",
	..."逼素射顶谱微碳斤",
	..."野嗨阿枪肥吼蹭掐",
	..."祝煮爆哥版蛮呆疯萌骗养型杀瞎晕呗咯咋啦啥呐唔耶",
	..."宅喔狂腿胖丑",
]);
export function isSoftFilteredShortcutCharacter(word: string): boolean {
	return softFilteredShortcutCharacters.has(word);
}

// 白名单只决定固顶资格；不裁剪词典、自然候选或用户学习。
const characters = new Set<string>();
const shortcutCharacters = new Set<string>();
const words = new Set<string>();
let section = "";
for (const raw of readFileSync(
	rootPath("scripts/data/general-fixed-vocabulary.txt"),
	"utf8",
).split(/\r?\n/u)) {
	const line = raw.trim();
	if (!line || line.startsWith("#")) continue;
	if (line.startsWith("[")) {
		section = line;
		continue;
	}
	const isCharSection =
		section === "[characters]" || section === "[shortcut-characters]";
	for (const value of isCharSection
		? [...line.replace(/\s/gu, "")]
		: line.split(/\s+/u)) {
		(section === "[characters]"
			? characters
			: section === "[shortcut-characters]"
				? shortcutCharacters
				: words
		).add(value);
	}
}

export function isCoreFixedCharacter(word: string): boolean {
	return characters.has(word);
}

export function isGeneralFixedWord(word: string): boolean {
	if (!/\p{Script=Han}/u.test(word)) return true;
	if ([...word].length === 1)
		return characters.has(word) || shortcutCharacters.has(word);
	// 可组合的数量／日期不自动取得固顶资格；多义词也须逐词审阅。
	return words.has(word) || functionalFixedWords.has(word);
}

// 六套现行布局的默认短码进一步排除领域对象；自然词典与经典兼容表保留。
const domainWords = new Set([
	"猫",
	"狗",
	"鸟",
	"鱼",
	"牛",
	"羊",
	"马",
	"猪",
	"虎",
	"兔",
	"虫",
	"刺猬",
	"兔子",
	"虫子",
	"蚊子",
	"方丈",
	"状元",
	"证券",
	"股票",
	"党中央",
	"中共中央",
	"社会主义",
	"共产党",
	"政治局",
	"动物学",
]);
export function isCurrentGeneralFixedWord(word: string): boolean {
	return isGeneralFixedWord(word) && !domainWords.has(word);
}

export function fixedWordEligibility(file: string) {
	return /^snow_(?:jiandao|sanpin)\.fixed(?:\.\d+)?\.txt$/u.test(file)
		? isGeneralFixedWord
		: isCurrentGeneralFixedWord;
}

export function filterGeneralFixedContent(
	source: string,
	eligible = isCurrentGeneralFixedWord,
): string {
	let section = "";
	return source
		.replace(/\r\n/gu, "\n")
		.split("\n")
		.flatMap((line) => {
			if (line.startsWith("#")) {
				section = line.slice(1).trim();
				return [line];
			}
			if (!line.includes("\t")) return [line];
			const [code, text] = line.split("\t");
			const allow = (word: string) =>
				eligible(word) ||
				(section === "声声辅简词" &&
					code.length === 3 &&
					isSsbFallbackEligible(word));
			const values = text.split(" ").filter((word) => word && allow(word));
			if (
				code.length === 3 &&
				values[0] === "∅" &&
				/^[A-Z]$/u.test(values[1] ?? "")
			)
				values.shift();
			if (
				code.length === 2 &&
				/\p{Script=Han}/u.test(text) &&
				/^[A-Z]$/u.test(values[0] ?? "") &&
				/^[a-z]$/u.test(values[1] ?? "")
			)
				values.unshift("∅");
			// 数字与字母一样有固定的第二、三候选契约；也修复已被旧过滤器压缩的行。
			if (code.length === 2 && /^[0-9]$/u.test(values[0] ?? ""))
				values.unshift("∅");
			return values.length ? [`${code}\t${values.join(" ")}`] : [];
		})
		.join("\n");
}

// 多轮补位共用同名段，避免追加空段或因读取最后一个「单字」段漏项。
export function normalizeFixedSections(source: string): string {
	const groups = new Map<string, Map<string, string>>();
	const owners = new Map<string, string>();
	let header = "";
	for (const line of source.trimEnd().split("\n")) {
		if (!line) continue;
		if (line.startsWith("#")) header = line;
		const rows = groups.get(header) ?? new Map<string, string>();
		if (!line.startsWith("#")) {
			const code = line.split("\t")[0];
			rows.set(code, line);
			owners.set(code, header);
		}
		groups.set(header, rows);
	}
	return (
		[...groups]
			.flatMap(([name, rows]) => [
				...(name ? [name] : []),
				...[...rows]
					.filter(([code]) => owners.get(code) === name)
					.map(([, line]) => line),
			])
			.join("\n") + "\n"
	);
}
