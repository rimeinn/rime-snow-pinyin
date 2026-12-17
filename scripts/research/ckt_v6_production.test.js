"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
	wordTasks,
	physicalSequence,
	motorCost,
} = require("./ckt_v6_production.js");

test("text frequencies are not multiplied by alternate pronunciations", () => {
	const tasks = wordTasks(
		"测试\tce4 shi4\t10\n测试\tce4 shi5\t7\n测试\tce4 shi4\t9\n忽略\thu1 lve4\t0",
	);
	assert.equal(tasks.length, 1);
	assert.equal(tasks[0].weight, 10);
	assert.equal(tasks[0].readings.length, 2);
});
test("physical codes account for actual Shift and confirmation", () => {
	assert.deepEqual(physicalSequence("aB>", false), [
		"A",
		"Shift",
		"B",
		"Shift",
		".",
		"Space",
	]);
	assert.deepEqual(physicalSequence("a]", true), ["A", "]"]);
	assert.deepEqual(physicalSequence("abc{PageDown}[Space]", true), [
		"A",
		"B",
		"C",
		"PageDown",
		"Space",
	]);
});
test("one key is not zero time and engineering fees are explicit", () => {
	const native = (code) => ({ upperMs: (code.length - 1) * 100 });
	const p = { firstKeyMs: 120, spaceMs: 100, shiftMs: 70, selectionKeyMs: 150 };
	assert.equal(motorCost(["A"], native, p), 120);
	assert.equal(motorCost(["A", "B", "Space"], native, p), 320);
	assert.equal(motorCost(["A", "Shift", "B", "Space"], native, p), 390);
	assert.equal(motorCost(["A", "2"], native, p), 270);
});
test("unsupported physical events cannot become free", () => {
	assert.throws(() => physicalSequence("a{Unknown}", true));
	assert.throws(() =>
		motorCost(["A", "BackSpace"], () => ({ upperMs: 0 }), {
			firstKeyMs: 120,
			spaceMs: 100,
			shiftMs: 70,
			selectionKeyMs: 150,
		}),
	);
});
