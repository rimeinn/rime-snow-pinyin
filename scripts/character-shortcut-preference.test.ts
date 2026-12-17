import { expect, test } from "bun:test";
import {
	characterPositionRank,
	compareShengbiCharacters,
	shengbiCharacterScore,
} from "./lib/character-shortcut-preference";
import { maximumProduct } from "./lib/shengbi";

const preceding = { word: "给", reading: "gei3", weight: 100000 };
const independent = { word: "人", reading: "ren2", weight: 100000 };
const following = { word: "吧", reading: "ba5", weight: 100000 };

test("声辅同频前置优于自由位置，自由位置优于纯句末后置，低频同分仍按位置排序", () => {
	for (const weight of [100, 100000]) {
		const choices = [following, independent, preceding].map((e) => ({
			...e,
			weight,
		}));
		expect(choices.sort(compareShengbiCharacters).map((e) => e.word)).toEqual([
			"给",
			"人",
			"吧",
		]);
	}
});

test("前置可凭有限偏好进入声辅，但不能压过任意大的字频差距", () => {
	expect(
		compareShengbiCharacters({ ...preceding, weight: 40000 }, independent),
	).toBeLessThan(0);
	expect(
		compareShengbiCharacters(
			{ ...preceding, weight: 10000 },
			{ ...following, weight: 1e9 },
		),
	).toBeGreaterThan(0);
	expect(shengbiCharacterScore("给", "gei3", 9999)).toBe(9999);
	// 句中轻声助词「着」保持中性位置权重（1.0×），调辅轻声槽稳守「着 > 之」
	expect(shengbiCharacterScore("着", "zhe5", 220796)).toBeGreaterThan(
		shengbiCharacterScore("之", "zhi1", 43376),
	);
	// 孤峰塌方保护仅作用于接班字 w2 < 500（如「更→颈」「冷→棱」），w2 >= 500（如「总→纵(510)」）不降权
	expect(
		shengbiCharacterScore("更", "geng4", 124963, {
			isTopInSr: true,
			replacementWeight: 10,
		}),
	).toBeLessThan(shengbiCharacterScore("过", "guo4", 279735));
	expect(
		shengbiCharacterScore("总", "zong3", 13125, {
			isTopInSr: true,
			replacementWeight: 510,
		}),
	).toBeCloseTo(shengbiCharacterScore("总", "zong3", 13125), 6);
});

test("多音字按本读音区分前置、句中助词与纯句末后置，不把整字一律归类", () => {
	expect(characterPositionRank("得", "dei3")).toBe(2);
	expect(characterPositionRank("得", "de2")).toBe(1);
	expect(characterPositionRank("得", "de5")).toBe(1);
	expect(characterPositionRank("地", "di4")).toBe(1);
	expect(characterPositionRank("地", "de5")).toBe(1);
	expect(characterPositionRank("吧", "ba5")).toBe(0);
	expect(characterPositionRank("啊", "a5")).toBe(0);
});

test("声辅全局分配只在同收益时比较位置，不以浮点加权扰动字频", () => {
	const pools = new Map([
		[
			"a",
			new Map([
				["甲", Math.log(100)],
				["乙", Math.log(100)],
			]),
		],
		[
			"b",
			new Map([
				["甲", Math.log(100)],
				["乙", Math.log(100)],
			]),
		],
	]);
	const positions = new Map([
		[
			"a",
			new Map([
				["甲", 0],
				["乙", 2],
			]),
		],
		[
			"b",
			new Map([
				["甲", 1],
				["乙", 0],
			]),
		],
	]);
	expect(Object.fromEntries(maximumProduct(pools, positions))).toEqual({
		a: "乙",
		b: "甲",
	});
	pools.get("a")!.set("甲", Math.log(101));
	expect(Object.fromEntries(maximumProduct(pools, positions))).toEqual({
		a: "甲",
		b: "乙",
	});
});

test("两槽全部权重组合的频率乘积与位置次序均匹配穷举最优", () => {
	for (let mask = 0; mask < 81; mask++) {
		let remaining = mask;
		const weights = Array.from({ length: 4 }, () => {
			const weight = 2 ** (remaining % 3);
			remaining = Math.floor(remaining / 3);
			return weight;
		});
		const pools = new Map([
			[
				"a",
				new Map([
					["甲", Math.log(weights[0])],
					["乙", Math.log(weights[1])],
				]),
			],
			[
				"b",
				new Map([
					["甲", Math.log(weights[2])],
					["乙", Math.log(weights[3])],
				]),
			],
		]);
		const positions = new Map([
			[
				"a",
				new Map([
					["甲", 0],
					["乙", 2],
				]),
			],
			[
				"b",
				new Map([
					["甲", 1],
					["乙", 0],
				]),
			],
		]);
		const direct = weights[0] * weights[3],
			swap = weights[1] * weights[2];
		const actual = maximumProduct(pools, positions);
		expect(actual.get("a")).toBe(direct > swap ? "甲" : "乙");
		expect(actual.get("b")).toBe(direct > swap ? "乙" : "甲");
	}
});
