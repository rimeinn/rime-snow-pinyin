import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { load } from "js-yaml";
import { SpellingAlgebra } from "../../lib/algebra";
import { rootPath } from "../../lib/paths";
const read = (file: string) => readFileSync(rootPath(file), "utf8");
const mapping = JSON.parse(read("config/snow-huandao-mapping.json"));
const algebra = new SpellingAlgebra(
	rootPath("snow_huandao.schema.yaml"),
	"shenyun_algebra",
	{ derive: false },
);
test("RP34-ER 的 1407 条独立页面码与生产代数完全一致，21×26 覆盖及五辅语义不变", () => {
	assert.equal(mapping.id, "T2126-QAZ7-M15-RP34-ER");
	assert.equal(Object.keys(mapping.referenceTonedCodes).length, 1407);
	for (const [p, code] of Object.entries(mapping.referenceTonedCodes))
		assert.equal(algebra.apply(p), code, p);
	assert.equal(new Set(Object.values(mapping.referenceTonedCodes)).size, 515);
	assert.equal(
		new Set(Object.values(mapping.referenceTonedCodes).map((c: any) => c[0]))
			.size,
		21,
	);
	assert.deepEqual(
		[2, 4, 1].map(
			(t) =>
				new Set(
					Object.entries(mapping.referenceTonedCodes)
						.filter(([p]) => p.endsWith(String(t)))
						.map(([, c]: any) => c[1]),
				).size,
		),
		[10, 9, 7],
	);
	assert.equal(mapping.shapeKeysByMeaning, "AEUIO");
	assert.equal(mapping.toneKeysByTone, "IEUAO");
	assert.equal(mapping.toneDigitsByShapeMeaning, "42310");
});
test("新声母载体、ER 移组和费用网格选择的辅序同步，旧学习库独立保留", () => {
	for (const [p, code] of Object.entries({
		ka3: "pq",
		sa3: "cq",
		zhi4: "kf",
		chi4: "vf",
		shi4: "sf",
		er2: "rq",
		er3: "rq",
		er4: "ra",
		yi1: "yv",
		wu4: "wh",
		li4: "lf",
		xi4: "xf",
	}))
		assert.equal(algebra.apply(p), code, p);
	const schema: any = load(read("snow_huandao.schema.yaml"));
	assert.equal(
		schema.patch["translator/user_dict_name"],
		"snow_huandao_qaz7_m15_rp34_er",
	);
	for (const [kind, field] of [
		["word2", "word_auxiliary_order"],
		["word3", "three_word_auxiliary_order"],
		["word4", "four_word_auxiliary_order"],
	])
		assert.equal(
			schema.patch[`translator/${field}`],
			mapping.wordAuxiliaryPolicy[kind],
		);
	assert.deepEqual(mapping.wordAuxiliaryPolicy, {
		word2: "21",
		word3: "12",
		word4: "42",
	});
	for (const p of ["hm1", "hng2", "m2", "n2", "ng2", "ê2"])
		assert.equal(algebra.apply(p), "", p);
});
