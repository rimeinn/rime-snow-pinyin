import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
	findStructuralAbbreviation,
	FixedReplacementIndex,
	generateAbbreviations,
	isDirectlyComposableFixedWord,
} from "../../固顶替代";
import { rootPath } from "../../lib/paths";

test("structure abbreviations mirror the Lua processor", () => {
	const twoCharacters = new Map(
		generateAbbreviations("可爱").map(({ trigger, word }) => [trigger, word]),
	);
	assert.equal(twoCharacters.get("D"), "可爱的可爱");
	assert.equal(twoCharacters.get("J"), "可了可爱");
	assert.equal(twoCharacters.get("G"), "可个爱");
	assert.equal(twoCharacters.get("E"), "可可爱");
	assert.equal(twoCharacters.get("T"), "爱可爱");
	assert.equal(twoCharacters.get("Y"), "可爱可");
	assert.equal(twoCharacters.get("I"), "可爱爱");
	assert.equal(twoCharacters.get("A"), "可爱可爱");
	assert.equal(twoCharacters.get("O"), "可可爱爱");
	assert.equal(twoCharacters.get("W"), "可爱着可爱着");
	assert.equal(twoCharacters.get("Q"), "可爱来可爱去");

	const oneCharacter = new Map(
		generateAbbreviations("人").map(({ trigger, word }) => [trigger, word]),
	);
	assert.equal(oneCharacter.get("]"), "人人");
	assert.equal(oneCharacter.get("["), "人是");
	assert.equal(twoCharacters.has("]"), false);
	assert.equal(twoCharacters.has("["), false);
	assert.equal(oneCharacter.get("G"), "人个");
	assert.equal(generateAbbreviations("春夏秋冬").length, 0);
});

test("suffix keys and abbreviations only replace equal-or-longer fixed codes", () => {
	const index = new FixedReplacementIndex();
	index.addFixed("f", "一");
	index.addFixed("ka", "可爱");

	assert.deepEqual(index.find("一个", 2), {
		word: "一个",
		base: "一",
		code: "fG",
		cost: 2,
		mechanism: "结构略码",
	});
	assert.equal(index.find("可爱的", 2), undefined);
	assert.deepEqual(index.find("可爱的", 3), {
		word: "可爱的",
		base: "可爱",
		code: "ka;",
		cost: 3,
		mechanism: "尾字键",
	});
	assert.deepEqual(index.find("一个的", 3), {
		word: "一个的",
		base: "一",
		code: "fG;",
		cost: 3,
		mechanism: "结构略码+尾字键",
	});
});

test("schemes without the abbreviation processor only derive suffix-key replacements", () => {
	const index = new FixedReplacementIndex(false);
	index.addFixed("ka", "可爱");
	assert.equal(index.find("可爱了", 3)?.mechanism, "尾字键");
	assert.equal(index.find("可爱可爱", 3), undefined);
});

test("detects structural abbreviations without requiring a fixed base", () => {
	const selectable = new Set(["翻", "慢", "测试"]);
	const detect = (word: string) =>
		findStructuralAbbreviation(word, (base) => selectable.has(base));
	assert.deepEqual(findStructuralAbbreviation("翻了翻"), {
		word: "翻了翻",
		base: "翻",
		trigger: "L",
	});
	assert.deepEqual(findStructuralAbbreviation("慢慢"), {
		word: "慢慢",
		base: "慢",
		trigger: "]",
	});
	assert.deepEqual(findStructuralAbbreviation("测试测试"), {
		word: "测试测试",
		base: "测试",
		trigger: "A",
	});
	assert.equal(findStructuralAbbreviation("以及"), undefined);
	assert.equal(findStructuralAbbreviation("经济"), undefined);
	assert.deepEqual(detect("翻了翻"), {
		word: "翻了翻",
		base: "翻",
		trigger: "L",
	});
	assert.equal(detect("悄悄地"), undefined);
});

test("direct composition frees repeated and suffix fixed slots", () => {
	for (const word of ["看看", "可是", "看的", "看了", "好看的", "看完了"]) {
		assert.equal(isDirectlyComposableFixedWord(word), true, word);
	}
	for (const word of ["看", "看得", "好看", "看得到", "看完了吗"]) {
		assert.equal(isDirectlyComposableFixedWord(word), false, word);
	}
});

test("six double-pinyin fixed tables do not spend slots on direct composition", () => {
	for (const file of [
		"snow_landao.fixed.txt",
		"snow_lanpin.fixed.txt",
		"snow_jiandao.fixed.txt",
		"snow_sanpin.fixed.txt",
		"snow_hedao.fixed.txt",
		"snow_hepin.fixed.txt",
	]) {
		let section = "";
		for (const line of readFileSync(rootPath(file), "utf8").split(/\r?\n/u)) {
			if (line.startsWith("#")) {
				section = line.slice(1).trim();
				continue;
			}
			if ((section !== "二简词" && section !== "630") || !line.includes("\t")) {
				continue;
			}
			const [code, candidates] = line.split("\t");
			const word = candidates.split(" ")[0];
			assert.equal(
				isDirectlyComposableFixedWord(word),
				false,
				`${file} ${section} ${code} ${word}`,
			);
		}
	}
});

test("all production fixed candidates exclude two-character words ending in 是", () => {
	for (const name of [
		"sipin",
		"qingyun",
		"yipin",
		"landao",
		"lanpin",
		"jiandao",
		"sanpin",
		"liandao",
		"hedao",
		"hepin",
		"huandao",
	]) {
		for (const line of readFileSync(
			rootPath(`snow_${name}.fixed.txt`),
			"utf8",
		).split(/\r?\n/u)) {
			if (!line.includes("\t") || line.startsWith("#")) continue;
			for (const word of line.split("\t")[1].split(" "))
				assert.equal(
					/^\p{Script=Han}是$/u.test(word),
					false,
					`${name}: ${line}`,
				);
		}
	}
});
