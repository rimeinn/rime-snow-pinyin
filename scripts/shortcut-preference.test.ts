import { expect, test } from "bun:test";
import {
	compareFunctional,
	compareNonPoppingFunctional,
	effectiveWordWeight,
	nonPoppingShortcutScore,
	shortcutScore,
	shortcutPreference,
	logicalCharacters,
} from "./lib/shortcut-preference";
import { functionalFixedWords } from "./lib/functional-vocabulary";
import { isCurrentGeneralFixedWord } from "./lib/fixed-vocabulary";

test("功能表达的资格与偏好来自同一份审阅数据，正交两维乘积区分位置与日常度", () => {
	for (const word of functionalFixedWords)
		expect(isCurrentGeneralFixedWord(word)).toBe(true);
	const base100k = Math.sqrt(effectiveWordWeight(100000));
	// 日常强前置：位置 1.6 × 日常 1.35 = 2.16
	for (const word of [
		"似乎",
		"与其",
		"就算",
		"难道",
		"果然",
		"简直",
		"恐怕",
		"宁愿",
		"某些",
	])
		expect(shortcutScore(word, 100000)).toBeCloseTo(base100k * 1.6 * 1.35, 8);
	// 书面强前置：位置 1.6 × 非日常 1.0 = 1.6
	for (const word of ["基于", "可供", "如不", "故而", "譬如"])
		expect(shortcutScore(word, 100000)).toBeCloseTo(base100k * 1.6, 8);
	expect(shortcutScore("似乎", 9999)).toBeCloseTo(
		Math.sqrt(effectiveWordWeight(9999)),
		8,
	);
	// 纯后置范围词：位置 0.85，不叠加日常度
	for (const word of ["以上", "以内", "前者", "的话"])
		expect(shortcutScore(word, 100000)).toBeCloseTo(base100k * 0.85, 8);
	expect(shortcutScore("一旦", 500497)).toBeGreaterThan(
		shortcutScore("以上", 503078),
	);
	expect(shortcutScore("因此", 502317)).toBeGreaterThan(
		shortcutScore("以上", 503078),
	);
	// 正交两维乘积：高频日常双向词「今天／昨天／自己」胜过书面强前置「基于／早已」与非日常词「自动」，
	// 同时高频日常强前置「甚至／更加／从此」胜过人工调权的「实现／公司／苹果」。
	expect(shortcutScore("今天", 501272)).toBeGreaterThan(
		shortcutScore("基于", 500435),
	);
	expect(shortcutScore("昨天", 500375)).toBeGreaterThan(
		shortcutScore("自动", 500838),
	);
	expect(shortcutScore("自己", 507135)).toBeGreaterThan(
		shortcutScore("早已", 484805),
	);
	expect(shortcutScore("甚至", 501319)).toBeGreaterThan(
		shortcutScore("实现", 1062326),
	);
	expect(shortcutScore("更加", 500714)).toBeGreaterThan(
		shortcutScore("公司", 1321922),
	);
	expect(shortcutScore("从此", 469670)).toBeGreaterThan(
		shortcutScore("苹果", 1143881),
	);
});

test("broadly combinable expressions outrank an equal-weight everyday operation", () => {
	const base100k = Math.sqrt(effectiveWordWeight(100000));
	for (const word of ["因为", "关于", "既然", "作为", "只是", "那么"]) {
		expect(shortcutPreference(word)).toBe("logical");
		expect(shortcutScore(word, 100000)).toBeCloseTo(base100k * 1.6 * 1.35, 8);
	}
	expect(shortcutPreference("用于")).toBe("logical");
	expect(shortcutScore("用于", 100000)).toBeCloseTo(base100k * 1.6, 8);
	expect(shortcutScore("保存", 100000)).toBeCloseTo(base100k * 1.35, 8);
	expect(shortcutScore("条件", 100000)).toBeCloseTo(base100k * 1.35, 8);
	expect(shortcutScore("证券", 100000)).toBeCloseTo(base100k, 8);
	for (const word of ["故而", "倘若"])
		expect(shortcutScore(word, 9999)).toBeCloseTo(
			Math.sqrt(effectiveWordWeight(9999)),
			8,
		);
	expect(shortcutScore("遂", 9999)).toBe(9999);
	for (const word of [..."得着到起里过等跟像凭趁连用"])
		expect(logicalCharacters.has(word)).toBe(true);
});
test("functional character preference is bounded by frequency", () => {
	const pick = (
		a: { word: string; weight: number },
		b: { word: string; weight: number },
	) => [a, b].sort(compareFunctional)[0].word;
	expect(
		pick({ word: "股", weight: 1e12 }, { word: "给", weight: 10000 }),
	).toBe("股");
	expect(pick({ word: "股", weight: 1e12 }, { word: "给", weight: 9999 })).toBe(
		"股",
	);
	expect(
		pick({ word: "前", weight: 30000 }, { word: "后", weight: 20000 }),
	).toBe("前");
	expect(
		pick({ word: "创", weight: 30000 }, { word: "文", weight: 40000 }),
	).toBe("文");
});

