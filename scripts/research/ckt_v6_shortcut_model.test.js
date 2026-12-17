"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
	choosePath,
	evaluate,
	normalize,
} = require("./ckt_v6_shortcut_model.js");
const path = (id, selections, keys, motorMs, origin = "standard") => ({
	id,
	selections,
	keys,
	motorMs,
	cognitiveMs: 10,
	origin,
	legal: true,
});

test("selection then physical keys precede ergonomic tie-breaking", () => {
	assert.equal(
		choosePath([path("selected", 1, 1, 1), path("first", 0, 5, 500)]).id,
		"first",
	);
	assert.equal(
		choosePath([path("short", 0, 2, 500), path("long", 0, 3, 100)]).id,
		"short",
	);
	assert.equal(
		choosePath([path("slow", 0, 2, 500), path("fast", 0, 2, 100)]).id,
		"fast",
	);
});
test("shortcuts replace a path, not add another frequency observation", () => {
	const tasks = [
		{ id: "a", length: 1, weight: 3 },
		{ id: "b", length: 1, weight: 1 },
	];
	const result = evaluate(tasks, [1, 0, 0, 0, 0], (t) =>
		t.id === "a"
			? [path("base", 0, 3, 300), path("shortcut", 0, 1, 100, "shortcut")]
			: [path("b", 0, 3, 300)],
	);
	assert.equal(result.effectiveMsPerHan, 160);
	assert.equal(result.tracks[0].mass, 4);
	assert.equal(result.keysPerHan, 1.5);
});
test("tail uses weighted actual lengths and reference mean is exactly ten", () => {
	const result = evaluate(
		[
			{ id: "a", length: 5, weight: 1 },
			{ id: "b", length: 7, weight: 1 },
		],
		[0, 0, 0, 0, 1],
		() => [path("p", 0, 6, 590)],
	);
	assert.equal(result.effectiveMsPerHan, 100);
	const { scores } = normalize({
		snow_jiandao: 90,
		snow_sanpin: 110,
		other: 95,
	});
	assert.equal((scores.snow_jiandao + scores.snow_sanpin) / 2, 10);
	assert.equal(scores.other, 9.5);
});
test("missing targets or unverified paths fail instead of improving coverage", () => {
	assert.throws(() => choosePath([]));
	assert.throws(() => choosePath([{ ...path("p", 0, 1, 10), legal: false }]));
	assert.throws(() =>
		evaluate([{ id: "a", length: 1, weight: 1 }], [0, 1, 0, 0, 0], () => [
			path("p", 0, 1, 10),
		]),
	);
	assert.throws(() => normalize({ snow_jiandao: 10 }));
});
