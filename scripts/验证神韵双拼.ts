import { numeralReadings } from "./lib/fixed-number-aliases";
import { pronunciationCodes } from "./lib/benchmark-schemes";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { SpellingAlgebra } from "./lib/algebra";
import { firstStrokeKey, shengbiCharacters } from "./lib/shengbi";
import { schemaShengbiOverrides } from "./lib/schema-character-overrides";
import { fixedWordEligibility } from "./lib/fixed-vocabulary";
import { isSsbFallbackEligible } from "./lib/ssb-fallback";
import { initialPairCodes } from "./lib/benchmark-schemes";
import {
	jiandaoSupplementalCandidates,
	readShapeCodes,
	sanpinLetterEntries,
	sanpinSingleAliases,
	sanpinTemporaryNumberEntries,
	wordLength,
} from "./固顶编译器";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const schemaPath = join(scriptDirectory, "..", "snow_lanpin.schema.yaml");
const schemaSource = readFileSync(schemaPath, "utf8");
if (!schemaSource.includes("erase/^(hng|m|n|ng|ê)\\d$/")) {
	throw new Error("神韵双拼缺少 5 个未编码扩展音节的 erase 规则。");
}
const algebra = new SpellingAlgebra(schemaPath, "sanpin_algebra");
const fixture = JSON.parse(
	readFileSync(
		join(scriptDirectory, "..", "docs", "shenyun-10aaf1dda23f-mapping.json"),
		"utf8",
	),
) as {
	scheme: string;
	mappingSha256: string;
	codes: Record<string, string | null>;
	extendedSummary: { unique: number; vacantCodes: number };
};
const fixtureHash = createHash("sha256")
	.update(JSON.stringify(fixture.codes))
	.digest("hex");
if (
	fixture.scheme !== "10aaf1dda23f" ||
	fixtureHash !== fixture.mappingSha256
) {
	throw new Error("神韵映射快照的方案标识或 SHA256 不一致。");
}
const fixtureFailures: string[] = [];
for (const [syllable, code] of Object.entries(fixture.codes)) {
	const actual =
		code === null && ["hng", "m", "n", "ng", "ê"].includes(syllable)
			? null
			: algebra.apply(`${syllable}1`).slice(0, -1);
	if (actual !== code)
		fixtureFailures.push(`${syllable}: ${actual ?? "∅"} != ${code ?? "∅"}`);
}
if (fixtureFailures.length > 0) {
	throw new Error(
		`神韵 10aaf1dda23f 映射核验失败：\n${fixtureFailures.join("\n")}`,
	);
}
console.log(
	`神韵 10aaf1dda23f 映射核验通过：${Object.keys(fixture.codes).length}/421 音节，SHA256 ${fixtureHash}。`,
);

const pronunciationMap = new Map<string, string[][]>();
for (const dictionary of [
	"snow_pinyin.dict.yaml",
	"snow_pinyin.base.dict.yaml",
	"snow_pinyin.ext.dict.yaml",
	"snow_pinyin.tencent.dict.yaml",
	"snow_pinyin.user.dict.yaml",
]) {
	for (const line of readFileSync(
		join(scriptDirectory, "..", dictionary),
		"utf8",
	).split(/\r?\n/)) {
		if (!line.includes("\t") || line.startsWith("#")) continue;
		const [word, pinyin] = line.split("\t");
		if (!word || !pinyin) continue;
		const values = pronunciationMap.get(word) ?? [];
		if (!values.some((value) => value.join(" ") === pinyin))
			values.push(pinyin.split(" "));
		pronunciationMap.set(word, values);
	}
}
const unencodedSyllables = new Set(["hng", "m", "n", "ng", "ê"]);
const getSoundCode = (syllable: string) => {
	if (unencodedSyllables.has(syllable.replace(/[1-5]$/, ""))) return null;
	return algebra.apply(syllable).slice(0, -1);
};

const shapeElementKeys = new Map<string, string>();
for (const line of readFileSync(
	join(scriptDirectory, "..", "lua", "snow", "radical_jiandao.txt"),
	"utf8",
).split(/\r?\n/)) {
	const [element, code] = line.split("\t");
	if (element && code) shapeElementKeys.set(element, code);
}
const shapeCodes = readShapeCodes(
	join(scriptDirectory, "..", "snow_landao_chaifen.dict.yaml"),
	Object.fromEntries(shapeElementKeys),
);
const mainKeys = new Set([..."bpmfdtnlgkhjqxzcsrwye"]);
const auxiliaryKeys = new Set([..."ivuao"]);
const expectedShengbi = new Map<string, Map<string, string>>();
for (const file of ["snow_landao.fixed.txt", "snow_lanpin.fixed.txt"]) {
	const ones = readFileSync(join(scriptDirectory, "..", file), "utf8")
		.split(/\r?\n/u)
		.filter((line) => /^[a-z]\t/u.test(line))
		.map((line) => line.split("\t")[1].split(" ")[0]);
	const schema = file.replace(".fixed.txt", "");
	expectedShengbi.set(
		file,
		shengbiCharacters(
			new SpellingAlgebra(
				join(scriptDirectory, "..", `${schema}.schema.yaml`),
				"speller/algebra",
				{ derive: false },
			),
			[...ones, "的", "了"],
			file.includes("lanpin") ? "tone" : "shape",
			readFileSync(join(scriptDirectory, "..", file), "utf8"),
			true,
			schemaShengbiOverrides(schema),
		),
	);
}

