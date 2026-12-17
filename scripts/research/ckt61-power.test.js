const { test } = require("node:test"),
	assert = require("node:assert/strict");
const { powerScores } = require("./ckt61-power.js");
test("power aggregation penalizes imbalanced tracks and anchors actual classic mean", () => {
	const r = powerScores(
		{
			"classic-shape": [90, 90, 90, 90, 90],
			"classic-tone": [110, 110, 110, 110, 110],
			balanced: [100, 100, 100, 100, 100],
			uneven: [50, 150, 100, 100, 100],
		},
		[0.2, 0.2, 0.2, 0.2, 0.2],
	);
	assert.ok(
		Math.abs((r.scores["classic-shape"] + r.scores["classic-tone"]) / 2 - 10) <
			1e-12,
	);
	assert.ok(r.scores.uneven > r.scores.balanced);
});
