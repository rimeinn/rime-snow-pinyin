/** 汇总冻结隔离结果，并定位剩余字在已观测图中的码位瓶颈。 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { rootPath } from "../lib/paths";
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const [
	searchRoot = "output/single-allocation-stateful",
	verifiedRoot = "output/single-allocation-stateful-verified",
	graphRoot,
] = process.argv.slice(2);
const base = rootPath("output/single-repair-v4");
const graphs = read(join(base, "route-allocation-preserve-length.json")).result;
const gb = new Set(
	readFileSync(rootPath("scripts/data/gb2312-hanzi.tsv"), "utf8")
		.split(/\r?\n/)
		.filter((line) => line && !line.startsWith("#"))
		.map((line) => line.split("\t")[0]),
);
const results = [];
for (const originalGraph of graphs) {
	const schema = originalGraph.schema;
	const graph = graphRoot
		? read(rootPath(`${graphRoot}/${schema}/graph.json`)).result.find(
				(r: any) => r.schema === schema,
			)
		: originalGraph;
	const search = read(rootPath(`${searchRoot}/${schema}/search.json`));
	const plan = read(rootPath(`${searchRoot}/${schema}/plan.json`)).result[0];
	const verified = read(rootPath(`${verifiedRoot}/${schema}/report.json`));
	assert.equal(verified.regressions.length, 0);
	assert.equal(verified.failed.length, 0);
	assert.deepEqual(
		[...verified.gained.map((r: any) => r.text)].sort(),
		[...search.gained].sort(),
	);
	const rows = read(join(base, "run", schema, "audit.json")).results[0]
		.characters;
	assert.equal(rows.filter((r: any) => r.rank > 0).length, 8105);
	assert.equal(
		rows.filter((r: any) => r.rank > 0 && gb.has(r.text)).length,
		6638,
	);
	const assigned = new Map<string, string>(
		rows.filter((r: any) => r.choice).map((r: any) => [r.text, r.choice.code]),
	);
	for (const w of plan.witnesses)
		for (const c of w.changes) assigned.set(c.text, c.after);
	const original = new Map<string, string>(
		rows.filter((r: any) => r.choice).map((r: any) => [r.text, r.choice.code]),
	);
	const guards = new Set((plan.guards ?? []).map((g: any) => g.text));
	const changed = [...assigned].filter(
		([text, code]) => original.get(text) !== code || guards.has(text),
	);
	assert.deepEqual(
		new Map(verified.chainRows.map((r: any) => [r.text, r.code])),
		new Map(changed),
		"冻结验证与最终计划不一致",
	);
	const owners = new Map([...assigned].map(([text, code]) => [code, text]));
	const bottlenecks = search.remaining.map((target: string) => {
		const texts = new Set<string>([target]),
			codes = new Set<string>(),
			free = new Set<string>();
		const queue = [target];
		for (let i = 0; i < queue.length; i++)
			for (const code of graph.edges[queue[i]] ?? []) {
				codes.add(code);
				const owner = owners.get(code);
				if (!owner) free.add(code);
				else if (!texts.has(owner)) {
					texts.add(owner);
					queue.push(owner);
				}
			}
		return {
			text: target,
			reason: free.size
				? "engine-state-or-search-bound"
				: "observed-graph-capacity",
			characters: [...texts],
			codes: [...codes],
			freeCodes: [...free],
			deficit: texts.size - codes.size,
		};
	});
	const result = {
		schema,
		name: graph.name,
		before: graph.missing,
		gained: search.gained.length,
		remaining: search.remaining,
		gbIntersectionRemaining: search.remaining.filter((t: string) => gb.has(t)),
		verified: verified.retained.length,
		regressions: verified.regressions.length,
		attempts: search.attempts.length,
		capped: search.attempts.some((a: any) => a.capped),
		bottlenecks,
	};
	results.push(result);
	console.log(
		JSON.stringify({
			...result,
			bottlenecks: bottlenecks.map(({ text, reason, deficit }: any) => ({
				text,
				reason,
				deficit,
			})),
		}),
	);
}
writeFileSync(
	rootPath(`${searchRoot}/summary.json`),
	JSON.stringify(
		{
			note: "8105规范汉字及6638交集；全部词典读音。容量瓶颈仅对冻结已观测候选图成立，不证明完整引擎无解。",
			results,
		},
		null,
		2,
	) + "\n",
);
