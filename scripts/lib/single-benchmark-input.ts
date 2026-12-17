import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { benchmarkCharacters } from "./benchmark-characters";
import { rootPath } from "./paths";

export function singleBenchmarkCharacters() {
	const rows = benchmarkCharacters(
		readFileSync(
			rootPath("scripts/data/benchmark-character-frequency.tsv"),
			"utf8",
		),
		8105,
		true,
	).map((row, index) => ({ ...row, rank: index + 1 }));
	assert.equal(rows.length, 8105);
	assert.equal(new Set(rows.map((r) => r.text)).size, 8105);
	return rows;
}

export function singleArgument(name: string) {
	const index = process.argv.indexOf(name);
	if (index < 0) return undefined;
	assert.ok(
		process.argv[index + 1] && !process.argv[index + 1].startsWith("--"),
		`${name} 缺少参数`,
	);
	return process.argv[index + 1];
}

export function singleSample<T extends { text: string }>(rows: T[]) {
	const path = singleArgument("--sample");
	if (!path) return rows;
	const words: string[] = JSON.parse(readFileSync(path, "utf8"));
	assert.equal(new Set(words).size, words.length);
	const selected = new Set(words);
	const sample = rows.filter((r) => selected.has(r.text));
	assert.equal(sample.length, words.length, "样本包含未知字");
	return sample;
}
