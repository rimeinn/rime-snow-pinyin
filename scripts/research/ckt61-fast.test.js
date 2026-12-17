const { test } = require("node:test"),
	assert = require("node:assert/strict"),
	fs = require("node:fs"),
	path = require("node:path");
const root = process.env.CKT_BENCHMARK_ROOT;
test("scalar motor and numeric bucket balancing match frozen reference", {
	skip: !root,
}, () => {
	const snapshot = JSON.parse(
			fs.readFileSync(
				path.join(root, "tools/ckt_v4_upstream_role_tables.json"),
			),
		),
		profile = JSON.parse(
			fs.readFileSync(
				path.join(
					root,
					"research/.cache/ckt-long-code-audit-20261118/error-profile-all-roles.json",
				),
			),
		);
	const model = require(path.join(root, "tools/ckt_v4_model")),
		block = require(path.join(root, "tools/ckt_block_error")).blockErrorMotor(
			snapshot,
			profile,
		);
	const old = require("./ckt61-block-motor").extendBlockMotor(
			snapshot,
			profile,
			model.upstreamMotor(snapshot),
			block,
		),
		next = require("./ckt61-fast-motor").fastMotor(snapshot, profile);
	let seed = 9;
	const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
	for (let n = 2; n <= 32; n++)
		for (let j = 0; j < 100; j++) {
			let code = "";
			for (let i = 0; i < n; i++)
				code += snapshot.keys[rand() % snapshot.keys.length];
			assert.ok(Math.abs(next(code) - old(code).upperMs) < 1e-9, code);
		}
	const { balanceIds } = require("./ckt61-balance");
	for (let n = 1; n < 400; n++) {
		const lengths = Array.from({ length: n }, () => (rand() % 9) + 1),
			ids = lengths.map((_, i) => i);
		assert.deepEqual(
			balanceIds(ids, lengths),
			model
				.lengthBalanceRows(
					ids.map((id) => ({ id, text: "字".repeat(lengths[id]) })),
				)
				.map((r) => r.id),
		);
	}
});
