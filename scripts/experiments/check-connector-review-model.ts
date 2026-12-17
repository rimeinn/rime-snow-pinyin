/** 离线复现八套连接的短核心菜单；不调用 Rime。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { rootPath } from "../lib/paths";
import {
	reviewPools,
	reviewMenu,
	type ReviewSchema,
} from "../lib/connector-review";

const directory = resolve(process.argv[2] ?? "output/connector-review");
const model = JSON.parse(readFileSync(join(directory, "model.json"), "utf8"));
let compared = 0;
for (const [schema, value] of Object.entries(model.schemas)) {
	const config = value as ReviewSchema;
	if (!["snow_hedao", "snow_hepin", "snow_huandao"].includes(schema)) {
		const routes = new Map<string, Map<string, Set<string>>>();
		for (const line of readFileSync(
			rootPath(`lua/snow/brackets/${schema}.txt`),
			"utf8",
		).split(/\r?\n/u)) {
			const [leaf, reading, chars] = line.split("\t");
			if (!/^[a-z]+$/u.test(leaf ?? "") || !reading || !chars) continue;
			for (let n = 1; n <= Math.min(2, leaf.length); n++) {
				const core = leaf.slice(0, n),
					readings = routes.get(core) ?? new Map<string, Set<string>>();
				const characters = readings.get(reading) ?? new Set<string>();
				for (const char of chars) characters.add(char);
				readings.set(reading, characters);
				routes.set(core, readings);
			}
		}
		const words = readFileSync(rootPath("lua/snow/brackets/words.txt"), "utf8")
			.split(/\r?\n/u)
			.filter((l) => !l.startsWith("#"))
			.map((l) => l.split("\t"))
			.filter((r) => r.length === 4);
		const pool = reviewPools(config, "[");
		for (const core of new Set([...routes.keys(), ...config.coreCodes])) {
			let expected: string[] = [];
			for (const tail of ["shi4", "shang4"]) {
				const candidates = new Map<string, number>();
				for (const [reading, word, last, weight] of words)
					if (
						last === tail &&
						routes
							.get(core)
							?.get(reading)
							?.has([...word][0])
					)
						candidates.set(
							word,
							Math.max(candidates.get(word) ?? 0, Number(weight)),
						);
				expected = [...candidates]
					.sort(([a, x], [b, y]) => y - x || (a > b ? -1 : a < b ? 1 : 0))
					.slice(0, 6)
					.map(([word]) => word);
				if (expected.length) break;
			}
			assert.deepEqual(
				reviewMenu(pool, config.keys["["], core).map((r) => r.word),
				expected,
				`${schema}/${core}[`,
			);
			compared++;
		}
		continue;
	}
	for (const [key, setting] of Object.entries(config.keys)) {
		const actual = new Map<string, Array<{ word: string; tier: number }>>();
		for (const line of readFileSync(
			rootPath(`lua/snow/connectors/${schema}_${key}.txt`),
			"utf8",
		).split(/\r?\n/u)) {
			const [core, tier, word] = line.split("\t");
			if (!/^[a-z]{1,2}$/u.test(core ?? "") || !word) continue;
			const rows = actual.get(core) ?? [];
			rows.push({ word, tier: Number(tier) });
			actual.set(core, rows);
		}
		const pool = reviewPools(config, key),
			cores = new Set([...actual.keys(), ...config.coreCodes]);
		for (const core of cores) {
			const rows = actual.get(core) ?? [],
				tier = rows[0]?.tier;
			const expected = rows.filter((r) => r.tier === tier).map((r) => r.word);
			const proposed = reviewMenu(pool, setting, core).map((r) => r.word);
			assert.deepEqual(
				proposed,
				expected,
				`${schema}/${core}${key.toUpperCase()}`,
			);
			compared++;
		}
	}
}
console.log(`离线索引校准通过：${compared} 个入口（含空入口）`);
