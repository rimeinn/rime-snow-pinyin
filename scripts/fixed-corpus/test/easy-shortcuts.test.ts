import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
	eligibleEasyShortcut,
	easyShortcutFrequencyFloor,
} from "../../lib/easy-shortcuts";
import { rootPath } from "../../lib/paths";

test("易记强避让只接受人工审阅的高频通用表达", () => {
	assert.equal(eligibleEasyShortcut("不是", easyShortcutFrequencyFloor), true);
	assert.equal(
		eligibleEasyShortcut("不是", easyShortcutFrequencyFloor - 1),
		false,
	);
	assert.equal(eligibleEasyShortcut("三是", 1e9), false);
	assert.equal(eligibleEasyShortcut("党中央", 1e9), false);
	assert.equal(eligibleEasyShortcut("不是", Number.NaN), false);
});

test("六套易记表只有单键尾字和叠字，[ 默认候选不干预标准码学习", () => {
	for (const name of [
		"landao",
		"lanpin",
		"liandao",
		"hedao",
		"hepin",
		"huandao",
	]) {
		const schema = `snow_${name}`;
		const ones = new Map(
			readFileSync(rootPath(`${schema}.fixed.txt`), "utf8")
				.split(/\r?\n/u)
				.filter((line) => /^[a-z]\t/u.test(line))
				.map((line) => {
					const [code, values] = line.split("\t");
					return [code, values.split(" ")[0]];
				}),
		);
		const seen = new Set<string>();
		const rows = readFileSync(
			rootPath(`lua/snow/easy_shortcuts/${schema}.txt`),
			"utf8",
		)
			.trim()
			.split(/\r?\n/u)
			.filter((line) => !line.startsWith("#"));
		assert.ok(rows.length > 0 && rows.length < 30, schema);
		for (const row of rows) {
			const [code, word, rawWeight, mechanism] = row.split("\t");
			assert.match(code, /^[a-z][\];/]$/u);
			assert.equal(eligibleEasyShortcut(word, Number(rawWeight)), true, row);
			assert.equal(seen.has(word), false, row);
			seen.add(word);
			const base = ones.get(code[0]);
			if (mechanism === "repeat") assert.equal(word, base! + base!);
			if (mechanism === "tail")
				assert.equal(word, base! + (code[1] === ";" ? "的" : "了"));
			assert.notEqual(mechanism, "bracket");
		}
	}
});

test("ABA及混合SBS不再分配人工首选归属", () => {
	for (const name of ["hedao", "hepin", "huandao"]) {
		for (const row of readFileSync(
			rootPath(`lua/snow/shortcut_owners/snow_${name}.txt`),
			"utf8",
		)
			.trim()
			.split(/\r?\n/u)) {
			const [code] = row.split("\t");
			assert.doesNotMatch(
				code,
				/^[bpmfdtnlgkhjqwvxrzcsy][aeuio][bpmfdtnlgkhjqwvxrzcsy]$/u,
				row,
			);
		}
	}
});
