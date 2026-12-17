"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
	path = require("node:path");
const { extendBlockMotor } = require("./ckt61-block-motor.js");
const root = process.env.CKT_BENCHMARK_ROOT;
test("matches frozen CKT 5.2 exactly and extends only tail first-error risk", {
	skip: !root && "set CKT_BENCHMARK_ROOT for frozen-table conformance",
}, () => {
	const read = (file) =>
		JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
	const snapshot = read("tools/ckt_v4_upstream_role_tables.json");
	const profile = read(
		"research/.cache/ckt-long-code-audit-20261118/error-profile-all-roles.json",
	);
	const legacy = require(
		path.join(root, "tools/ckt_v4_model.js"),
	).upstreamMotor(snapshot);
	const block = require(
		path.join(root, "tools/ckt_block_error.js"),
	).blockErrorMotor(snapshot, profile);
	const next = extendBlockMotor(snapshot, profile, legacy, block);
	let seed = 75261;
	for (let n = 2; n <= 32; n++)
		for (let trial = 0; trial < 100; trial++) {
			let code = "";
			for (let i = 0; i < n; i++) {
				seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
				code += snapshot.keys[seed % snapshot.keys.length];
			}
			const actual = next(code);
			assert.ok(Number.isFinite(actual.upperMs) && actual.upperMs > 0);
			if (n <= 6) {
				assert.deepEqual(actual, block(code));
				if (n <= 4) assert.deepEqual(actual, legacy(code));
				continue;
			}
			const prefix = block.risk(code.slice(0, 4));
			let success = prefix.success;
			for (let i = 3; i < n - 1; i += 3)
				success *= block.risk(code.slice(i, i + 4)).success;
			assert.ok(Math.abs(actual.success - success) < 1e-12);
			assert.ok(
				Math.abs(
					actual.anchoredErrorSum -
						(prefix.errorSum + prefix.success - success),
				) < 1e-12,
			);
			assert.ok(
				Math.abs(
					actual.upperMs - actual.inferredTimingMs - actual.anchoredErrorCostMs,
				) < 1e-8,
			);
			assert.ok(actual.incrementalErrorProbability <= prefix.success);
		}
});
