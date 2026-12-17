import assert from "node:assert/strict";
import test from "node:test";
import { assertSingleBenchmarkGate } from "../../lib/single-benchmark-gate";

test("旧放行不得绕过重跑失败、未完成、来源变化及方案漏测", () => {
	const expected = {
		fingerprint: "source",
		inputSha256: "input",
		sampleSha256: "sample",
		schemas: ["snow_landao", "sbxh"],
	};
	const passed = {
		...expected,
		passed: true,
		status: "complete",
		deployments: { snow_landao: {}, sbxh: {} },
	};
	assert.doesNotThrow(() => assertSingleBenchmarkGate(passed, expected));
	for (const status of ["running", "failed", undefined])
		assert.throws(() =>
			assertSingleBenchmarkGate({ ...passed, status }, expected),
		);
	for (const key of ["fingerprint", "inputSha256", "sampleSha256"])
		assert.throws(() =>
			assertSingleBenchmarkGate({ ...passed, [key]: "changed" }, expected),
		);
	assert.throws(() =>
		assertSingleBenchmarkGate(
			{ ...passed, schemas: ["snow_landao"] },
			expected,
		),
	);
	assert.throws(() =>
		assertSingleBenchmarkGate(
			{ ...passed, deployments: { snow_landao: {} } },
			expected,
		),
	);
});
