import assert from "node:assert/strict";
import test from "node:test";
import { bracketProbeCodes } from "../../lib/benchmark-brackets";
import { buildAlternatives } from "../../generate_full_benchmark_reports";
import { optimizeBenchmarkLine } from "../../lib/benchmark-paths";

test("五套21×21连接枚举独立于普通字首选，并覆盖标记前后补辅", () => {
	for (const id of [
		"oc21-shape",
		"oc21-tone",
		"liandao",
		"classic-shape",
		"classic-tone",
	] as const) {
		const codes = bracketProbeCodes(id, new Set(["他是", "他上"]));
		assert.ok(
			codes.some((code) => /^[a-z]\[$/u.test(code)),
			id,
		);
		assert.ok(
			codes.some((code) => /^[a-z]\[[a-z]+$/u.test(code)),
			id,
		);
		assert.ok(
			codes.some((code) => /^[a-z]{2,}\[$/u.test(code)),
			id,
		);
		assert.equal(new Set(codes).size, codes.length);
	}
	assert.deepEqual(bracketProbeCodes("sipin", new Set(["他是"])), []);
	assert.deepEqual(bracketProbeCodes("oc21-shape", new Set(["他们"])), []);
});

test("待确认连接按真实提交接纳，段末加空格，顶屏按后继首键，次选单独计键", () => {
	const previous = process.env.BENCHMARK_PHYSICAL;
	process.env.BENCHMARK_PHYSICAL = "1";
	try {
		const corpus = {
			lines: ["他是他是"],
			targetWords: new Set(["他是", "他上"]),
			characterOccurrences: new Map<string, number>(),
			targetEntries: new Map(),
			singleCharacterEntries: [],
		};
		const { alternatives } = buildAlternatives(
			corpus,
			"oc21-shape",
			(code) => (code === "t[" ? ["他是", "他上"] : []),
			(code) => (code === "t[ " ? "他是" : code === "t[2" ? "他上" : ""),
			(input, key, word) => input === "t[" && key === "t" && word === "他是",
		);
		const path = alternatives
			.get("他是")!
			.find((item) => item.displayCode === "t[")!;
		assert.ok(path);
		assert.equal(path.instant, false);
		assert.equal(path.popBefore, "t");
		assert.equal(optimizeBenchmarkLine("他是", alternatives).keys, 3);
		assert.equal(optimizeBenchmarkLine("他是他是", alternatives).keys, 5);
		const second = alternatives
			.get("他上")!
			.find((item) => item.displayCode === "t[[2]")!;
		assert.ok(second);
		assert.equal(second.keyCost, 3);
		assert.equal(second.selectionCount, 1);
	} finally {
		if (previous === undefined) delete process.env.BENCHMARK_PHYSICAL;
		else process.env.BENCHMARK_PHYSICAL = previous;
	}
});
