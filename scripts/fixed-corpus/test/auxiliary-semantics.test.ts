import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
	loadAuxiliarySemantics,
	SHAPE_MEANINGS,
	STROKES,
	TONES,
} from "../../lib/auxiliary-semantics";
import {
	BENCHMARK_SCHEMES,
	pronunciationCodes,
} from "../../lib/benchmark-schemes";
import { rankBenchmarkCodes } from "../../lib/benchmark-ranking";

const root = new URL("../../../", import.meta.url);
const require = createRequire(import.meta.url);
const {
	TONE_DIGITS_BY_SHAPE_MEANING,
	auxiliarySemantics,
	shapeKeysFromToneKeys,
	strokeKeysFromToneKeys,
	toneKeysFromShapeKeys,
} = require("../../lib/auxiliary-semantics-core.js") as {
	TONE_DIGITS_BY_SHAPE_MEANING: string;
	auxiliarySemantics: (toneKeysByTone: string) => {
		shapeKeysByMeaning: string;
		toneKeysByTone: string;
		toneDigitsByShapeMeaning: string;
	};
	shapeKeysFromToneKeys: (toneKeysByTone: string) => string;
	strokeKeysFromToneKeys: (toneKeysByTone: string) => string;
	toneKeysFromShapeKeys: (shapeKeysByMeaning: string) => string;
};

function readMapping(path: string) {
	return JSON.parse(readFileSync(new URL(path, root), "utf8")) as {
		shapeKeysByMeaning: string;
		toneKeysByTone: string;
		auxiliaryKeys?: unknown;
		toneKeys?: unknown;
	};
}

test("标准 21×26 与 21×21 五辅映射保持 42310 语义不变量", () => {
	assert.deepEqual(auxiliarySemantics("IEUAO"), {
		shapeKeysByMeaning: "AEUIO",
		toneKeysByTone: "IEUAO",
		toneDigitsByShapeMeaning: "42310",
	});
	assert.deepEqual(auxiliarySemantics("IVUAO"), {
		shapeKeysByMeaning: "AVUIO",
		toneKeysByTone: "IVUAO",
		toneDigitsByShapeMeaning: "42310",
	});
	assert.equal(TONE_DIGITS_BY_SHAPE_MEANING, "42310");
	assert.equal(strokeKeysFromToneKeys("IVUAO"), "VIUOA");
	assert.equal(strokeKeysFromToneKeys("IEUAO"), "EIUOA");
});

test("四个生产方案逐位使用形义序、声调序和笔画序", () => {
	assert.deepEqual(SHAPE_MEANINGS, ["折", "横", "撇", "竖", "点"]);
	assert.deepEqual(TONES, ["一", "二", "三", "四", "轻"]);
	assert.deepEqual(STROKES, ["横", "竖", "撇", "点", "折"]);
	assert.deepEqual(loadAuxiliarySemantics("21x21"), {
		capacity: "21x21",
		shapeKeysByMeaning: "avuio",
		toneKeysByTone: "ivuao",
		strokeKeysByStroke: "viuoa",
		toneDigitsByShapeMeaning: "42310",
	});
	assert.deepEqual(loadAuxiliarySemantics("21x26"), {
		capacity: "21x26",
		shapeKeysByMeaning: "aeuio",
		toneKeysByTone: "ieuao",
		strokeKeysByStroke: "eiuoa",
		toneDigitsByShapeMeaning: "42310",
	});
});

