// 仅替换冰雪莲道模型列；其他方案的已冻结复算结果逐项保持原样。
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import {
	buildCurrentBenchmark,
	currentLayoutIds,
	latestCurrentBenchmark,
	validateProductionContracts,
	writeCurrentBenchmarkReport,
} from "./lib/current-layout-benchmark";
import { readmeBenchmarkRows } from "./lib/readme-benchmark-rows";
import { rootPath } from "./lib/paths";

const htmlPath = process.argv[2];
if (!htmlPath)
	throw new Error(
		"用法：bun scripts/import-liandao-benchmark.ts <a7_CKT_R11.html>",
	);
const html = readFileSync(htmlPath);
const digest = createHash("sha256").update(html).digest("hex");
const frozen = JSON.parse(
	readFileSync(rootPath("docs/liandao-wsx4-source.json"), "utf8"),
);
assert.equal(
	digest,
	frozen.sourceFiles["a7_CKT_R11.html"],
	"页面不是已审阅来源",
);
const match = html
	.toString()
	.match(/<script id="payload"[^>]*>([\s\S]*?)<\/script>/u);
assert.ok(match);
const payload = JSON.parse(
	gunzipSync(Buffer.from(match[1], "base64")).toString(),
);
// 新页面的 v2 压缩行与原六列合同等价；先还原再交给既有统计器。
for (const id of [currentLayoutIds.Liandao, currentLayoutIds.Huandao]) {
	const native = payload.tonedContractBenchmark.schemes.research[id];
	const packed = native.filterRowsPacked;
	if (packed?.version !== 2) continue;
	const codes = packed.codes.split("\n");
	const indices = packed.sequential
		? codes.map((_: string, i: number) => i)
		: packed.indices
				.split(",")
				.map((index: string) => Number.parseInt(index, 36));
	assert.equal(codes.length, indices.length);
	native.filterRows = codes.map((line: string, i: number) => {
		const descriptor = payload.tonedFilterRowPool.rows[indices[i]];
		assert.ok(descriptor);
		const [text, reading, weight, kind] = descriptor;
		const tab = line.indexOf("\t"),
			space = line.indexOf(" ");
		const main =
			tab >= 0 ? line.slice(0, tab) : space >= 0 ? line.slice(0, space) : line;
		const terminal =
			tab >= 0
				? line.slice(tab + 1)
				: space >= 0
					? main + line.slice(space + 1)
					: main;
		assert.ok(typeof main === "string" && typeof terminal === "string");
		return [text, reading, main, terminal, weight, kind];
	});
	assert.equal(native.filterRows.length, 289644);
}
const baseline = latestCurrentBenchmark()!;
assert.deepEqual(
	payload.cktV52.references,
	baseline.references,
	"跨列比较参考必须相同",
);
const input = structuredClone(baseline);
input.layoutIds.Liandao = currentLayoutIds.Liandao;
// 不把旧布局未重测的统计量迁到新 ID 下。
for (const values of Object.values(input.metrics) as Record<string, unknown>[])
	values.Liandao = null;
const fresh = buildCurrentBenchmark(payload, digest, input);
const snapshot = structuredClone(baseline);
snapshot.date = "2026-12-08";
snapshot.layoutIds.Liandao = fresh.layoutIds.Liandao;
for (const field of ["native", "contracts", "details"])
	snapshot[field].Liandao = fresh[field].Liandao;
for (const [key, values] of Object.entries(fresh.metrics) as [string, any][]) {
	snapshot.metrics[key] ??= {};
	snapshot.metrics[key].Liandao = values.Liandao;
}
snapshot.inputs["config/snow-jiandao-toned-mapping.json"] =
	fresh.inputs["config/snow-jiandao-toned-mapping.json"];
snapshot.sourcesByScheme ??= Object.fromEntries(
	Object.keys(snapshot.layoutIds).map((scheme) => [
		scheme,
		{
			sourceSha256: baseline.sourceSha256,
			layoutId: baseline.layoutIds[scheme],
		},
	]),
);
snapshot.sourcesByScheme.Liandao = {
	sourceSha256: digest,
	layoutId: frozen.id,
	sourceFiles: frozen.sourceFiles,
};
snapshot.native.Liandao.cktV61 = payload.cktV61.schemes[frozen.id];
snapshot.sourcePolicy += snapshot.sourcePolicy.includes("莲道 WSX")
	? ""
	: "；莲道 WSX 列单独从已冻结发布页更新，逐列来源见 sourcesByScheme，其他列保留原始复算";
for (const scheme of Object.keys(currentLayoutIds).filter(
	(scheme) => scheme !== "Liandao",
)) {
	for (const field of ["native", "contracts", "details"])
		assert.deepEqual(
			snapshot[field][scheme],
			baseline[field][scheme],
			`${field}/${scheme}`,
		);
	for (const key of Object.keys(baseline.metrics))
		assert.deepEqual(
			snapshot.metrics[key][scheme],
			baseline.metrics[key][scheme],
			`${key}/${scheme}`,
		);
}
validateProductionContracts(snapshot);
writeFileSync(
	rootPath("reports/shenyun-comparison.json"),
	JSON.stringify(snapshot, null, 2) + "\n",
);
writeCurrentBenchmarkReport(readmeBenchmarkRows);
console.log(`仅更新冰雪莲道 ${frozen.id} 的模型指标，其他列逐项一致。`);
