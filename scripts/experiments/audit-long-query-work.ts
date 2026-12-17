/** 离线重放已有观测；缺失即停止，不调用 Rime，不补造候选，不改生产输入。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { plugin } from "bun";
import { exact500Articles } from "../exact_500_articles";
import {
	undominatedBenchmarkAlternatives,
	type BenchmarkAlternative,
} from "../lib/benchmark-paths";
type Observation = {
	code: string;
	candidates: string[];
	commit: string;
	completed: boolean;
};
const [cacheArg, outputArg, id = "rc26-shape"] = process.argv.slice(2);
const optimized = process.argv.includes("--optimized");

plugin({
	name: "offline-terminal-connector-pruning",
	setup(builder) {
		builder.onLoad(
			{ filter: /generate_full_benchmark_reports\.ts$/ },
			(args) => {
				let contents = readFileSync(args.path, "utf8");
				const capture =
					"const alternatives = new Map<string, Alternative[]>();";
				assert.equal(contents.split(capture).length, 2);
				contents = contents.replace(
					capture,
					capture + "\n globalThis.__benchAuditAlternatives = alternatives;",
				);
				if (!optimized) {
					const start = contents.indexOf(
						"\t\t\t\t\t// BEGIN terminal connector pruning",
					);
					const endMarker = "\t\t\t\t\t// END terminal connector pruning\n";
					const end = contents.indexOf(endMarker, start);
					assert.ok(start >= 0 && end > start);
					contents =
						contents.slice(0, start) + contents.slice(end + endMarker.length);
				}
				return { contents, loader: "ts" };
			},
		);
	},
});
const { buildAlternatives, buildBenchmarkCorpus } = await import(
	"../generate_full_benchmark_reports"
);
assert.ok(cacheArg && outputArg, "需要缓存文件和输出 JSON 路径");
const bytes = readFileSync(resolve(cacheArg));
const text = bytes.toString("utf8");
// 活跃缓存可能正写末行；只读取完整行。
const lines = text
	.slice(0, text.lastIndexOf("\n") + 1)
	.split("\n")
	.filter(Boolean);
const observations = new Map<string, Observation>();
let inferableRecords = 0;
for (const line of lines) {
	const row: Observation = JSON.parse(line);
	for (let i = 1; i < row.code.length; i++) {
		const prefix = observations.get(row.code.slice(0, i));
		if (!prefix?.commit) continue;
		assert.deepEqual(
			{
				candidates: row.candidates,
				commit: row.commit,
				completed: row.completed,
			},
			{ candidates: [], commit: prefix.commit, completed: false },
			`前缀推断冲突 ${row.code}`,
		);
		inferableRecords++;
		break;
	}
	const previous = observations.get(row.code);
	if (previous) assert.deepEqual(previous, row, `缓存重复记录冲突 ${row.code}`);
	observations.set(row.code, row);
}
process.env.BENCHMARK_PHYSICAL = "1";
process.env.BENCHMARK_SHORTEST = "0";
const prepared = JSON.parse(
	readFileSync("output/append-generalization/corpora.json", "utf8"),
);
const segments = [
	...[...exact500Articles, exact500Articles[9]].flatMap((a) =>
		a.lines.flatMap((line) => line.match(/\p{Script=Han}{1,80}/gu) ?? []),
	),
	...prepared.corpora.flatMap((c: any) => c.sample.segments),
];
const corpus = buildBenchmarkCorpus(segments);
const calls = new Map<
	string,
	{ calls: number; repeated: number; uniqueInputs: Set<string> }
>();
const allSeen = new Set<string>();
let stop =
	"completed candidate generation (boundary checks intentionally not profiled)";
let resultSha256: string | null = null;
let missingInput: string | null = null;
const lookup = (code: string, kind: string) => {
	const caller =
		new Error().stack
			?.split("\n")
			.find((line) =>
				/generate_full_benchmark_reports\.ts|benchmark-ranking\.ts|benchmark-word-length\.ts/.test(
					line,
				),
			)
			?.trim() ?? "unknown";
	const key = `${kind}: ${caller}`;
	const stats = calls.get(key) ?? {
		calls: 0,
		repeated: 0,
		uniqueInputs: new Set<string>(),
	};
	stats.calls++;
	if (allSeen.has(code)) stats.repeated++;
	allSeen.add(code);
	stats.uniqueInputs.add(code);
	calls.set(key, stats);
	const row = observations.get(code);
	if (!row) {
		missingInput = code;
		throw new Error(`cache frontier at ${key}: ${JSON.stringify(code)}`);
	}
	return row;
};
try {
	const result = buildAlternatives(
		corpus,
		id as any,
		(code) => lookup(code, "candidates").candidates,
		(code) => {
			const row = lookup(code, "commit");
			return row.completed ? row.commit : "";
		},
		() => false,
	);
	resultSha256 = createHash("sha256")
		.update(
			JSON.stringify({ ...result, alternatives: [...result.alternatives] }),
		)
		.digest("hex");
} catch (error) {
	if (!(error instanceof Error) || !error.message.startsWith("cache frontier"))
		throw error;
	stop = error.message;
}
const report = {
	createdAt: new Date().toISOString(),
	optimized,
	resultSha256,
	missingInput,
	partialFrontierSha256: createHash("sha256")
		.update(
			JSON.stringify(
				[
					...((globalThis as any).__benchAuditAlternatives as Map<
						string,
						BenchmarkAlternative[]
					>),
				].map(([word, paths]) => [
					word,
					undominatedBenchmarkAlternatives(paths, true),
				]),
			),
		)
		.digest("hex"),
	cache: resolve(cacheArg),
	snapshotSha256: createHash("sha256").update(bytes).digest("hex"),
	completeCacheRecords: lines.length,
	uniqueCacheRecords: observations.size,
	prefixInference: {
		matchingRecords: inferableRecords,
		mismatches: 0,
		note: "记录包括查询及自动保存前缀，此数不是可节省的真实 Rime 调用数",
	},
	stop,
	totalCallbackCalls: [...calls.values()].reduce((s, r) => s + r.calls, 0),
	uniqueCallbackInputs: allSeen.size,
	stages: [...calls].map(([stage, s]) => ({
		stage,
		calls: s.calls,
		repeated: s.repeated,
		uniqueInputs: s.uniqueInputs.size,
	})),
};
writeFileSync(resolve(outputArg), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
