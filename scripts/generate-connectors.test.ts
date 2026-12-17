import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
	connectionCodes,
	compactSingleCodes,
	insertCandidate,
	legalCore,
	nextKeys,
	rolePriority,
	validateBuckets,
} from "./generate-connectors";
test("ordered suffix buckets protect the first nonempty character within a parse tier", () => {
	let entries = insertCandidate(
		[],
		{ word: "送上", tier: 0, weight: 999, side: "post", priority: 1 },
		6,
	);
	entries = insertCandidate(
		entries,
		{ word: "算是", tier: 0, weight: 1, side: "post", priority: 0 },
		6,
	);
	entries = insertCandidate(
		entries,
		{ word: "写上", tier: 0, weight: 1000, side: "post", priority: 1 },
		6,
	);
	expect(entries.map((x) => x.word)).toEqual(["算是"]);
	entries = insertCandidate(
		entries,
		{ word: "完成时", tier: 1, weight: 5000, side: "post", priority: 0 },
		6,
	);
	expect(entries.map((x) => x.word)).toEqual(["算是", "完成时"]);
});
test("next-key hints respect parse gates, direction and bounded candidate survival", () => {
	const entry = { word: "就可以", tier: 1, weight: 9, side: "pre" };
	const bucket = new Map([
		["xe", [entry]],
		["xa", [{ ...entry, tier: 0 }, entry]],
		["xu", [{ ...entry, side: "post" }]],
		["xi", [{ ...entry, word: "其他" }]],
	]);
	expect(nextKeys(bucket, "x", entry)).toBe("e");
	expect(nextKeys(bucket, "xe", entry)).toBe("");
});
test("21x26 connector grammar preserves long-word and SBS boundaries", () => {
	for (const q of [
		"x",
		"xn",
		"xna",
		"xnaaaa",
		"xs",
		"xsaa",
		"xns",
		"xas",
		"xxx",
		"xxxa",
		"xxxaa",
		"xxxaaa",
		"xasa",
		"xasaa",
		"xasaaa",
		"xasx",
		"xasxa",
		"xasxaa",
		"xxxxa",
		"xxxxaa",
	])
		expect(legalCore(q)).toBe(true);
	for (const q of [
		"",
		"a",
		"xnsx",
		"xxxx",
		"xnaaaaa",
		"xxxaaaa",
		"xasxaaa",
		"xJ",
		"x1",
	])
		expect(legalCore(q)).toBe(false);
	expect(legalCore("xnaaaaa", true)).toBe(true);
	expect(legalCore("xxxaaaa", true)).toBe(false);
});
test("single-core and pair/triple routes use actual current schemes", () => {
	expect(connectionCodes("rc26-shape", "常", ["chang2"])).toContain("xn");
	expect(connectionCodes("huandao", "常", ["chang2"])).toContain("ve");
	expect(connectionCodes("rc26-shape", "经常", ["jing1", "chang2"])).toContain(
		"jx",
	);
	expect(connectionCodes("rc26-shape", "经常", ["jing1", "chang2"])).toContain(
		"jex",
	);
});
test("direction has no priority, but full core parse tier does", () => {
	let list = insertCandidate(
		[],
		{ word: "甲后", tier: 0, weight: 1, side: "post" },
		2,
	);
	list = insertCandidate(
		list,
		{ word: "前乙", tier: 0, weight: 9, side: "pre" },
		2,
	);
	list = insertCandidate(
		list,
		{ word: "丙丁后", tier: 1, weight: 999, side: "post" },
		2,
	);
	expect(list.map((x) => x.word)).toEqual(["前乙", "甲后", "丙丁后"]);
});
test("complete words, SBS auxiliaries, vacant third syllables and long tone strokes remain connectable", () => {
	for (const id of ["rc26-shape", "rc26-tone", "huandao"] as const) {
		const core = connectionCodes(id, "持续发展", [
			"chi2",
			"xu4",
			"fa1",
			"zhan3",
		]);
		expect(core).toContain(id === "huandao" ? "vafk" : "xafq");
		expect(core.every((q) => !/^[bpmfdtnlgkhjqwvxrzcsy]{4}$/.test(q))).toBe(
			true,
		);
	}
	expect(connectionCodes("rc26-shape", "可以", ["ke3", "yi3"])).toEqual(
		expect.arrayContaining(["khwi", "khwie", "khwiea"]),
	);
	expect(
		connectionCodes("rc26-tone", "这里的", ["zhe4", "li3", "de5"]),
	).toEqual(expect.arrayContaining(["quda", "qudai", "qudaio"]));
	expect(
		connectionCodes("rc26-tone", "新中国", ["xin1", "zhong1", "guo2"]),
	).toContain("yqgi");
	expect(connectionCodes("rc26-tone", "法", ["fa3"])).toContain("fauooee");
});
test("generated index agrees with configured roles and single-only bracket", () => {
	const config = JSON.parse(
		readFileSync("config/connector-trial.json", "utf8"),
	);
	for (const [schema, value] of Object.entries(config.schemas) as any) {
		expect(value.keys["]"]).toBeUndefined();
		expect(value.keys["["].singleOnly).toBe(true);
		expect(Object.keys(value.keys).filter((key) => key !== "[")).toHaveLength(
			21,
		);
		for (const [key, c] of Object.entries(value.keys) as any) {
			validateBuckets(c);
			expect(c.roles.every((role: any) => role.side === "post")).toBe(true);
			expect((key === "[" ? "的了她" : "的了是她").includes(c.default)).toBe(
				false,
			);
			const lines = readFileSync(
				`lua/snow/connectors/${schema}_${key}.txt`,
				"utf8",
			)
				.trim()
				.split("\n")
				.slice(1);
			const counts = new Map<string, number>();
			for (const line of lines) {
				const [q, tier, word, , side] = line.split("\t");
				if (key === "[") {
					expect([...word]).toHaveLength(2);
					expect(tier).toBe("0");
					expect(side).toBe("post");
				}
				expect(legalCore(q, schema === "snow_hepin")).toBe(true);
				expect(
					c.roles.some(
						(r: any) =>
							r.side === side &&
							(side === "pre"
								? word.startsWith(r.char)
								: word.endsWith(r.char)),
					),
				).toBe(true);
				const id = q + ":" + tier;
				counts.set(id, (counts.get(id) ?? 0) + 1);
				expect(counts.get(id)!).toBeLessThanOrEqual(config.candidateLimit);
			}
		}
	}
}, 30_000);

