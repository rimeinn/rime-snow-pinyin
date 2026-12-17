const { test } = require("node:test"),
	assert = require("node:assert/strict");
const { trainingWords } = require("./ckt61-training");
test("reading groups conserve text mass and merge only explicit neutral variants", () => {
	const input =
		"都会\tdou1 hui4\t100\n都会\tdu1 hui4\t100\n孩子\thai2 zi3\t80\n孩子\thai2 zi5\t80\n甲乙丙\tjia3 yi3 bing3\t990\n甲乙丁\tjia3 yi3 ding1\t10\n甲乙戊\tjia3 yi3 wu4\t1";
	const r = trainingWords(
		input,
		{
			commonPinyin: [
				"dou",
				"du",
				"hui",
				"hai",
				"zi",
				"jia",
				"yi",
				"bing",
				"ding",
				"wu",
			],
			shapeCharacters: [..."都会孩子甲乙丙丁戊"],
		},
		[["孩子", "hai2 zi5"]],
		{ twoCharacterSuffix: "是", exactTexts: [] },
	);
	assert.deepEqual(
		r.tasks.filter((t) => t.text === "都会").map((t) => t.weight),
		[50, 50],
	);
	const child = r.tasks.find((t) => t.text === "孩子");
	assert.equal(child.weight, 80);
	assert.equal(child.readings.length, 2);
	assert.ok(!r.competitors.some((t) => t.text === "甲乙戊"));
	assert.ok(r.competitors.some((t) => t.text === "甲乙丁"));
	assert.ok(
		r.tasks
			.filter((t) => t.text === "都会")
			.every((t) => t.readings.length === 1),
	);
});