test("生成的运行时语义表提供三拼 B2 与独立笔画反查所需映射", () => {
	const lua = readFileSync(
		new URL("lua/snow/auxiliary_semantics.lua", root),
		"utf8",
	);
	assert.match(
		lua,
		/\["21x21"\][\s\S]*shape_keys_by_meaning = "avuio"[\s\S]*tone_keys_by_tone = "ivuao"[\s\S]*stroke_keys_by_stroke = "viuoa"/u,
	);
	assert.match(
		lua,
		/\["21x26"\][\s\S]*shape_keys_by_meaning = "aeuio"[\s\S]*tone_keys_by_tone = "ieuao"[\s\S]*stroke_keys_by_stroke = "eiuoa"/u,
	);
	assert.match(
		readFileSync(new URL("lua/snow/shape_filter.lua", root), "utf8"),
		/auxiliary_semantics\["21x21"\][\s\S]*stroke_keys_by_digit/u,
	);
});

test("21×21 独立 U 笔画反查保留键道形义序与三拼调键序", () => {
	const semantics = loadAuxiliarySemantics("21x21");
	assert.equal(semantics.strokeKeysByStroke, "viuoa");
	assert.notEqual(semantics.strokeKeysByStroke, semantics.toneKeysByTone);
	const common = readFileSync(new URL("snow_pinyin.schema.yaml", root), "utf8");
	assert.match(common, /^stroke:\r?\n[\s\S]*?^  prefix: "u"$/mu);
	assert.match(common, /^radical:\r?\n[\s\S]*?^  prefix: "u"$/mu);

	for (const path of ["snow_landao_bihua.schema.yaml"]) {
		const schema = readFileSync(new URL(path, root), "utf8");
		assert.match(
			schema,
			new RegExp(`xlit/12345/${semantics.strokeKeysByStroke}/`, "u"),
			path,
		);
		assert.doesNotMatch(
			schema,
			new RegExp(`xlit/12345/${semantics.toneKeysByTone}/`, "u"),
			path,
		);
	}
	for (const path of ["snow_lanpin_bihua.schema.yaml"]) {
		const schema = readFileSync(new URL(path, root), "utf8");
		assert.match(
			schema,
			new RegExp(`xlit/12345/${semantics.toneKeysByTone}/`, "u"),
			path,
		);
		assert.doesNotMatch(
			schema,
			new RegExp(`xlit/12345/${semantics.strokeKeysByStroke}/`, "u"),
			path,
		);
	}

	for (const path of [
		"snow_landao.schema.yaml",
		"snow_liandao.schema.yaml",
		"snow_jiandao.schema.yaml",
	]) {
		const schema = readFileSync(new URL(path, root), "utf8");
		assert.match(
			schema,
			new RegExp(
				`stroke/preedit_format: \\[xlit/${semantics.strokeKeysByStroke}/`,
				"u",
			),
			path,
		);
	}
	for (const path of ["snow_lanpin.schema.yaml", "snow_sanpin.schema.yaml"]) {
		const schema = readFileSync(new URL(path, root), "utf8");
		assert.match(
			schema,
			new RegExp(
				`stroke/preedit_format: \\[xlit/${semantics.toneKeysByTone}/`,
				"u",
			),
			path,
		);
	}
});

test("键道二分形辅保留折横撇竖点含义", () => {
	const mapping = new Map(
		readFileSync(new URL("lua/snow/radical_jiandao.txt", root), "utf8")
			.split(/\r?\n/u)
			.map((line) => line.split("\t") as [string, string]),
	);
	assert.deepEqual(
		["乙", "一", "丿", "丨", "丶"].map((element) => mapping.get(element)),
		[..."avuio"],
	);
	const decomposition = readFileSync(
		new URL("snow_landao_chaifen.dict.yaml", root),
		"utf8",
	).match(/^冰\t([^\r\n]+)$/mu)?.[1];
	assert.equal(decomposition, "丶一・水");
	assert.equal(
		[...(decomposition ?? "")]
			.map((element) => mapping.get(element) ?? "")
			.join(""),
		"ova",
		"冰的第一分区为点、横，第二分区为水；物理形辅应为 OVA",
	);
});

