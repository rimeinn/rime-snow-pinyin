import assert from "node:assert/strict";
import test from "node:test";
import {
	type BenchmarkAlternative,
	optimizeBenchmarkLine,
	preferredRankedCodes,
	shortestBenchmarkLine,
	undominatedBenchmarkAlternatives,
} from "../../lib/benchmark-paths";
import {
	rankBenchmarkCodes,
	type RankedBenchmarkCode,
} from "../../lib/benchmark-ranking";
import {
	directOutputCodes,
	pronunciationCodes,
	suffixOutputCodes,
	supportsStructuralAbbreviations,
} from "../../lib/benchmark-schemes";

function ranked(word: string, code: string, rank: number): RankedBenchmarkCode {
	return {
		word,
		code,
		rank,
		mainLength: code.length,
		auxiliaryLength: 0,
		popppable: false,
		candidates: [],
		path: [code],
	};
}

test("外部方案按实际顿号键求解，同时保持冰雪默认键不变", () => {
	const values = new Map([
		["甲", [alternative("甲", "qa", { popBefore: "/" })]],
		["乙", [alternative("乙", "yb", { instant: true })]],
	]);
	const original = shortestBenchmarkLine("甲、乙", values, true);
	const external = shortestBenchmarkLine("甲、乙", values, true, { "、": "/" });
	assert.equal(original.tokens[1].displayCode, "\\");
	assert.equal(original.tokens[0].separator, true);
	assert.equal(external.tokens[1].displayCode, "/");
	assert.equal(external.tokens[0].separator, false);
	assert.equal(external.keys, original.keys - 1);
	assert.equal(external.tokens.map((t) => t.word).join(""), "甲、乙");
});

function alternative(
	word: string,
	rawCode: string,
	options: Partial<BenchmarkAlternative> = {},
): BenchmarkAlternative {
	return {
		word,
		displayCode: rawCode,
		rawCode,
		keyCost: rawCode.length,
		instant: false,
		popppable: false,
		source: "普通码",
		shift: 0,
		selectionCount: 0,
		...options,
	};
}

test("路径裁剪保留同成本和不同首键，只移除严格劣势路径", () => {
	const paths = [
		alternative("甲", "qa"),
		alternative("甲", "qab"),
		alternative("甲", "qabc"),
		alternative("甲", "zabc"),
	];
	const kept = undominatedBenchmarkAlternatives(paths);
	assert.deepEqual(
		kept.map((p) => p.rawCode),
		["qa", "qab", "zabc"],
	);
	for (const next of ["a", "b", "z"]) {
		for (const path of paths) path.popBefore = next === "b" ? "a" : "b";
		const tail = [alternative("乙", next, { instant: true })];
		const full = shortestBenchmarkLine(
			"甲乙",
			new Map([
				["甲", paths],
				["乙", tail],
			]),
		);
		const pruned = shortestBenchmarkLine(
			"甲乙",
			new Map([
				["甲", kept],
				["乙", tail],
			]),
		);
		assert.equal(full.keys, pruned.keys);
	}
});

test("最短按键保留不同后继首键，并计算句末确认", () => {
	const priorityPaths = [
		alternative("甲", "qa2", { instant: true, selectionCount: 1 }),
		alternative("甲", "qabcdef"),
	];
	assert.deepEqual(
		undominatedBenchmarkAlternatives(priorityPaths, true).map((p) => p.rawCode),
		["qabcdef"],
	);
	assert.equal(undominatedBenchmarkAlternatives(priorityPaths).length, 1);
	const alternatives = new Map([
		["甲", [alternative("甲", "q", { popBefore: "b" })]],
		[
			"乙",
			[
				alternative("乙", "a", { instant: true }),
				alternative("乙", "b", { instant: true }),
			],
		],
	]);
	assert.equal(shortestBenchmarkLine("甲", alternatives).keys, 2);
	const result = shortestBenchmarkLine("甲乙", alternatives);
	assert.equal(result.keys, 2);
	assert.equal(result.tokens[1].displayCode, "b");
	assert.equal(result.tokens[0].separator, false);
});

test("已验证候选按最少选重裁剪与完整池的全句目标一致", () => {
	for (let seed = 0; seed < 32; seed++) {
		const pool = new Map<string, BenchmarkAlternative[]>();
		for (const [i, word] of ["甲", "乙", "丙", "甲乙", "乙丙"].entries()) {
			pool.set(
				word,
				Array.from({ length: 6 }, (_, j) =>
					alternative(
						word,
						(j % 2 ? "z" : "a") + "b".repeat((seed + i + j) % 5),
						{
							selectionCount: (seed + i + j) % 3,
							instant: j % 3 === 0,
							popBefore: (seed + j) % 2 ? "a" : "z",
						},
					),
				),
			);
		}
		const full = shortestBenchmarkLine("甲乙丙", pool, true);
		const kept = new Map(
			[...pool].map(([word, paths]) => [
				word,
				undominatedBenchmarkAlternatives(paths, true),
			]),
		);
		const reduced = shortestBenchmarkLine("甲乙丙", kept, true);
		assert.deepEqual(
			[reduced.selectionCount, reduced.keys],
			[full.selectionCount, full.keys],
		);
	}
});

