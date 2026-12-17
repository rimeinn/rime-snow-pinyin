/** 仅在隔离副本扩大展示页，补查闭合冲突分量的前100候选，不改生产扫描上限。 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { rootPath } from "../lib/paths";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import {
	prepareAllocationSource,
	allocationOptions,
} from "../lib/single-allocation-trial";
import { physicalKeys } from "../lib/character-first-choice";
const [schema, graphPath, summaryPath, outputRoot] = process.argv.slice(2);
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const base = rootPath("output/single-repair-v4");
const graphFile = read(
	graphPath
		? resolve(graphPath)
		: join(base, "route-allocation-preserve-length.json"),
);
const graph = graphFile.result.find((r: any) => r.schema === schema);
assert.ok(graph);
const summary = read(
	summaryPath
		? resolve(summaryPath)
		: rootPath("output/single-allocation-stateful/summary.json"),
).results.find((r: any) => r.schema === schema);
const rows = read(join(base, "run", schema, "audit.json")).results[0]
	.characters;
const limits = new Map<string, number>(
	rows.filter((r: any) => r.choice).map((r: any) => [r.text, r.choice.keys]),
);
const input = read(join(base, "input.json")).schemas[schema];
const output = resolve(
	outputRoot ?? "output/single-allocation-expanded",
	schema,
);
const source = join(output, "source");
prepareAllocationSource(source);
const targets = new Set<string>(
	summary.bottlenecks.flatMap((r: any) => r.characters),
);
const oldObservations = new Map<string, any>(
	readFileSync(join(base, "run", schema, "results/observations.jsonl"), "utf8")
		.trim()
		.split("\n")
		.map((line) => {
			const r = JSON.parse(line);
			return [r.code, r];
		}),
);
const codes = new Map<string, Set<string>>();
for (const text of targets)
	for (const route of input.targets[text].routes) {
		for (let n = 1; n <= route.length; n++) {
			const code = route.slice(0, n);
			if (physicalKeys(code) > (limits.get(text) ?? Infinity)) break;
			if (!codes.has(code)) codes.set(code, new Set());
			codes.get(code)!.add(text);
		}
	}
// 字典／映射不动，只有隔离方案的候选展示页增大。
assert.ok(
	!/^menu:/m.test(readFileSync(join(source, `${schema}.schema.yaml`), "utf8")),
);
appendFileSync(
	join(source, `${schema}.schema.yaml`),
	"\nmenu:\n  page_size: 100\n",
);
const oracle = new RimeCandidateOracle([schema], {
	sourceDirectory: source,
	cacheRoot: join(output, "probe-cache"),
	compiledCacheRoot: rootPath("output/oracle-comparison/compiled"),
});
const evidence: any[] = [];
const added: any[] = [];
let maxPage = 0;
try {
	oracle.selectSchema(schema);
	oracle.setOptions(allocationOptions);
	for (const [code, texts] of codes) {
		const row = oracle.observeUncached(code);
		maxPage = Math.max(maxPage, row.candidates.length);
		const old = oldObservations.get(code);
		if (old) {
			assert.equal(row.commit, old.commit ?? "", `扩大展示页改变上屏 ${code}`);
			assert.equal(
				row.completed,
				old.completed,
				`扩大展示页改变完整路径 ${code}`,
			);
			assert.equal(
				row.candidates[0],
				old.candidates[0]?.text,
				`扩大展示页改变首选 ${code}`,
			);
		}
		const found = [...texts].filter(
			(t) =>
				row.completed &&
				!row.commit &&
				row.candidates.includes(t) &&
				!graph.edges[t].includes(code),
		);
		for (const text of found) {
			// 延用原图的不跨固顶、不跨词语首位约束；真实可前置性由后续隔离验证负责。
			if ([...row.candidates[0]].length !== 1) continue;
			const fixed = readFileSync(rootPath(`${schema}.fixed.txt`), "utf8")
				.split(/\r?\n/)
				.find((line) => line.startsWith(code + "\t"))
				?.split("\t")[1]
				?.split(" ")[0];
			if (fixed && fixed !== text) continue;
			graph.edges[text].push(code);
			added.push({
				text,
				code,
				position: row.candidates.indexOf(text) + 1,
				previousPageSize: old?.candidates.length ?? null,
			});
		}
		evidence.push({ code, targets: [...texts], ...row });
	}
	assert.ok(maxPage > 6, "展示页未成功扩大");
	const report = {
		schema,
		fingerprint: oracle.cacheDirectory().split(/[\\/]/).at(-1),
		targets: [...targets],
		queries: codes.size,
		maxPage,
		added,
		evidence,
	};
	writeFileSync(
		join(output, "probe.json"),
		JSON.stringify(report, null, 2) + "\n",
	);
	writeFileSync(
		join(output, "graph.json"),
		JSON.stringify(graphFile, null, 2) + "\n",
	);
	console.log(
		JSON.stringify({
			schema,
			targets: targets.size,
			queries: codes.size,
			maxPage,
			added,
		}),
	);
} finally {
	oracle.close();
}
