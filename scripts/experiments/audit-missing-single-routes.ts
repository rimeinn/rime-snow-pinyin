/** 核查未获首选字的码路、同码单字及实际候选；不修改生产规则。 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import {
	ALL_BENCHMARK_SCHEMES,
	productionCharacterCodes,
} from "../lib/benchmark-schemes";
import { rootPath } from "../lib/paths";
const base = resolve(process.argv[2] ?? "output/character-8105");
const read = (path: string) => readFileSync(path, "utf8");
const input = JSON.parse(read(join(base, "input.json")));
const singles = read(rootPath("snow_pinyin.dict.yaml"))
	.split(/\r?\n/u)
	.filter((line) => !line.startsWith("#") && line.includes("\t"))
	.map((line) => line.split("\t"))
	.filter(([text]) => /^\p{Script=Han}$/u.test(text));
const results = [];
for (const scheme of ALL_BENCHMARK_SCHEMES.filter((s) =>
	["21x21", "21x26"].includes(s.capacity),
)) {
	const audit = JSON.parse(
		read(join(base, "run", scheme.schemaId, "audit.json")),
	).results[0];
	const missing = audit.characters.filter(
		(row: any) => !row.choice && row.rank > 0,
	);
	const observed = new Map(
		read(join(base, "run", scheme.schemaId, "results/observations.jsonl"))
			.trim()
			.split("\n")
			.map((line) => {
				const row = JSON.parse(line);
				return [row.code, row] as const;
			}),
	);
	const fixed = new Map(
		read(rootPath(scheme.fixedFile))
			.split(/\r?\n/u)
			.filter((line) => line.includes("\t"))
			.map((line) => {
				const [code, words] = line.split("\t");
				return [code, words.split(" ")] as const;
			}),
	);
	const relevant = new Set<string>();
	for (const row of missing)
		for (const code of input.schemas[scheme.schemaId].targets[row.text].routes)
			relevant.add(code);
	const collisions = new Map<string, Set<string>>();
	for (const [text, reading] of singles) {
		for (const { code } of productionCharacterCodes(scheme.id, text, reading)) {
			if (!relevant.has(code)) continue;
			const bucket = collisions.get(code) ?? new Set<string>();
			bucket.add(text);
			collisions.set(code, bucket);
		}
	}
	const characters = missing.map((row: any) => {
		const routes: string[] =
			input.schemas[scheme.schemaId].targets[row.text].routes;
		const terminal = routes.filter(
			(code) =>
				!routes.some(
					(other) => other.length > code.length && other.startsWith(code),
				),
		);
		return {
			text: row.text,
			rank: row.rank,
			fixedRoutes: [...fixed]
				.filter(([, words]) => words.includes(row.text))
				.map(([code, words]) => ({
					code,
					position: words.indexOf(row.text) + 1,
				})),
			terminal: terminal.map((code) => ({
				code,
				sameCodeCharacters: [...(collisions.get(code) ?? [])].filter(
					(text) => text !== row.text,
				),
				prefixes: [...code].map((_, i) => {
					const prefix = code.slice(0, i + 1),
						o = observed.get(prefix);
					return {
						code: prefix,
						completed: o?.completed,
						commit: o?.commit,
						candidates: o?.candidates.map((c: any) => c.text),
						fixed: fixed.get(prefix),
					};
				}),
			})),
		};
	});
	results.push({ scheme: scheme.schemaId, name: scheme.shortName, characters });
	console.log(`${scheme.shortName}: ${characters.length} 未获首选字`);
}
writeFileSync(
	join(base, "missing-route-audit.json"),
	JSON.stringify(
		{
			note: "同码仅计生产单字枚举，不含词组、无部件放行及未枚举入口；空碰撞不能证明全局唯一。",
			results,
		},
		null,
		2,
	) + "\n",
);
