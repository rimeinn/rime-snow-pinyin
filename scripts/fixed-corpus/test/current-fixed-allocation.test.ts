import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
	allocateShengbiWords,
	eligibleToneMultiword,
} from "../../lib/shengbi-words";
import { isCurrentGeneralFixedWord } from "../../lib/fixed-vocabulary";
import { isSsbFallbackEligible } from "../../lib/ssb-fallback";
import { shengbiCharacters, toneMultiwordCode } from "../../lib/shengbi";
import {
	currentCharacterCandidates,
	selectCurrentCharacters,
} from "../../lib/current-fixed-characters";
import {
	schemaOneKeyOverrides,
	schemaShengbiOverrides,
} from "../../lib/schema-character-overrides";
import { shortcutScore } from "../../lib/shortcut-preference";
import { SpellingAlgebra } from "../../lib/algebra";
import { rootPath } from "../../lib/paths";
import { directShortcuts } from "../../lib/direct-shortcuts";

test("多字词只补声辅辅空槽，不挤掉合格二字词或重复占位", () => {
	const choices = allocateShengbiWords(
		new Map([["poa", [{ word: "除去", weight: 1000 }]]]),
		new Map([
			["poa", [{ word: "称得上", weight: 1e9 }]],
			["toa", [{ word: "他们是", weight: 20000 }]],
			["tov", [{ word: "他们是", weight: 20000 }]],
		]),
	);
	assert.equal(choices.get("poa")?.word, "除去");
	assert.equal(choices.size, 2);
	assert.equal(
		new Set([...choices.values()].map((e) => e.word)).size,
		choices.size,
	);
});

test("拼系多字词按本地调键取声1调2调3，不继承上游字面编码", () => {
	assert.equal(toneMultiwordCode("b", ["bu4", "ran2", "de5", "hua4"]), "bvo");
	assert.equal(toneMultiwordCode("j", ["ju4", "ti3", "de5", "shuo1"]), "juo");
	assert.equal(toneMultiwordCode("p", ["cheng1", "de5", "shang4"]), "poa");
	assert.equal(toneMultiwordCode("p", ["cheng1", "shang4"]), undefined);
});

test("八套双拼均独立选满一简且单字排除领域字并无重复占码", () => {
	const currentOnly = new Set([
		"landao",
		"lanpin",
		"liandao",
		"hedao",
		"hepin",
		"huandao",
	]);
	for (const id of [
		"landao",
		"lanpin",
		"liandao",
		"jiandao",
		"sanpin",
		"hedao",
		"hepin",
		"huandao",
	]) {
		const schema = `snow_${id}`;
		const algebra = new SpellingAlgebra(
			rootPath(`${schema}.schema.yaml`),
			"speller/algebra",
			{ derive: false },
		);
		const rows = new Map(
			readFileSync(rootPath(`${schema}.fixed.txt`), "utf8")
				.split(/\r?\n/u)
				.filter((line) => !line.startsWith("#") && line.includes("\t"))
				.map((line) => line.split("\t") as [string, string]),
		);
		const ones = selectCurrentCharacters(
			algebra,
			1,
			[],
			schemaOneKeyOverrides(schema),
		);
		assert.equal(ones.size, 21, schema);
		assert.equal(new Set(ones.values()).size, 21, schema);
		assert.equal(ones.get("h"), "和", `${schema} 高频连接字应取得一简`);
		assert.equal(
			ones.get(algebra.apply("you3")[0]),
			"有",
			`${schema} 一简不得因「也」的功能倍率覆盖更高的一字词频`,
		);
		for (const [code, word] of ones)
			assert.equal(rows.get(code)?.split(" ")[0], word, schema + code);
		const ssbCodes = new Set<string>();
		let currentSection = "";
		for (const line of readFileSync(
			rootPath(`${schema}.fixed.txt`),
			"utf8",
		).split(/\r?\n/u)) {
			if (line.startsWith("#")) {
				currentSection = line.slice(1).trim();
				continue;
			}
			if (!line.includes("\t")) continue;
			const code = line.split("\t")[0];
			if (currentSection === "声声辅简词" && code.length === 3)
				ssbCodes.add(code);
		}
		const seen = new Set<string>();
		for (const [code, values] of rows)
			for (const word of values.split(" ")) {
				if (!/^\p{Script=Han}+$/u.test(word)) continue;
				if (currentOnly.has(id) || [...word].length === 1)
					assert.ok(
						isCurrentGeneralFixedWord(word) ||
							(ssbCodes.has(code) && isSsbFallbackEligible(word)),
						`${schema} ${code} ${word}`,
					);
				assert.ok(!seen.has(word), `${schema} ${word} 重复占码`);
				seen.add(word);
			}
	}
});

