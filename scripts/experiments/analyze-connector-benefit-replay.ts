/** 校验私有分批回放，不把静态最优路径当作已验证收益。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { load } from "js-yaml";
import {
	assertPrivateObservation,
	assertUserDictionariesDisabled,
} from "../lib/connector-isolation";
import {
	invariantObservations,
	confirmedHan,
	type StageObservation,
} from "../lib/connector-stage-observations";
import {
	corpusReplayRoutes,
	refineCorpusRoutes,
} from "../lib/connector-stage-benefit";

const [modelArg, reportArg, replayArg, outputArg] = process.argv.slice(2);
assert(
	modelArg && reportArg && replayArg && outputArg,
	"需要模型、收益报告、回放目录、输出.json",
);
const root = resolve(replayArg),
	output = resolve(outputArg);
assert(!existsSync(output), "禁止覆盖旧报告");
const hash = (file: string) =>
	createHash("sha256").update(readFileSync(file)).digest("hex");
const json = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const report = json(resolve(reportArg)),
	prepared = json(join(root, "manifest.json"));
assert.equal(hash(resolve(reportArg)), prepared.reportSha256);
assert.equal(hash(resolve(modelArg)), report.evidence[resolve(modelArg)]);
const excluded = new Set(
	report.missing.map((r: any) => `${r.domain}/${r.index}`),
);
const domains = json(resolve(modelArg)).domains.map((d: any) => ({
	...d,
	segments: d.segments.filter(
		(_: string, i: number) => !excluded.has(`${d.id}/${i}`),
	),
}));
const manifest = json(join(root, "chunks.json"));
const binary = json(join(root, "..", "binary-cache-manifest.json"));
for (const [file, expected] of Object.entries(binary.files))
	assert.equal(hash(file), expected, `缓存词典变化：${file}`);
const evidence: Record<string, string> = {};
const result: Record<string, unknown> = {};
const values: Record<string, number[]> = {};
let failures = 0;
let pending = 0,
	missing = 0;
for (const variant of ["current", "proposed"] as const) {
	const rows: Record<string, StageObservation[]> = { forward: [], reverse: [] };
	const verified = new Set<string>();
	for (const batch of manifest.batches.filter(
		(b: any) => b.variant === variant,
	)) {
		const dir = join(root, "batches", batch.name),
			data = manifest.workers[batch.worker];
		const file = join(dir, "observations.json"),
			observation = json(file);
		evidence[file] = hash(file);
		assertPrivateObservation(observation, data);
		assert.equal(observation.version, "1.17.0");
		assert.equal(hash(observation.dll), observation.dllSha256);
		assert(typeof observation.prebuiltDataDir === "string");
		for (const name of readdirSync(observation.prebuiltDataDir).filter((n) =>
			n.endsWith(".bin"),
		))
			assert(
				binary.files[resolve(observation.prebuiltDataDir, name)],
				`未记录实际缓存词典：${name}`,
			);
		assert.equal(readFileSync(join(dir, "stderr.log"), "utf8"), "");
		const requests: string[] = json(join(dir, "requests.json"));
		assert.deepEqual(
			observation.rows.map((r: StageObservation) => r.code),
			requests.flatMap((c) => [c.slice(0, -1), c]),
		);
		if (!verified.has(data)) {
			assert(!readdirSync(data).some((n) => n.endsWith(".userdb")));
			assertUserDictionariesDisabled(
				load(
					readFileSync(
						join(data, "build", `${report.schema}.schema.yaml`),
						"utf8",
					),
				),
			);
			for (const [relative, expected] of Object.entries(
				manifest.files[variant],
			)) {
				assert.equal(
					hash(join(data, relative)),
					expected,
					`回放资源变化：${relative}`,
				);
				assert.equal(
					hash(join(root, variant, "data", relative)),
					expected,
					`模板变化：${relative}`,
				);
			}
			verified.add(data);
		}
		assert(batch.order === "forward" || batch.order === "reverse");
		rows[batch.order].push(...observation.rows);
	}
	const requests: string[] = json(join(root, variant, "requests.json"));
	const observed = invariantObservations(
		rows.forward,
		rows.reverse,
		requests.flatMap((c) => [c.slice(0, -1), c]),
	);
	const mismatches = report.replay[variant].routes.flatMap(
		(r: { word: string; input: string; cost: number }) => {
			const actual = confirmedHan(observed.get(r.input));
			assert.equal(
				r.cost,
				r.input.length + (r.input.match(/[A-Z]/g)?.length ?? 0),
				"路径成本不符",
			);
			return actual === r.word ? [] : [{ ...r, actual: actual ?? null }];
		},
	);
	failures += mismatches.length;
	const ownerText =
		variant === "current" ? report.currentOwnershipText : report.ownershipText;
	const routes = [
		...report.baselineRoutes,
		...report.replay[variant].routes,
		...ownerText
			.trim()
			.split(/\r?\n/)
			.map((line: string) => {
				const [code, word, cost] = line.split("\t");
				return { word, input: code + " ", cost: Number(cost) + 1 };
			}),
	];
	const before = corpusReplayRoutes(
		domains,
		routes.map((r) => ({ ...r, kind: "natural" as const })),
		[],
	);
	assert.deepEqual(
		before.values,
		report.domains.map(
			(d: any) =>
				d[variant === "current" ? "currentBuckets" : "proposedBuckets"],
		),
		"完整候选路径未复现筛选模型",
	);
	const refinement = refineCorpusRoutes(domains, routes, observed);
	values[variant] = refinement.values;
	pending += refinement.pending.length;
	missing += refinement.missing;
	result[variant] = {
		requests: requests.length,
		states: rows.forward.length + rows.reverse.length,
		mismatches,
		refinement,
	};
}
const comparison = domains.map((d: { id: string }, i: number) => ({
	id: d.id,
	current: values.current[i],
	proposed: values.proposed[i],
	gain: values.current[i] - values.proposed[i],
}));
const totalGain = comparison.reduce(
	(n: number, d: { gain: number }) => n + d.gain,
	0,
);
const regressions = comparison.filter((d: { gain: number }) => d.gain < 0);
writeFileSync(
	output,
	JSON.stringify(
		{
			status: missing
				? "coverage-lost"
				: pending
					? "refined-segmentations-require-more-observations"
					: "verified-achievable-segmentations",
			schema: report.schema,
			reportSha256: prepared.reportSha256,
			result,
			domains: comparison,
			adoptionGate: {
				evaluated: !missing && !pending,
				passed:
					missing || pending ? null : totalGain > 0 && regressions.length === 0,
				totalGain,
				regressions,
			},
			evidence,
			limits: [
				"观测覆盖旧首选并重新分段，所有选中路径核验后才报告可实现成本；不证明未观测输入产生的新目标或全局最短",
				"不含连续顶屏、长核心及未见语料泛化",
			],
		},
		null,
		2,
	) + "\n",
);
console.log(
	report.schema,
	"旧预测差异",
	failures,
	"待补验路径",
	pending,
	"失去覆盖片段",
	missing,
);
if (missing) process.exitCode = 1;
