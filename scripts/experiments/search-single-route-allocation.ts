/** 逐键引擎约束的增广搜索：失败整链回滚，接受前保护原码长及所有已补齐字。 */
import assert from "node:assert/strict";
import {
	allocationProposals,
	allocationOverrides,
} from "../lib/single-allocation-search";
import { writeFileSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { rootPath } from "../lib/paths";
import { physicalKeys } from "../lib/character-first-choice";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import {
	prepareAllocationSource,
	installAllocationFilter,
	queryAllocation,
	allocationOptions,
} from "../lib/single-allocation-trial";

const [schema, graphPath, outputRoot, guardMode] = process.argv.slice(2);
const base = rootPath("output/single-repair-v4");
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const graph = read(
	graphPath
		? resolve(graphPath)
		: join(base, "route-allocation-preserve-length.json"),
).result.find((r: any) => r.schema === schema);
assert.ok(graph?.edges, "先生成 --preserve-length --export-edges 候选图");
const rows = read(join(base, "run", schema, "audit.json")).results[0]
	.characters;
const input = read(join(base, "input.json")).schemas[schema];
const original = new Map<string, string>(
	rows.filter((r: any) => r.choice).map((r: any) => [r.text, r.choice.code]),
);
let assigned = new Map(original);
let activeGuards = new Set<string>();
const output = resolve(
	outputRoot ?? "output/single-allocation-stateful",
	schema,
);
const source = join(output, "source");
prepareAllocationSource(source);
const livePath = join(output, "owners.lua");
writeFileSync(livePath, "return {}\n");
installAllocationFilter(source, new Map(), livePath);
const oracle = new RimeCandidateOracle([schema], {
	sourceDirectory: source,
	cacheRoot: join(output, "search-cache"),
	compiledCacheRoot: rootPath("output/oracle-comparison/compiled"),
});
const overrides = (map: Map<string, string>, guards = new Set<string>()) =>
	allocationOverrides(original, map, guards);
function publish(map: Map<string, string>, guards = new Set<string>()) {
	const changes = overrides(map, guards);
	assert.equal(new Set(map.values()).size, map.size);
	writeFileSync(
		livePath,
		"return {\n" +
			[...changes]
				.map(
					([text, code]) => `[${JSON.stringify(code)}]=${JSON.stringify(text)}`,
				)
				.join(",\n") +
			"\n}\n",
	);
}
// 不使用跨试案的观测缓存；每条查询重新清空输入、逐键运行真实 postpone。
function validate(map: Map<string, string>, guards = new Set<string>()) {
	publish(map, guards);
	const changes = overrides(map, guards);
	const evidence: any[] = [];
	for (const [text, code] of changes) {
		const row = queryAllocation(oracle, text, code);
		if (!row.choice)
			return { ok: false, text, reason: "assigned-not-first", evidence: [row] };
	}
	const changedCodes = [...changes.values()];
	const affected = rows.filter(
		(r: any) =>
			r.choice &&
			(changes.has(r.text) ||
				changedCodes.some((code) => r.choice.code.startsWith(code))),
	);
	for (const row of affected) {
		const routes = [
			row.choice.code,
			...(changes.has(row.text) ? [changes.get(row.text)!] : []),
		];
		let best: any = null;
		const observations: any[] = [];
		const check = (code: string) => {
			const result = queryAllocation(oracle, row.text, code);
			observations.push(result);
			if (result.choice && (!best || result.choice.keys < best.keys))
				best = result.choice;
		};
		for (const route of routes) check(route);
		if (!best || best.keys > row.choice.keys) {
			// 原路线不再成立时，检查所有不长于原最短码的合法前缀，避免把可等长改道误判为退化。
			const alternatives = new Set<string>();
			for (const route of input.targets[row.text].routes) {
				let prefix = "";
				for (const key of route) {
					if (physicalKeys(prefix + key) > row.choice.keys) break;
					prefix += key;
				}
				if (prefix && !routes.includes(prefix)) alternatives.add(prefix);
			}
			for (const route of alternatives) {
				check(route);
				if (best && best.keys <= row.choice.keys) break;
			}
		}
		evidence.push({ text: row.text, before: row.choice, after: best });
		if (!best || best.keys > row.choice.keys)
			return {
				ok: false,
				text: row.text,
				reason: "prefix-state-regression",
				evidence: observations,
			};
	}
	return { ok: true, checked: affected.length, evidence };
}
const attempts: any[] = [];
const accepted: any[] = [];
const missing = rows.filter((r: any) => r.rank > 0 && !r.choice);
const limit = 2000;
// 引擎指出的退化字可能不在原增广链中；允许为它另找等长路径，再验证整个累计分配。
function repairPrefixState(
	map: Map<string, string>,
	target: string,
	pass: number,
	seen: Set<string>,
	budget: { remaining: number },
	depth = 0,
	guards = activeGuards,
): {
	map: Map<string, string>;
	guards: Set<string>;
	result: ReturnType<typeof validate>;
} | null {
	const key = JSON.stringify(
		[...overrides(map, guards)].sort(([a], [b]) => a.localeCompare(b)),
	);
	if (seen.has(key) || budget.remaining <= 0) return null;
	seen.add(key);
	budget.remaining--;
	const result = validate(map, guards);
	attempts.push({
		target,
		pass,
		repairDepth: depth,
		changes: [...overrides(map, guards)],
		guards: [...guards],
		...result,
	});
	if (result.ok) return { map, guards, result };
	if (depth >= (guardMode === "--guard-original" ? 12 : 3) || !result.text)
		return null;
	if (
		guardMode === "--guard-original" &&
		original.has(result.text) &&
		map.get(result.text) === original.get(result.text) &&
		!guards.has(result.text)
	) {
		const guarded = repairPrefixState(
			map,
			target,
			pass,
			seen,
			budget,
			depth + 1,
			new Set(guards).add(result.text),
		);
		if (guarded) return guarded;
	}
	for (const next of allocationProposals(graph.edges, result.text, map)) {
		const safe = repairPrefixState(
			next,
			target,
			pass,
			seen,
			budget,
			depth + 1,
			guards,
		);
		if (safe) return safe;
		if (budget.remaining <= 0) break;
	}
	return null;
}
try {
	oracle.selectSchema(schema);
	oracle.setOptions(allocationOptions);
	// 重放上一轮完整图分配，保留已知失败的逐键反例，作为修正约束的回归证据。
	const prior = new Map(original);
	for (const w of graph.witnesses)
		for (const c of w.changes) prior.set(c.text, c.after);
	const priorValidation = validate(prior);
	console.log(
		JSON.stringify({
			schema,
			priorAccepted: priorValidation.ok,
			priorFailure: priorValidation.text,
		}),
	);
	let progress = true,
		pass = 0;
	const seenPlans = new Set<string>();
	while (progress) {
		progress = false;
		pass++;
		for (const row of missing.filter((r: any) => !assigned.has(r.text))) {
			let examined = 0,
				capped = false;
			const budget = { remaining: limit };
			for (const next of allocationProposals(graph.edges, row.text, assigned)) {
				if (examined++ >= limit || budget.remaining <= 0) {
					capped = true;
					break;
				}
				const safe = repairPrefixState(next, row.text, pass, seenPlans, budget);
				if (!safe) continue;
				const result = safe.result;
				const safeMap = safe.map;
				if (result.ok) {
					accepted.push({
						text: row.text,
						changes: [...safeMap]
							.filter(([t, c]) => assigned.get(t) !== c)
							.map(([text, after]) => ({
								text,
								before: assigned.get(text) ?? null,
								after,
							})),
					});
					assigned = safeMap;
					activeGuards = safe.guards;
					progress = true;
					console.log(
						`${schema}: 接受 ${row.text}，累计 ${accepted.length}，受影响原字 ${result.checked}`,
					);
					break;
				}
			}
			if (capped)
				attempts.push({ target: row.text, pass, capped: true, limit });
		}
	}
	publish(assigned, activeGuards);
	const final = validate(assigned, activeGuards);
	assert.ok(final.ok, "最终累计分配未通过前缀状态验证");
	const report = {
		schema,
		guards: [...activeGuards],
		guardMode: guardMode === "--guard-original",
		maxRepairDepth: guardMode === "--guard-original" ? 12 : 3,
		contract:
			"引擎逐键验证，原首选码长不增；仅使用指定输入图的已观测候选边；每字每轮最多2000条主链和2000次引擎试案，默认连锁修复最多3层，原码位保护模式最多12层；非全局最优或无解证明。动态映射搜索后须冻结映射全量复核。",
		priorValidation,
		attempts,
		final,
		gained: accepted.map((r) => r.text),
		remaining: missing
			.filter((r: any) => !assigned.has(r.text))
			.map((r: any) => r.text),
	};
	writeFileSync(
		join(output, "search.json"),
		JSON.stringify(report, null, 2) + "\n",
	);
	writeFileSync(
		join(output, "plan.json"),
		JSON.stringify(
			{
				result: [
					{
						schema,
						witnesses: accepted,
						guards: [...activeGuards].map((text) => ({
							text,
							code: assigned.get(text),
						})),
						retainedRoutes: Object.fromEntries(
							(final.evidence ?? [])
								.filter((r: any) => r.after)
								.map((r: any) => [r.text, r.after.code]),
						),
					},
				],
			},
			null,
			2,
		) + "\n",
	);
	console.log(
		JSON.stringify({
			schema,
			gained: report.gained,
			remaining: report.remaining,
			attempts: attempts.length,
		}),
	);
} finally {
	oracle.close();
}