test("最短按键允许选重短码胜过较长首选", () => {
	const result = shortestBenchmarkLine(
		"甲",
		new Map([
			[
				"甲",
				[
					alternative("甲", "abcd"),
					alternative("甲", "q2", { instant: true, selectionCount: 1 }),
				],
			],
		]),
	);
	assert.equal(result.keys, 2);
	assert.equal(result.selectionCount, 1);
});

test("真实路径模式在提交核验前保留选重兜底，优化仍优先无选重", () => {
	const previous = process.env.BENCHMARK_PHYSICAL;
	process.env.BENCHMARK_PHYSICAL = "1";
	try {
		const codes = preferredRankedCodes(
			[ranked("甲", "abcd", 1), ranked("甲", "q", 2)],
			6,
		);
		assert.equal(codes.length, 2);
		const paths = [
			alternative("甲", "abcd"),
			alternative("甲", "q2", { instant: true, selectionCount: 1 }),
		];
		assert.equal(
			optimizeBenchmarkLine("甲", new Map([["甲", paths]])).selectionCount,
			0,
		);
		// If the nominal first choice fails actual submission, its fallback remains available.
		assert.equal(
			optimizeBenchmarkLine("甲", new Map([["甲", paths.slice(1)]]))
				.selectionCount,
			1,
		);
	} finally {
		if (previous === undefined) delete process.env.BENCHMARK_PHYSICAL;
		else process.env.BENCHMARK_PHYSICAL = previous;
	}
});

test("有首选编码时排除同字词的二三选短码，保留首选路径供实际键数比较", () => {
	const actual = preferredRankedCodes([
		ranked("卷帘门", "jlm", 3),
		ranked("卷帘门", "jlme", 1),
		ranked("卷帘门", "jlmeo", 1),
	]);
	assert.deepEqual(
		actual.map(({ code, rank }) => [code, rank]),
		[
			["jlme", 1],
			["jlmeo", 1],
		],
	);
});

test("实际 Shift 与分隔 Space 可使较长标准码更省键，候选查询不得按字符数早停", () => {
	const entry = {
		word: "输入法",
		syllables: ["shu1", "ru4", "fa3"],
		weight: 100,
	};
	const codes = pronunciationCodes("oc21-shape", entry.word, entry.syllables);
	const shifted = codes.find(
		(c) =>
			c.mainLength === 4 && c.auxiliaryLength === 0 && /[A-Z]/u.test(c.code),
	)!;
	const unshifted = codes.find(
		(c) => c.mainLength === 3 && c.auxiliaryLength === 2,
	)!;
	assert.equal(shifted.code.length, 4);
	assert.equal(unshifted.code.length, 5);
	const ranked = rankBenchmarkCodes(
		"oc21-shape",
		[entry],
		[entry],
		new Map(),
		(code) =>
			code === shifted.code || code === unshifted.code ? [entry.word] : [],
	);
	const alternatives = preferredRankedCodes(ranked).map((c) =>
		alternative(entry.word, c.code, {
			keyCost: c.code.length + (c.code.match(/[A-Z]/gu)?.length ?? 0),
			popppable: c.popppable,
		}),
	);
	const path = optimizeBenchmarkLine(
		"输入法甲",
		new Map([
			[entry.word, alternatives],
			["甲", [alternative("甲", "a", { instant: true })]],
		]),
	);
	assert.equal(path.tokens[0].rawCode, unshifted.code);
	assert.equal(path.keys, 6);
	assert.equal(path.spaces, 0);
});

test("实际确认上界剪枝保留最优成本，不能用无法提交的首选剪枝", () => {
	const previous = process.env.BENCHMARK_PHYSICAL;
	process.env.BENCHMARK_PHYSICAL = "1";
	try {
		const entry = {
			word: "输入法",
			syllables: ["shu1", "ru4", "fa3"],
			weight: 100,
		};
		let fullCalls = 0,
			prunedCalls = 0;
		const commit = (code: string) =>
			code.endsWith(" ") && code.trim().length >= 5 ? entry.word : "";
		const full = rankBenchmarkCodes(
			"oc21-shape",
			[entry],
			[entry],
			new Map(),
			() => {
				fullCalls++;
				return [entry.word];
			},
		).filter((r) => commit(r.code + " ") === entry.word);
		const pruned = rankBenchmarkCodes(
			"oc21-shape",
			[entry],
			[entry],
			new Map(),
			() => {
				prunedCalls++;
				return [entry.word];
			},
			commit,
		);
		assert.ok(pruned.length > 0);
		assert.ok(pruned.every((r) => r.code.length >= 5));
		assert.ok(prunedCalls < fullCalls);
		for (let mask = 0; mask < 16; mask++) {
			const solve = (codes: RankedBenchmarkCode[]) =>
				shortestBenchmarkLine(
					"输入法甲",
					new Map([
						[
							entry.word,
							codes.map((r) =>
								alternative(entry.word, r.code, {
									keyCost:
										r.code.length + (r.code.match(/[A-Z]/gu)?.length ?? 0),
									popBefore:
										mask & (1 << (r.code.charCodeAt(r.code.length - 1) % 4))
											? "ab"
											: "",
								}),
							),
						],
						[
							"甲",
							[
								alternative("甲", "a", { instant: true }),
								alternative("甲", "b", { instant: true }),
							],
						],
					]),
					true,
				);
			assert.equal(solve(pruned).keys, solve(full).keys);
		}
	} finally {
		if (previous === undefined) delete process.env.BENCHMARK_PHYSICAL;
		else process.env.BENCHMARK_PHYSICAL = previous;
	}
});

