import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { load } from "js-yaml";
import { SpellingAlgebra } from "../../lib/algebra";
import { loadAuxiliarySemantics } from "../../lib/auxiliary-semantics";
import {
	initialPairCodes,
	pronunciationCodes,
} from "../../lib/benchmark-schemes";
import { rootPath } from "../../lib/paths";
import { readShenyunHints } from "../../lib/shenyun-hints";

const read = (path: string) => readFileSync(rootPath(path), "utf8");
const mapping = JSON.parse(read("config/snow-huandao-mapping.json")) as {
	id: string;
	referenceTonedCodes: Record<string, string>;
	shapeKeysByMeaning: string;
	toneKeysByTone: string;
	toneDigitsByShapeMeaning: string;
};
const algebra = new SpellingAlgebra(
	rootPath("snow_huandao.schema.yaml"),
	"shenyun_algebra",
);
const huandaoHints = readShenyunHints(true);
const hedaoHints = readShenyunHints();

test("冰雪鹮道逐条复现 RP34-ER 页面的 1407 个带调音节，保留 515 个占用桶及 31 个空桶", () => {
	assert.equal(mapping.id, "T2126-QAZ7-M15-RP34-ER");
	assert.equal(Object.keys(mapping.referenceTonedCodes).length, 1407);
	for (const [reading, expected] of Object.entries(mapping.referenceTonedCodes))
		assert.equal(algebra.apply(reading), expected, reading);
	assert.equal(new Set(Object.values(mapping.referenceTonedCodes)).size, 515);
	assert.equal(
		21 * 26 - new Set(Object.values(mapping.referenceTonedCodes)).size,
		31,
	);
});

test("鹮道 RP34-ER 的零声母载体与声母迁移独立于旧精修布局", () => {
	for (const [reading, code] of Object.entries({
		a1: "rz",
		e2: "ro",
		o1: "rn",
		er2: "rq",
		wu4: "wh",
		yi1: "yv",
		yu3: "yi",
		li4: "lf",
		qi1: "qv",
		si4: "cf",
		chi4: "vf",
		zhi4: "kf",
	}))
		assert.equal(algebra.apply(reading), code, reading);
});

test("冰雪鹮道与鹤道使用同一五辅语义，声调已进入第二码", () => {
	const semantics = loadAuxiliarySemantics("21x26");
	assert.equal(
		mapping.shapeKeysByMeaning.toLowerCase(),
		semantics.shapeKeysByMeaning,
	);
	assert.equal(mapping.toneKeysByTone.toLowerCase(), semantics.toneKeysByTone);
	assert.equal(mapping.toneDigitsByShapeMeaning, "42310");
	assert.deepEqual(
		[1, 2, 3, 4, 5].map((tone) => algebra.apply(`bing${tone}`)),
		["bn", "bi", "bi", "bk", "bn"],
	);
	assert.deepEqual(
		pronunciationCodes("huandao", "冰雪", ["bing1", "xue3"]).map((c) => c.code),
		["bnxo", "bnxoe", "bnxoeo"],
	);
	assert.ok(
		pronunciationCodes("huandao", "输入法", ["shu1", "ru4", "fa3"]).some(
			(c) => c.code === "srfqeu",
		),
	);
	assert.ok(
		pronunciationCodes("huandao", "人工智能", [
			"ren2",
			"gong1",
			"zhi4",
			"neng2",
		]).some((c) => c.code === "rgknae"),
	);
});

test("鹮道声声空桶反序逐字取两辅至六码，非空音节和辅键第二码不回收", () => {
	// 「一」只有一位部件；词语不使用单字专用的末辅重复补齐。
	assert.deepEqual(
		initialPairCodes("huandao", "一样", ["yi1", "yang4"]).map((c) => c.code),
		["yy", "yye"],
	);
	const { vacant, vacantAA } = huandaoHints;
	assert.equal(vacant.length, 29);
	assert.equal(vacantAA.length, 29);
	assert.equal(hedaoHints.vacant.length, 142);
	assert.equal(hedaoHints.vacantAA.length, 132);
	assert.deepEqual(
		initialPairCodes("huandao", "不管", ["bu4", "guan3"]).map((c) => c.code),
		["bg", "bge", "bgeu", "bgeuu", "bgeuue"],
	);
	assert.deepEqual(
		initialPairCodes("huandao", "不管", ["bu4", "guan3"], "12").map(
			(c) => c.code,
		),
		["bg", "bgu", "bgue", "bguee", "bgueeu"],
	);
	assert.deepEqual(initialPairCodes("huandao", "测试", ["ce4", "shi4"]), []);
	assert.deepEqual(
		initialPairCodes("huandao", "报答", ["bao4", "da2"]).map((c) => c.code),
		[],
	);
});

test("鹮道字母占用桶保留汉字首选及大写第二小写第三，未挤占声声空桶", () => {
	const letters = JSON.parse(
		read("config/snow-huandao-letter-buckets.json"),
	) as { letters: Array<{ letter: string; code: string }> };
	const fixed = new Map(
		read("snow_huandao.fixed.txt")
			.split(/\r?\n/u)
			.filter((l) => l.includes("\t") && !l.startsWith("#"))
			.map((l) => l.split("\t") as [string, string]),
	);
	const vacant = new Set(huandaoHints.vacant);
	assert.equal(letters.letters.length, 26);
	assert.equal(new Set(letters.letters.map((e) => e.code)).size, 26);
	for (const { letter, code } of letters.letters) {
		assert.ok(!vacant.has(code), code);
		const candidates = fixed.get(code)?.split(" ");
		assert.ok(
			candidates && /^(?:\p{Script=Han}|∅)$/u.test(candidates[0]),
			code,
		);
		assert.deepEqual(candidates.slice(1, 3), [letter.toUpperCase(), letter]);
		assert.ok(
			candidates.slice(3).every((value) => /^\d+$/u.test(value)),
			code,
		);
	}
});

test("鹮道固顶单字分级归属唯一，固定短词不与其他固定码重复", () => {
	const seen = new Map<string, string>();
	for (const line of read("snow_huandao.fixed.txt").split(/\r?\n/u)) {
		if (line.startsWith("#") || !line.includes("\t")) continue;
		const [code, text] = line.split("\t");
		const word = text.split(" ")[0];
		if (!/^\p{Script=Han}+$/u.test(word)) continue;
		assert.ok(!seen.has(word), `${word}: ${seen.get(word)} / ${code}`);
		seen.set(word, code);
	}
});

test("鹮道复用鹤道形辅路由并独立隔离棱镜、用户词典与键位图", () => {
	const schema = load(read("snow_huandao.schema.yaml")) as Record<string, any>;
	assert.equal(schema.__include, "snow_shenyun_common.yaml:/");
	assert.equal(schema.shenyun_options.auxiliary, "shape");
	assert.equal(schema.shenyun.prism, "snow_huandao");
	assert.equal(schema.vacancy.prism, "snow_huandao");
	assert.equal(
		schema.patch["translator/user_dict_name"],
		"snow_huandao_qaz7_m15_rp34_er",
	);
	assert.equal(schema.keymap.image, "snow_huandao.svg");
	assert.equal(schema.patch["translator/word_auxiliary_order"], "21");
	assert.equal(schema.patch["translator/three_word_auxiliary_order"], "12");
	assert.equal(schema.patch["translator/four_word_auxiliary_order"], "42");
	assert.ok(read("lua/snow/keymaps/snow_huandao.svg").includes(mapping.id));
});
