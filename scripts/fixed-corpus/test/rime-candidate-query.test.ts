import assert from "node:assert/strict";
import test from "node:test";
import {
	queryRimeCandidates,
	RimeCandidatePreview,
} from "../../lib/rime-candidate-query";

function previewDriver() {
	let typed = "",
		pending = "";
	const events: string[] = [];
	const driver = {
		clearComposition() {
			typed = "";
			events.push("clear");
		},
		processKey(key: number) {
			const char = String.fromCodePoint(key);
			events.push(char);
			if (char === " ") {
				pending = "确认";
				typed = "";
			} else {
				typed += char;
				if (typed === "z") {
					pending = "直出";
					typed = "";
				}
			}
		},
		readCandidates: () => (typed ? [typed] : []),
		takeCommit() {
			const result = pending;
			pending = "";
			return result;
		},
	};
	return { driver, events };
}

test("真实字母预览续按 Space 与清空重输一致，保留提交及前缀观测", () => {
	for (const code of ["a", "ab", "aB", "abcd"]) {
		const { driver, events } = previewDriver(),
			runner = new RimeCandidatePreview();
		runner.query(code, driver);
		events.length = 0;
		const observed: unknown[] = [];
		const actual = runner.query(code + " ", driver, (prefix, row) =>
			observed.push([prefix, row]),
		);
		const expected = queryRimeCandidates(code + " ", previewDriver().driver);
		assert.deepEqual(actual, expected);
		assert.deepEqual(events, [" "]);
		assert.equal(runner.hits, 1);
		assert.deepEqual(observed, [[code + " ", expected]]);
	}
});

test("失效、非字母码、提前提交、不同前缀和对照模式均重输", () => {
	for (const [code, next, invalidate, reuse] of [
		["ab", "ab ", true, true],
		["ab[", "ab[ ", false, true],
		["zq", "zq ", false, true],
		["ab", "ac ", false, true],
		["ab", "ab ", false, false],
	] as const) {
		const { driver, events } = previewDriver(),
			runner = new RimeCandidatePreview();
		runner.query(code, driver);
		if (invalidate) runner.invalidate();
		events.length = 0;
		const actual = runner.query(next, driver, undefined, reuse);
		assert.deepEqual(actual, queryRimeCandidates(next, previewDriver().driver));
		assert.equal(events[0], "clear");
		assert.equal(runner.hits, 0);
	}
});

test("前缀观测在提前上屏处终止，并保存独立的候选数组", () => {
	let typed = "";
	const observations: Array<[string, unknown]> = [];
	const candidates = ["首选"];
	queryRimeCandidates(
		"abcd",
		{
			clearComposition() {},
			processKey(key) {
				typed += String.fromCodePoint(key);
			},
			readCandidates: () => candidates,
			takeCommit: () => (typed === "ab" ? "提交" : ""),
		},
		(code, result) => observations.push([code, result]),
	);
	candidates[0] = "后续变化";
	assert.deepEqual(observations, [
		["a", { candidates: ["首选"], commit: "", completed: true }],
		["ab", { candidates: [], commit: "提交", completed: true }],
	]);
});

test("候选查询逐键读取并传入物理 Shift，禁止只读最终一页", () => {
	const events: string[] = [];
	const result = queryRimeCandidates("xKd", {
		clearComposition: () => {
			events.push("clear");
		},
		processKey: (key, modifier) => {
			events.push(`${String.fromCodePoint(key)}/${modifier}`);
		},
		readCandidates: () => {
			events.push("read");
			return [String(events.length)];
		},
		takeCommit: () => {
			events.push("commit");
			return "";
		},
	});
	assert.deepEqual(events, [
		"clear",
		"commit",
		"x/0",
		"read",
		"commit",
		"K/1",
		"read",
		"commit",
		"d/0",
		"read",
		"commit",
	]);
	assert.deepEqual(result, { candidates: ["10"], commit: "", completed: true });
});

test("中途顶屏的尾段候选不允许进入完整编码缓存", () => {
	let processed = 0;
	const result = queryRimeCandidates("abcd", {
		clearComposition: () => {},
		processKey: () => {
			processed++;
		},
		readCandidates: () => ["尾段"],
		takeCommit: () => (processed === 2 ? "提前上屏" : ""),
	});
	assert.deepEqual(result, {
		candidates: [],
		commit: "提前上屏",
		completed: false,
	});
	assert.equal(processed, 2);
});

test("词长直选按物理 Shift＋标点发送，仅接受最后一键完成的提交", () => {
	const events: Array<[number, number]> = [];
	let pending = "";
	const result = queryRimeCandidates("abcd<", {
		clearComposition() {},
		processKey(key, modifier) {
			events.push([key, modifier]);
			if (key === 44 && modifier === 1) pending = "人工智能";
		},
		readCandidates: () => [],
		takeCommit: () => {
			const text = pending;
			pending = "";
			return text;
		},
	});
	assert.deepEqual(events.at(-1), [44, 1]);
	assert.deepEqual(result, {
		candidates: [],
		commit: "人工智能",
		completed: true,
	});
});
