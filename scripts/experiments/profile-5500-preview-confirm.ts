/** 隔离 DLL 对照：确认仍有效的候选预览，比较重输前缀与原会话续按 Space。
 * 不修改生产查询器，不复用实验观测，不与采集或其他性能测量并行运行。
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { plugin } from "bun";
import { ALL_BENCHMARK_SCHEMES } from "../lib/benchmark-schemes";
import { rootPath } from "../lib/paths";

type Observation = { candidates: string[]; commit: string; completed: boolean };
const digest = (value: string | Buffer) =>
	createHash("sha256").update(value).digest("hex");
const [id = "oc21-shape", directory = "output/current-5500"] =
	process.argv.slice(2);
const base = resolve(directory);
const scheme = ALL_BENCHMARK_SCHEMES.find((item) => item.id === id);
assert.ok(scheme);
const summary = JSON.parse(
	readFileSync(join(base, `${id}-summary.json`), "utf8"),
);
const recordsPath = join(
	summary.evidence.cache,
	`${scheme.schemaId}-4d142b17e258d371.jsonl`,
);
assert.ok(
	readdirSync(summary.evidence.cache).includes(basename(recordsPath)),
	"需要相同显式开关的观测缓存",
);
const cacheBytes = readFileSync(recordsPath);
const records = new Map<string, Observation>();
for (const line of cacheBytes.toString("utf8").trim().split("\n")) {
	const { code, ...observation } = JSON.parse(line);
	records.set(code, observation);
}
const sample = [...records]
	.filter(
		([code, value]) =>
			/^[a-zA-Z]+$/u.test(code) &&
			value.completed &&
			!value.commit &&
			value.candidates.length > 0 &&
			records.get(code + " ")?.completed,
	)
	.map(([code, preview]) => ({
		code,
		preview,
		confirmed: records.get(code + " ")!,
	}))
	.sort((a, b) => digest(a.code).localeCompare(digest(b.code)))
	.slice(0, 128);
assert.equal(sample.length, 128);

// 仅向本进程中的类插入诊断方法，原文件及原有查询逻辑不变。
const method = `
 benchmarkConfirmPreview(code: string) {
  const preview = this.observeUncached(code);
  if (!preview.completed || preview.commit) throw new Error("预览已失效");
  this.library.symbols.RimeProcessKey(this.session, 32, 0);
  const candidates = this.readCandidates();
  const commit = this.takeCommit();
  return { preview, confirmed: { candidates: commit ? [] : candidates, commit, completed: true } };
 }
`;
const oracleSource = readFileSync(
	rootPath("scripts/lib/rime-candidate-oracle.ts"),
);
plugin({
	name: "diagnostic-preview-confirm",
	setup(builder) {
		builder.onLoad({ filter: /rime-candidate-oracle\.ts$/u }, ({ path }) => {
			const source = readFileSync(path, "utf8"),
				marker = "\tdescription(): string {";
			assert.equal(
				source.split(marker).length,
				2,
				"查询器结构变化，先审阅诊断适配",
			);
			return {
				contents: source.replace(marker, method + marker),
				loader: "ts",
			};
		});
	},
});
const { RimeCandidateOracle } = await import("../lib/rime-candidate-oracle");
const oracle = new RimeCandidateOracle([scheme.schemaId], {
	cacheRoot: join(base, "preview-profile-cache", id),
	compiledCacheRoot: join(base, "compiled", id),
}) as InstanceType<typeof RimeCandidateOracle> & {
	benchmarkConfirmPreview(code: string): {
		preview: Observation;
		confirmed: Observation;
	};
};
const blocks: Array<{
	round: number;
	continuePreview: boolean;
	milliseconds: number;
	resultSha256: string;
}> = [];
try {
	assert.equal(
		basename(oracle.cacheDirectory()),
		basename(summary.evidence.cache),
		"对照部署与采集部署指纹不一致",
	);
	oracle.selectSchema(scheme.schemaId);
	oracle.setOptions({
		popping: true,
		buffered: false,
		character: false,
		ascii_mode: false,
		full_shape: false,
		traditionalization: false,
	});
	for (const item of sample.slice(0, 16))
		oracle.benchmarkConfirmPreview(item.code);
	for (let round = 0; round < 4; round++)
		for (const continuePreview of round % 2 ? [true, false] : [false, true]) {
			const outputs: Array<{ preview: Observation; confirmed: Observation }> =
				[];
			const started = performance.now();
			for (const { code } of sample)
				outputs.push(
					continuePreview
						? oracle.benchmarkConfirmPreview(code)
						: {
								preview: oracle.observeUncached(code),
								confirmed: oracle.observeUncached(code + " "),
							},
				);
			const milliseconds = performance.now() - started;
			for (const [index, actual] of outputs.entries())
				assert.deepEqual(
					actual,
					{
						preview: sample[index].preview,
						confirmed: sample[index].confirmed,
					},
					`${scheme.schemaId}/${sample[index].code}/${continuePreview}`,
				);
			blocks.push({
				round,
				continuePreview,
				milliseconds,
				resultSha256: digest(JSON.stringify(outputs)),
			});
		}
} finally {
	oracle.close();
}
const total = (continued: boolean) =>
	blocks
		.filter((block) => block.continuePreview === continued)
		.reduce((sum, block) => sum + block.milliseconds, 0);
const result = {
	id,
	definition:
		"每次请求的预览与确认组合成本；样本由冻结缓存确定；候选数组、提交和完成状态均与冻结观测逐项一致；不外推全程",
	sampleCount: sample.length,
	comparisonsPerMode: sample.length * 4,
	sampleSha256: digest(JSON.stringify(sample)),
	observationCacheSha256: digest(cacheBytes),
	originalOracleSha256: digest(oracleSource),
	diagnosticMethodSha256: digest(method),
	unchanged: true,
	originalMilliseconds: total(false),
	continuePreviewMilliseconds: total(true),
	previewPairReduction: 1 - total(true) / total(false),
	blocks,
};
writeFileSync(
	join(base, `${id}-preview-profile.json`),
	JSON.stringify(result, null, 2) + "\n",
);
console.log(JSON.stringify(result, null, 2));
