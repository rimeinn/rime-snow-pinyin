import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import {
	buildCurrentBenchmark,
	latestCurrentBenchmark,
	validateProductionContracts,
	writeCurrentBenchmarkReport,
} from "../lib/current-layout-benchmark";
import { readmeBenchmarkRows } from "../lib/readme-benchmark-rows";
const selected = JSON.parse(
	readFileSync("output/r11-huandao-selected.json", "utf8"),
);
const baseline = latestCurrentBenchmark()!;
const id = selected.id;
const payload = {
	...selected,
	entries: [],
	toned: { [id]: selected.entries[0] },
};
payload.cktV52.schemes = { [id]: selected.entries[1] };
const mapping = JSON.parse(
	readFileSync("config/snow-huandao-mapping.json", "utf8"),
);
assert.equal(selected.sourceSha256, mapping.sourceSha256);
const result = {
	...baseline,
	...buildCurrentBenchmark(payload, selected.sourceSha256, baseline, [
		"Huandao",
	]),
	date: "2026-12-08",
};
result.details.Huandao.v61 = selected.entries[2];
result.sourcesByScheme = {
	...baseline.sourcesByScheme,
	Huandao: {
		sourceSha256: selected.sourceSha256,
		layoutId: id,
		configurationSha256: mapping.sourceRepository.configurationSha256,
	},
};
for (const scheme of Object.keys(baseline.layoutIds).filter(
	(s) => s !== "Huandao",
)) {
	for (const key of ["native", "details", "contracts"])
		assert.deepEqual(result[key][scheme], baseline[key][scheme], key + scheme);
	for (const key of Object.keys(baseline.metrics))
		assert.deepEqual(
			result.metrics[key][scheme],
			baseline.metrics[key][scheme],
			key + scheme,
		);
}
validateProductionContracts(result);
const serialized = JSON.stringify(result, null, 2) + "\n";
if (process.argv.includes("--check"))
	assert.deepEqual(
		JSON.parse(serialized),
		baseline,
		"鹮道来源快照需要重新生成",
	);
else writeFileSync("reports/shenyun-comparison.json", serialized);
writeCurrentBenchmarkReport(
	readmeBenchmarkRows,
	process.argv.includes("--check"),
);
console.log({
	ckt52: result.metrics.cktV52.Huandao,
	cost2: result.metrics.cktV52CostDoubled.Huandao,
	inventory: result.native.Huandao.inventory,
	meanKeys: result.metrics.v52MeanKeys.Huandao,
});
