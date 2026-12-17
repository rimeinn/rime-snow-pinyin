"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
	scenarios,
	choose,
	pathCost,
	summarize,
	postponed,
} = require("./ckt61-core.js");
const central = scenarios().central;
test("selection precedes key count, and motor precedes cognitive tie-breaking", () => {
	const p = choose(
		[
			{ code: "a", aux: 0, rank: 2, intervals: 0 },
			{ code: "abcdef", aux: 4, rank: 1, intervals: 900 },
		],
		central,
	);
	assert.equal(p.code, "abcdef");
	const t = choose(
		[
			{ code: "ab", aux: 0, rank: 1, intervals: 100 },
			{ code: "cd", aux: 2, rank: 1, intervals: 90 },
		],
		central,
	);
	assert.equal(t.code, "cd");
});
test("one-key onset and Space, long-word Shift and rejected-candidate scanning are explicit", () => {
	assert.equal(
		pathCost({ code: "a", aux: 0, rank: 1, intervals: 0, fixed: true }, central)
			.motor,
		220,
	);
	const p = pathCost(
		{ code: "abcdE", aux: 0, rank: 8, intervals: 500 },
		central,
	);
	assert.equal(p.keys, 8);
	assert.equal(p.pages, 1);
	assert.equal(p.cognitive, 600 + 7 * 50 + 300);
});
test("postponement retains competitors and fixed owners", () => {
	assert.deepEqual(
		postponed([1, 2, 3], new Map([[1, 2]]), undefined),
		[2, 1, 3],
	);
	assert.deepEqual(postponed([1, 2, 3], new Map([[1, 2]]), 1), [1, 2, 3]);
});
test("weighted actual tail length controls per-character denominator", () => {
	const t = [1, 2, 3, 4, 6].map((length) => ({
		mass: 10,
		length: 10 * length,
		motor: 1000 * length,
		cognitive: 0,
		keys: 20 * length,
		selections: 0,
		aux: 0,
	}));
	assert.ok(
		Math.abs(summarize(t, [0.2, 0.2, 0.2, 0.2, 0.2]).motor - 100) < 1e-10,
	);
	assert.equal(Object.keys(scenarios()).length, 20);
});