test("神韵机器可读配置显式区分形义序与声调序", () => {
	for (const path of [
		"config/shenyun-21x21-mapping.json",
		"config/shenyun-21x26-mapping.json",
		"docs/shenyun-10aaf1dda23f-mapping.json",
	]) {
		const mapping = readMapping(path);
		assert.equal(Object.hasOwn(mapping, "auxiliaryKeys"), false, path);
		assert.equal(Object.hasOwn(mapping, "toneKeys"), false, path);
		assert.equal(
			shapeKeysFromToneKeys(mapping.toneKeysByTone),
			mapping.shapeKeysByMeaning,
			path,
		);
		assert.equal(
			toneKeysFromShapeKeys(mapping.shapeKeysByMeaning),
			mapping.toneKeysByTone,
			path,
		);
		assert.equal(
			auxiliarySemantics(mapping.toneKeysByTone).toneDigitsByShapeMeaning,
			"42310",
			path,
		);
	}
});

test("AEUIO 或 AVUIO 类别名不能直接当成声调序", () => {
	assert.equal(shapeKeysFromToneKeys("AEUIO"), "IEUAO");
	assert.equal(shapeKeysFromToneKeys("AVUIO"), "IVUAO");
});

test("benchmark schemes use the current main-code contracts and auxiliary orders", () => {
	assert.deepEqual(
		BENCHMARK_SCHEMES.map(({ id, auxiliaryOrder }) => [id, auxiliaryOrder]),
		[
			["sipin", "单字笔画／部件"],
			["oc21-shape", "12/231/23"],
			["oc21-tone", "12/213/21"],
			["qingyun", "词语音码／单字形码"],
			["rc26-shape", "12/12/24"],
			["rc26-tone", "21/12/21"],
			["liandao", "21/231/14"],
			["huandao", "21/12/42"],
		],
	);
	assert.ok(
		pronunciationCodes("sipin", "冰雪", ["bing1", "xue3"]).some(
			({ code }) => code === "bxoui",
		),
	);
	assert.ok(
		pronunciationCodes("qingyun", "冰雪", ["bing1", "xue3"]).some(
			({ code }) => code === "bxe",
		),
	);
	const qzThree = pronunciationCodes("oc21-tone", "天地人", [
		"tian1",
		"di2",
		"ren3",
	]);
	assert.equal(qzThree[0].mainLength, 3);
	assert.equal(qzThree.at(-1)?.code.slice(-3), "viu");
	const d3Three = pronunciationCodes("rc26-tone", "天地人", [
		"tian1",
		"di2",
		"ren3",
	]).filter(({ code }) => !"aeuio".includes(code[1]));
	assert.deepEqual(
		d3Three
			.filter(({ auxiliaryLength }) => auxiliaryLength === 0)
			.map(({ mainLength }) => mainLength),
		[3, 4],
	);
	assert.equal(d3Three.at(-1)?.code.slice(-2), "ie");
	const qzFour = pronunciationCodes("oc21-tone", "天地人和", [
		"tian1",
		"di2",
		"ren3",
		"he2",
	]);
	assert.equal(qzFour.at(-1)?.code.slice(-2), "vi");
	const d3Four = pronunciationCodes("rc26-tone", "天地人和", [
		"tian1",
		"di2",
		"ren3",
		"he2",
	]).filter(({ code }) => !"aeuio".includes(code[1]));
	assert.equal(d3Four.at(-1)?.code.slice(-2), "ei");

	const jiandaoSingle = pronunciationCodes("oc21-shape", "时", ["shi2"]);
	const shenyunShapeSingle = pronunciationCodes("rc26-shape", "时", ["shi2"]);
	const shenyunToneSingle = pronunciationCodes("rc26-tone", "时", ["shi2"]);
	assert.equal(jiandaoSingle.at(-1)?.auxiliaryLength, 4);
	assert.equal(shenyunShapeSingle.at(-1)?.auxiliaryLength, 4);
	assert.equal(shenyunToneSingle.at(-1)?.auxiliaryLength, 4);
	assert.equal(jiandaoSingle.at(-1)?.code.slice(-4), "oivi");
	assert.equal(shenyunShapeSingle.at(-1)?.code.slice(-4), "oiei");
	assert.equal(shenyunToneSingle.at(-1)?.code.slice(-4), "eiae");
});

