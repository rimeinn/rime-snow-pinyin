import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import {
	filterGeneralFixedContent,
	fixedWordEligibility,
	generalCharacterPriority,
	isCoreFixedCharacter,
	isExcludedShortcutCharacter,
	isGeneralFixedFile,
	isGeneralFixedWord,
	isSoftFilteredShortcutCharacter,
	normalizeFixedSections,
} from "../../lib/fixed-vocabulary";
import { selectThreeKeyFixed } from "../../lib/three-key-fixed";
import { isSsbFallbackEligible } from "../../lib/ssb-fallback";
import { rootPath } from "../../lib/paths";

test("同音桶短码优先广泛用字，具体名词仍可使用补辅码", () => {
	for (const [general, concrete] of [
		["毛", "猫"],
		["够", "狗"],
		["话", "花"],
		["数", "树"],
	]) {
		assert.ok(
			generalCharacterPriority(general) > generalCharacterPriority(concrete),
		);
		assert.ok(isGeneralFixedWord(concrete));
	}
});

test("通用固顶清理仅覆盖八套双拼及其备用表", () => {
	for (const schema of ["sipin", "qingyun", "yipin"])
		assert.equal(isGeneralFixedFile(`snow_${schema}.fixed.txt`), false);
	for (const schema of [
		"landao",
		"lanpin",
		"jiandao",
		"sanpin",
		"hedao",
		"hepin",
		"huandao",
		"liandao",
	])
		assert.equal(isGeneralFixedFile(`snow_${schema}.fixed.txt`), true);
	assert.equal(isGeneralFixedFile("snow_lanpin.fixed.630.txt"), true);
});

test("专业词、专名和未经审阅的语料词不能因高频获准固顶", () => {
	for (const word of [
		"肺",
		"肾",
		"肝",
		"胰",
		"肪",
		"肺癌",
		"保障",
		"证券",
		"股票",
		"缓存",
		"软盘",
		"北京",
		"张三",
		"玄武岩",
		"斯",
		"军",
		"农",
	])
		assert.equal(isGeneralFixedWord(word), false, word);
	for (const word of [
		"费",
		"非",
		"用",
		"因为",
		"如果",
		"但是",
		"所以",
		"那么",
		"条件",
		"否则",
		"谢谢",
		"曾经",
		"而已",
		"没法",
		"你呢",
		"钥匙",
		"饭菜",
		"费用",
		"似乎",
		"四周",
		"一次",
		"万分",
	])
		assert.equal(isGeneralFixedWord(word), true, word);
	assert.deepEqual(
		selectThreeKeyFixed(
			[
				{ code: "fdu", word: "肺", reading: "fei4", weight: 1e12 },
				{ code: "fdu", word: "费", reading: "fei4", weight: 20000 },
			],
			[],
		),
		new Map([["fdu", "费"]]),
	);
});

test("八套双拼的数量与日期模板不自动获得短码资格，多义词逐词审阅", () => {
	for (const schema of [
		"landao",
		"lanpin",
		"jiandao",
		"sanpin",
		"liandao",
		"hedao",
		"hepin",
		"huandao",
	]) {
		const eligible = fixedWordEligibility(`snow_${schema}.fixed.txt`);
		for (const word of [
			"百项",
			"七五",
			"五九",
			"九三",
			"二十一",
			"星期一",
			"零件",
		])
			assert.equal(eligible(word), false, `${schema}: ${word}`);
		for (const word of ["一次", "四周", "万分", "一个", "似乎", "与其", "难道"])
			assert.equal(eligible(word), true, `${schema}: ${word}`);
	}
});

test("过滤保留非汉字入口，删除专业字后字母仍在第二、三位", () => {
	const output = filterGeneralFixedContent(
		"# 字母\nfd\t肺 F f\nfe\t费 5\nfg\t肺\n",
	);
	assert.equal(output, "# 字母\nfd\t∅ F f\nfe\t费 5\n");
	assert.equal(filterGeneralFixedContent(output), output);
});

