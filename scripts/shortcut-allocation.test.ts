import { expect, test } from "bun:test";
import { allocateUnique } from "./lib/shortcut-allocation";
const order = (a: { word: string }, b: { word: string }) =>
	a.word.localeCompare(b.word);
test("repair a greedy hole through an alternating chain without emptying another bucket", () => {
	const pools = new Map([
		["a", [{ word: "甲" }, { word: "乙" }]],
		["b", [{ word: "甲" }, { word: "丙" }]],
		["c", [{ word: "甲" }, { word: "丙" }]],
	]);
	const out = allocateUnique(pools, () => 3, order);
	expect(out.size).toBe(3);
	expect(new Set([...out.values()].map((v) => v.word)).size).toBe(3);
});
test("long routes never evict short routes; reserved words remain unavailable", () => {
	const pools = new Map([
		["short", [{ word: "甲" }]],
		["long", [{ word: "甲" }, { word: "乙" }]],
	]);
	const out = allocateUnique(
		pools,
		(k) => (k === "short" ? 3 : 4),
		order,
		new Set(["乙"]),
	);
	expect([...out.keys()]).toEqual(["short"]);
});
test("all three-by-three graphs attain maximum coverage", () => {
	for (let mask = 0; mask < 512; mask++) {
		const pools = new Map(
			Array.from({ length: 3 }, (_, i) => [
				String(i),
				Array.from({ length: 3 }, (_, j) => ({ word: String(j) })).filter(
					(_, j) => mask & (1 << (i * 3 + j)),
				),
			]),
		);
		const brute = (i: number, used: Set<string>): number =>
			i === 3
				? 0
				: Math.max(
						brute(i + 1, used),
						...pools
							.get(String(i))!
							.filter((v) => !used.has(v.word))
							.map((v) => 1 + brute(i + 1, new Set([...used, v.word]))),
					);
		const out = allocateUnique(pools, () => 3, order);
		expect(out.size).toBe(brute(0, new Set()));
	}
});