test("单字只用上游本读音权重，功能偏好保留给一简以外的入口", () => {
	const algebra = new SpellingAlgebra(
		rootPath("snow_landao.schema.yaml"),
		"speller/algebra",
		{ derive: false },
	);
	const candidates = currentCharacterCandidates(algebra);
	for (const [word, reading, weight] of [
		["和", "he2", 2250796],
		["会", "hui4", 494735],
		["地", "de5", 124608],
	] as const)
		assert.equal(
			candidates.find(
				(entry) => entry.word === word && entry.reading === reading,
			)?.weight,
			weight,
			`${word} ${reading}`,
		);
	assert.ok(
		!candidates.some(
			(entry) => entry.word === "和" && entry.reading === "huo2",
		),
	);
	assert.ok(shortcutScore("把", 247782) > shortcutScore("吧", 390861));
	assert.equal(selectCurrentCharacters(algebra, 1).get("y"), "有");
});

test("五套21×21先独立选声辅再分二简，普通声韵槽不能抢走声辅字", () => {
	for (const id of ["landao", "lanpin", "liandao", "jiandao", "sanpin"]) {
		const schema = `snow_${id}`;
		const algebra = new SpellingAlgebra(
			rootPath(`${schema}.schema.yaml`),
			"speller/algebra",
			{ derive: false },
		);
		const ones = selectCurrentCharacters(
			algebra,
			1,
			[],
			schemaOneKeyOverrides(schema),
		);
		const short = shengbiCharacters(
			algebra,
			[...ones.values(), "的", "了"],
			id === "lanpin" || id === "sanpin" ? "tone" : "shape",
			"",
			true,
			schemaShengbiOverrides(schema),
			schema,
		);
		const rows = new Map(
			readFileSync(rootPath(`${schema}.fixed.txt`), "utf8")
				.split(/\r?\n/u)
				.filter((line) => !line.startsWith("#") && line.includes("\t"))
				.map((line) => line.split("\t") as [string, string]),
		);
		assert.equal(short.size, 105, schema);
		for (const [code, word] of short) {
			assert.equal(rows.get(code)?.split(" ")[0], word, `${schema} ${code}`);
			assert.ok(![...ones.values()].includes(word), `${schema} 声辅不得抢一简`);
		}
	}
});

test("领域词不能凭词频获得当前布局固顶资格", () => {
	for (const word of [
		"证券",
		"党中央",
		"社会主义",
		"刺猬",
		"兔子",
		"方丈",
		"猫",
		"狗",
	])
		assert.equal(isCurrentGeneralFixedWord(word), false, word);
	for (const word of [
		"因为",
		"普通",
		"称得上",
		"他们是",
		"不然的话",
		"具体地说",
	])
		assert.equal(isCurrentGeneralFixedWord(word), true, word);
});

test("多字补位拒绝的了结尾、低频和领域词，但允许内部轻声", () => {
	for (const word of ["知道了", "说真的", "社会主义"])
		assert.equal(
			eligibleToneMultiword({
				word,
				syllables: [...word].map(() => "de5"),
				weight: 1e9,
			}),
			false,
			word,
		);
	assert.equal(
		eligibleToneMultiword({
			word: "称得上",
			syllables: ["cheng1", "de5", "shang4"],
			weight: 46205,
		}),
		true,
	);
	assert.equal(
		eligibleToneMultiword({
			word: "称得上",
			syllables: ["cheng1", "de5", "shang4"],
			weight: 999,
		}),
		false,
	);
});

test("直接短路径计入三四字词，叠字和尾字键只计一次实际按键", () => {
	const paths = directShortcuts(
		new Map([
			["b", "不"],
			["xy", "这样"],
			["toa", "他们是"],
		]),
	);
	assert.deepEqual(
		paths.find((entry) => entry.code === "b]"),
		{ word: "不不", code: "b]", cost: 2, mechanism: "repeat" },
	);
	assert.equal(paths.find((entry) => entry.word === "这样的")?.cost, 3);
	assert.equal(paths.find((entry) => entry.word === "他们是的")?.cost, 4);
	assert.ok(!paths.some((entry) => entry.code === "xy["));
	assert.ok(
		!paths.some((entry) => entry.code === "b["),
		"自适应×是需检查实际匹配与学习结果，不能由一简字直接推断",
	);
});

