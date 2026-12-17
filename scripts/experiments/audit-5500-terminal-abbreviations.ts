/** 只读重放真实观测，比较结构略码末端的严格支配剪枝；不调用 Rime。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { plugin } from "bun";
import { exact500Articles } from "../exact_500_articles";
import { ALL_BENCHMARK_SCHEMES } from "../lib/benchmark-schemes";
import { optimizeBenchmarkLine } from "../lib/benchmark-paths";

const [id = "oc21-shape", directory = "output/current-5500"] =
	process.argv.slice(2);
const base = resolve(directory),
	pruned = process.argv.includes("--prune");
const scheme = ALL_BENCHMARK_SCHEMES.find((item) => item.id === id);
assert.ok(scheme);
const hash = (value: string | Buffer) =>
	createHash("sha256").update(value).digest("hex");
const saved = JSON.parse(
	readFileSync(join(base, `${id}-validated-alternatives.json`), "utf8"),
);
const summary = JSON.parse(
	readFileSync(join(base, `${id}-summary.json`), "utf8"),
);
const cacheFile = join(
	summary.evidence.cache,
	`${scheme.schemaId}-4d142b17e258d371.jsonl`,
);
const cacheBytes = readFileSync(cacheFile);
const observations = new Map<
	string,
	{ candidates: string[]; commit: string; completed: boolean }
>();
for (const line of cacheBytes.toString("utf8").trim().split("\n")) {
	const { code, ...row } = JSON.parse(line);
	observations.set(code, row);
}
const decode = (display: string) =>
	display
		.replace(/[⇧?]/gu, "")
		.replace(/\{PageDown\}/gu, "\uff56")
		.replace(/\[Space\]/gu, " ")
		.replace(/\[([0-9])\]/gu, "$1");
const boundaries = new Map<string, string>();
for (const [word, paths] of saved.alternatives)
	for (const path of paths)
		if (path.popBefore !== undefined)
			boundaries.set(
				JSON.stringify([decode(path.displayCode), word]),
				path.popBefore,
			);
let skipped = 0;
(globalThis as any).__terminalAbbreviationSkipped = () => skipped++;
plugin({
	name: "audit-terminal-abbreviations",
	setup(builder) {
		builder.onLoad(
			{ filter: /generate_full_benchmark_reports\.ts$/u },
			({ path }) => {
				let source = readFileSync(path, "utf8");
				source = source.replace(
					/\t{5}\/\/ BEGIN terminal abbreviation pruning\n[\s\S]*?\t{5}\/\/ END terminal abbreviation pruning\n/u,
					"",
				);
				const marker =
					"\t\t\t\t\tconst trigger = shifted ? `⇧${generated.trigger}` : generated.trigger;";
				assert.equal(
					source.split(marker).length,
					2,
					"先审阅结构略码生成器的新结构",
				);
				if (pruned)
					source = source.replace(
						marker,
						marker +
							`
     if (commitOracle && process.env.BENCHMARK_PHYSICAL === "1" && terminalConnectorDominated(
       alternatives.get(generated.word) ?? [], alternative.displayCode + trigger,
       alternative.selectionCount, alternative.keyCost + (shifted ? 2 : 1),
       [...suffixOutputCodes(scheme)].some(([tail]) => targetWords.has(generated.word + tail)),
       process.env.BENCHMARK_SHORTEST !== "1")) {
       (globalThis as any).__terminalAbbreviationSkipped(); continue;
     }
`,
					);
				return { contents: source, loader: "ts" };
			},
		);
	},
});
process.env.BENCHMARK_PHYSICAL = "1";
process.env.BENCHMARK_SHORTEST = "0";
const { buildAlternatives, buildBenchmarkCorpus } = await import(
	"../generate_full_benchmark_reports"
);
const lines = [...exact500Articles, exact500Articles[9]].flatMap(
	(article) => article.lines,
);
const corpus = buildBenchmarkCorpus(lines);
const inputs = new Set<string>();
let candidates = 0,
	commits = 0,
	boundaryCalls = 0;
const observe = (code: string) => {
	inputs.add(code);
	const result = observations.get(code);
	assert.ok(result, `冻结缓存缺少${code}，禁止补造观测`);
	return result;
};
const result = buildAlternatives(
	corpus,
	scheme.id,
	(code) => {
		candidates++;
		return observe(code).candidates;
	},
	(code) => {
		commits++;
		const row = observe(code);
		return row.completed ? row.commit : "";
	},
	(input, key, word) => {
		boundaryCalls++;
		const allowed = boundaries.get(JSON.stringify([input, word]));
		assert.notEqual(allowed, undefined, `冻结检查点缺少边界${input}/${word}`);
		return allowed!.includes(key);
	},
);
const alternativesSha256 = hash(
	JSON.stringify({ ...result, alternatives: [...result.alternatives] }),
);
const paths = lines.map((text) =>
	optimizeBenchmarkLine(text, result.alternatives),
);
const report = {
	id,
	pruned,
	definition:
		"同一完整冻结观测及真实边界检查点的离线生成器对照；不同请求数不是实际引擎调用或耗时收益",
	observationSha256: hash(cacheBytes),
	checkpointSha256: hash(
		readFileSync(join(base, `${id}-validated-alternatives.json`)),
	),
	skipped,
	candidates,
	commits,
	boundaryCalls,
	uniqueInputs: inputs.size,
	alternativesSha256,
	pathsSha256: hash(JSON.stringify(paths)),
	keys: paths.reduce((sum, path) => sum + path.keys, 0),
	selections: paths.reduce((sum, path) => sum + path.selectionCount, 0),
};
if (pruned) {
	const original = JSON.parse(
		readFileSync(
			join(base, `${id}-terminal-abbreviations-original.json`),
			"utf8",
		),
	);
	for (const field of [
		"observationSha256",
		"checkpointSha256",
		"alternativesSha256",
		"pathsSha256",
		"keys",
		"selections",
	] as const)
		assert.equal(report[field], original[field], `严格支配剪枝改变${field}`);
}
writeFileSync(
	join(
		base,
		`${id}-terminal-abbreviations-${pruned ? "pruned" : "original"}.json`,
	),
	JSON.stringify(report, null, 2) + "\n",
);
console.log(JSON.stringify(report, null, 2));
