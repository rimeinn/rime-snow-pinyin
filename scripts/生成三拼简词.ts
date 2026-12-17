import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { firstStrokeKey, toneMultiwordCode } from "./lib/shengbi";
import { isCurrentGeneralFixedWord } from "./lib/fixed-vocabulary";
import {
	mergeDictionaries,
	plainSyllable,
	readDictionary,
	wordLength,
} from "./固顶编译器";
import {
	keysByDigits,
	loadAuxiliarySemantics,
} from "./lib/auxiliary-semantics";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outputPath = join(root, "snow_lanpin.fixed.630.txt");
const maximumWordsPerCode = 10;
const auxiliarySemantics = loadAuxiliarySemantics("21x21");
const toneKeys = keysByDigits(auxiliarySemantics.toneKeysByTone);
const mainKeys = [..."bpmfdtnlgkhjqxzcsrwye"];
const auxiliaryKeys = [...auxiliarySemantics.toneKeysByTone];
const dictionaries = [
	"snow_pinyin.dict.yaml",
	"snow_pinyin.base.dict.yaml",
	"snow_pinyin.ext.dict.yaml",
	"snow_pinyin.tencent.dict.yaml",
	"snow_pinyin.user.dict.yaml",
];
const mapping = JSON.parse(
	readFileSync(join(root, "docs", "shenyun-10aaf1dda23f-mapping.json"), "utf8"),
) as { scheme: string; codes: Record<string, string | null> };

interface Candidate {
	word: string;
	weight: number;
}

const groups = new Map<string, Map<string, Candidate>>();
const addCandidate = (code: string, candidate: Candidate) => {
	const group = groups.get(code) ?? new Map<string, Candidate>();
	const previous = group.get(candidate.word);
	if (!previous || candidate.weight > previous.weight)
		group.set(candidate.word, candidate);
	groups.set(code, group);
};

const entries = mergeDictionaries(
	dictionaries.flatMap((file) => readDictionary(join(root, file))),
).filter(
	(entry) =>
		wordLength(entry.word) >= 2 &&
		wordLength(entry.word) <= 4 &&
		isCurrentGeneralFixedWord(entry.word) &&
		entry.syllables.length === wordLength(entry.word) &&
		!/[的了]$/u.test(entry.word) &&
		/^\p{Script=Han}{2,4}$/u.test(entry.word),
);

for (const entry of entries) {
	const [firstSyllable, secondSyllable] = entry.syllables;
	const firstSound = mapping.codes[plainSyllable(firstSyllable)];
	if (entry.syllables.length > 2) {
		const code =
			firstSound && toneMultiwordCode(firstSound[0], entry.syllables);
		if (code) addCandidate(code, { word: entry.word, weight: entry.weight });
		continue;
	}
	const secondSound = mapping.codes[plainSyllable(secondSyllable)];
	const stroke = firstStrokeKey([...entry.word][1]);
	const secondTone = toneKeys[secondSyllable.match(/[1-5]$/)?.[0] ?? ""];
	if (!firstSound || !secondSound || !stroke || !secondTone) continue;
	const candidate = { word: entry.word, weight: entry.weight };
	addCandidate(firstSound[0] + secondTone + stroke, candidate);
}

const codes = [
	...mainKeys.flatMap((main) =>
		auxiliaryKeys.flatMap((secondTone) =>
			auxiliaryKeys.map((stroke) => main + secondTone + stroke),
		),
	),
];
const lines = [
	`# ${mapping.scheme} 三拼通用二字及多字词三码候选（每码最多 ${maximumWordsPerCode} 项）`,
];
let populatedCodes = 0;
for (const code of codes) {
	const candidates = [...(groups.get(code)?.values() ?? [])]
		.sort(
			(a, b) => b.weight - a.weight || a.word.localeCompare(b.word, "zh-CN"),
		)
		.slice(0, maximumWordsPerCode);
	if (candidates.length === 0) continue;
	lines.push(`${code}\t${candidates.map(({ word }) => word).join(" ")}`);
	populatedCodes += 1;
}
const output = `${lines.join("\n")}\n`;

if (process.argv.includes("--check")) {
	if (readFileSync(outputPath, "utf8").replace(/\r\n/g, "\n") !== output)
		throw new Error("snow_lanpin.fixed.630.txt 不是当前神韵映射的生成结果。");
	console.log(
		`三拼通用词各级简码校验通过：${populatedCodes}/${codes.length} 个码位有候选。`,
	);
} else {
	writeFileSync(outputPath, output, "utf8");
	console.log(
		`三拼通用词各级简码生成完成：${populatedCodes}/${codes.length} 个码位有候选（二字取末字调笔，多字取第二三字声调）。`,
	);
}