test("和作为高频连接字与会按相同倍率竞争，低频异读不继承加成", () => {
	expect(logicalCharacters.has("和")).toBe(true);
	expect(isCurrentGeneralFixedWord("和")).toBe(true);
	expect(shortcutScore("和", 2250796)).toBeCloseTo(2250796 * 1.85, 6);
	expect(shortcutScore("和", 2250796)).toBeGreaterThan(
		shortcutScore("会", 494735),
	);
	expect(shortcutScore("和", 9999)).toBe(9999);
	// 不可顶普通二码：现代核心 1.85×、偏书面功能 1.28×、普通与句末语气词 1.00×
	expect(shortcutScore("一", 147982)).toBeGreaterThan(
		shortcutScore("已", 82340),
	);
	expect(shortcutScore("把", 247782)).toBeGreaterThan(
		shortcutScore("吧", 390861),
	);
	expect(shortcutScore("第", 20388)).toBeGreaterThan(
		shortcutScore("滴", 36256),
	);
	expect(shortcutScore("各", 10358)).toBeGreaterThan(
		shortcutScore("贵", 16487),
	);
	expect(shortcutScore("往", 11361)).toBeGreaterThan(
		shortcutScore("忘", 19506),
	);
	expect(shortcutScore("此", 12142)).toBeGreaterThan(
		shortcutScore("死", 15344),
	);
	expect(shortcutScore("次", 15674)).toBeGreaterThan(
		shortcutScore("此", 12142),
	);
	expect(shortcutScore("飞", 18306)).toBeGreaterThan(
		shortcutScore("非", 13259),
	);
});

test("real character frequencies retain common 用 over 愈 and 送 over 遂", () => {
	const pick = (
		a: { word: string; weight: number },
		b: { word: string; weight: number },
	) => [a, b].sort(compareFunctional)[0].word;
	expect(
		pick({ word: "用", weight: 1132529 }, { word: "愈", weight: 81924 }),
	).toBe("用");
	expect(
		pick({ word: "送", weight: 218939 }, { word: "遂", weight: 32210 }),
	).toBe("送");
	expect(
		pick({ word: "证券", weight: 500000 }, { word: "因为", weight: 400000 }),
	).toBe("因为");
	expect(
		pick({ word: "文化", weight: 500000 }, { word: "故而", weight: 20000 }),
	).toBe("文化");
});

test("不可顶二码声声词偏好后置与常用实词，强前置词降权让位给可顶声声辅或声辅辅", () => {
	// 可顶路径（SSB/SBB）：强前置词「否则／或者／甚至／不够」胜过同桶实词／后置词。
	expect(shortcutScore("否则", 300000)).toBeGreaterThan(
		shortcutScore("市场", 500000),
	);
	expect(shortcutScore("或者", 501500)).toBeGreaterThan(
		shortcutScore("后者", 500500),
	);
	expect(shortcutScore("不够", 500600)).toBeGreaterThan(
		shortcutScore("报告", 501500),
	);
	// 不可顶路径（二码 SS）：强前置词主动降权，后置词、日常词与常用实词优先。
	expect(nonPoppingShortcutScore("市场", 500000)).toBeGreaterThan(
		nonPoppingShortcutScore("否则", 300000),
	);
	expect(nonPoppingShortcutScore("后者", 500500)).toBeGreaterThan(
		nonPoppingShortcutScore("或者", 501500),
	);
	expect(nonPoppingShortcutScore("报告", 501500)).toBeGreaterThan(
		nonPoppingShortcutScore("不够", 500600),
	);
	expect(nonPoppingShortcutScore("测试", 501000)).toBeGreaterThan(
		nonPoppingShortcutScore("促使", 400000),
	);
	// 极端词频差距下仍保底，不把二码 SS 浪费给冷门低频实词。
	expect(nonPoppingShortcutScore("如果", 505000)).toBeGreaterThan(
		nonPoppingShortcutScore("人瓜", 2000),
	);
	const pickNonPopping = (
		a: { word: string; weight: number },
		b: { word: string; weight: number },
	) => [a, b].sort(compareNonPoppingFunctional)[0].word;
	expect(
		pickNonPopping(
			{ word: "否则", weight: 300000 },
			{ word: "市场", weight: 500000 },
		),
	).toBe("市场");
});