function toneKey(syllable: string) {
	return algebra.apply(syllable).at(-1) ?? null;
}

function fixedCodeMatches(
	file: string,
	section: string,
	code: string,
	word: string,
	pinyin: string[],
) {
	const sounds = pinyin.map(getSoundCode);
	if (sounds.some((sound) => !sound)) return false;
	const firstSound = sounds[0];
	if (!firstSound) return false;
	if (section === "# 二简词" || section === "# 声声辅简词") {
		const secondSound = sounds[1];
		if (!secondSound) return false;
		if (
			section === "# 声声辅简词" &&
			pinyin.length >= 3 &&
			pinyin.length <= 4 &&
			wordLength(word) === pinyin.length &&
			firstSound[0] + secondSound[0] === code.slice(0, 2)
		) {
			if (file === "snow_lanpin.fixed.txt") {
				return code[2] === toneKey(pinyin[2]);
			}
			const thirdShape = shapeCodes.get([...word][2])?.[0];
			return Boolean(thirdShape && code[2] === thirdShape);
		}
		if (
			section === "# 声声辅简词" &&
			file === "snow_lanpin.fixed.txt" &&
			pinyin.length === 2 &&
			wordLength(word) === 2 &&
			firstSound[0] + secondSound[0] === code.slice(0, 2) &&
			code[2] === firstStrokeKey([...word][1])
		) {
			return true;
		}
		return (
			pinyin.length === 2 &&
			wordLength(word) === 2 &&
			firstSound[0] + secondSound[0] === code.slice(0, 2) &&
			initialPairCodes(
				file === "snow_landao.fixed.txt" ? "oc21-shape" : "oc21-tone",
				word,
				pinyin,
			).some((entry) => entry.code === code)
		);
	}
	if (section === "# 630") {
		if (code.length === 2)
			return (
				expectedShengbi.get(file)?.get(code) === word &&
				pinyin.length === 1 &&
				firstSound[0] === code[0]
			);
		if (file === "snow_lanpin.fixed.txt") {
			if (pinyin.length >= 3 && pinyin.length <= 4)
				return (
					!/[的了]$/u.test(word) &&
					code === firstSound[0] + toneKey(pinyin[1]) + toneKey(pinyin[2])
				);
			if (word === "讲" && pinyin.length === 1 && pinyin[0] === "jiang3")
				return (
					code === firstSound[0] + toneKey(pinyin[0]) + firstStrokeKey(word)
				);
			return (
				pinyin.length === 2 &&
				wordLength(word) === 2 &&
				code ===
					firstSound[0] + toneKey(pinyin[1]) + firstStrokeKey([...word][1])
			);
		}
		if (pinyin.length !== 2 || wordLength(word) !== 2) return false;
		const secondCharacter = [...word][1];
		const shape = shapeCodes.get(secondCharacter);
		if (!shape) return false;
		return code === firstSound[0] + shape.slice(0, code.length - 1);
	}
	if (["# 单字", "# 数字", "# 字母"].includes(section)) {
		if (pinyin.length !== 1 || wordLength(word) !== 1) return false;
		if (code.length === 1) return firstSound[0] === code;
		if (code.length === 2) return firstSound === code;
		if (file === "snow_lanpin.fixed.txt" && code.length === 3)
			return new SpellingAlgebra(
				join(scriptDirectory, "..", "snow_lanpin.schema.yaml"),
				"speller/algebra",
			)
				.applyAll(pinyin[0])
				.includes(code);
		if (file !== "snow_landao.fixed.txt" || code.length !== 3) return false;
		const shape = shapeCodes.get(word);
		if (!shape) return false;
		return code === firstSound + shape[0];
	}
	return false;
}

