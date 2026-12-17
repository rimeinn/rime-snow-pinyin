"use strict";
const { test } = require("node:test"),
	assert = require("node:assert/strict");
const {
	symbolic,
	decode,
	ALPHABET,
	validateLayout,
} = require("./ckt61-template.js");
const { pathCost, searchParameters } = require("./ckt61-core.js");
test("sound-group remapping preserves auxiliary keys and uppercase long tail", () => {
	const layout = {
		initial: ALPHABET.replace("ab", "ba"),
		final: ALPHABET.replace("cd", "dc"),
	};
	assert.equal(decode(symbolic("acbdii", 4, 2), layout), "bdacii");
	assert.equal(decode(symbolic("abcdAB", 6, 6), layout), "bacdBA");
	assert.equal(decode(symbolic("a", 0, 1), layout), "a");
	assert.throws(() => validateLayout({ initial: "abc", final: ALPHABET }));
});
test("search costs omit Space and hold Shift across a consecutive uppercase run", () => {
	const m = searchParameters(70);
	assert.equal(
		pathCost({ code: "a", rank: 1, aux: 0, intervals: 0 }, m).motor,
		120,
	);
	const p = pathCost({ code: "abcdEFG", rank: 1, aux: 0, intervals: 500 }, m);
	assert.equal(p.shift, 1);
	assert.equal(p.motor, 690);
	assert.equal(p.keys, 9); // seven letters + one Shift press + confirmation
	assert.equal(
		pathCost({ code: "aBcD", rank: 1, aux: 0, intervals: 500 }, m).shift,
		2,
	);
});