test("补位合并同名段，重复物理码按运行时最后一行生效", () => {
	const input = "# 单字\nfd\t肥\n# 二简词\nbc\t如果\n# 单字\nfd\t费\n";
	const normalized = normalizeFixedSections(input);
	assert.equal(normalized, "# 单字\nfd\t费\n# 二简词\nbc\t如果\n");
	assert.equal(normalizeFixedSections(normalized), normalized);
});

test("数字入口在删除首字及重复生成后仍固定第二、三候选", () => {
	for (const source of ["ja\t痂 9 九\nl/\t㗊 0 零\n", "ja\t9 九\nl/\t0 零\n"]) {
		const output = filterGeneralFixedContent(source);
		assert.equal(output, "ja\t∅ 9 九\nl/\t∅ 0 零\n");
		assert.equal(filterGeneralFixedContent(output), output);
	}
});

test("八套双拼固顶及备用简词候选都采用审阅后的通用字词", () => {
	for (const file of readdirSync(rootPath()).filter(isGeneralFixedFile)) {
		let section = "";
		for (const line of readFileSync(rootPath(file), "utf8").split(/\r?\n/u)) {
			if (line.startsWith("#")) {
				section = line.slice(1).trim();
				continue;
			}
			if (!line.includes("\t")) continue;
			const [code, rest] = line.split("\t");
			const allowSsbFallback = section === "声声辅简词" && code.length === 3;
			for (const word of rest.split(" ").filter(Boolean))
				assert.ok(
					fixedWordEligibility(file)(word) ||
						(allowSsbFallback && isSsbFallbackEligible(word)),
					`${file}: ${line}`,
				);
		}
	}
});

test("冰雪兰道 fei 桶保留通用字费与声辅字飞，不固定器官或体态专用字", () => {
	const fixed = readFileSync(rootPath("snow_landao.fixed.txt"), "utf8");
	assert.match(fixed, /^fy\t费\r?$/mu);
	assert.match(fixed, /^fa\t飞\r?$/mu);
	assert.doesNotMatch(fixed, /\t(?:肥|肺)(?: |\r?$)/mu);
});

test("候选黑名单字不参与二简与三级单字固顶频率比较，词典保留自然输入", () => {
	assert.equal(isExcludedShortcutCharacter("爹"), true);
	assert.equal(isExcludedShortcutCharacter("豆"), true);
	assert.equal(isExcludedShortcutCharacter("跌"), false);
	assert.deepEqual(
		selectThreeKeyFixed(
			[
				{ code: "dzu", word: "爹", reading: "die1", weight: 13093 },
				{ code: "dzu", word: "豆", reading: "dou4", weight: 4021 },
				{ code: "dzu", word: "跌", reading: "die1", weight: 3230 },
			],
			[],
		),
		new Map([["dzu", "跌"]]),
	);
});

test("软过滤字同桶降级且不腾空，二三简扩展白名单不改变核心单字池", () => {
	assert.equal(isGeneralFixedWord("却"), true);
	assert.equal(isCoreFixedCharacter("却"), false);
	assert.equal(isGeneralFixedWord("凹"), true);
	assert.equal(isCoreFixedCharacter("凹"), false);
	assert.equal(isSoftFilteredShortcutCharacter("谷"), false);
	assert.equal(isSoftFilteredShortcutCharacter("古"), true);
	assert.equal(isSoftFilteredShortcutCharacter("逼"), true);
	assert.equal(isSoftFilteredShortcutCharacter("野"), true);
	assert.equal(isSoftFilteredShortcutCharacter("肥"), true);
	assert.equal(isSoftFilteredShortcutCharacter("炸"), false);
	assert.equal(isSoftFilteredShortcutCharacter("姐"), true);
	assert.equal(isSoftFilteredShortcutCharacter("泥"), true);
	assert.deepEqual(
		selectThreeKeyFixed(
			[
				{ code: "jwa", word: "姐", reading: "jie3", weight: 13717 },
				{ code: "jwa", word: "接", reading: "jie1", weight: 7347 },
			],
			[],
		),
		new Map([["jwa", "接"]]),
	);
	assert.deepEqual(
		selectThreeKeyFixed(
			[{ code: "nga", word: "泥", reading: "ni2", weight: 2251 }],
			[],
		),
		new Map([["nga", "泥"]]),
	);
});
