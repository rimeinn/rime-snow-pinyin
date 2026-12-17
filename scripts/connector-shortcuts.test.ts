import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
	allocateShortcuts,
	connectorCoverage,
	eligibleIndexedConnector,
	type Shortcut,
} from "./lib/connector-shortcuts";

test("连接索引的补位词也需通用且达到最低词频，合成记录不能绕过门槛", () => {
	expect(eligibleIndexedConnector("尽量多", 100)).toBe(false);
	expect(eligibleIndexedConnector("尽量多", 999)).toBe(false);
	expect(eligibleIndexedConnector("尽量多", 1000)).toBe(true);
	expect(eligibleIndexedConnector("党中央", 1e9)).toBe(false);
	expect(eligibleIndexedConnector("尽量多", Number.NaN)).toBe(false);
});

test("shortcuts exclude connector coverage and never duplicate another allocated word", () => {
	const entry = (
		code: string,
		word: string,
		weight: number,
		cost = 3,
	): Shortcut => ({
		code,
		word,
		weight,
		cost,
		route: code.length === 2 ? "SS" : "SSB",
	});
	const pools = new Map([
		[
			"xx",
			[
				entry("xx", "应该", 9999),
				entry("xx", "甲乙", 100),
				entry("xx", "丙丁", 80),
			],
		],
		["xxa", [entry("xxa", "甲乙", 100)]],
		["xxx", [entry("xxx", "丙丁", 80, 4), entry("xxx", "戊己", 60, 4)]],
	]);
	const result = allocateShortcuts(pools, new Set(["应该"]));
	expect(result.find((entry) => entry.code === "xx")?.word).toBe("甲乙");
	expect(result.find((entry) => entry.code === "xxx")?.word).toBe("丙丁");
	expect(new Set(result.map((entry) => entry.word)).size).toBe(result.length);
	expect(result.some((entry) => entry.word === "应该")).toBe(false);
});

