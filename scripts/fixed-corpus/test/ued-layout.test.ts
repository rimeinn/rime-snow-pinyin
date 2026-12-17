import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SpellingAlgebra } from "../../lib/algebra";
import { pronunciationCodes } from "../../lib/benchmark-schemes";
import { rootPath } from "../../lib/paths";

const readJson = (file: string) =>
	JSON.parse(readFileSync(rootPath(file), "utf8"));

test("10aaf1dda23f 冻结来源逐条约束 421 音节与五辅语义", () => {
	const source = readJson("docs/shenyun-10aaf1dda23f-source.json");
	const mapping = readJson("docs/shenyun-10aaf1dda23f-mapping.json");
	assert.equal(source.id, "10aaf1dda23f");
	assert.equal(source.pinyin.length, 421);
	assert.equal(
		createHash("sha256").update(JSON.stringify(source.codeList)).digest("hex"),
		source.codeListSha256,
	);
	assert.deepEqual(source.auxiliarySemantics, {
		toneKeyClass: "AVUIO",
		toneKeySet: "AIOUV",
		shapeKeysByMeaning: "AVUIO",
		toneKeysByTone: "IVUAO",
		toneDigitsByShapeMeaning: "42310",
	});
	const algebra = new SpellingAlgebra(
		rootPath("snow_lanpin.schema.yaml"),
		"sanpin_algebra",
	);
	for (const [index, syllable] of source.pinyin.entries()) {
		const code = source.codeList[index];
		if (!code) continue; // 原始 Common399 之外的扩展音节由仓库完整音节检查覆盖。
		assert.equal(mapping.codes[syllable], code.toLowerCase(), syllable);
		for (const [tone, key] of [..."ivuao"].entries()) {
			assert.equal(
				algebra.apply(`${syllable}${tone + 1}`),
				code.toLowerCase() + key,
				syllable,
			);
		}
	}
});

test("当前 21×21 布局的 Common399 和扩展域碰撞分别计量", () => {
	const current = readJson("docs/shenyun-10aaf1dda23f-mapping.json");
	for (const [mapping, common, extended] of [
		[current, [399, 355, 43, 86], [416, 364, 51, 77]],
	] as const) {
		for (const [codes, expected] of [
			[mapping.payloadCodes, common],
			[mapping.codes, extended],
		] as const) {
			const counts = new Map<string, number>();
			const values = Object.values(codes).filter(
				(value): value is string => typeof value === "string",
			);
			for (const code of values) counts.set(code, (counts.get(code) ?? 0) + 1);
			assert.deepEqual(
				[
					values.length,
					counts.size,
					[...counts.values()].filter((count) => count > 1).length,
					441 - counts.size,
				],
				expected,
			);
		}
	}
});

test("10aaf1dda23f 三四字词按字位取辅，兰拼四字词采用 21 调辅序", () => {
	// 充满希望：一声、三声、一声、四声；兰拼 21 应取 ui（二字三声 u、一字一声 i），旧 23 为 ui，改用「天地人和」区分 21(vi) 与 23(vu)。
	assert.equal(
		pronunciationCodes("oc21-tone", "天地人和", [
			"tian1",
			"di2",
			"ren3",
			"he2",
		]).find(
			({ mainLength, auxiliaryLength }) =>
				mainLength === 4 && auxiliaryLength === 2,
		)?.code,
		"tdrhvi",
	);
	// 输入法：兰道 231 取入、法、输的首形；兰拼 213 取入、输、法的调。
	assert.equal(
		pronunciationCodes("oc21-shape", "输入法", ["shu1", "ru4", "fa3"]).find(
			({ mainLength, auxiliaryLength }) =>
				mainLength === 3 && auxiliaryLength === 3,
		)?.code,
		"erfuav",
	);
	assert.equal(
		pronunciationCodes("oc21-tone", "输入法", ["shu1", "ru4", "fa3"]).find(
			({ mainLength, auxiliaryLength }) =>
				mainLength === 3 && auxiliaryLength === 3,
		)?.code,
		"erfaiu",
	);
});
