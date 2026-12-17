import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { initialPairCodes } from "../../lib/benchmark-schemes";
import { rootPath } from "../../lib/paths";

const read = (file: string) => readFileSync(rootPath(file), "utf8");
const rows = new Map(
	read("snow_liandao.fixed.txt")
		.split(/\r?\n/u)
		.filter((line) => !line.startsWith("#") && line.includes("\t"))
		.map((line) => line.split("\t") as [string, string]),
);
const audit = JSON.parse(read("config/shengbi-shortcuts.json")).schemas
	.snow_liandao;
const mapping = JSON.parse(read("config/snow-jiandao-toned-mapping.json"));
const owners = read("lua/snow/shortcut_owners/snow_liandao.txt")
	.trim()
	.split(/\r?\n/u)
	.map((line) => line.split("\t"));

test("莲道全部显式简码的单字与二字词均只有一个归属，数字别名不另占字位", () => {
	const seen = new Map<string, string>();
	for (const [code, text] of rows)
		for (const word of text.split(" ")) {
			if (!/^\p{Script=Han}{1,2}$/u.test(word)) continue;
			assert.equal(
				seen.get(word),
				undefined,
				`${word} 重复占用 ${seen.get(word)} 与 ${code}`,
			);
			seen.set(word, code);
		}
	for (let digit = 0; digit <= 10; digit++)
		assert.equal(
			[...rows.values()].filter((text) =>
				text.split(" ").includes(String(digit)),
			).length,
			1,
			`${digit}`,
		);
});

test("莲道 SS／SSB／SBB 联合去重，归属表与固顶及语义码表一一对应", () => {
	assert.equal(new Set(owners.map(([, word]) => word)).size, owners.length);
	const expected = new Map([
		...Object.entries(audit.initialPairs),
		...Object.entries(audit.words),
	]);
	assert.equal(owners.length, expected.size);
	for (const [code, word, cost] of owners) {
		assert.equal(expected.get(code), word);
		assert.equal(rows.get(code), word);
		assert.equal(Number(cost), Math.max(3, code.length));
	}
	const readings = new Map<string, string[][]>();
	for (const name of ["base", "ext", "tencent", "user"])
		for (const line of read(`snow_pinyin.${name}.dict.yaml`).split(/\r?\n/u)) {
			const [word, reading] = line.split("\t");
			if (word in audit.coveredWithinThreeKeys && reading)
				readings.set(word, [...(readings.get(word) ?? []), reading.split(" ")]);
		}
	for (const [code, word] of Object.entries(audit.initialPairs) as [
		string,
		string,
	][]) {
		assert.ok(mapping.runtimeVacantCodes.includes(code.slice(0, 2)), code);
		assert.ok(
			readings
				.get(word)
				?.some((reading) =>
					initialPairCodes("liandao", word, reading).some(
						(entry) => entry.code === code,
					),
				),
			`${code} ${word} 真实音形码`,
		);
		assert.equal(audit.coveredWithinThreeKeys[word], code);
		assert.ok(!Object.values(audit.words).includes(word));
	}
});
