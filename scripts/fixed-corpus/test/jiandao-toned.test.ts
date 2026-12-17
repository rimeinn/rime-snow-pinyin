import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { load } from "js-yaml";
import { alignFixedContent } from "../../align-fixed-with-sipin";
import { SpellingAlgebra } from "../../lib/algebra";
import { loadAuxiliarySemantics } from "../../lib/auxiliary-semantics";
import { rootPath } from "../../lib/paths";
import { loadVacancyFallbackSyllables } from "../../lib/runtime-vacancy";

const read = (path: string) =>
	readFileSync(rootPath(path), "utf8").replaceAll("\r\n", "\n");
const mapping = JSON.parse(read("config/snow-jiandao-toned-mapping.json")) as {
	id: string;
	name: string;
	capacity: number[];
	occupiedBuckets: number;
	memoryLower: number;
	ordinaryInitialDisplacements: number;
	firstKeys: Record<string, string>;
	shapeKeysByMeaning: string;
	toneKeysByTone: string;
	toneDigitsByShapeMeaning: string;
	wordAuxiliaryPolicy: Record<string, string>;
	referenceTonedCodes: Record<string, string>;
	runtimeVacantCodes: string[];
	previousLayoutAudit: { occupiedBuckets: number; vacantBuckets: number };
};
const algebra = new SpellingAlgebra(
	rootPath("snow_liandao.schema.yaml"),
	"speller/algebra",
);
const fixedSource = read("snow_liandao.fixed.txt");
const fixed = new Map(
	fixedSource
		.split(/\r?\n/u)
		.filter((l) => l.includes("\t") && !l.startsWith("#"))
		.map((l) => l.split("\t") as [string, string]),
);

test("冰雪莲道逐条复现 WSX 四列 n/v 联动 QR 型的 1407 个音节，测量新旧占桶", () => {
	assert.equal(mapping.id, "T2121-WSX4-G8-M15-NV-QR");
	assert.equal(mapping.name, "冰雪莲道");
	assert.deepEqual(mapping.capacity, [21, 21]);
	assert.equal(mapping.memoryLower, 15);
	assert.equal(mapping.ordinaryInitialDisplacements, 2);
	const frozen = JSON.parse(read("docs/liandao-wsx4-source.json"));
	assert.deepEqual(
		mapping.referenceTonedCodes,
		Object.fromEntries(
			frozen.pinyin.flatMap((pinyin: string, i: number) =>
				frozen.tonedCodes[i].flatMap((code: string | null, tone: number) =>
					code ? [[pinyin + (tone + 1), code.toLowerCase()]] : [],
				),
			),
		),
	);
	assert.equal(frozen.researchSummary.collisionBuckets, 378);
	assert.equal(frozen.previousLayoutAudit.collisionBuckets, 392);
	assert.equal(Object.keys(mapping.referenceTonedCodes).length, 1407);
	for (const [reading, code] of Object.entries(mapping.referenceTonedCodes))
		assert.equal(algebra.apply(reading), code, reading);
	assert.equal(new Set(Object.values(mapping.referenceTonedCodes)).size, 426);
	assert.equal(mapping.occupiedBuckets, 426);
	assert.ok(!Object.values(mapping.referenceTonedCodes).includes("rg"));
	assert.equal(mapping.previousLayoutAudit.occupiedBuckets, 433);
	assert.equal(mapping.previousLayoutAudit.vacantBuckets, 8);
});

test("莲道使用目标声母并保持五辅语义，三个声调区合入第二码", () => {
	assert.deepEqual(
		["zh", "ch", "sh", "s", "l", "k", "zero-A", "zero-E", "zero-O"].map(
			(head) => mapping.firstKeys[head],
		),
		["K", "P", "E", "S", "L", "S", "R", "R", "R"],
	);
	const semantics = loadAuxiliarySemantics("21x21");
	assert.equal(
		mapping.shapeKeysByMeaning.toLowerCase(),
		semantics.shapeKeysByMeaning,
	);
	assert.equal(mapping.toneKeysByTone.toLowerCase(), semantics.toneKeysByTone);
	assert.equal(mapping.toneDigitsByShapeMeaning, "42310");
	assert.deepEqual(
		[1, 2, 3, 4, 5].map((t) => algebra.apply(`bing${t}`)),
		["bm", "bk", "bk", "bq", "bm"],
	);
	assert.equal(algebra.apply("pin1"), "cm");
	assert.equal(algebra.apply("qia1"), "qx");
	assert.equal(algebra.apply("qiu1"), "qx");
	assert.deepEqual(mapping.wordAuxiliaryPolicy, {
		word2: "21",
		word3: "231",
		word4: "14",
	});
});