test("single-code compression preserves exactly the accepted prefixes", () => {
	const codes = new Set(["b", "bu", "bua", "bue", "d", "dj"]);
	const leaves = "\n" + compactSingleCodes(codes).join("\n") + "\n";
	for (const code of codes) expect(leaves.includes("\n" + code)).toBe(true);
	for (const code of ["u", "ua", "buaa", "bui", "dja", "db"])
		expect(leaves.includes("\n" + code)).toBe(false);
	expect(() => compactSingleCodes(new Set(["b", "bua"]))).toThrow(
		"Missing single-code prefix",
	);
});

test("mixed suffix buckets compete by frequency before hard fallback", () => {
	const roles = ["外", "未", "为"].map((char) => ({
		char,
		side: "post" as const,
		readings: [],
	}));
	const key = { default: "我", roles, buckets: [["外", "未"], ["为"]] };
	validateBuckets(key);
	expect(roles.map((role) => rolePriority(key, role))).toEqual([0, 0, 1]);
	let list: Parameters<typeof insertCandidate>[0] = [];
	for (const [word, weight, role] of [
		["成为", 1000, roles[2]],
		["除外", 100, roles[0]],
		["从未", 200, roles[1]],
	] as const)
		list = insertCandidate(
			list,
			{
				word,
				weight,
				tier: 0,
				side: "post",
				priority: rolePriority(key, role),
			},
			6,
		);
	expect(list.map((entry) => entry.word)).toEqual(["从未", "除外"]);
	expect(() =>
		validateBuckets({ ...key, buckets: [["外"], ["外", "未"]] }),
	).toThrow();
	expect(() => validateBuckets({ ...key, buckets: [["外", "未"]] })).toThrow();
	expect(() =>
		validateBuckets({ ...key, buckets: [[], ["外", "未", "为"]] }),
	).toThrow();
	validateBuckets({ default: "让", roles: [], buckets: [] });
});
