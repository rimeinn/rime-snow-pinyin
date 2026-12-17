import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { SpellingAlgebra } from "../../lib/algebra";
import { readFileSync } from "node:fs";
import test from "node:test";
import { load } from "js-yaml";
import { applyAlgebra, parseAlgebraRules } from "../algebra";

const root = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const commonSource = read("snow_shenyun_common.yaml");
const rules = parseAlgebraRules(commonSource, "shenyun_algebra");
type Layout = {
	id: string;
	label: string;
	sourceBranch: string;
	sourceCommit: string;
	sourceReport: string;
	capacity: [number, number];
	commonSyllables: number;
	uniqueCommonCodes: number;
	collisions: number;
	vacantCodes: number;
	memory: number;
	ordinaryInitialDisplacements: number;
	vowelDisplacements: number;
	shapeKeysByMeaning: string;
	toneKeysByTone: string;
	shapeAuxiliaryOrder: string;
	toneAuxiliaryOrder: string;
	balanceContract: string;
	cktV51: number;
	initialMap: Record<string, string>;
	finalMap: Record<string, string>;
};
const activeLayout = JSON.parse(
	read("config/shenyun-21x26-mapping.json"),
) as Layout;
const layout = activeLayout;
const letterBuckets = JSON.parse(
	read("config/shenyun-21x26-letter-buckets.json"),
) as {
	id: string;
	status: string;
	schemes: string[];
	contract: {
		candidateOrder: string[];
		vacantBucketsUsed: number;
		commonConsonantSuffix: string;
		consonantExceptions: Record<string, string>;
		preservedNamespaces: { ABA: number; AAB: string; AAAB: string };
	};
	letters: Array<{
		letter: string;
		code: string;
		naturalTop3: Array<{ text: string; weight: number }>;
		displacedAtLeast10000: number;
	}>;
};
const numberCodes = JSON.parse(
	read("config/shenyun-21x26-number-codes.json"),
) as {
	id: string;
	status: string;
	schemes: { shape: string; tone: string; tonedShape: string };
	contract: {
		source: string;
		vacantBucketsUsed: number;
		preservedNamespaces: { ABA: number; AAB: string; AAAB: string };
	};
	numbers: Array<{
		digit: string;
		han: string;
		pinyin: string;
		shapeCode: string;
		toneCode: string;
	}>;
};

function encode(syllable: string): string | null {
	return applyAlgebra(`${syllable}1`, rules).canonical;
}

test("两个方案的全部 Common399 五调编码逐一匹配冻结原码表", () => {
	const source = JSON.parse(
		read("docs/shenyun-final-m2-d2-cgx-source.json"),
	) as {
		id: string;
		pinyin: string[];
		codeList: Array<string | null>;
		codeListSha256: string;
	};
	assert.equal(source.id, activeLayout.id);
	assert.equal(
		createHash("sha256").update(JSON.stringify(source.codeList)).digest("hex"),
		source.codeListSha256,
	);
	assert.equal(source.pinyin.length, source.codeList.length);
	assert.equal(source.codeList.filter(Boolean).length, 399);
	for (const schema of ["snow_hedao", "snow_hepin"]) {
		const algebra = new SpellingAlgebra(
			fileURLToPath(new URL(`${schema}.schema.yaml`, root)),
			"speller/algebra",
			{ derive: false },
		);
		for (const [index, syllable] of source.pinyin.entries()) {
			const expected = source.codeList[index]?.toLowerCase();
			if (!expected) continue;
			for (const tone of "12345")
				assert.equal(
					algebra.apply(syllable + tone),
					expected,
					`${schema}: ${syllable}${tone}`,
				);
		}
	}
});

function partitionVacancies(
	codes: string[],
	initialKeys: string,
	auxiliaryKeys: string,
): { aa: string[]; ab: string[] } {
	const aa = codes.filter((code) => initialKeys.includes(code[1]));
	const ab = codes.filter((code) => auxiliaryKeys.includes(code[1]));
	assert.equal(aa.length + ab.length, codes.length);
	return { aa, ab };
}

