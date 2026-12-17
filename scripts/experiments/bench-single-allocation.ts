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
} from "../lib/benchmark-schemes";
const [schema, planArg, outputRoot = "output/single-bench-current"] =
	process.argv.slice(2);
const planPath = planArg && planArg !== "-" ? resolve(planArg) : null;
const scheme = ALL_BENCHMARK_SCHEMES.find((s) => s.schemaId === schema)!;
assert.ok(scheme);
const json = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const base = rootPath("output/single-repair-v4");
const input = json(join(base, "input.json")).schemas[schema];
const audit = json(
	join(
		base,
		"run",
		["snow_sipin", "snow_qingyun"].includes(schema) ? "snow_landao" : schema,
		"audit.json",
	),
).results[0].characters;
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
	for (const { code } of productionCharacterCodes(scheme.id, text, reading))
		add(text, code);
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
	compiledCacheRoot: rootPath("output/oracle-comparison/compiled"),
});
const observed = new Map<string, any>();
let executions = 0;
function observe(code: string) {
	if (observed.has(code)) return observed.get(code);
	executions++;
	const result = oracle.observeUncached(code, false, (prefix, row) => {
		if (observed.has(prefix))
			assert.deepEqual(row, observed.get(prefix), `前缀受路径污染 ${prefix}`);
		observed.set(prefix, row);
	});
	observed.set(code, result);
	return result;
}
const rows: any[] = [];
try {
	oracle.selectSchema(schema);
	oracle.setOptions({
		...allocationOptions,
		character: schema === "snow_qingyun",
	});
	for (const row of audit.filter((r: any) => r.rank > 0)) {
		const codes = new Set<string>();
		for (const route of input.targets[row.text].routes)
			for (let n = 1; n <= route.length; n++) codes.add(route.slice(0, n));
		let best: any = null;
		for (const code of [...codes].sort(
			(a, b) => physicalKeys(a) - physicalKeys(b) || a.localeCompare(b),
		)) {
			const result = observe(code);
			if (
				result.completed &&
				(result.commit || result.candidates[0]) === row.text
			) {
				best = {
					code,
					keys: physicalKeys(code),
					directCommit: !!result.commit,
				};
				break;
			}
		}
		const f = freq.get(row.text);
		assert.ok(f);
		rows.push({
			text: row.text,
			rank: row.rank,
			frequency: f.count,
			frequencyReading: f.reading,
			gbIntersection: gb.has(row.text),
			best,
		});
		if (rows.length % 1000 === 0) {
			if (best)
				assert.deepEqual(
					oracle.observeUncached(best.code, true),
					observed.get(best.code),
					"独立会话观测不一致",
				);
			console.log(`${schema}: ${rows.length}/8105，实际查询 ${executions}`);
			writeFileSync(
				join(output, "progress.json"),
				JSON.stringify({ schema, processed: rows.length, executions }) + "\n",
			);
		}
	}
	const stats = (selected: any[]) => {
		const covered = selected.filter((r) => r.best),
			missing = selected.filter((r) => !r.best);
		const totalFrequency = selected.reduce((s, r) => s + r.frequency, 0),
			coveredFrequency = covered.reduce((s, r) => s + r.frequency, 0);
		return {
			total: selected.length,
			covered: covered.length,
			missing: missing.map((r) => r.text),
			missingCount: missing.length,
			totalFrequency,
			coveredFrequency,
			missingFrequency: totalFrequency - coveredFrequency,
			coverage: covered.length / selected.length,
			frequencyCoverage: coveredFrequency / totalFrequency,
			meanKeysCovered:
				covered.reduce((s, r) => s + r.best.keys, 0) / covered.length,
			weightedMeanKeysCovered:
				covered.reduce((s, r) => s + r.best.keys * r.frequency, 0) /
				coveredFrequency,
			histogram: Object.fromEntries(
				[...new Set(covered.map((r) => r.best.keys))]
					.sort((a, b) => a - b)
					.map((k) => [k, covered.filter((r) => r.best.keys === k).length]),
			),
		};
	};
	assert.equal(rows.length, 8105);
	assert.equal(rows.filter((r) => r.gbIntersection).length, 6638);
	const report = {
		schema,
		name: scheme.shortName,
		variant: plan ? "isolated-allocation" : "production",
		contract:
			"全部词典读音+固顶短路径；真实逐键至首选出现的物理键数，大写计Shift。不含空格确认、选重、翻页，不是完整上屏平均击键数。加权使用冻结字频，允许非主读音；缺字显式报告，均值仅在已覆盖字内计算。",
		fingerprint: oracle.cacheDirectory().split(/[\\/]/).at(-1),
		planSha256:
			planArg && plan
				? createHash("sha256").update(readFileSync(planPath!)).digest("hex")
				: null,
		executions,
		observedCodes: observed.size,
		sets: {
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