test("real connector coverage counts only S+Shift+key first choices and independent fallback", () => {
	for (const schema of ["snow_hedao", "snow_hepin", "snow_huandao"]) {
		const ones = new Map(
			readFileSync(`${schema}.fixed.txt`, "utf8")
				.split(/\r?\n/u)
				.filter((line) => /^[a-z]\t/u.test(line))
				.map((line) => {
					const [code, value] = line.split("\t");
					return [code, value.split(" ")[0]];
				}),
		);
		const coverage = connectorCoverage(schema, ones);
		expect(coverage.get("不让")).toBe("bR");
		expect(
			[...coverage.values()].every((code) =>
				/^(?:[a-z][A-Z]|[a-z]{1,2}\[)$/u.test(code),
			),
		).toBe(true);
		if (schema !== "snow_huandao") {
			expect(coverage.get("应该")).toBe("wG");
			expect(coverage.get("比较")).toBe("bJ");
			if (schema === "snow_hedao") {
				expect(coverage.get("并未")).toBe("bY");
				expect(coverage.get("马上")).toBe("ma[");
			} else {
				expect(coverage.get("不想")).toBe("bY");
				expect(coverage.has("并未")).toBe(false);
			}
			expect(coverage.has("北外")).toBe(false);
			expect(coverage.get("早上")).toBe("zl[");
		}
		const owners = new Map(
			readFileSync(`lua/snow/shortcut_owners/${schema}.txt`, "utf8")
				.trim()
				.split(/\r?\n/u)
				.map((line) => {
					const [owner, text] = line.split("\t");
					return [text, owner];
				}),
		);
		let section = "";
		const seen = new Set<string>();
		for (const line of readFileSync(`${schema}.fixed.txt`, "utf8").split(
			/\r?\n/u,
		)) {
			if (line.startsWith("#")) {
				section = line.slice(1).trim();
				continue;
			}
			if (!["二简词", "声声辅简词"].includes(section) || !line.includes("\t"))
				continue;
			const [code, word] = line.split("\t");

			expect(owners.get(word), `${schema}/${code}/${word}`).toBe(code);
			expect(seen.has(word), `${schema}/${code}/${word}`).toBe(false);
			seen.add(word);
		}
	}
});

test("append-enabled schemes do not reserve 的 or 了 as one-key first choices", () => {
	for (const schema of [
		"snow_sipin",
		"snow_landao",
		"snow_lanpin",
		"snow_jiandao",
		"snow_sanpin",
		"snow_liandao",
		"snow_hedao",
		"snow_hepin",
		"snow_huandao",
	]) {
		for (const line of readFileSync(`${schema}.fixed.txt`, "utf8").split(
			/\r?\n/u,
		)) {
			if (!/^[a-z]\t/u.test(line)) continue;
			const word = line.split("\t")[1].split(" ")[0];
			expect(["的", "了"].includes(word), schema + "/" + line).toBe(false);
		}
	}
	expect(readFileSync("snow_landao.fixed.txt", "utf8")).toMatch(/^l\t来\r?$/mu);
});

test("common vocabulary has bounded frequency preference", () => {
	const candidate = (
		word: string,
		weight: number,
		route: "SS" | "SSB" = "SSB",
	): Shortcut => ({
		code: route === "SS" ? "xx" : "xxa",
		word,
		weight,
		route,
		cost: 3,
	});
	const choose = (...entries: Shortcut[]) =>
		allocateShortcuts(new Map([[entries[0].code, entries]]), new Set())[0].word;
	// 可顶路径（SSB）优先强前置功能词，同时受词频差距约束。
	expect(choose(candidate("市场", 500000), candidate("否则", 300000))).toBe(
		"否则",
	);
	expect(choose(candidate("市场", 500000), candidate("否则", 9000))).toBe(
		"市场",
	);
	expect(choose(candidate("市场", 500000), candidate("否则", 15000))).toBe(
		"市场",
	);
	expect(choose(candidate("市场", 500000), candidate("帮忙", 450000))).toBe(
		"帮忙",
	);
	// 不可顶路径（SS）偏好实词与后置词，将强前置词让给同桶可顶 SSB。
	const split = allocateShortcuts(
		new Map([
			[
				"xx",
				[candidate("市场", 500000, "SS"), candidate("否则", 300000, "SS")],
			],
			[
				"xxa",
				[candidate("市场", 500000, "SSB"), candidate("否则", 300000, "SSB")],
			],
		]),
		new Set(),
	);
	expect(
		Object.fromEntries(split.map((entry) => [entry.code, entry.word])),
	).toEqual({
		xx: "市场",
		xxa: "否则",
	});
	expect(
		allocateShortcuts(
			new Map([
				["xxa", [candidate("否则", 500000), candidate("市场", 500000)]],
			]),
			new Set(["否则"]),
		)[0].word,
	).toBe("市场");
});

test("all generated nonstandard owners are unique and have physical costs at most four", () => {
	for (const schema of ["snow_hedao", "snow_hepin", "snow_huandao"]) {
		const words = new Set<string>(),
			codes = new Set<string>();
		for (const line of readFileSync(
			`lua/snow/shortcut_owners/${schema}.txt`,
			"utf8",
		)
			.trim()
			.split(/\r?\n/u)) {
			const [code, word, cost] = line.split("\t");
			expect(words.has(word), schema + word).toBe(false);
			expect(codes.has(code), schema + code).toBe(false);
			expect(Number(cost)).toBeLessThanOrEqual(4);
			words.add(word);
			codes.add(code);
		}
	}
});
test("shorter routes win, connections take equal cost before ordinary abbreviations", () => {
	const e = (
		code: string,
		word: string,
		cost: number,
		route: Shortcut["route"],
	): Shortcut => ({ code, word, cost, route, weight: 500000 });
	const result = allocateShortcuts(
		new Map([
			["xyi", [e("xyi", "因为", 3, "SSB")]],
			[
				"xxJ",
				[e("xxJ", "因为", 4, "connector"), e("xxJ", "因此", 4, "connector")],
			],
			["xyii", [e("xyii", "因此", 4, "SSBB"), e("xyii", "因而", 4, "SSBB")]],
		]),
		new Set(),
	);
	expect(Object.fromEntries(result.map((e) => [e.code, e.word]))).toEqual({
		xyi: "因为",
		xxJ: "因此",
		xyii: "因而",
	});
});

test("多字词也按实际确认成本分配，连接短路径与三字简拼不能重复占位", () => {
	const candidate = (
		code: string,
		word: string,
		route: Shortcut["route"],
		cost: number,
	): Shortcut => ({ code, word, route, cost, weight: 500000 });
	const selected = allocateShortcuts(
		new Map([
			["xY", [candidate("xY", "是不是", "connector", 3)]],
			[
				"vbv",
				[
					candidate("vbv", "是不是", "multi", 4),
					candidate("vbv", "说不出", "multi", 4),
				],
			],
			["brH", [candidate("brH", "不然的话", "connector", 4)]],
		]),
		new Set(),
	);
	expect(
		Object.fromEntries(selected.map((entry) => [entry.code, entry.word])),
	).toEqual({ xY: "是不是", vbv: "说不出", brH: "不然的话" });
});

test("logical preference cannot override arbitrarily large frequency gaps", () => {
	const c = (word: string, weight: number): Shortcut => ({
		code: "xx",
		word,
		weight,
		cost: 3,
		route: "SSB",
	});
	const result = allocateShortcuts(
		new Map([["xx", [c("证券", 1e12), c("总之", 10000)]]]),
		new Set(),
	);
	expect(result[0].word).toBe("证券");
});