function expectedCode(syllable: string): string {
	let initial = "";
	let final = syllable;
	if (/^[aoe]/u.test(syllable)) {
		initial = syllable[0].toUpperCase();
	} else if (syllable.startsWith("yu")) {
		initial = "YU";
		final = `v${syllable.slice(2)}`;
	} else if (syllable.startsWith("y")) {
		initial = "Y";
		final = syllable.slice(1);
	} else if (syllable.startsWith("w")) {
		initial = "W";
		final = syllable === "wu" ? "u" : syllable.slice(1);
	} else {
		initial =
			Object.keys(layout.initialMap)
				.filter((key) => /^[a-z]/u.test(key))
				.sort((left, right) => right.length - left.length)
				.find((key) => syllable.startsWith(key)) ?? "";
		final = syllable.slice(initial.length);
		if (/^[jqx]u/u.test(syllable)) final = `v${final.slice(1)}`;
	}
	if (final === "ue") final = "ve";
	assert.ok(initial, syllable);
	assert.ok(layout.finalMap[final], `${syllable}: ${final}`);
	return `${layout.initialMap[initial]}${layout.finalMap[final]}`.toLowerCase();
}

test("冰雪鹤道/调共用 FINAL_M2_D2_CGX 的 21×26 映射", () => {
	assert.equal(activeLayout.id, "FINAL_M2_D2_CGX");
	assert.equal(activeLayout.label, "FINAL_M2_D2_CGX");
	assert.equal(activeLayout.sourceBranch, "main");
	assert.equal(
		activeLayout.sourceCommit,
		"73616aad9c436a0ac0aa15af5588d040f136d6e8",
	);
	assert.equal(
		activeLayout.sourceReport,
		"research/config/untoned-2126-final-m2-d2-cgx.json",
	);
	assert.deepEqual(activeLayout.capacity, [21, 26]);
	assert.equal(activeLayout.commonSyllables, 399);
	assert.equal(activeLayout.uniqueCommonCodes, 399);
	assert.equal(activeLayout.collisions, 0);
	assert.equal(activeLayout.vacantCodes, 147);
	assert.equal(activeLayout.memory, 40);
	assert.equal(activeLayout.ordinaryInitialDisplacements, 2);
	assert.equal(activeLayout.vowelDisplacements, 2);
	assert.equal(activeLayout.shapeKeysByMeaning, "AEUIO");
	assert.equal(activeLayout.toneKeysByTone, "IEUAO");
	assert.equal(activeLayout.shapeAuxiliaryOrder, "12/12/24");
	assert.equal(activeLayout.toneAuxiliaryOrder, "21/12/21");
	assert.equal(activeLayout.balanceContract, "soft-page-fill-v2");
	assert.equal(activeLayout.cktV51, 9.10183758460684);
	assert.deepEqual(activeLayout.initialMap, {
		b: "B",
		p: "P",
		m: "M",
		f: "F",
		d: "D",
		t: "T",
		n: "N",
		l: "L",
		g: "G",
		k: "K",
		h: "H",
		j: "J",
		q: "F",
		x: "Y",
		zh: "Q",
		ch: "X",
		sh: "V",
		r: "R",
		z: "Z",
		c: "C",
		s: "S",
		A: "J",
		E: "J",
		O: "J",
		W: "Y",
		Y: "W",
		YU: "W",
	});
	assert.deepEqual(activeLayout.finalMap, {
		a: "A",
		ai: "X",
		an: "O",
		ang: "N",
		ao: "L",
		e: "H",
		ei: "C",
		en: "D",
		eng: "J",
		er: "C",
		i: "I",
		ia: "B",
		ian: "S",
		iang: "G",
		iao: "Z",
		ie: "W",
		in: "F",
		ing: "E",
		iong: "M",
		iu: "Q",
		o: "K",
		ong: "M",
		ou: "Y",
		u: "U",
		ua: "S",
		uai: "E",
		uan: "R",
		uang: "G",
		ui: "P",
		un: "T",
		uo: "K",
		v: "P",
		van: "R",
		ve: "V",
		vn: "T",
	});
});

