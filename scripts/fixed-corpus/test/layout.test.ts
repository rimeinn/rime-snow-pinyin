import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { parseAlgebraRules } from "../algebra";
import { encodeSyllable, encodeWord, type LayoutDefinition } from "../layout";

const repoRoot = resolve(import.meta.dirname, "../../..");
const shenyun: LayoutDefinition = {
	id: "shenyun",
	rules: parseAlgebraRules(
		readFileSync(resolve(repoRoot, "snow_lanpin.schema.yaml"), "utf8"),
		"sanpin_algebra",
	),
};
const original: LayoutDefinition = {
	id: "original",
	rules: parseAlgebraRules(
		readFileSync(
			resolve(repoRoot, "config/original-jiandao-algebra.yaml"),
			"utf8",
		),
		"sanpin_algebra",
	),
};

test("layout encodes representative zero initials, initials, and ju/jue", () => {
	assert.deepEqual(encodeSyllable("a1", shenyun, "canonical"), ["rs"]);
	assert.deepEqual(encodeSyllable("a1", original, "canonical"), ["xs"]);
	assert.deepEqual(encodeSyllable("zhang1", shenyun, "canonical"), ["km"]);
	assert.deepEqual(encodeSyllable("zhang1", original, "canonical"), ["qp"]);
	assert.deepEqual(encodeSyllable("chang2", shenyun, "canonical"), ["pm"]);
	assert.deepEqual(encodeSyllable("shang4", shenyun, "canonical"), ["em"]);
	assert.deepEqual(encodeSyllable("ju1", shenyun, "canonical"), ["jr"]);
	assert.deepEqual(encodeSyllable("jue2", original, "canonical"), ["jh"]);
});

test("10aaf1dda23f uses the audited 21x21 initial and final mapping", () => {
	assert.deepEqual(encodeSyllable("ben1", shenyun, "canonical"), ["bl"]);
	assert.deepEqual(encodeSyllable("bo1", shenyun, "canonical"), ["bg"]);
	assert.deepEqual(encodeSyllable("duan1", shenyun, "canonical"), ["db"]);
	assert.deepEqual(encodeSyllable("jun1", shenyun, "canonical"), ["jh"]);
	assert.deepEqual(encodeSyllable("yun1", shenyun, "canonical"), ["yh"]);
	assert.deepEqual(encodeSyllable("en1", shenyun, "canonical"), ["rl"]);
	assert.deepEqual(encodeSyllable("o1", shenyun, "canonical"), ["rg"]);
	assert.deepEqual(encodeSyllable("yo1", shenyun, "canonical"), ["yg"]);
});

test("original accepted mode exposes derived spellings without changing canonical", () => {
	assert.deepEqual(encodeSyllable("zhao3", original, "canonical"), ["fz"]);
	assert.deepEqual(encodeSyllable("zhao3", original, "accepted"), ["fz", "qz"]);
	assert.deepEqual(encodeSyllable("huang4", original, "accepted"), [
		"hx",
		"hm",
	]);
	assert.deepEqual(encodeSyllable("huang4", shenyun, "accepted"), ["hq"]);
});

test("two-character words use full syllable codes and four-character words use initials", () => {
	assert.deepEqual(encodeWord(["a1", "ba4"], shenyun, "canonical"), ["rsbs"]);
	assert.deepEqual(encodeWord(["a1", "ba4"], original, "canonical"), ["xsbs"]);
	assert.deepEqual(
		encodeWord(["zhong1", "hua2", "ren2", "min2"], shenyun, "canonical"),
		["khrm"],
	);
	assert.deepEqual(encodeWord(["zhao3", "huang4"], original, "accepted"), [
		"fzhx",
		"fzhm",
		"qzhx",
		"qzhm",
	]);
});

test("real severe buckets independently recompute from their source readings", () => {
	assert.deepEqual(encodeWord(["yi1", "zhi1"], shenyun, "canonical"), ["yfkf"]);
	assert.deepEqual(
		encodeWord(["zhu3", "yao4", "yuan2", "yin1"], shenyun, "canonical"),
		["kyyy"],
	);
	assert.deepEqual(encodeWord(["yi1", "zhi1"], original, "canonical"), [
		"ykfk",
	]);
});
