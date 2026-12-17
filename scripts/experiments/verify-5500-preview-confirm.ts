/** 全量核对冻结语料中所有可续按的字母码预览，不改写历史观测缓存。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ALL_BENCHMARK_SCHEMES } from "../lib/benchmark-schemes";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import { withReadOnlySbxhSource } from "../lib/sbxh-benchmark-source";

const [
	id = "oc21-shape",
	directory = "output/current-5500-verified",
	output = "output/preview-production-verification",
] = process.argv.slice(2);
const base = resolve(directory),
	destination = resolve(output),
	scheme = ALL_BENCHMARK_SCHEMES.find((s) => s.id === id);
assert.ok(scheme || id === "sbxh");
mkdirSync(destination, { recursive: true });
const sha = (bytes: string | Buffer) =>
	createHash("sha256").update(bytes).digest("hex");
const summary = JSON.parse(
	readFileSync(join(base, `${id}-summary.json`), "utf8"),
);
const filename = `${scheme?.schemaId ?? "sbxh"}-${scheme ? "4d142b17e258d371" : "4f53cda18c2baa0c"}.jsonl`;
assert.ok(readdirSync(summary.evidence.cache).includes(filename));
const bytes = readFileSync(join(summary.evidence.cache, filename));
type Observation = { candidates: string[]; commit: string; completed: boolean };
const records = new Map<string, Observation>();
for (const line of bytes.toString("utf8").trim().split("\n")) {
	const { code, ...row } = JSON.parse(line);
	records.set(code, row);
}
const pairs = [...records]
	.filter(
		([code, row]) =>
			/^[a-zA-Z]+$/u.test(code) &&
			row.completed &&
			!row.commit &&
			row.candidates.length &&
			records.has(code + " "),
	)
	.sort(([a], [b]) => a.localeCompare(b));
assert.ok(pairs.length > 0);
const options = {
	popping: true,
	buffered: false,
	character: false,
	ascii_mode: false,
	full_shape: false,
	traditionalization: false,
};
const create = (reuse: boolean) => {
	const setup = (source?: string) =>
		new RimeCandidateOracle([scheme?.schemaId ?? "sbxh"], {
			cacheRoot: join(destination, "cache", id),
			compiledCacheRoot: join(destination, "compiled", id),
			externalSbxhDirectory: source,
			reusePreviewConfirmation: reuse,
		});
	const oracle = scheme
		? setup()
		: withReadOnlySbxhSource(join(process.env.APPDATA!, "Rime"), setup);
	oracle.selectSchema(scheme?.schemaId ?? "sbxh");
	if (scheme) oracle.setOptions(options);
	return oracle;
};
const expectedHash = createHash("sha256"),
	actualHash = createHash("sha256");
const oracle = create(true),
	started = performance.now();
let tested = 0,
	stats: ReturnType<RimeCandidateOracle["cacheStats"]>;
try {
	for (const [code, expectedPreview] of pairs) {
		const preview = oracle.observeUncached(code),
			confirmed = oracle.observeUncached(code + " "),
			expectedConfirmed = records.get(code + " ")!;
		assert.deepEqual(preview, expectedPreview, `${id}/${code}/预览`);
		assert.deepEqual(confirmed, expectedConfirmed, `${id}/${code}/确认`);
		expectedHash.update(
			JSON.stringify([code, expectedPreview, expectedConfirmed]),
		);
		actualHash.update(JSON.stringify([code, preview, confirmed]));
		tested++;
		if (tested % 500 === 0)
			console.log(
				JSON.stringify({
					id,
					tested,
					total: pairs.length,
					seconds: (performance.now() - started) / 1000,
				}),
			);
	}
	assert.equal(oracle.cacheStats().previewConfirmationHits, pairs.length);
	const code = pairs[0][0];
	for (const mutate of [
		() => oracle.setOptions(scheme ? options : {}),
		() => oracle.replayCommittedText(" "),
		() => oracle.observePages(code, 0),
		() => oracle.selectSchema(scheme?.schemaId ?? "sbxh"),
	]) {
		oracle.observeUncached(code);
		const hits = oracle.cacheStats().previewConfirmationHits;
		mutate();
		assert.deepEqual(
			oracle.observeUncached(code + " "),
			records.get(code + " "),
		);
		assert.equal(
			oracle.cacheStats().previewConfirmationHits,
			hits,
			"会话操作后必须重输",
		);
	}
	stats = oracle.cacheStats();
} finally {
	oracle.close();
}
const originalSha256 = expectedHash.digest("hex"),
	optimizedSha256 = actualHash.digest("hex");
assert.equal(originalSha256, optimizedSha256);
const profile: Array<{
	round: number;
	reuse: boolean;
	milliseconds: number;
	sha256: string;
}> = [];
if (["oc21-shape", "rc26-shape"].includes(id)) {
	const sample = [...pairs]
		.sort(([a], [b]) => sha(a).localeCompare(sha(b)))
		.slice(0, 128);
	for (let round = 0; round < 4; round++)
		for (const reuse of round % 2 ? [true, false] : [false, true]) {
			const instance = create(reuse);
			try {
				for (const [code] of sample.slice(0, 16)) {
					instance.observeUncached(code);
					instance.observeUncached(code + " ");
				}
				const outputs: Observation[][] = [];
				const begin = performance.now();
				for (const [code] of sample)
					outputs.push([
						instance.observeUncached(code),
						instance.observeUncached(code + " "),
					]);
				const milliseconds = performance.now() - begin;
				for (const [index, [code, preview]] of sample.entries())
					assert.deepEqual(outputs[index], [preview, records.get(code + " ")]);
				profile.push({
					round,
					reuse,
					milliseconds,
					sha256: sha(JSON.stringify(outputs)),
				});
			} finally {
				instance.close();
			}
		}
}
const report = {
	id,
	definition:
		"冻结5500字语料全部符合条件的字母码预览及确认与历史真实观测逐项一致；生产默认路径开启续按；性能为代表方案512对输入/模式的确认阶段，不外推全程",
	tested,
	originalSha256,
	optimizedSha256,
	unchanged: true,
	observationCacheSha256: sha(bytes),
	oracleSha256: sha(
		readFileSync(resolve("scripts/lib/rime-candidate-oracle.ts")),
	),
	querySha256: sha(
		readFileSync(resolve("scripts/lib/rime-candidate-query.ts")),
	),
	stats: stats!,
	profile,
};
writeFileSync(
	join(destination, `${id}.json`),
	JSON.stringify(report, null, 2) + "\n",
);
console.log(
	JSON.stringify({
		id,
		tested,
		unchanged: true,
		seconds: (performance.now() - started) / 1000,
	}),
);