test("完全没有首选编码时才保留二三选兜底", () => {
	const actual = preferredRankedCodes([
		ranked("从", "c", 2),
		ranked("从", "cp", 3),
		ranked("从", "cpi", 4),
	]);
	assert.deepEqual(
		actual.map(({ code, rank }) => [code, rank]),
		[
			["c", 2],
			["cp", 3],
		],
	);
});

test("外部方案可按自己的首页单键范围扩大选重兜底", () => {
	assert.deepEqual(
		preferredRankedCodes(
			[ranked("苜", "mueiii", 5), ranked("苜", "mueii", 6)],
			6,
		).map(({ word, code, rank }) => ({ word, code, rank })),
		[
			{ word: "苜", code: "mueiii", rank: 5 },
			{ word: "苜", code: "mueii", rank: 6 },
		],
	);
});

test("路径先避免选重再比较总按键", () => {
	const result = optimizeBenchmarkLine(
		"甲乙",
		new Map([
			[
				"甲乙",
				[
					alternative("甲乙", "a", {
						keyCost: 2,
						instant: true,
						source: "次选",
						selectionCount: 1,
					}),
				],
			],
			["甲", [alternative("甲", "aa", { instant: true })]],
			["乙", [alternative("乙", "bb", { instant: true })]],
		]),
	);
	assert.equal(result.selectionCount, 0);
	assert.deepEqual(
		result.tokens.map(({ word }) => word),
		["甲", "乙"],
	);
});

test("同为首选且总按键相同时选择短标准码加 Space", () => {
	const result = optimizeBenchmarkLine(
		"甲乙",
		new Map([
			[
				"甲",
				[
					alternative("甲", "abc"),
					alternative("甲", "abcd", { popppable: true }),
				],
			],
			["乙", [alternative("乙", "e", { instant: true })]],
		]),
	);
	assert.equal(result.keys, 5);
	assert.equal(result.tokens[0].rawCode, "abc");
	assert.equal(result.tokens[0].separator, true);
});

test("冰雪清韵的辅音短码在逗号和句号前补 Space", () => {
	const result = optimizeBenchmarkLine(
		"来，",
		new Map([
			[
				"来",
				[
					alternative("来", "k", {
						punctuationNeedsSeparator: true,
					}),
				],
			],
		]),
	);
	assert.equal(result.keys, 3);
	assert.equal(result.spaces, 1);
	assert.equal(result.tokens[0].separator, true);
});

test("冰雪清韵使用自己的单键直出且不继承的了尾字键", () => {
	assert.deepEqual(directOutputCodes("qingyun"), [
		["了", "a"],
		["我", "o"],
		["的", "e"],
		["是", "i"],
		["不", "u"],
		["在", ";"],
		["和", "/"],
	]);
	assert.deepEqual(suffixOutputCodes("qingyun"), []);
	assert.deepEqual(suffixOutputCodes("sipin"), [
		["的", ";"],
		["了", "/"],
	]);
});

test("只有冰雪四拼、冰雪鹤道和冰雪鹤拼启用结构略码", () => {
	for (const scheme of [
		"qingyun",
		"oc21-shape",
		"oc21-tone",
		"classic-shape",
		"classic-tone",
	] as const) {
		assert.equal(supportsStructuralAbbreviations(scheme), false, scheme);
	}
	for (const scheme of [
		"sipin",
		"rc26-shape",
		"rc26-tone",
		"huandao",
	] as const) {
		assert.equal(supportsStructuralAbbreviations(scheme), true, scheme);
	}
});

test("真实边界的少选重优先仍保留较长首选，并计段末确认", () => {
	const paths = new Map([
		[
			"甲",
			[
				alternative("甲", "abcd", { popppable: true }),
				alternative("甲", "x2", { selectionCount: 1, instant: true }),
			],
		],
	]);
	const result = shortestBenchmarkLine("甲", paths, true);
	assert.equal(result.keys, 5);
	assert.equal(result.selectionCount, 0);
	assert.equal(result.tokens[0].separator, true);
});
test("少选重目标按后继实际首键决定分隔，不能套静态可顶标志", () => {
	const paths = new Map([
		[
			"甲",
			[
				alternative("甲", "ab", {
					popppable: true,
					canPopBefore: (k) => k === "z",
				}),
			],
		],
		[
			"乙",
			[
				alternative("乙", "c", { instant: true }),
				alternative("乙", "z", { instant: true }),
			],
		],
	]);
	const result = shortestBenchmarkLine("甲乙", paths, true);
	assert.equal(result.keys, 3);
	assert.equal(result.tokens[1].rawCode, "z");
});