function codeBelongsToSection(file: string, section: string, code: string) {
	if (section === "# 字母")
		return file === "snow_lanpin.fixed.txt"
			? /^[a-z]{2}o$/u.test(code)
			: /^[a-z]{2}$/u.test(code);
	if (section === "# 数字") return /^[a-z]{2}[aviuo]$/u.test(code);
	if (section === "# 临时数字")
		return (
			file === "snow_lanpin.fixed.txt" &&
			sanpinTemporaryNumberEntries.some(([numberCode]) => numberCode === code)
		);
	if (section === "# 二简词")
		return code.length === 2 && [...code].every((key) => mainKeys.has(key));
	if (section === "# 声声辅简词")
		return (
			code.length === 3 &&
			mainKeys.has(code[0]) &&
			mainKeys.has(code[1]) &&
			auxiliaryKeys.has(code[2])
		);
	if (section === "# 630")
		return (
			(code.length === 2 || code.length === 3) &&
			mainKeys.has(code[0]) &&
			[...code.slice(1)].every((key) => auxiliaryKeys.has(key))
		);
	if (["# 单字", "# 数字", "# 字母"].includes(section)) {
		if (code.length === 1) return mainKeys.has(code);
		if (code.length === 2) return [...code].every((key) => mainKeys.has(key));
		return (
			file === "snow_landao.fixed.txt" &&
			code.length === 3 &&
			mainKeys.has(code[0]) &&
			mainKeys.has(code[1]) &&
			auxiliaryKeys.has(code[2])
		);
	}
	return false;
}

const sanpinLetterCandidates = new Map<string, string>(sanpinLetterEntries);
const sanpinTemporaryNumberCandidates = new Map<string, string>(
	sanpinTemporaryNumberEntries,
);

function isSupplementalCandidate(
	file: string,
	section: string,
	code: string,
	word: string,
) {
	if (/^[0-9]+$/u.test(word)) {
		const item = numeralReadings[Number(word)];
		return (
			item !== undefined &&
			pronunciationCodes(
				file === "snow_lanpin.fixed.txt" ? "oc21-tone" : "oc21-shape",
				item[0],
				[item[1]],
			).some((entry) => entry.code === code)
		);
	}
	if (/^[A-Za-z]$/u.test(word))
		return new SpellingAlgebra(
			join(scriptDirectory, "..", file.replace(".fixed.txt", ".schema.yaml")),
			"speller/algebra",
		)
			.applyAll("~" + word.toLowerCase())
			.includes(code);
	if (file === "snow_landao.fixed.txt") {
		return jiandaoSupplementalCandidates.get(code)?.includes(word) ?? false;
	}
	if (file !== "snow_lanpin.fixed.txt") return false;
	if (section === "# 单字" || section === "# 数字")
		return sanpinSingleAliases.get(code) === word;
	if (section === "# 字母")
		return sanpinLetterCandidates.get(code)?.split(" ").includes(word) ?? false;
	if (section === "# 临时数字")
		return (
			sanpinTemporaryNumberCandidates.get(code)?.split(" ").includes(word) ??
			false
		);
	return false;
}