test("21×26 字母启用映射只使用有汉字首选的占用桶", () => {
	assert.equal(
		letterBuckets.id,
		"SNOW-SHENYUN-21X26-OCCUPIED-LETTER-BUCKETS-V1",
	);
	assert.equal(letterBuckets.status, "enabled");
	assert.deepEqual(letterBuckets.schemes, ["snow_hedao", "snow_hepin"]);
	assert.deepEqual(letterBuckets.contract.candidateOrder, [
		"existing-han",
		"uppercase-letter",
		"lowercase-letter",
	]);
	assert.equal(letterBuckets.contract.vacantBucketsUsed, 0);
	assert.equal(letterBuckets.contract.commonConsonantSuffix, "n");
	assert.deepEqual(letterBuckets.contract.consonantExceptions, {
		d: "db",
		x: "xk",
		y: "yj",
	});
	assert.deepEqual(letterBuckets.contract.preservedNamespaces, {
		ABA: 2205,
		AAB: "unchanged",
		AAAB: "unchanged",
	});
	assert.equal(letterBuckets.letters.length, 26);
	assert.equal(new Set(letterBuckets.letters.map(({ code }) => code)).size, 26);
	assert.deepEqual(
		Object.fromEntries(
			letterBuckets.letters.map(({ letter, code }) => [letter, code]),
		),
		{
			a: "xe",
			b: "bn",
			c: "cn",
			d: "db",
			e: "xp",
			f: "fn",
			g: "gn",
			h: "hn",
			i: "xx",
			j: "jn",
			k: "kn",
			l: "ln",
			m: "mn",
			n: "nn",
			o: "xi",
			p: "pn",
			q: "qn",
			r: "rn",
			s: "sn",
			t: "tn",
			u: "xg",
			v: "vn",
			w: "wn",
			x: "xk",
			y: "yj",
			z: "zn",
		},
	);
	for (const entry of letterBuckets.letters) {
		assert.match(entry.naturalTop3[0]?.text ?? "", /^\p{Script=Han}$/u);
		assert.equal(entry.displacedAtLeast10000, 0, entry.code);
	}
	for (const filename of ["snow_hedao.fixed.txt", "snow_hepin.fixed.txt"]) {
		const section = read(filename).split(/^# 字母\r?$/mu)[1];
		assert.ok(section, `${filename} 缺少字母段`);
		const actual = Object.fromEntries(
			section
				.trim()
				.split(/\r?\n/u)
				.map((line) => {
					const [code, candidates] = line.split("\t");
					return [code, candidates.split(" ")];
				}),
		);
		for (const { letter, code } of letterBuckets.letters) {
			assert.match(actual[code]?.[0] ?? "", /^(?:\p{Script=Han}|∅)$/u, code);
			assert.deepEqual(
				actual[code]?.slice(1),
				[letter.toUpperCase(), letter],
				code,
			);
		}
	}
});

test("21×26 数字码只沿用对应汉字编码，不占 ABA、AAB 或 AAAB", () => {
	assert.equal(numberCodes.id, "SNOW-SHENYUN-21X26-NUMBER-CODES-V1");
	assert.equal(numberCodes.status, "enabled");
	assert.deepEqual(numberCodes.schemes, {
		shape: "snow_hedao",
		tone: "snow_hepin",
		tonedShape: "snow_huandao",
	});
	assert.deepEqual(numberCodes.contract, {
		source: "shortest-fixed-numeral-otherwise-first-auxiliary",
		candidateOrder: "preserve-existing-then-digit",
		vacantBucketsUsed: 0,
		preservedNamespaces: {
			ABA: 2205,
			AAB: "unchanged",
			AAAB: "unchanged",
		},
	});
	assert.deepEqual(
		numberCodes.numbers.map(({ digit }) => digit),
		["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"],
	);
	assert.equal(
		new Set(numberCodes.numbers.map(({ shapeCode }) => shapeCode)).size,
		numberCodes.numbers.length,
	);
	assert.equal(
		new Set(numberCodes.numbers.map(({ toneCode }) => toneCode)).size,
		numberCodes.numbers.length,
	);
	const initialKeys = "bpmfdtnlgkhjqwvxrzcsy";
	const auxiliaryKeys = "aeuio";
	for (const entry of numberCodes.numbers) {
		const main = expectedCode(entry.pinyin.replace(/[1-5]$/u, ""));
		for (const code of [entry.shapeCode, entry.toneCode]) {
			assert.ok(
				code === main.slice(0, 1) || code === main || code.startsWith(main),
				`${entry.han}: ${code}`,
			);
			assert.ok(code.length <= 3, code);
			if (code.length === 3) {
				assert.ok(initialKeys.includes(code[0]), code);
				assert.ok(auxiliaryKeys.includes(code[2]), code);
				assert.ok(!initialKeys.includes(code[2]), code);
			}
		}
	}
	for (const [file, key] of [
		["snow_hedao.fixed.txt", "shapeCode"],
		["snow_hepin.fixed.txt", "toneCode"],
	] as const) {
		const rows = new Map(
			read(file)
				.split(/\r?\n/u)
				.filter((l) => l.includes("\t") && !l.startsWith("#"))
				.map((l) => l.split("\t") as [string, string]),
		);
		for (const entry of numberCodes.numbers)
			assert.ok(
				rows.get(entry[key])?.split(" ").includes(entry.digit),
				`${file} ${entry.digit}`,
			);
	}
});

test("两个 21×26 方案没有 630、空固顶行或重复固顶码", () => {
	for (const file of ["snow_hedao.fixed.txt", "snow_hepin.fixed.txt"]) {
		const source = read(file);
		assert.doesNotMatch(source, /^# 630$/mu, file);
		const rows = source
			.split(/\r?\n/u)
			.filter((line) => line && !line.startsWith("#"));
		const codes = rows.map((line) => line.split("\t")[0]);
		assert.equal(new Set(codes).size, codes.length, `${file} 固顶码不得重复`);
		for (const line of rows) {
			const [code, candidates] = line.split("\t");
			assert.ok(
				code && candidates?.trim(),
				`${file} 不得保留空固顶行：${line}`,
			);
		}
	}
});

test("ue 来源拼写统一并入 ve 规范韵母", () => {
	assert.equal(encode("gue"), "gv");
	const sanpinRules = parseAlgebraRules(
		read("snow_lanpin.schema.yaml"),
		"sanpin_algebra",
	);
	assert.equal(applyAlgebra("gue2", sanpinRules).canonical, "gkv");
});

test("Common399 的实际拼写代数逐一等于 FINAL_M2_D2_CGX 映射，且留 147 个空码", () => {
	const frozen = JSON.parse(
		read("docs/shenyun-final-m2-d2-cgx-mapping.json"),
	) as {
		payloadCodes: Record<string, string | null>;
	};
	const common399 = Object.entries(frozen.payloadCodes)
		.filter(([, code]) => code !== null)
		.map(([syllable]) => syllable);
	assert.equal(common399.length, 399);
	const encoded = common399.map((syllable) => {
		const code = encode(syllable);
		assert.equal(code, expectedCode(syllable), syllable);
		assert.match(code ?? "", /^[a-z]{2}$/u, syllable);
		return code;
	});
	assert.equal(new Set(encoded).size, 399);
	assert.equal(21 * 26 - new Set(encoded).size, 147);
	assert.equal(21 * 28 - new Set(encoded).size, 189);
	const common = load(commonSource) as {
		translator: {
			shenyun_initial_keys: string;
			shenyun_final_keys: string;
			shenyun_auxiliary_keys: string;
		};
	};
	const {
		shenyun_initial_keys: initial,
		shenyun_final_keys: final,
		shenyun_auxiliary_keys: auxiliary,
	} = common.translator;
	const occupied = new Set(encoded);
	const vacant = [...initial]
		.flatMap((first) => [...final].map((second) => first + second))
		.filter((code) => !occupied.has(code));
	const { aa: vacantAA, ab: vacantAB } = partitionVacancies(
		vacant,
		initial,
		auxiliary,
	);
	assert.equal(vacant.length, 147);
	assert.equal(vacantAA.length, 137);
	assert.deepEqual(vacantAB, [
		"gi",
		"ki",
		"hi",
		"ju",
		"wu",
		"ra",
		"re",
		"ze",
		"ce",
		"se",
	]);
	const vacantAUB = vacantAB.flatMap((code) =>
		[...auxiliary].map((suffix) => code + suffix),
	);
	const vacantAUBB = vacantAUB.flatMap((code) =>
		[...auxiliary].map((suffix) => code + suffix),
	);
	assert.equal(new Set(vacantAUB).size, 50);
	assert.equal(new Set(vacantAUBB).size, 250);
	assert.equal(vacant.includes("cw"), true);
	assert.equal(vacant.includes("cb"), true);
	assert.doesNotMatch(commonSource, /shenyun_vacant_au_pattern/u);
});

test("21×26 运行时空桶由系统单字词频推导，而非固定 147 码清单", () => {
	assert.match(
		commonSource,
		/vacancy:[\s\S]*canonical_format:\r?\n    __include: \/shenyun_algebra/u,
	);
	const vacancySource = read("lua/snow/vacancy.lua");
	assert.match(vacancySource, /translator:query\(input, segment\)/u);
	assert.match(vacancySource, /memory:decode\(entry\.code\)/u);
	assert.doesNotMatch(vacancySource, /entry\.weight/u);
	const actualFallbacks = new Set(
		[
			...vacancySource.matchAll(/^\s+(?:\["([^"]+)"\]|([a-z]+)) = true,$/gmu),
		].map((match) => match[1] ?? match[2]),
	);
	const maxWeightBySyllable = new Map<string, number>();
	const occupied = new Set<string>();
	for (const line of read("snow_pinyin.dict.yaml").split(/\r?\n/u)) {
		const [word, spelling, rawWeight] = line.split("\t");
		if ([...(word ?? "")].length !== 1 || !spelling) continue;
		const syllable = spelling.replace(/[0-9]$/u, "");
		maxWeightBySyllable.set(
			syllable,
			Math.max(maxWeightBySyllable.get(syllable) ?? 0, Number(rawWeight)),
		);
		if (Number(rawWeight) <= 1) continue;
		const code = applyAlgebra(spelling, rules).canonical;
		if (code?.length === 2) occupied.add(code);
	}
	const expectedFallbacks = new Set(
		[...maxWeightBySyllable]
			.filter(([, maxWeight]) => maxWeight <= 1)
			.map(([syllable]) => syllable),
	);
	assert.deepEqual(actualFallbacks, expectedFallbacks);
	const runtimeVacant = [..."bpmfdtnlgkhjqwvxrzcsy"]
		.flatMap((initial) =>
			[..."abcdefghijklmnopqrstuvwxyz"].map((final) => initial + final),
		)
		.filter((code) => !occupied.has(code));
	const { aa: runtimeVacantAA, ab: runtimeVacantAB } = partitionVacancies(
		runtimeVacant,
		"bpmfdtnlgkhjqwvxrzcsy",
		"aeuio",
	);
	assert.equal(runtimeVacant.length, 142);
	assert.equal(runtimeVacantAA.length, 132);
	assert.deepEqual(runtimeVacantAB, [
		"gi",
		"ki",
		"hi",
		"ju",
		"wu",
		"ra",
		"re",
		"ze",
		"ce",
		"se",
	]);
	assert.equal(runtimeVacant.includes("cw"), true);
	assert.equal(runtimeVacant.includes("lk"), false);
});

test("A、U、B 键类独立，逗号句号只由标点处理", () => {
	const common = load(commonSource) as {
		speller: {
			alphabet: string;
			popping: Array<{ match: string; accept: string; strategy?: string }>;
		};
		translator: {
			shenyun_initial_keys: string;
			shenyun_final_keys: string;
			shenyun_auxiliary_keys: string;
		};
	};
	const {
		shenyun_initial_keys: initial,
		shenyun_final_keys: final,
		shenyun_auxiliary_keys: auxiliary,
	} = common.translator;
	assert.equal(new Set(initial).size, 21);
	assert.equal(new Set(final).size, 26);
	assert.equal(new Set(auxiliary).size, 5);
	assert.equal(
		[...auxiliary].some((key) => initial.includes(key)),
		false,
	);
	assert.equal(
		common.speller.alphabet,
		"abcdefghijklmnopqrstuvwxyzBPMFDTNLGKHJQWVXRZCSY",
	);
	assert.equal(final.includes(",") || final.includes("."), false);
	assert.deepEqual(common.speller.popping.slice(0, 8), [
		{
			match: "^[bpmfdtnlgkhjqwvxrzcsy]$",
			accept: "[a-z]",
			strategy: "append",
		},
		{
			match: "^[bpmfdtnlgkhjqwvxrzcsy][a-z]$",
			accept: "[a-z]",
			strategy: "append",
		},
		{
			match: "^[bpmfdtnlgkhjqwvxrzcsy][a-z][bpmfdtnlgkhjqwvxrzcsy]$",
			accept: "[a-z]",
			strategy: "append",
		},
		{
			match: "^[bpmfdtnlgkhjqwvxrzcsy][a-z][aeuio]$",
			accept: "[aeuio]",
			strategy: "append",
		},
		{
			match: "^[bpmfdtnlgkhjqwvxrzcsy][a-z][aeuio]{2}$",
			accept: "[aeuio]",
			strategy: "append",
		},
		{
			match: "^[bpmfdtnlgkhjqwvxrzcsy][a-z][aeuio]{3}$",
			accept: "[aeuio]",
			strategy: "append",
		},
		{
			match: "^[bpmfdtnlgkhjqwvxrzcsy][a-z][bpmfdtnlgkhjqwvxrzcsy][a-z]$",
			accept: "[aeuio]",
			strategy: "append",
		},
		{
			match:
				"^[bpmfdtnlgkhjqwvxrzcsy][a-z][bpmfdtnlgkhjqwvxrzcsy][a-z][aeuio]$",
			accept: "[aeuio]",
			strategy: "append",
		},
	]);
	assert.deepEqual(common.speller.popping[8], {
		match: "^[bpmfdtnlgkhjqwvxrzcsy]{4}[BPMFDTNLGKHJQWVXRZCSY]*$",
		accept: "[BPMFDTNLGKHJQWVXRZCSY]",
		strategy: "append_raw",
	});
	assert.deepEqual(common.speller.popping[9], {
		match: "^[bpmfdtnlgkhjqwvxrzcsy]{4}[BPMFDTNLGKHJQWVXRZCSY]+$",
		accept: "[aeuio]",
		strategy: "append",
	});
	assert.deepEqual(common.speller.popping[10], {
		match: "^[bpmfdtnlgkhjqwvxrzcsy]{4}[BPMFDTNLGKHJQWVXRZCSY]+[aeuio]$",
		accept: "[aeuio]",
		strategy: "append",
	});
	assert.deepEqual(common.speller.popping[11], {
		match: "^[bpmfdtnlgkhjqwvxrzcsy]{4}[BPMFDTNLGKHJQWVXRZCSY]+[aeuio]{0,2}$",
		accept: "[bpmfdtnlgkhjqwvxrzcsy]",
		strategy: "pop",
	});
	assert.deepEqual(common.speller.popping[12], {
		match: "^[bpmfdtnlgkhjqwvxrzcsy]{4}[BPMFDTNLGKHJQWVXRZCSY]+[aeuio]{2}$",
		accept: "[aeuio]",
		strategy: "conditional",
	});
	assert.deepEqual(common.speller.popping[13], {
		match: "^[a-z]+$",
		accept: "[a-z]",
		strategy: "conditional",
	});
	assert.deepEqual(common.speller.popping[14], {
		match: ".*[a-zA-Z0-9]",
		accept: "[^a-z0-9 ]",
	});
});

test("21×26 长词显式续写与词补全不放宽原有音节补全", () => {
	const common = load(commonSource) as {
		shenyun: { enable_completion: boolean; enable_word_completion: boolean };
		speller: {
			popping: Array<{ match: string; accept: string; strategy?: string }>;
		};
	};
	assert.equal(common.shenyun.enable_completion, false);
	assert.equal(common.shenyun.enable_word_completion, true);
	const strategy = (input: string, incoming: string) =>
		common.speller.popping.find(
			(rule) =>
				new RegExp(`^(?:${rule.match})$`).test(input) &&
				new RegExp(`^(?:${rule.accept})$`).test(incoming),
		)?.strategy;
	assert.equal(strategy("bpmf", "D"), "append_raw");
	assert.equal(strategy("bpmfD", "T"), "append_raw");
	assert.equal(strategy("bpmf", "d"), "conditional");
	assert.equal(strategy("bpmf", "a"), "append");
	assert.equal(strategy("bpmfD", "a"), "append");
	assert.equal(strategy("bpmfDa", "e"), "append");
	assert.equal(strategy("bpmfDae", "i"), "conditional");
	assert.equal(strategy("bpmfDTN", "t"), "pop");
	assert.equal(strategy("bpmfDTNae", "t"), "pop");
});

test("21×26 显式长词后的小写新词和标点正常顶屏", () => {
	const common = load(commonSource) as {
		speller: {
			popping: Array<{ match: string; accept: string; strategy?: string }>;
		};
	};
	for (const input of ["kyfsG", "kyfsGa", "kyfsGae"]) {
		for (const incoming of ["d", ",", "<", ">", "!"]) {
			const rule = common.speller.popping.find(
				(rule) =>
					new RegExp(`^(?:${rule.match})$`).test(input) &&
					new RegExp(`^(?:${rule.accept})$`).test(incoming),
			);
			assert.ok(rule, `显式长词 ${input} 后必须处理 ${incoming}`);
			assert.ok(rule.strategy === undefined || rule.strategy === "pop");
		}
	}
	for (const schema of [
		"snow_shenyun_common.yaml",
		"snow_huandao.schema.yaml",
	]) {
		const document = load(read(schema)) as {
			speller: { algebra: { __append: string[] } };
		};
		assert.ok(
			document.speller.algebra.__append.includes(
				"abbrev/^([bpmfdtnlgkhjqwvxrzcsy]).+$/\\U$1/",
			),
		);
	}
});

test("调：首 B 声调、后续 B 笔画，数字 1 独立筛部首", () => {
	const tone = load(read("snow_hepin.schema.yaml")) as {
		patch: {
			"translator/shape_elements": string;
			"translator/shape_mapping": string;
			"speller/shape": Array<{
				match?: string;
				match_shape?: string;
				accept: string;
			}>;
		};
	};
	assert.equal(tone.patch["translator/shape_elements"], "snow_bushou");
	assert.equal(tone.patch["translator/shape_mapping"], "radical_sanpin.txt");
	assert.deepEqual(tone.patch["speller/shape"], [
		{ match: "^[bpmfdtnlgkhjqwvxrzcsy][a-z][aeuio]?$", accept: "1" },
		{ match_shape: "1", accept: "[a-z]" },
	]);
	const lua = read("lua/snow/shenyun.lua");
	assert.match(lua, /local tone_keys = shenyun_semantics\.tone_keys_by_digit/u);
	assert.match(lua, /local bihua = require "snow\.bihua"/u);
	assert.match(
		lua,
		/local stroke_keys = shenyun_semantics\.stroke_keys_by_digit/u,
	);
	assert.match(lua, /auxiliary_semantics\["21x26"\]/u);
	assert.match(lua, /ipairs\(bihua\.codes\(character, env\)\)/u);
	assert.match(lua, /bihua\.load_strokes\(env\)/u);
	assert.match(lua, /radical_input:sub\(1, 1\) ~= "1"/u);
	assert.match(lua, /auxiliary_hint\.next_codes\(codes, suffix\)/u);
	assert.match(lua, /route\.length == 1 and \{ 1 \}\s+or auxiliary_positions/u);
});

test("21×26 四码桶先补齐词长并恢复学习排序，最后后置真实旧首选", () => {
	const common = read("snow_shenyun_common.yaml");
	const balance = common.indexOf("lua_filter@*snow.length_balance");
	const fixed = common.indexOf("lua_filter@*snow.fix");
	const postpone = common.indexOf("lua_filter@*snow.postpone");
	const learned = common.indexOf("lua_filter@*snow.learned_priority");
	assert.ok(
		balance >= 0 && balance < fixed && fixed < learned && learned < postpone,
	);
	const lua = read("lua/snow/length_balance.lua");
	assert.match(lua, /if length == 2 then return 1 end/u);
	assert.match(lua, /if length == 3 then return 2 end/u);
	assert.match(lua, /length and length >= 4/u);
	assert.match(lua, /maximum_candidates.*or 120/u);
	assert.doesNotMatch(lua, /local queues/u);
	assert.match(lua, /if selected\[index\] then/u);
});

test("两个飞花原型都随部署带上共用配置", () => {
	for (const [file, name] of [
		["snow_hedao.schema.yaml", "冰雪鹤道"],
		["snow_hepin.schema.yaml", "冰雪鹤拼"],
	] as const) {
		const schema = load(read(file)) as { schema: { name: string } };
		assert.equal(schema.schema.name, name);
	}
	assert.match(read("scripts/link.ts"), /"snow_shenyun_common\.yaml"/u);
});

test("冰雪鹤道/鹤拼接入共用 u 入口的部件全拼反查", () => {
	for (const file of ["snow_shenyun_common.yaml"]) {
		const common = load(read(file)) as {
			engine: { translators: string[] };
		};
		const stroke = common.engine.translators.indexOf("table_translator@stroke");
		const radical = common.engine.translators.indexOf(
			"table_translator@radical",
		);
		assert.ok(stroke >= 0 && radical === stroke + 1, file);
	}
	for (const file of ["snow_hedao.schema.yaml", "snow_hepin.schema.yaml"]) {
		const schema = load(read(file)) as {
			schema: { dependencies: string[] };
		};
		assert.ok(schema.schema.dependencies.includes("radical_pinyin"), file);
	}
});

test("冰雪鹤道/调接入输入统计组件", () => {
	const common = read("snow_shenyun_common.yaml");
	const processor = common.indexOf("lua_processor@*snow.statistics*processor");
	const asciiComposer = common.indexOf("    - ascii_composer");
	const datetime = common.indexOf("lua_translator@*snow.datetime");
	const translator = common.indexOf(
		"lua_translator@*snow.statistics*translator",
	);
	const number = common.indexOf("lua_translator@*snow.number");
	assert.ok(processor >= 0 && processor < asciiComposer);
	assert.ok(datetime >= 0 && datetime < translator && translator < number);
});

test("冰雪鹤道/调用 ;/ 顶屏并追加的/了", () => {
	const common = load(commonSource) as {
		punctuator: { half_shape: Record<string, string> };
	};
	assert.equal(common.punctuator.half_shape[";"], "的");
	assert.equal(common.punctuator.half_shape["/"], "了");
});

test("冰雪鹤道/调 21×26 一级简码与单字候选列表完备性", () => {
	const initialKeys = "bpmfdtnlgkhjqwvxrzcsy";
	const auxiliaryKeys = "aeuio";
	const expectedFirst = {
		b: "不",
		c: "从",
		d: "都",
		f: "去",
		g: "个",
		h: "和",
		j: "就",
		k: "看",
		l: "来",
		m: "没",
		n: "你",
		p: "片",
		q: "这",
		r: "人",
		s: "所",
		t: "他",
		v: "是",
		w: "有",
		x: "出",
		y: "我",
		z: "在",
	} as Record<string, string>;
	const readings = new Map<string, string[]>();
	for (const line of read("snow_pinyin.dict.yaml").split(/\r?\n/u)) {
		const [character, spelling] = line.split("\t");
		const match = spelling?.match(/^([a-z]+)[1-5]$/u);
		if ([...(character ?? "")].length !== 1 || !match) continue;
		const values = readings.get(character) ?? [];
		values.push(match[1]);
		readings.set(character, values);
	}

	for (const filename of ["snow_hedao.fixed.txt", "snow_hepin.fixed.txt"]) {
		const expected: Record<string, string> = {
			...expectedFirst,
			p: filename === "snow_hedao.fixed.txt" ? "片" : "派",
		};
		const content = read(filename);
		const oneKeySection = content
			.split(/^# 一级简码\r?$/mu)[1]
			?.split(/^# 单字\r?$/mu)[0];
		assert.ok(oneKeySection, `${filename} 缺少一级简码段`);
		const lines = oneKeySection
			.split(/\r?\n/)
			.filter((line) => line && !line.startsWith("#"));
		assert.equal(lines.length, 21, `文件 ${filename} 应恰好包含 21 个声键条目`);
		const keys = new Set<string>();

		for (const line of lines) {
			const [key, candidatesStr] = line.split("\t");
			assert.ok(
				key && initialKeys.includes(key),
				`键 ${key} 必须属于 21 声母键`,
			);
			assert.equal(
				auxiliaryKeys.includes(key),
				false,
				`辅码键 ${key} 不能作为声键`,
			);
			assert.equal(keys.has(key), false, `键 ${key} 不能重复`);
			keys.add(key);

			const candidates = candidatesStr
				.trim()
				.split(/\s+/)
				.filter((value) => !/^\d+$/u.test(value));
			assert.equal(candidates.length, 1, `键 ${key} 只应固顶 1 个首选一简`);
			assert.equal(
				candidates[0],
				expected[key],
				`键 ${key} 的首选字必须为 ${expected[key]}`,
			);
			for (const candidate of candidates) {
				assert.ok(
					(readings.get(candidate) ?? []).some((spelling) =>
						expectedCode(spelling).startsWith(key),
					),
					`${key}→${candidate} 必须属于 FINAL_M2_D2_CGX 的该声键`,
				);
			}
		}
		assert.equal(keys.size, 21);
		const singleWords = content
			.split(/^# 单字\r?$/mu)[1]
			?.split(/^# 二简词\r?$/mu)[0]
			?.split(/\r?\n/u)
			.filter((line) => line.includes("\t"))
			.map((line) => line.split("\t")[1].split(" ")[0]);
		assert.ok(singleWords, `${filename} 缺少单字段`);
		const fixedWords = [...Object.values(expected), ...singleWords];
		assert.equal(
			new Set(fixedWords).size,
			fixedWords.length,
			`${filename} 的一级简码与二码单字不得重复固顶`,
		);
	}

	const lua = read("lua/snow/shenyun.lua");
	assert.match(
		lua,
		/n == 1 and contains\(A, input\)/u,
		"shenyun.lua 必须支持单声母简拼路由",
	);
});
