"use strict";
const { test } = require("node:test"),
	assert = require("node:assert/strict");
const { prependAba, priority } = require("./ckt52-aba");
test("ABA first stage is separate and leaves original rows intact", () => {
	const rows = [
		{
			kind: "word2",
			stages: [{ order: 4, length: 4, pool: "word:four", codes: ["MOVI"] }],
		},
		{
			kind: "word2",
			stages: [{ order: 4, length: 4, pool: "word:four", codes: ["MXVI"] }],
		},
	];
	const changed = prependAba(rows);
	assert.deepEqual(changed[0].stages[0], {
		order: 3,
		length: 3,
		pool: "word2:aba",
		codes: ["MOV"],
	});
	assert.equal(rows[0].stages.length, 1);
	assert.equal(changed[1], rows[1]);
});
test("ABA priority gives implementation first while standard bucket is untouched", () => {
	const rows = [
		{ id: 1, text: "事实" },
		{ id: 2, text: "实施" },
		{ id: 3, text: "实时" },
	];
	const transform = priority("vvo\t事实\t3\nvV\t实时\t3");
	assert.deepEqual(
		transform("word2:aba\0VIV", rows).map((r) => r.text),
		["实施", "事实", "实时"],
	);
	assert.equal(transform("word:four\0VIVI", rows), rows);
});
