/** 冻结分配单字 bench：真实逐键最短首选码；缺字显式保留，不冒充全字集平均。 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { rootPath } from "../lib/paths";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import { physicalKeys } from "../lib/character-first-choice";
import {
	prepareAllocationSource,
	installAllocationFilter,
	allocationOptions,
} from "../lib/single-allocation-trial";
import {
	ALL_BENCHMARK_SCHEMES,
	productionCharacterCodes,
	qingyunReadingCodes,
	directOutputCodes,
	isPoppableFixedCode,
	isPoppableCode,
} from "../lib/benchmark-schemes";
import {
	bestSingleRoutes,
	preferredSingleRoutes,
} from "../lib/single-route-cost";
import {
	reusableSingleObservation,
	singleObservationBudget,
} from "../lib/single-observation-cache";
import { singleArgument, singleSample } from "../lib/single-benchmark-input";
const [schema, planArg, outputRoot = "output/single-bench-static"] =
	process.argv.slice(2);
const planPath = planArg && planArg !== "-" ? resolve(planArg) : null;
const scheme = ALL_BENCHMARK_SCHEMES.find((s) => s.schemaId === schema)!;
assert.ok(scheme);
const json = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const inputPath = singleArgument("--input")
	? resolve(singleArgument("--input")!)
	: undefined;
const base = rootPath("output/single-repair-v4");
const input = json(inputPath ?? join(base, "input.json")).schemas[schema];
assert.ok(input, `输入没有方案 ${schema}`);
const audit: any[] = inputPath
	? Object.entries(input.targets).map(([text, row]: [string, any]) => ({
			text,
			...row,
		}))
	: json(
			join(
				base,
				"run",
				["snow_sipin", "snow_qingyun"].includes(schema)
					? "snow_landao"
					: schema,
				"audit.json",
			),
		).results[0].characters;
const selected = singleSample(audit.filter((r: any) => r.rank > 0));
const referenceCache = process.argv.includes("--reference-cache");
const output = resolve(outputRoot, schema),
	source = join(output, "source");
mkdirSync(output, { recursive: true });
prepareAllocationSource(source);
const plan =
	planArg && planArg !== "-"
		? json(planPath!).result.find((r: any) => r.schema === schema)
		: null;
if (plan) {
	const original = new Map(
		audit.filter((r: any) => r.choice).map((r: any) => [r.text, r.choice.code]),
	);
	const changes = new Map<string, string>();
	for (const w of plan.witnesses)
		for (const c of w.changes) changes.set(c.text, c.after);
	for (const [text, code] of changes)
		if (original.get(text) === code) changes.delete(text);
	for (const g of plan.guards ?? []) changes.set(g.text, g.code);
	installAllocationFilter(source, changes);
}
const gb = new Set(
	readFileSync(rootPath("scripts/data/gb2312-hanzi.tsv"), "utf8")
		.split(/\r?\n/)
		.filter((l) => l && !l.startsWith("#"))
		.map((l) => l.split("\t")[0]),
);
const freq = new Map(
	readFileSync(
		rootPath("scripts/data/benchmark-character-frequency.tsv"),
		"utf8",
	)
		.split(/\r?\n/)
		.filter((l) => l && !l.startsWith("#"))
		.map((l) => {
			const [text, count, reading] = l.split("\t");
			return [text, { count: Number(count), reading }];
		}),
);
// 从当前词典重新生成普通路径与固顶/直接上屏路径，独立核对冻结输入有无漏枚举。
const regenerated = new Map<string, Set<string>>();
const poppable = new Set<string>();
const add = (text: string, code: string) => {
	if (!input.targets[text]) return;
	const set = regenerated.get(text) ?? new Set<string>();
	set.add(code);
	regenerated.set(text, set);
};
for (const line of readFileSync(
	rootPath("snow_pinyin.dict.yaml"),
	"utf8",
).split(/\r?\n/)) {
	const [text, reading] = line.split("\t");
	if (!reading || !input.targets[text]) continue;
	for (const route of productionCharacterCodes(scheme.id, text, reading)) {
		add(text, route.code);
		for (let n = 1; n <= route.code.length; n++) {
			const prefix = {
				code: route.code.slice(0, n),
				mainLength: Math.min(n, route.mainLength),
				auxiliaryLength: Math.max(0, n - route.mainLength),
			};
			if (isPoppableCode(scheme.id, prefix))
				poppable.add(text + "\t" + prefix.code);
		}
	}
}
for (const line of readFileSync(rootPath(scheme.fixedFile), "utf8").split(
	/\r?\n/,
)) {
	const [code, texts] = line.split("\t");
	if (code && texts) for (const text of texts.split(" ")) add(text, code);
}
for (const [text, code] of directOutputCodes(scheme.id)) add(text, code);
if (schema === "snow_qingyun") {
	for (const line of readFileSync(
		rootPath("snow_qingyun.dict.yaml"),
		"utf8",
	).split(/\r?\n/)) {
		const [text, reading] = line.split("\t");
		if (!reading || !input.targets[text]) continue;
		for (const { code } of qingyunReadingCodes(reading.split(" ")))
			add(text, code);
	}
}
const routeGaps: any[] = [];
for (const [text, codes] of regenerated)
	for (const code of codes)
		if (!input.targets[text].routes.includes(code))
			routeGaps.push({ text, code });
writeFileSync(
	join(output, "route-audit.json"),
	JSON.stringify({ routeGaps }, null, 2) + "\n",
);
assert.equal(
	routeGaps.length,
	0,
	"当前生成器发现冻结输入漏码，先修输入再 bench",
);
const oracle = new RimeCandidateOracle([schema], {
	sourceDirectory: source,
	cacheRoot: join(output, "cache"),
	compiledCacheRoot: resolve(
		singleArgument("--compiled-cache-root") ??
			rootPath("output/oracle-comparison/compiled", schema),
	),
});
const users = new Map<string, number>();
for (const row of selected) {
	const prefixes = new Set<string>();
	for (const route of input.targets[row.text].routes)
		for (let n = 1; n <= route.length; n++) prefixes.add(route.slice(0, n));
	for (const prefix of prefixes)
		users.set(prefix, (users.get(prefix) ?? 0) + 1);
}
const observed = new Map<string, any>();
let executions = 0;
function observe(code: string, budget: number, target: string) {
	const cached = observed.get(code);
	if (reusableSingleObservation(cached, budget, referenceCache, target))
		return cached.result;
	executions++;
	const queryBudget = singleObservationBudget(
		budget,
		physicalKeys(code),
		(users.get(code) ?? 0) > 1,
		referenceCache,
	);
	const result = oracle.observePages(code, queryBudget);
	observed.set(code, { budget: queryBudget, result });
	return result;
}
const rows: any[] = [];
const startedAt = performance.now();
let queryStartedAt = 0;
try {
	oracle.selectSchema(schema);
	oracle.setOptions({
		...allocationOptions,
		character: schema === "snow_qingyun",
	});
	queryStartedAt = performance.now();
	for (const row of selected) {
		const codes = new Set<string>();
		for (const route of input.targets[row.text].routes)
			for (let n = 1; n <= route.length; n++) codes.add(route.slice(0, n));
		const routes: any[] = [];
		let best: ReturnType<typeof bestSingleRoutes<any>> = {
			encoding: null,
			stream: null,
		};
		for (const code of [...codes].sort(
			(a, b) => physicalKeys(a) - physicalKeys(b) || a.localeCompare(b),
		)) {
			const encodingKeys = physicalKeys(code);
			const bound = Math.max(
				best.encoding?.keys ?? 12,
				best.stream?.keys ?? 13,
			);
			const preferred = preferredSingleRoutes(routes);
			const firstBound = preferred.selectionFallback
				? Infinity
				: Math.max(
						preferred.preferred.encoding?.keys ?? Infinity,
						preferred.preferred.stream?.keys ?? Infinity,
					);
			if (encodingKeys > Math.max(bound, firstBound)) break;
			const result = observe(code, Math.max(0, bound - encodingKeys), row.text);
			if (!result.completed) continue;
			if (result.commit === row.text)
				routes.push({
					code,
					encodingKeys,
					pageKeys: 0,
					selectionKeys: 0,
					canPop:
						poppable.has(row.text + "\t" + code) ||
						isPoppableFixedCode(scheme.id, code),
					directCommit: true,
				});
			if (!result.commit)
				for (const page of result.pages) {
					for (const [slot, text] of page.candidates.entries()) {
						if (text !== row.text) continue;
						routes.push({
							code,
							encodingKeys,
							pageKeys: page.page,
							selectionKeys: page.page === 0 && slot === 0 ? 0 : 1,
							canPop:
								page.page === 0 &&
								slot === 0 &&
								(poppable.has(row.text + "\t" + code) ||
									isPoppableFixedCode(scheme.id, code)),
							pageSize: page.pageSize,
							slot,
							selectKeys: page.selectKeys,
						});
					}
				}
			best = bestSingleRoutes(routes);
		}
		const choice = preferredSingleRoutes(routes);
		const verified = new Set<string>();
		for (const winner of [
			best.encoding,
			best.stream,
			choice.preferred.encoding,
			choice.preferred.stream,
		]) {
			const r = winner?.route;
			if (!r || !r.selectionKeys) continue;
			const key = `${r.code}/${r.pageKeys}/${r.slot}`;
			if (verified.has(key)) continue;
			oracle.verifyPageSelection(r.code, r.pageKeys, r.slot, row.text);
			verified.add(key);
		}
		const f = freq.get(row.text);
		assert.ok(f);
		rows.push({
			text: row.text,
			rank: row.rank,
			frequency: f.count,
			frequencyReading: f.reading,
			gbIntersection: gb.has(row.text),
			best: choice.preferred,
			globalBest: choice.global,
			selectionFallback: choice.selectionFallback,
		});
		if (rows.length % 1000 === 0) {
			console.log(`${schema}: ${rows.length}/8105，实际查询 ${executions}`);
			writeFileSync(
				join(output, "progress.json"),
				JSON.stringify({ schema, processed: rows.length, executions }) + "\n",
			);
		}
	}
	const stats = (selected: any[]) =>
		Object.fromEntries(
			["encoding", "stream"].map((track) => {
				const covered = selected.filter((r) => r.best[track]);
				const frequency = covered.reduce((s, r) => s + r.frequency, 0);
				return [
					track,
					{
						total: selected.length,
						covered: covered.length,
						missing: selected.filter((r) => !r.best[track]).map((r) => r.text),
						mean:
							covered.reduce((s, r) => s + r.best[track].keys, 0) /
							covered.length,
						weightedMean:
							covered.reduce(
								(s, r) => s + r.frequency * r.best[track].keys,
								0,
							) / frequency,
						coveredFrequency: frequency,
						totalFrequency: selected.reduce((s, r) => s + r.frequency, 0),
					},
				];
			}),
		);
	const queryMs = performance.now() - queryStartedAt;
	assert.equal(rows.length, selected.length);
	if (!singleArgument("--sample")) {
		assert.equal(rows.length, 8105);
		assert.equal(rows.filter((r) => r.gbIntersection).length, 6638);
	}
	const report = {
		schema,
		name: scheme.shortName,
		variant: plan ? "isolated-allocation" : "production",
		contract:
			"static-single-v2-first-choice-priority: both tracks include selection and page keys; stream adds one space iff not poppable; first-choice routes preferred; selection fallback only if absent; global optimum separate; initial search bound 12 encoding / 13 stream keys, unresolved characters explicitly reported",
		options: { ...allocationOptions, character: schema === "snow_qingyun" },
		fingerprint: oracle.cacheDirectory().split(/[\\/]/).at(-1),
		runtimeDll: oracle.runtimeDll,
		runtimeDllSha256: createHash("sha256")
			.update(readFileSync(oracle.runtimeDll))
			.digest("hex"),
		planSha256:
			planArg && plan
				? createHash("sha256").update(readFileSync(planPath!)).digest("hex")
				: null,
		executions,
		queryMs,
		searchAndReportMs: performance.now() - startedAt,
		cacheStrategy: referenceCache
			? "reference"
			: "target-pages-and-one-page-prefetch",
		inputSha256: inputPath
			? createHash("sha256").update(readFileSync(inputPath)).digest("hex")
			: null,
		observedCodes: observed.size,
		selectionFallbackCount: rows.filter((r: any) => r.selectionFallback).length,
		sets: {
			globalNormative: stats(
				rows.map((r: any) => ({ ...r, best: r.globalBest })),
			),
			globalGbIntersection: stats(
				rows
					.filter((r: any) => r.gbIntersection)
					.map((r: any) => ({ ...r, best: r.globalBest })),
			),
			normative: stats(rows),
			gbIntersection: stats(rows.filter((r) => r.gbIntersection)),
		},
		rows,
	};
	writeFileSync(
		join(output, "bench.json"),
		JSON.stringify(report, null, 2) + "\n",
	);
	writeFileSync(
		join(output, "observations.jsonl"),
		[...observed]
			.map(([code, r]) => JSON.stringify({ code, ...r }))
			.join("\n") + "\n",
	);
	console.log(JSON.stringify({ schema, sets: report.sets }));
} finally {
	oracle.close();
}