test("莲道按运行时兜底音节口径回收十三个声声空桶，实际音节与字母占用码保留", () => {
	const occupied = new Set<string>();
	const fallbackSyllables = loadVacancyFallbackSyllables();
	const spellings = new Set<string>();
	for (const line of read("snow_pinyin.dict.yaml").split(/\r?\n/u)) {
		const [character, spelling] = line.split("\t");
		if (
			spelling &&
			[...character].length === 1 &&
			!spelling.startsWith("~") &&
			!fallbackSyllables.has(spelling.replace(/[0-9]$/u, ""))
		)
			spellings.add(spelling);
	}
	for (const spelling of spellings) occupied.add(algebra.apply(spelling));
	const keys = "bpmfdtnlgkhjqxzcsrwye";
	assert.deepEqual(
		[...keys]
			.flatMap((a) => [...keys].map((b) => a + b))
			.filter((c) => !occupied.has(c))
			.sort(),
		mapping.runtimeVacantCodes,
	);
	assert.deepEqual(mapping.runtimeVacantCodes, [
		"fg",
		"ft",
		"gg",
		"gt",
		"hg",
		"ht",
		"jj",
		"qj",
		"rg",
		"wg",
		"wt",
		"xj",
		"yj",
	]);
	assert.equal(algebra.apply("shuo2"), "ek");
	assert.ok(occupied.has("ek"));
	assert.notEqual(fixed.get("ek"), "说过");
	const schema = load(read("snow_liandao.schema.yaml")) as Record<string, any>;
	assert.equal(schema.__include, "snow_landao.schema.yaml:/");
	assert.equal(schema.jianpin.prism, "snow_liandao_jianpin");
	assert.equal(schema.initial_pair.prism, "snow_liandao_jianpin");
	assert.equal(schema.patch["translator/word_auxiliary_order"], "21");
	assert.equal(schema.patch["translator/three_word_auxiliary_order"], "231");
	assert.equal(schema.patch["translator/four_word_auxiliary_order"], "14");
	assert.equal(schema.patch["translator/shape_mapping"], undefined);
	assert.equal(
		schema.patch["translator/user_dict_name"],
		"snow_liandao_wsx4_nv_qr_sb1",
	);
	assert.ok(read("lua/snow/keymaps/snow_liandao.svg").includes(mapping.id));
	const reserved = new RegExp(
		schema.patch["translator/reserved_initial_pair_pattern"],
	);
	for (const letter of keys + "viuoa") {
		const code =
			(
				{ v: "xg", i: "xl", u: "xh", o: "xd", a: "xw" } as Record<
					string,
					string
				>
			)[letter] ?? `${letter}c`;
		assert.ok(reserved.test(code));
		assert.deepEqual(fixed.get(code)?.split(" ").slice(-2), [
			letter.toUpperCase(),
			letter,
		]);
	}
});

test("莲道按带调音码独立生成声笔字与去重简词，结果可重复", {
	timeout: 120_000,
}, () => {
	assert.equal(
		alignFixedContent("snow_liandao.fixed.txt", fixedSource),
		fixedSource,
	);
	const shortcuts = [...fixed].filter(([code]) =>
		/^[bpmfdtnlgkhjqxzcsrywe][aviuo]{1,2}$/u.test(code),
	);
	assert.equal(shortcuts.filter(([code]) => code.length === 2).length, 105);
	assert.ok(shortcuts.filter(([code]) => code.length === 3).length <= 525);
	assert.equal(
		new Set(shortcuts.map(([, text]) => text)).size,
		shortcuts.length,
	);
	assert.equal(fixed.get("d"), "都");
	assert.equal(fixed.get("cm"), "拼");
	assert.equal(fixed.get("rg"), "让给");
	assert.equal(fixed.get("ria"), "如果");
	assert.deepEqual(fixed.get("xd")?.split(" ").slice(-2), ["O", "o"]);
});