test("八套双拼二简与三级单字排除候选黑名单，窄桶 dei 唯一归属并级联释放 de/di", () => {
	const readFixed = (schema: string) =>
		new Map(
			readFileSync(rootPath(`${schema}.fixed.txt`), "utf8")
				.split(/\r?\n/u)
				.filter((line) => !line.startsWith("#") && line.includes("\t"))
				.map((line) => {
					const [code, text] = line.split("\t");
					return [code, text.split(" ")[0]] as const;
				}),
		);
	for (const schema of [
		"snow_hedao",
		"snow_hepin",
		"snow_huandao",
		"snow_landao",
		"snow_lanpin",
		"snow_liandao",
		"snow_jiandao",
		"snow_sanpin",
	]) {
		const rows = readFixed(schema);
		for (const excluded of ["爹", "豆"]) {
			assert.ok(
				![...rows.values()].includes(excluded),
				`${schema} 候选黑名单字「${excluded}」不得进入固顶`,
			);
		}
	}
	for (const schema of ["snow_hedao", "snow_hepin"]) {
		const rows = readFixed(schema);
		assert.equal(rows.get("x"), "出", schema);
		assert.equal(rows.get("p"), schema === "snow_hedao" ? "片" : "派", schema);
		assert.equal(rows.get("dc"), "得", schema);
		assert.equal(rows.get("dh"), "地", schema);
		assert.equal(rows.get("di"), "第", schema);
		assert.equal(rows.get("dw"), "跌", schema);
		assert.equal(rows.get("dy"), "抖", schema);
		assert.equal(rows.get("fv"), "却", schema);
		assert.equal(rows.get("le"), "另", schema);
		assert.equal(rows.get("lm"), "龙", schema);
		assert.equal(rows.get("nm"), "弄", schema);
		assert.equal(rows.get("jw"), "接", schema);
		assert.equal(rows.get("xp"), "吹", schema);
		assert.equal(rows.get("pd"), "喷", schema);
		assert.equal(rows.get("ni"), schema === "snow_hedao" ? "逆" : "拟", schema);
		assert.equal(rows.get("gu"), schema === "snow_hedao" ? "谷" : "故", schema);
		assert.equal(rows.get("qa"), "炸", schema);
		assert.equal(rows.get("xe"), "踹", schema);
	}
	const landao = readFixed("snow_landao");
	assert.equal(landao.get("p"), "出");
	assert.equal(landao.get("tu"), "特");
	assert.equal(landao.get("lu"), "留");
	assert.equal(landao.get("wi"), "位");
	assert.equal(landao.get("dy"), "得");
	assert.equal(landao.get("dd"), "地");
	assert.equal(landao.get("df"), "第");
	assert.equal(landao.get("dc"), "跌");
	assert.equal(landao.get("dw"), "抖");
	assert.equal(landao.get("qk"), "却");
	assert.equal(landao.get("lp"), "另");
	assert.equal(landao.get("le"), "龙");
	assert.equal(landao.get("ll"), "练");
	assert.equal(landao.get("hz"), "号");
	assert.equal(landao.get("jc"), "接");
	assert.equal(landao.get("my"), "美");
	assert.equal(landao.get("rn"), "安");
	assert.equal(landao.get("by"), "背");
	assert.equal(landao.get("nf"), "逆");
	assert.equal(landao.get("gh"), "谷");
	assert.equal(landao.get("bf"), "必");
	assert.equal(landao.get("ks"), "炸");
	assert.equal(landao.get("pp"), "踹");
	assert.equal(landao.get("fy"), "费");
	assert.equal(landao.get("ye"), "永");
	assert.equal(landao.get("ts"), "塔");
	const lanpin = readFixed("snow_lanpin");
	assert.equal(lanpin.get("p"), "出");
	assert.equal(lanpin.get("ru"), "软");
	assert.equal(lanpin.get("kv"), "直");
	assert.equal(lanpin.get("sv"), "随");
	assert.equal(lanpin.get("fu"), "反");
	assert.equal(lanpin.get("zv"), "则");
	assert.equal(lanpin.get("pu"), "场");
	assert.equal(lanpin.get("wi"), "温");
	assert.equal(lanpin.get("dc"), "跌");
	assert.equal(lanpin.get("df"), "第");
	assert.equal(lanpin.get("dw"), "抖");
	assert.equal(lanpin.get("le"), "龙");
	assert.equal(lanpin.get("ne"), "弄");
	assert.equal(lanpin.get("gh"), "故");
	assert.equal(lanpin.get("nf"), "拟");
	assert.equal(lanpin.get("dd"), "德");
	assert.equal(lanpin.get("ks"), "炸");
	assert.equal(lanpin.get("rs"), "啊");
	assert.equal(lanpin.get("ro"), "让");
	assert.equal(lanpin.get("ra"), "按");
	assert.equal(lanpin.get("ts"), "踏");
	const liandao = readFixed("snow_liandao");
	assert.equal(liandao.get("p"), "出");
	assert.equal(liandao.get("tu"), "特");
	assert.equal(liandao.get("lu"), "老");
	assert.equal(liandao.get("wi"), "握");
	assert.equal(liandao.get("dz"), "跌");
	assert.equal(liandao.get("qp"), "却");
	assert.equal(liandao.get("tr"), "探");
	assert.equal(liandao.get("gj"), "谷");
	assert.equal(liandao.get("ng"), "拟");
	assert.equal(liandao.get("qn"), "圈");
	assert.equal(liandao.get("bb"), "逼");
	assert.equal(liandao.get("ks"), "轴");
	assert.equal(liandao.get("mt"), "幂");
	assert.equal(liandao.get("fl"), "肥");
	assert.equal(liandao.get("fd"), "逢");
	assert.equal(liandao.get("fe"), "缝");
	assert.equal(liandao.get("yl"), "耶");
	const huandao = readFixed("snow_huandao");
	assert.equal(huandao.get("v"), "出");
	assert.equal(huandao.get("vv"), "吃");
	assert.equal(huandao.get("dg"), "斗");
	assert.equal(huandao.get("hs"), "号");
	assert.equal(huandao.get("hw"), "好");
	assert.equal(huandao.get("xg"), "秀");
	assert.equal(huandao.get("gy"), "谷");
	assert.equal(huandao.get("nr"), "拟");
	assert.equal(huandao.get("yq"), "永");
	assert.equal(huandao.get("qm"), "缺");
	assert.equal(huandao.get("bv"), "逼");
	assert.equal(huandao.get("kt"), "轴");
	assert.equal(huandao.get("mf"), "幂");
	assert.equal(huandao.get("rx"), "凹");
	assert.equal(huandao.get("fo"), "肥");
	assert.equal(huandao.get("hb"), "嗨");
	assert.equal(huandao.get("qc"), "枪");
	assert.equal(huandao.get("bko"), "病");
	assert.equal(landao.get("bpo"), "病");
	const jiandao = readFixed("snow_jiandao");
	assert.equal(jiandao.get("p"), "配");
	assert.equal(jiandao.get("tu"), "条");
	assert.equal(jiandao.get("lu"), "乱");
	assert.equal(jiandao.get("wi"), "位");
	assert.equal(jiandao.get("pu"), "片");
	assert.equal(jiandao.get("ph"), "派");
	assert.equal(jiandao.get("yy"), "勇");
	assert.equal(jiandao.get("ts"), "塔");
	assert.equal(jiandao.get("dd"), "跌");
	assert.equal(jiandao.get("gj"), "谷");
	assert.equal(jiandao.get("bk"), "必");
	assert.equal(jiandao.get("cr"), "蹭");
	assert.equal(jiandao.get("wg"), "踹");
	const sanpin = readFixed("snow_sanpin");
	assert.equal(sanpin.get("fv"), "值");
	assert.equal(sanpin.get("zv"), "则");
	assert.equal(sanpin.get("ph"), "排");
	assert.equal(sanpin.get("ts"), "踏");
	assert.equal(sanpin.get("nk"), "拟");
	assert.equal(sanpin.get("dd"), "跌");
	assert.equal(sanpin.get("dk"), "第");
	assert.equal(sanpin.get("gj"), "故");
	assert.equal(sanpin.get("de"), "德");
	assert.equal(sanpin.get("sd"), "艘");
});
