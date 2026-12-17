/** 对剩余闭合分量列出所有已枚举前缀的准入/排除原因，容量结论仅限观测图。 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { rootPath } from "../lib/paths";
import { physicalKeys } from "../lib/character-first-choice";
const [schema, summaryPath, graphPath, probePath, outputPath] =
	process.argv.slice(2);
const read = (p: string) => JSON.parse(readFileSync(resolve(p), "utf8"));
const summary = read(summaryPath).results.find((r: any) => r.schema === schema);
const graph = read(graphPath).result.find((r: any) => r.schema === schema);
const probe = read(probePath);
const observations = new Map<string, any>(
	probe.evidence.map((r: any) => [r.code, r]),
);
const base = rootPath("output/single-repair-v4");
const input = read(join(base, "input.json")).schemas[schema];
const audit = read(join(base, "run", schema, "audit.json")).results[0]
	.characters;
const originals = new Map<string, any>(
	audit.map((r: any) => [r.text, r.choice]),
);
const fixed = new Map(
	readFileSync(rootPath(`${schema}.fixed.txt`), "utf8")
		.split(/\r?\n/)
		.filter((l) => l.includes("\t"))
		.map((l) => {
			const [code, words] = l.split("\t");
			return [code, words.split(" ")[0]];
		}),
);
const components = summary.bottlenecks.map((b: any) => {
	const characters = b.characters.map((text: string) => {
		const original = originals.get(text);
		const prefixes = new Set<string>();
		for (const route of input.targets[text].routes)
			for (let n = 1; n <= route.length; n++) prefixes.add(route.slice(0, n));
		const routes = [...prefixes].map((code) => {
			const o = observations.get(code);
			let reason: string;
			if (original && physicalKeys(code) > original.keys)
				reason = "longer-than-original";
			else if (graph.edges[text].includes(code)) reason = "edge";
			else if (!o) reason = "unobserved";
			else if (!o.completed || o.commit) reason = "not-uncommitted-complete";
			else if (fixed.has(code) && fixed.get(code) !== text)
				reason = "fixed-owner";
			else if ([...(o.candidates[0] ?? "")].length !== 1)
				reason = "word-or-empty-first";
			else if (!o.candidates.includes(text))
				reason =
					o.candidates.length >= 100
						? "not-in-first-100"
						: "not-in-visible-page";
			else reason = "unexplained-visible-edge";
			return {
				code,
				reason,
				first: o?.candidates[0],
				fixed: fixed.get(code),
				position: o?.candidates.indexOf(text) + 1,
				pageLength: o?.candidates.length,
			};
		});
		assert.ok(
			!routes.some((r) => r.reason === "unexplained-visible-edge"),
			`遗漏可见边 ${text}`,
		);
		return { text, original, routes };
	});
	return { ...b, characters };
});
writeFileSync(
	resolve(outputPath),
	JSON.stringify(
		{
			schema,
			contract:
				"只审计已枚举路径及前100候选；排除增加原有最短码长的路线，不证明完整引擎无解。",
			components,
		},
		null,
		2,
	) + "\n",
);
console.log(
	JSON.stringify({
		schema,
		components: components.map((b: any) => ({
			text: b.text,
			deficit: b.deficit,
			characters: b.characters.length,
			codes: b.codes.length,
			unobserved: b.characters
				.flatMap((c: any) => c.routes)
				.filter((r: any) => r.reason === "unobserved").length,
			saturatedMissing: b.characters
				.flatMap((c: any) => c.routes)
				.filter((r: any) => r.reason === "not-in-first-100").length,
		})),
	}),
);
