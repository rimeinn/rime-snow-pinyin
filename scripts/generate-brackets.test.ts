import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { bracketSchemas, bracketSingleCodes } from "./generate-brackets";
import { rootPath } from "./lib/paths";

test("五套 21×21 单字 [ 路由按实际布局及辅码生成，不借用其他方案的物理码", () => {
	for (const [id, leaf] of [
		["oc21-shape", "bhvuio"],
		["oc21-tone", "bhavui"],
		["classic-shape", "bjvuio"],
		["classic-tone", "bjavui"],
		["liandao", "bwvuio"],
	] as const)
		expect(
			bracketSingleCodes(id, "不", "bu4").some((code) => code.startsWith(leaf)),
		).toBe(true);
	expect(Object.keys(bracketSchemas)).toHaveLength(5);
});

test("单字 [ 读音叶索引能区分标准码和同音异形，不截断长调笔码", () => {
	for (const [schema, id] of Object.entries(bracketSchemas)) {
		const text = readFileSync(
			rootPath(`lua/snow/brackets/${schema}.txt`),
			"utf8",
		);
		for (const code of bracketSingleCodes(id, "不", "bu4")) {
			const row = text
				.split("\n")
				.find((line) => line.startsWith(`${code}\tbu4\t`));
			expect(row?.split("\t")[2]).toContain("不");
		}
		if (id.endsWith("tone"))
			expect(
				text.split("\n").some((line) => line.split("\t")[0].length > 8),
			).toBe(true);
	}
});