for (const file of ["snow_lanpin.fixed.txt", "snow_landao.fixed.txt"]) {
	let section = "";
	let checkedCodes = 0;
	let checkedWords = 0;
	const seen = new Set<string>();
	const entries: Array<{ section: string; code: string; word: string }> = [];
	const sectionLengths = new Map<string, number>();
	const phraseWords = new Set<string>();
	const singleWords = new Set<string>();
	const fixedFailures: string[] = [];
	for (const line of readFileSync(
		join(scriptDirectory, "..", file),
		"utf8",
	).split(/\r?\n/)) {
		if (!line) continue;
		if (line.startsWith("#")) {
			section = line;
			continue;
		}
		const [code, wordsText] = line.split("\t");
		if (!code || !wordsText || !section) {
			fixedFailures.push(`无法解析：${line}`);
			continue;
		}
		if (seen.has(code))
			fixedFailures.push(`扁平固顶码表存在全局重复码：${code}`);
		seen.add(code);
		const words = wordsText.split(" ");
		if (
			words.length !== 1 &&
			!words
				.slice(1)
				.every((word) => isSupplementalCandidate(file, section, code, word))
		)
			fixedFailures.push(`${section} ${code} 必须且只能有一个固顶候选`);
		if (!codeBelongsToSection(file, section, code))
			fixedFailures.push(`${section} ${code} 不属于该固顶空间`);
		sectionLengths.set(
			`${section}:${code.length}`,
			(sectionLengths.get(`${section}:${code.length}`) ?? 0) + 1,
		);
		for (const word of words) {
			if (word === "∅") continue; // 透传原生首选的占位，不是固定汉字。
			const ssbFallbackAllowed =
				section === "# 声声辅简词" &&
				code.length === 3 &&
				isSsbFallbackEligible(word);
			if (!fixedWordEligibility(file)(word) && !ssbFallbackAllowed)
				fixedFailures.push(`${code}→${word} 未通过通用固顶资格筛选`);
			if (isSupplementalCandidate(file, section, code, word)) {
				entries.push({ section, code, word });
				checkedWords += 1;
				continue;
			}
			const pronunciations = pronunciationMap.get(word) ?? [];
			const lastCharacter = [...word].at(-1);
			if (
				wordLength(word) > 1 &&
				pronunciations.some(
					(pinyin) =>
						(lastCharacter === "的" && pinyin.at(-1) === "de5") ||
						(lastCharacter === "了" && pinyin.at(-1) === "le5"),
				)
			) {
				fixedFailures.push(
					`${section} ${code}→${word} 应使用的/了尾字键，不应占用固顶位`,
				);
			}
			if (
				!pronunciations.some((pinyin) =>
					fixedCodeMatches(file, section, code, word, pinyin),
				)
			) {
				fixedFailures.push(`${section} ${code}→${word} 与现行神韵编码不一致`);
			}
			const wordSet = wordLength(word) === 1 ? singleWords : phraseWords;
			if (wordSet.has(word)) fixedFailures.push(`${section} 重复固顶“${word}”`);
			wordSet.add(word);
			entries.push({ section, code, word });
			checkedWords += 1;
		}
		checkedCodes += 1;
	}
	for (const short of entries) {
		for (const long of entries) {
			if (
				short.code !== long.code &&
				long.code.startsWith(short.code) &&
				short.word === long.word
			) {
				fixedFailures.push(
					`固顶父子码重复：${short.code}、${long.code} 均为“${short.word}”`,
				);
			}
		}
	}
	const count = (name: string, length: number) =>
		sectionLengths.get(`${name}:${length}`) ?? 0;
	if (count("# 二简词", 2) > 441)
		fixedFailures.push(`二简超过主码空间，实际 ${count("# 二简词", 2)}`);
	if (count("# 630", 2) !== 105)
		fixedFailures.push(`630 二码应为 105，实际 ${count("# 630", 2)}`);
	if (count("# 630", 3) > 525) {
		fixedFailures.push(`声辅辅超过 525 槽，实际 ${count("# 630", 3)}`);
	}
	if (count("# 单字", 1) !== 21 || count("# 单字", 2) > 441) {
		fixedFailures.push(
			`单字空间应为 21 个一码、至多 441 个二码，实际 ${count("# 单字", 1)}/${count("# 单字", 2)}`,
		);
	}
	const allocatedMainPairs = new Set(
		entries
			.filter(
				(entry) =>
					entry.code.length === 2 &&
					(entry.section === "# 二简词" ||
						["# 单字", "# 数字"].includes(entry.section)),
			)
			.map((entry) => entry.code),
	);
	if (allocatedMainPairs.size > 441) fixedFailures.push(`AA 固顶超过 441 槽`);
	if (fixedFailures.length > 0) {
		throw new Error(`${file} 批量核验失败：\n${fixedFailures.join("\n")}`);
	}
	console.log(
		`${file} 批量核验通过：${checkedCodes} 个全局唯一码位、${checkedWords} 个固顶候选。`,
	);
}

const benchmarkPath = process.argv[2];
if (benchmarkPath) {
	const html = readFileSync(benchmarkPath, "utf8");
	const payloadMatch = html.match(
		/<script id="payload"[^>]*>([\s\S]*?)<\/script>/,
	);
	if (!payloadMatch) throw new Error("Benchmark HTML 中未找到压缩 payload。");
	const payload = JSON.parse(
		gunzipSync(Buffer.from(payloadMatch[1].trim(), "base64")).toString("utf8"),
	) as {
		pinyin: string[];
		entries: Array<{ id: string; codeList: Array<string | null> }>;
	};
	const target = payload.entries.find((entry) => entry.id === fixture.scheme);
	if (!target)
		throw new Error(`Benchmark payload 中未找到 ${fixture.scheme}。`);

	const sourceFailures: string[] = [];
	const unencoded = new Set(["hng", "m", "n", "ng", "ê"]);
	for (const [index, syllable] of payload.pinyin.entries()) {
		const actual = unencoded.has(syllable) ? "" : algebra.apply(`${syllable}1`);
		const targetCode = target.codeList[index];
		const expected = targetCode ? `${targetCode.toLowerCase()}i` : "";
		const fixtureCode = fixture.codes[syllable];
		if (
			target.codeList[index] &&
			target.codeList[index]?.toLowerCase() !== fixtureCode
		) {
			sourceFailures.push(`${syllable}: HTML 与冻结映射快照不一致`);
		}
		if (targetCode && actual !== expected) {
			sourceFailures.push(
				`${syllable}: ${actual || "∅"} != ${expected || "∅"}`,
			);
		}
	}
	if (sourceFailures.length > 0) {
		throw new Error(
			`Benchmark 421 音节逐项校验失败：\n${sourceFailures.join("\n")}`,
		);
	}
	console.log("Benchmark 逐项校验通过：421/421 音节与目标 payload 一致。");
}
