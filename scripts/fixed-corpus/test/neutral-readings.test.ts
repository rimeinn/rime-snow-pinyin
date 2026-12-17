import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
	neutralWordReadings,
	withNeutralReadings,
} from "../../lib/neutral-readings";
import { rootPath } from "../../lib/paths";
import { checkPinyinReadings } from "../../lib/pinyin-validation";

const read = (name: string) =>
	readFileSync(rootPath(name), "utf8").replace(/\r\n/gu, "\n");
const words = read("snow_pinyin.base.dict.yaml");
const characters = read("snow_pinyin.dict.yaml");
const rows = (text: string) =>
	new Map(
		text
			.split("\n")
			.filter((line) => line.includes("\t") && !line.startsWith("#"))
			.map((line) => {
				const [word, reading, weight] = line.split("\t");
				return [`${word}\t${reading}`, Number(weight)];
			}),
	);

test("轻声兼读保持既有本调与词频，所有词中读音都能在主词典中编码", () => {
	const wordRows = rows(words),
		characterRows = rows(characters);
	assert.ok(wordRows.has("包子\tbao1 zi3"));
	assert.equal(wordRows.get("包子\tbao1 zi5"), wordRows.get("包子\tbao1 zi3"));
	const syllables: string[] = [];
	for (const [word, reading] of neutralWordReadings()) {
		assert.ok(wordRows.has(`${word}\t${reading}`), `${word} ${reading}`);
		const codes = reading.split(" ");
		for (const [i, character] of [...word].entries()) {
			assert.ok(
				characterRows.has(`${character}\t${codes[i]}`),
				`${character} ${codes[i]}`,
			);
			syllables.push(codes[i]);
		}
	}
	checkPinyinReadings(syllables);
});

test("轻声增补可重复生成，不改写既有正文，不凭空造词", () => {
	for (const [source, kind] of [
		[words, "words"],
		[characters, "characters"],
	] as const) {
		assert.equal(withNeutralReadings(source, kind), source);
		const original = source.split("# 常用词轻声兼读")[0].trimEnd();
		assert.ok(withNeutralReadings(original, kind).startsWith(original + "\n"));
	}
	assert.throws(
		() => withNeutralReadings(words.replace(/^包子\t.*\n/gmu, ""), "words"),
		/没有对应本调词条/u,
	);
});
