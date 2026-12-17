import assert from "node:assert/strict";

export function assertSingleBenchmarkGate(
	gate: any,
	expected: {
		fingerprint: string;
		inputSha256: string;
		sampleSha256: string;
		schemas: string[];
	},
) {
	assert.equal(gate.status, "complete", "试跑未完成或已失效");
	assert.equal(gate.passed, true, "试跑未放行");
	assert.equal(gate.fingerprint, expected.fingerprint, "来源已变化");
	assert.equal(gate.inputSha256, expected.inputSha256, "码路输入已变化");
	assert.equal(gate.sampleSha256, expected.sampleSha256, "试跑样本已变化");
	assert.deepEqual(
		new Set(gate.schemas),
		new Set(expected.schemas),
		"须完成全部 Rime 方案对照",
	);
	assert.deepEqual(
		Object.keys(gate.deployments).sort(),
		[...expected.schemas].sort(),
		"缺少逐方案部署指纹",
	);
}