test("21×26 单字明确支持 AU 后连续追加四辅", () => {
	const schema = readFileSync(
		new URL("snow_shenyun_common.yaml", root),
		"utf8",
	);
	assert.match(
		schema,
		/- match: "\^\[bpmfdtnlgkhjqwvxrzcsy\]\[a-z\]\[aeuio\]\{3\}\$"\r?\n\s+accept: "\[aeuio\]"\r?\n\s+strategy: append/u,
	);
});

test("四个 21×21 benchmark 方案的多字词大写补韵不受六码限制", () => {
	const word = "中华人民共和国";
	const syllables = ["zhong1", "hua2", "ren2", "min2", "gong4", "he2", "guo2"];
	for (const scheme of [
		"oc21-shape",
		"oc21-tone",
		"classic-shape",
		"classic-tone",
	] as const) {
		const codes = pronunciationCodes(scheme, word, syllables);
		assert.equal(Math.max(...codes.map(({ code }) => code.length)), 10, scheme);
		assert.ok(
			codes.some(({ code }) => code.length > 6),
			scheme,
		);
		assert.ok(
			codes.every(({ code }) => /[A-Z]{3}$/u.test(code)),
			`${scheme} 第五字起必须保留物理大写声母`,
		);
	}
});

test("benchmark 逐级模拟首选后置并保留最短合法单字码", () => {
	const entries = [
		{ word: "是", syllables: ["shi4"], weight: 100 },
		{ word: "时", syllables: ["shi2"], weight: 10 },
	];
	const ranked = rankBenchmarkCodes(
		"rc26-shape",
		[entries[1]],
		entries,
		new Map([["v", { word: "是" }]]),
	);
	assert.equal(ranked.find(({ code }) => code === "v")?.rank, 2);
	assert.equal(ranked.find(({ code }) => code === "vi")?.rank, 1);
});

test("固定候选覆盖首位时不后置底层翻译器候选", () => {
	const entries = [
		{ word: "城市", syllables: ["cheng2", "shi4"], weight: 501469 },
		{ word: "城事", syllables: ["cheng2", "shi4"], weight: 48970 },
	];
	const ranked = rankBenchmarkCodes(
		"oc21-shape",
		entries,
		entries,
		new Map([["ptef", { word: "产生" }]]),
	);
	assert.equal(
		ranked.find(({ word, code }) => word === "城市" && code === "ptefv")?.rank,
		1,
	);
	assert.equal(
		ranked.find(({ word, code }) => word === "城事" && code === "ptefv")?.rank,
		2,
	);
});

test("benchmark 可用真实 Rime 候选覆盖静态权重排序", () => {
	const entries = [
		{ word: "从", syllables: ["cong2"], weight: 195108 },
		{ word: "刚醒来", syllables: ["gang1", "xing3", "lai2"], weight: 100 },
	];
	const actualCandidates = new Map([
		["c", ["才", "从"]],
		["cm", ["从", "葱"]],
		["gMxl", ["钢箱梁", "刚醒来", "刚下来"]],
	]);
	const from = rankBenchmarkCodes(
		"rc26-shape",
		[entries[0]],
		[entries[0]],
		new Map([["c", { word: "才" }]]),
		(code) => actualCandidates.get(code) ?? [],
	);
	assert.equal(from.find(({ code }) => code === "cm")?.rank, 1);
	const waking = rankBenchmarkCodes(
		"oc21-tone",
		[entries[1]],
		[entries[1]],
		new Map(),
		(code) => actualCandidates.get(code) ?? [],
	);
	assert.equal(waking.find(({ code }) => code === "gMxl")?.rank, 2);
});
