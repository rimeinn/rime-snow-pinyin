import { terminalConnectorDominated } from "./lib/terminal-connector-pruning";
import { bracketProbeCodes } from "./lib/benchmark-brackets";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import {
	candidateSelection,
	snowSelectionReplay,
} from "./lib/benchmark-selection";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { exact500Articles } from "./exact_500_articles";
import { benchmarkTargetWords } from "./lib/benchmark-corpus";
import {
	type BenchmarkAlternative,
	type BenchmarkPathResult,
	type BenchmarkToken,
	optimizeBenchmarkLine,
	preferredRankedCodes,
	undominatedBenchmarkAlternatives,
} from "./lib/benchmark-paths";
import { rankBenchmarkCodes } from "./lib/benchmark-ranking";
import {
	benchmarkReplay,
	writeBenchmarkReplayCache,
} from "./lib/benchmark-replay";
import {
	ALL_BENCHMARK_SCHEMES,
	type BenchmarkSchemeId,
	directOutputCodes,
	isPoppableFixedCode,
	suffixOutputCodes,
	supportsStructuralAbbreviations,
} from "./lib/benchmark-schemes";
import { BenchmarkCachedOracle } from "./lib/benchmark-cached-oracle";
import {
	wordLengthAlternatives,
	wordLengthProbeCodes,
} from "./lib/benchmark-word-length";
import { generateAbbreviations } from "./固顶替代";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

type SchemeId = BenchmarkSchemeId;
type SourceKind =
	| "一简"
	| "二简单字"
	| "二简词"
	| "630"
	| "普通码"
	| "大写连接"
	| "结构略码"
	| "尾字键"
	| "词长直选"
	| "次选";

type Alternative = BenchmarkAlternative<SourceKind>;
type Token = BenchmarkToken<SourceKind>;
type PathResult = BenchmarkPathResult<SourceKind>;

interface SingleCharacterFirstChoiceAudit {
	targetCharacters: number;
	fixedCodeFirst: number;
	mainCodeFirst: number;
	promotedByAuxiliaryLength: Record<"1" | "2" | "3" | "4", number>;
	unresolved: number;
	unresolvedWithFourAuxiliaries: number;
	unresolvedWithoutFourAuxiliaries: number;
	unresolvedOccurrences: number;
	unresolvedExamples: string[];
}

function readFixed(file: string) {
	const result = new Map<string, { word: string; source: SourceKind }>();
	let section = "";
	for (const line of readFileSync(join(root, file), "utf8").split(/\r?\n/)) {
		if (!line) continue;
		if (line.startsWith("#")) {
			section = line;
			continue;
		}
		const [code, words] = line.split("\t");
		const word = words?.split(" ")[0];
		if (!code || !word || section === "# 字母") continue;
		let source: SourceKind;
		if (section === "# 二简词") source = "二简词";
		else if (section === "# 630") source = "630";
		else if (code.length === 1) source = "一简";
		else source = "二简单字";
		result.set(code, { word, source });
	}
	return result;
}

function countUpper(str: string): number {
	return [...str].filter((c) => /[A-Z]/u.test(c)).length;
}

function parseDictionaryLine(line: string) {
	if (!line.includes("\t") || line.startsWith("#")) return null;
	const [word, reading, weightText] = line.split("\t");
	if (!word || !reading || reading.startsWith("~")) return null;
	return {
		word,
		syllables: reading.split(" "),
		weight: Number(weightText) || 0,
	};
}

function compareAlternative(a: Alternative, b: Alternative) {
	const priority: Readonly<Record<SourceKind, number>> = {
		一简: 0,
		二简单字: 1,
		二简词: 2,
		"630": 3,
		大写连接: 4,
		结构略码: 4,
		尾字键: 5,
		普通码: 6,
		次选: 7,
		词长直选: 6,
	};
	return (
		a.keyCost - b.keyCost ||
		priority[a.source] - priority[b.source] ||
		Number(a.instant) - Number(b.instant) ||
		a.rawCode.localeCompare(b.rawCode)
	);
}

const dictionaries = [
	"snow_pinyin.dict.yaml",
	"snow_pinyin.base.dict.yaml",
	"snow_pinyin.ext.dict.yaml",
	"snow_pinyin.tencent.dict.yaml",
	"snow_pinyin.user.dict.yaml",
];

interface DictEntry {
	word: string;
	syllables: string[];
	weight: number;
}

interface BenchmarkCorpus {
	lines?: string[];
	targetWords: Set<string>;
	characterOccurrences: Map<string, number>;
	targetEntries: Map<string, DictEntry>;
	singleCharacterEntries: DictEntry[];
}

export function buildBenchmarkCorpus(allLines: string[]): BenchmarkCorpus {
	const targetWords = benchmarkTargetWords(allLines);
	const characterOccurrences = new Map<string, number>();
	for (const text of allLines) {
		const characters = [...text];
		for (const character of characters) {
			if (/\p{Script=Han}/u.test(character)) {
				characterOccurrences.set(
					character,
					(characterOccurrences.get(character) ?? 0) + 1,
				);
			}
		}
	}

	console.log("正在建立一次性赛文词典索引...");
	const targetEntries = new Map<string, DictEntry>();
	const singleCharacterEntries: DictEntry[] = [];
	for (const dictionary of dictionaries) {
		for (const line of readFileSync(join(root, dictionary), "utf8").split(
			/\r?\n/u,
		)) {
			const entry = parseDictionaryLine(line);
			if (!entry) continue;
			if ([...entry.word].length === 1) singleCharacterEntries.push(entry);
			if (!targetWords.has(entry.word)) continue;
			const key = `${entry.word}\t${entry.syllables.join(" ")}`;
			const previous = targetEntries.get(key);
			if (!previous || entry.weight > previous.weight)
				targetEntries.set(key, entry);
		}
	}
	console.log(
		`词典索引完成：目标读音 ${targetEntries.size} 条，单字读音 ${singleCharacterEntries.length} 条。`,
	);
	return {
		lines: allLines,
		targetWords,
		characterOccurrences,
		targetEntries,
		singleCharacterEntries,
	};
}

export function buildAlternatives(
	corpus: BenchmarkCorpus,
	scheme: SchemeId,
	candidateOracle: (code: string) => readonly string[],
	commitOracle?: (code: string) => string,
	verifyBoundary?: (input: string, key: string, word: string) => boolean,
) {
	const {
		targetWords,
		characterOccurrences,
		targetEntries,
		singleCharacterEntries,
	} = corpus;

	const schemeConfig = ALL_BENCHMARK_SCHEMES.find((item) => item.id === scheme);
	if (!schemeConfig) throw new Error(`未知实测方案：${scheme}`);
	const fixed = readFixed(schemeConfig.fixedFile);
	const alternatives = new Map<string, Alternative[]>();
	const add = (alternative: Alternative) => {
		if (!targetWords.has(alternative.word)) return;
		if (
			commitOracle &&
			process.env.BENCHMARK_PHYSICAL !== "1" &&
			process.env.BENCHMARK_SHORTEST !== "1" &&
			(alternative.source === "结构略码" || alternative.source === "尾字键")
		) {
			const input = alternative.displayCode
				.replace(/[⇧?]/gu, "")
				.replace(/\[([1-9])\]/gu, "$1");
			if (commitOracle(input) !== alternative.word) return;
		}
		if (
			(process.env.BENCHMARK_SHORTEST === "1" ||
				process.env.BENCHMARK_PHYSICAL === "1") &&
			commitOracle &&
			alternative.source !== "大写连接"
		) {
			const input = alternative.displayCode
				.replace(/[⇧?]/gu, "")
				.replace(/\[([0-9])\]/gu, "$1");
			const committed = commitOracle(input);
			if (committed === alternative.word)
				alternative = { ...alternative, instant: true, popppable: false };
			else if (committed || commitOracle(input + " ") !== alternative.word)
				return;
			else {
				const word = alternative.word;
				alternative = {
					...alternative,
					instant: false,
					canPopBefore: (next) => verifyBoundary?.(input, next, word) ?? false,
				};
			}
		}
		const normalized =
			scheme === "qingyun"
				? { ...alternative, punctuationNeedsSeparator: true }
				: alternative;
		const values = alternatives.get(alternative.word) ?? [];
		if (!values.some((value) => value.displayCode === normalized.displayCode)) {
			values.push(normalized);
			values.sort(compareAlternative);
			alternatives.set(alternative.word, values);
		}
	};
	for (const [word, code] of directOutputCodes(scheme)) {
		add({
			word,
			displayCode: code,
			rawCode: code,
			keyCost: 1,
			instant: true,
			popppable: false,
			source: "尾字键",
			shift: 0,
			selectionCount: 0,
		});
	}
	for (const [code, value] of fixed) {
		const upper = countUpper(code);
		add({
			word: value.word,
			displayCode: code,
			rawCode: code,
			keyCost: code.length + upper,
			instant: upper > 0,
			popppable: upper === 0 && isPoppableFixedCode(scheme, code),
			source: value.source,
			shift: upper,
			selectionCount: 0,
		});
	}

	const rankedCodes = rankBenchmarkCodes(
		scheme,
		targetEntries.values(),
		singleCharacterEntries,
		fixed,
		candidateOracle,
		commitOracle,
	);
	for (const ranked of preferredRankedCodes(
		rankedCodes,
		process.env.BENCHMARK_SHORTEST === "1" ||
			process.env.BENCHMARK_PHYSICAL === "1"
			? 6
			: 3,
	)) {
		const isFirst = ranked.rank === 1;
		const upper = countUpper(ranked.code);
		add({
			word: ranked.word,
			displayCode: ranked.code + snowSelectionReplay(ranked.rank),
			rawCode: ranked.code,
			keyCost:
				ranked.code.length + upper + candidateSelection(ranked.rank, 6).keys,
			instant: !isFirst,
			popppable: isFirst && ranked.popppable,
			source: isFirst ? "普通码" : "次选",
			shift: upper,
			selectionCount: isFirst ? 0 : 1,
		});
	}

	let fixedCodeFirst = 0;
	let mainCodeFirst = 0;
	const promotedByAuxiliaryLength = {
		"1": 0,
		"2": 0,
		"3": 0,
		"4": 0,
	} satisfies Record<"1" | "2" | "3" | "4", number>;
	let unresolved = 0;
	let unresolvedWithFourAuxiliaries = 0;
	let unresolvedWithoutFourAuxiliaries = 0;
	let unresolvedOccurrences = 0;
	const unresolvedExamples: string[] = [];
	const fixedCharacters = new Set(
		[...fixed.values()]
			.map((value) => value.word)
			.filter((word) => [...word].length === 1),
	);
	for (const character of characterOccurrences.keys()) {
		if (fixedCharacters.has(character)) {
			fixedCodeFirst += 1;
			continue;
		}
		const characterCodes = rankedCodes.filter(
			(ranked) => ranked.word === character,
		);
		const bestByAuxiliaryLength = new Map<
			number,
			{ code: string; rank: number; candidates: string }
		>();
		for (const auxiliaryLength of [0, 1, 2, 3, 4]) {
			const stageCodes = characterCodes
				.filter((ranked) => ranked.auxiliaryLength === auxiliaryLength)
				.map((ranked) => ({
					code: ranked.code,
					rank: ranked.rank,
					candidates: ranked.candidates.join("/"),
				}));
			stageCodes.sort(
				(left, right) =>
					left.rank - right.rank ||
					left.code.length - right.code.length ||
					left.code.localeCompare(right.code),
			);
			if (stageCodes[0]) {
				bestByAuxiliaryLength.set(auxiliaryLength, stageCodes[0]);
			}
		}
		const firstChoiceLength = [0, 1, 2, 3, 4].find(
			(auxiliaryLength) =>
				bestByAuxiliaryLength.get(auxiliaryLength)?.rank === 1,
		);
		if (firstChoiceLength === 0) {
			mainCodeFirst += 1;
			continue;
		}
		if (firstChoiceLength !== undefined) {
			const key = String(firstChoiceLength) as "1" | "2" | "3" | "4";
			promotedByAuxiliaryLength[key] += 1;
			continue;
		}
		unresolved += 1;
		if (bestByAuxiliaryLength.has(4)) {
			unresolvedWithFourAuxiliaries += 1;
		} else {
			unresolvedWithoutFourAuxiliaries += 1;
		}
		unresolvedOccurrences += characterOccurrences.get(character) ?? 0;
		const path = [...bestByAuxiliaryLength.entries()]
			.sort(([left], [right]) => left - right)
			.map(([, ranked]) =>
				ranked.rank === 1
					? ranked.code
					: `${ranked.code}[${ranked.rank > 3 ? ">3" : ranked.rank}]`,
			)
			.join("→");
		const finalCandidates = [...bestByAuxiliaryLength.entries()].sort(
			([left], [right]) => right - left,
		)[0]?.[1].candidates;
		unresolvedExamples.push(
			`${character}\t${path || "无可用编码"}\t${finalCandidates || "前三无此字"}`,
		);
	}
	const singleCharacterFirstChoiceAudit: SingleCharacterFirstChoiceAudit = {
		targetCharacters: characterOccurrences.size,
		fixedCodeFirst,
		mainCodeFirst,
		promotedByAuxiliaryLength,
		unresolved,
		unresolvedWithFourAuxiliaries,
		unresolvedWithoutFourAuxiliaries,
		unresolvedOccurrences,
		unresolvedExamples,
	};

	if (commitOracle && process.env.BENCHMARK_PHYSICAL === "1") {
		for (const input of bracketProbeCodes(scheme, targetWords)) {
			for (const [index, word] of candidateOracle(input)
				.slice(0, 6)
				.entries()) {
				if (!targetWords.has(word)) continue;
				add({
					word,
					displayCode: input + snowSelectionReplay(index + 1),
					rawCode: input,
					keyCost: input.length + Number(index > 0),
					instant: index > 0,
					popppable: false,
					source: "结构略码",
					shift: 0,
					selectionCount: Number(index > 0),
				});
			}
		}
	}
	const directSnapshot = new Map(
		[...alternatives].map(([word, values]) => [word, [...values]]),
	);
	{
		for (const [base, baseAlternatives] of directSnapshot) {
			if ([...base].length > 3) continue;
			for (const generated of generateAbbreviations(base)) {
				if (
					!supportsStructuralAbbreviations(scheme) &&
					generated.trigger !== "["
				)
					continue;
				if (!targetWords.has(generated.word)) continue;
				for (const alternative of baseAlternatives) {
					const shifted = /^[A-Z]$/u.test(generated.trigger);
					const trigger = shifted ? `⇧${generated.trigger}` : generated.trigger;
					// BEGIN terminal abbreviation pruning
					if (
						commitOracle &&
						process.env.BENCHMARK_PHYSICAL === "1" &&
						process.env.BENCHMARK_LEGACY_NO_OPT !== "1" &&
						terminalConnectorDominated(
							alternatives.get(generated.word) ?? [],
							alternative.displayCode + trigger,
							alternative.selectionCount,
							alternative.keyCost + (shifted ? 2 : 1),
							[...suffixOutputCodes(scheme)].some(([tail]) =>
								targetWords.has(generated.word + tail),
							),
							process.env.BENCHMARK_SHORTEST !== "1",
						)
					)
						continue;
					// END terminal abbreviation pruning
					add({
						word: generated.word,
						displayCode: alternative.displayCode + trigger,
						rawCode: alternative.rawCode + generated.trigger,
						keyCost: alternative.keyCost + (shifted ? 2 : 1),
						instant: true,
						popppable: false,
						source: "结构略码",
						shift: alternative.shift + (shifted ? 1 : 0),
						selectionCount: alternative.selectionCount,
					});
				}
			}
		}
	}

	if (
		(process.env.BENCHMARK_SHORTEST === "1" ||
			process.env.BENCHMARK_PHYSICAL === "1") &&
		commitOracle
	) {
		const config = JSON.parse(
			readFileSync(join(root, "config/connector-trial.json"), "utf8"),
		).schemas[schemeConfig.schemaId];
		if (config) {
			const inputs = new Set<string>();
			for (const [key, settings] of Object.entries(config.keys) as [
				string,
				{ default: string },
			][]) {
				const trigger = key.toUpperCase();
				for (const [word, paths] of alternatives) {
					if (!targetWords.has(word + settings.default)) continue;
					for (const p of paths)
						if (/^[a-z]+$/.test(p.displayCode))
							inputs.add(p.displayCode + trigger);
				}
				const index = readFileSync(
					join(
						root,
						"lua/snow/connectors",
						schemeConfig.schemaId + "_" + key + ".txt",
					),
					"utf8",
				);
				for (const line of index.split(/\r?\n/)) {
					const [core, , word] = line.split("\t");
					if (!targetWords.has(word)) continue;
					inputs.add(core + trigger);
					for (
						let cut = core.length - 1;
						cut > 0 && /^[aeuio]+$/.test(core.slice(cut));
						cut--
					)
						inputs.add(core.slice(0, cut) + trigger + core.slice(cut));
				}
			}
			for (const input of inputs) {
				const candidates = candidateOracle(input);
				for (const [i, word] of candidates.slice(0, 6).entries()) {
					if (!targetWords.has(word)) continue;
					const select = [" ", "2", "3", "8", "9", "0"][i];
					// BEGIN terminal connector pruning
					if (
						terminalConnectorDominated(
							alternatives.get(word) ?? [],
							input,
							Number(i > 0),
							input.length + countUpper(input) + Number(i > 0),
							[...suffixOutputCodes(scheme)].some(([tail]) =>
								targetWords.has(word + tail),
							),
							process.env.BENCHMARK_SHORTEST !== "1",
						)
					)
						continue;
					// END terminal connector pruning
					if (commitOracle(input + select) !== word) continue;
					const shift = countUpper(input);
					// Connector previews accept and redispatch a following lowercase initial (connector.lua).
					const canPopBefore = (key: string) =>
						i === 0 && (verifyBoundary?.(input, key, word) ?? false);
					add({
						word,
						rawCode: input,
						displayCode: input + snowSelectionReplay(i + 1),
						shift,
						keyCost: input.length + shift + Number(i > 0),
						instant: i > 0,
						popppable: false,
						canPopBefore,
						source: "大写连接",
						selectionCount: Number(i > 0),
					});
				}
			}
		}
	}
	const tailSnapshot = new Map(
		[...alternatives].map(([word, values]) => [word, [...values]]),
	);
	for (const [base, baseAlternatives] of tailSnapshot) {
		for (const [tail, trigger] of suffixOutputCodes(scheme)) {
			const word = base + tail;
			if (!targetWords.has(word)) continue;
			for (const alternative of baseAlternatives) {
				add({
					word,
					displayCode: alternative.displayCode + trigger,
					rawCode: alternative.rawCode + trigger,
					keyCost: alternative.keyCost + 1,
					instant: true,
					popppable: false,
					source: "尾字键",
					shift: alternative.shift,
					selectionCount: alternative.selectionCount,
				});
			}
		}
	}

	if (
		commitOracle &&
		!process.argv.includes("--without-word-length-selection")
	) {
		const codes = wordLengthProbeCodes(
			scheme,
			targetEntries.values(),
			(word) =>
				process.env.BENCHMARK_SHORTEST === "1" ||
				process.env.BENCHMARK_PHYSICAL === "1"
					? Number.POSITIVE_INFINITY
					: Math.min(
							...(alternatives.get(word) ?? [])
								.filter((v) => v.selectionCount === 0)
								.map((v) => v.keyCost + Number(!v.instant && !v.popppable)),
						),
		);
		console.log(
			`词长直选探针：${codes.length} 个编码 × 两种选择键；每次选择键计 Shift＋标点共两键。`,
		);
		for (const alternative of wordLengthAlternatives(
			codes,
			targetWords,
			commitOracle,
		))
			add(alternative);
	}
	if (
		process.env.BENCHMARK_SHORTEST === "1" ||
		process.env.BENCHMARK_PHYSICAL === "1"
	) {
		// Probe only successor keys that occur after this word in the corpus, before closing the schema.
		for (const [word, paths] of alternatives)
			alternatives.set(
				word,
				undominatedBenchmarkAlternatives(
					paths,
					process.env.BENCHMARK_SHORTEST !== "1",
				),
			);
		const nextKeys = new Map<string, Set<string>>();
		for (const line of corpus.lines ?? []) {
			const chars = [...line];
			const starts = chars.map((c, i) => {
				const keys = new Set<string>();
				if (!/\p{Script=Han}/u.test(c))
					keys.add(c === "，" ? "," : c === "。" ? "." : c === "、" ? "\\" : c);
				for (let j = i + 1; j <= Math.min(i + 12, chars.length); j++)
					for (const a of alternatives.get(chars.slice(i, j).join("")) ?? [])
						keys.add(a.displayCode.replace(/^[⇧?]/u, "")[0]);
				return keys;
			});
			for (let i = 0; i < chars.length; i++)
				for (let j = i + 1; j < chars.length && j <= i + 12; j++) {
					const word = chars.slice(i, j).join("");
					if (!alternatives.has(word)) continue;
					const keys = nextKeys.get(word) ?? new Set<string>();
					for (const k of starts[j]) keys.add(k);
					nextKeys.set(word, keys);
				}
		}
		for (const [word, paths] of alternatives)
			for (const a of paths)
				if (a.canPopBefore) {
					a.popBefore = [...(nextKeys.get(word) ?? [])]
						.filter((k) => a.canPopBefore!(k))
						.join("");
					delete a.canPopBefore;
				}
	}
	return { alternatives, singleCharacterFirstChoiceAudit };
}

function optimizeLine(text: string, alternatives: Map<string, Alternative[]>) {
	return optimizeBenchmarkLine(text, alternatives);
}

function width(text: string) {
	let result = 0;
	for (const character of text) {
		if (/\p{Script=Han}|[，。；：！？、“”‘’（）《》【】]/u.test(character))
			result += 2;
		else result += 1;
	}
	return result;
}

function replayTokens(path: PathResult) {
	const result: Array<{
		start: number;
		end: number;
		word: string;
		code: string;
	}> = [];
	for (const token of path.tokens) {
		let code = token.displayCode;
		if (token.separator) code += "_";
		result.push({
			start: token.start,
			end: token.end,
			word: token.word,
			code,
		});
	}
	return result;
}

function renderAligned(
	text: string,
	schemes: Map<
		string,
		Array<{ start: number; end: number; word: string; code: string }>
	>,
	order: string[],
) {
	const characters = [...text];
	const positions = new Array<number>(characters.length + 1).fill(0);
	for (let index = 0; index < characters.length; index += 1)
		positions[index + 1] = positions[index] + width(characters[index]) + 1;
	let changed = true;
	while (changed) {
		changed = false;
		for (const scheme of order) {
			const tokens = schemes.get(scheme) ?? [];
			for (let index = 0; index + 1 < tokens.length; index += 1) {
				const left = tokens[index];
				const right = tokens[index + 1];
				const required = positions[left.start] + width(left.code) + 1;
				if (positions[right.start] < required) {
					const delta = required - positions[right.start];
					for (let offset = right.start; offset < positions.length; offset += 1)
						positions[offset] += delta;
					changed = true;
				}
			}
		}
	}
	const place = (items: Array<{ start: number; text: string }>) => {
		let output = "";
		let cursor = 0;
		for (const item of items) {
			output += " ".repeat(Math.max(0, positions[item.start] - cursor));
			output += item.text;
			cursor = positions[item.start] + width(item.text);
		}
		return output;
	};
	const lines = [
		`原文       ${place(characters.map((text, start) => ({ start, text })))}`,
	];
	for (const scheme of order) {
		const label = scheme.padEnd(5, "　");
		const tokens = schemes.get(scheme) ?? [];
		lines.push(
			`${label} ${place(tokens.map((token) => ({ start: token.start, text: token.code })))}`,
		);
	}
	return lines.join("\n");
}

interface ArticleStat {
	id: number;
	title: string;
	genre: string;
	hanCount: number;
	punctCount: number;
	keys: number;
	avgLength: number;
	spaces: number;
	shifts: number;
	selectionCount: number;
	tokenCounts: {
		c1: number;
		c2: number;
		c3: number;
		c4: number;
		c5plus: number;
		total: number;
	};
	charCounts: {
		c1: number;
		c2: number;
		c3: number;
		c4: number;
		c5plus: number;
		total: number;
	};
	tokenRatios: {
		c1: number;
		c2: number;
		c3: number;
		c4: number;
		c5plus: number;
	};
	charRatios: {
		c1: number;
		c2: number;
		c3: number;
		c4: number;
		c5plus: number;
	};
	sources: Record<SourceKind, number>;
}

function analyzePaths(
	article: { id: number; title: string; genre: string },
	paths: PathResult[],
): ArticleStat {
	const allTokens = paths.flatMap((p) => p.tokens);
	const hanTokens = allTokens.filter((t) => /\p{Script=Han}/u.test(t.word));
	const punctTokens = allTokens.filter((t) => !/\p{Script=Han}/u.test(t.word));

	let c1Tokens = 0,
		c2Tokens = 0,
		c3Tokens = 0,
		c4Tokens = 0,
		c5plusTokens = 0;
	let c1Chars = 0,
		c2Chars = 0,
		c3Chars = 0,
		c4Chars = 0,
		c5plusChars = 0;

	const sources: Record<SourceKind, number> = {
		一简: 0,
		二简单字: 0,
		二简词: 0,
		"630": 0,
		普通码: 0,
		大写连接: 0,
		结构略码: 0,
		尾字键: 0,
		次选: 0,
		词长直选: 0,
	};

	for (const token of hanTokens) {
		sources[token.source] = (sources[token.source] ?? 0) + 1;
		const len = [...token.word].length;
		if (len === 1) {
			c1Tokens += 1;
			c1Chars += 1;
		} else if (len === 2) {
			c2Tokens += 1;
			c2Chars += 2;
		} else if (len === 3) {
			c3Tokens += 1;
			c3Chars += 3;
		} else if (len === 4) {
			c4Tokens += 1;
			c4Chars += 4;
		} else {
			c5plusTokens += 1;
			c5plusChars += len;
		}
	}

	const totalKeys = paths.reduce((s, p) => s + p.keys, 0);
	const spaces = paths.reduce((s, p) => s + p.spaces, 0);
	const shifts = paths.reduce((s, p) => s + p.shifts, 0);
	const totalHanTokens = hanTokens.length;
	const totalHanChars = c1Chars + c2Chars + c3Chars + c4Chars + c5plusChars;

	return {
		id: article.id,
		title: article.title,
		genre: article.genre,
		hanCount: totalHanChars,
		punctCount: punctTokens.length,
		keys: totalKeys,
		avgLength: totalKeys / totalHanChars,
		spaces,
		shifts,
		selectionCount: paths.reduce((sum, path) => sum + path.selectionCount, 0),
		tokenCounts: {
			c1: c1Tokens,
			c2: c2Tokens,
			c3: c3Tokens,
			c4: c4Tokens,
			c5plus: c5plusTokens,
			total: totalHanTokens,
		},
		charCounts: {
			c1: c1Chars,
			c2: c2Chars,
			c3: c3Chars,
			c4: c4Chars,
			c5plus: c5plusChars,
			total: totalHanChars,
		},
		tokenRatios: {
			c1: (c1Tokens / totalHanTokens) * 100,
			c2: (c2Tokens / totalHanTokens) * 100,
			c3: (c3Tokens / totalHanTokens) * 100,
			c4: (c4Tokens / totalHanTokens) * 100,
			c5plus: (c5plusTokens / totalHanTokens) * 100,
		},
		charRatios: {
			c1: (c1Chars / totalHanChars) * 100,
			c2: (c2Chars / totalHanChars) * 100,
			c3: (c3Chars / totalHanChars) * 100,
			c4: (c4Chars / totalHanChars) * 100,
			c5plus: (c5plusChars / totalHanChars) * 100,
		},
		sources,
	};
}

interface ArticleResult {
	article: (typeof exact500Articles)[0];
	paths: Record<SchemeId, PathResult[]>;
	stats: Record<SchemeId, ArticleStat>;
}

function schemeRecord<T>(
	factory: (scheme: SchemeId) => T,
): Record<SchemeId, T> {
	return Object.fromEntries(
		ALL_BENCHMARK_SCHEMES.map((scheme) => [scheme.id, factory(scheme.id)]),
	) as Record<SchemeId, T>;
}

function statSummary(stat: ArticleStat): string {
	return `按键 ${stat.keys}；均码 ${stat.avgLength.toFixed(4)}；Space ${stat.spaces}；1字 ${stat.tokenRatios.c1.toFixed(1)}%（覆盖 ${stat.charRatios.c1.toFixed(1)}%）；2字 ${stat.tokenRatios.c2.toFixed(1)}%（覆盖 ${stat.charRatios.c2.toFixed(1)}%）；3字 ${stat.tokenRatios.c3.toFixed(1)}%（覆盖 ${stat.charRatios.c3.toFixed(1)}%）；4字 ${stat.tokenRatios.c4.toFixed(1)}%（覆盖 ${stat.charRatios.c4.toFixed(1)}%）；5字+ ${stat.tokenRatios.c5plus.toFixed(1)}%（覆盖 ${stat.charRatios.c5plus.toFixed(1)}%）`;
}

function replayMap(result: ArticleResult, lineIndex: number) {
	return new Map(
		ALL_BENCHMARK_SCHEMES.map((scheme) => [
			scheme.name,
			replayTokens(result.paths[scheme.id][lineIndex]),
		]),
	);
}

function aggregateStats(results: ArticleResult[], scheme: SchemeId) {
	const fields = ["c1", "c2", "c3", "c4", "c5plus"] as const;
	const tokens = Object.fromEntries(
		fields.map((field) => [
			field,
			results.reduce(
				(sum, result) => sum + result.stats[scheme].tokenCounts[field],
				0,
			),
		]),
	) as Record<(typeof fields)[number], number>;
	const characters = Object.fromEntries(
		fields.map((field) => [
			field,
			results.reduce(
				(sum, result) => sum + result.stats[scheme].charCounts[field],
				0,
			),
		]),
	) as Record<(typeof fields)[number], number>;
	const selectedTokens = results
		.flatMap((result) => result.paths[scheme])
		.flatMap((path) => path.tokens)
		.filter((token) => token.selectionCount > 0);
	const byCodeLength = (items: Token[]) =>
		Object.fromEntries(
			[...new Set(items.map((token) => token.rawCode.length))]
				.sort((left, right) => left - right)
				.map((length) => [
					String(length),
					items.filter((token) => token.rawCode.length === length).length,
				]),
		);
	const singleSelections = selectedTokens.filter(
		(token) => [...token.word].length === 1,
	);
	const multiSelections = selectedTokens.filter(
		(token) => [...token.word].length > 1,
	);
	const examples = (items: Token[]) => [
		...new Set(items.map((token) => `${token.word}\t${token.displayCode}`)),
	];
	return {
		keys: results.reduce((sum, result) => sum + result.stats[scheme].keys, 0),
		spaces: results.reduce(
			(sum, result) => sum + result.stats[scheme].spaces,
			0,
		),
		shifts: results.reduce(
			(sum, result) => sum + result.stats[scheme].shifts,
			0,
		),
		tokens,
		characters,
		totalTokens: Object.values(tokens).reduce((sum, count) => sum + count, 0),
		selections: {
			total: selectedTokens.length,
			singleCharacter: singleSelections.length,
			multiCharacter: multiSelections.length,
			byCodeLength: byCodeLength(selectedTokens),
			singleByCodeLength: byCodeLength(singleSelections),
			multiByCodeLength: byCodeLength(multiSelections),
			fullCodeSingleExamples: examples(
				singleSelections.filter((token) => token.rawCode.length === 6),
			),
			fullCodeMultiExamples: examples(
				multiSelections.filter((token) => token.rawCode.length === 6),
			).slice(0, 20),
			examples: examples(selectedTokens).slice(0, 20),
		},
	};
}

async function run() {
	const { RimeCandidateOracle } = await import("./lib/rime-candidate-oracle");
	const prewarmIndex = process.argv.indexOf("--prewarm");
	const prewarmId =
		prewarmIndex >= 0
			? (process.argv[prewarmIndex + 1] as BenchmarkSchemeId | undefined)
			: undefined;
	const selectedSchemes = prewarmId
		? ALL_BENCHMARK_SCHEMES.filter((scheme) => scheme.id === prewarmId)
		: ALL_BENCHMARK_SCHEMES;
	if (prewarmId && selectedSchemes.length !== 1)
		throw new Error(`未知预热方案：${prewarmId}`);
	const allLines = exact500Articles.flatMap((article) => article.lines);
	const reuseIndex = process.argv.indexOf("--reuse-unchanged-cache");
	const reuseDirectory =
		reuseIndex < 0 ? undefined : process.argv[reuseIndex + 1];
	const order = ALL_BENCHMARK_SCHEMES.map((scheme) => scheme.name);
	console.log(`总行数: ${allLines.length}，文章数: ${exact500Articles.length}`);
	const benchmarkCorpus = buildBenchmarkCorpus(allLines);

	const alternatives = new Map<SchemeId, Map<string, Alternative[]>>();
	const singleCharacterFirstChoiceAudits = new Map<
		SchemeId,
		SingleCharacterFirstChoiceAudit
	>();
	const oracle = new RimeCandidateOracle(
		selectedSchemes.map(({ schemaId }) => schemaId),
	);
	try {
		for (const scheme of selectedSchemes) {
			if (
				reuseDirectory &&
				(scheme.id === "sipin" || scheme.id === "qingyun")
			) {
				const cached = new BenchmarkCachedOracle(
					reuseDirectory,
					scheme.schemaId,
				);
				const result = buildAlternatives(benchmarkCorpus, scheme.id, (code) =>
					cached.candidates(code),
				);
				alternatives.set(scheme.id, result.alternatives);
				singleCharacterFirstChoiceAudits.set(
					scheme.id,
					result.singleCharacterFirstChoiceAudit,
				);
				console.log(
					`【${scheme.name}】规则未变化，复用已验证候选 ${cached.cacheStats().hits} 条；重新汇总路径。`,
				);
				continue;
			}
			console.log(`构建【${scheme.name}】空白 Rime 实际候选集...`);
			oracle.selectSchema(scheme.schemaId);
			// 与长语料保持相同的显式开关，按选项摘要复用逐键缓存。
			oracle.setOptions({
				popping: true,
				buffered: false,
				character: false,
				ascii_mode: false,
				full_shape: false,
				traditionalization: false,
			});
			const before = oracle.cacheStats();
			const result = buildAlternatives(
				benchmarkCorpus,
				scheme.id,
				(code) => oracle.candidates(code),
				(code) => oracle.committedText(code),
				(input, key, word) => oracle.boundaryMatches(input, key, word),
			);
			oracle.auditCachedQueries(
				scheme.id === "liandao"
					? ["xkd"]
					: scheme.id === "huandao"
						? ["yvd"]
						: [],
			);
			const after = oracle.cacheStats();
			alternatives.set(scheme.id, result.alternatives);
			singleCharacterFirstChoiceAudits.set(
				scheme.id,
				result.singleCharacterFirstChoiceAudit,
			);
			console.log(
				`【${scheme.name}】候选集完成，收录词条: ${result.alternatives.size}；持久缓存命中 ${after.hits - before.hits}，实际查询 ${after.misses - before.misses}，独立复查 ${after.audits - before.audits}`,
			);
		}
	} finally {
		oracle.close();
	}
	if (prewarmId) {
		console.log(`【${selectedSchemes[0].name}】候选缓存预热完成。`);
		return;
	}

	const articleResults = exact500Articles.map((article): ArticleResult => {
		const paths = schemeRecord((scheme) =>
			article.lines.map((line) =>
				optimizeLine(line, alternatives.get(scheme)!),
			),
		);
		return {
			article,
			paths,
			stats: schemeRecord((scheme) => analyzePaths(article, paths[scheme])),
		};
	});
	const resultContract =
		process.env.BENCHMARK_SHORTEST === "1"
			? "shortest-physical-v1"
			: "current-ten-scheme-benchmark-v4-rime-oracle";
	writeBenchmarkReplayCache(
		join(root, "output", "benchmark-replays", "internal.json"),
		{
			contract: resultContract,
			schemes: Object.fromEntries(
				ALL_BENCHMARK_SCHEMES.map((scheme) => [
					scheme.id,
					articleResults.map((result) =>
						result.paths[scheme.id].map(benchmarkReplay),
					),
				]),
			),
		},
	);

	const replayDir = join(root, "reports", "十篇五百字_当前十方案逐键对齐回放");
	mkdirSync(replayDir, { recursive: true });
	for (const result of articleResults) {
		const article = result.article;
		const firstStat = result.stats[ALL_BENCHMARK_SCHEMES[0].id];
		const lines = [
			`# 篇 ${String(article.id).padStart(2, "0")}：${article.title}（${article.genre}·500 字）当前十方案实战回放`,
			"",
			`- 口径：汉字 ${firstStat.hanCount} 个；标点 ${firstStat.punctCount} 个；均码 = 总实际按键 / ${firstStat.hanCount}。`,
			...ALL_BENCHMARK_SCHEMES.map((scheme) => {
				const stat = result.stats[scheme.id];
				return `- ${scheme.name}（辅序 \`${scheme.auxiliaryOrder}\`）：总按键 **${stat.keys}**，平均码长 **${stat.avgLength.toFixed(4)}**，空格 ${stat.spaces}，Shift ${stat.shifts}。`;
			}),
			"",
			"## 词长切分对比",
			"",
			"| 方案 | 维度 | 单字 | 二字词 | 三字词 | 四字词 | 五字及以上 |",
			"| --- | --- | ---: | ---: | ---: | ---: | ---: |",
		];
		for (const scheme of ALL_BENCHMARK_SCHEMES) {
			const stat = result.stats[scheme.id];
			lines.push(
				`| ${scheme.shortName} | 词次 | ${stat.tokenRatios.c1.toFixed(1)}%（${stat.tokenCounts.c1}） | ${stat.tokenRatios.c2.toFixed(1)}%（${stat.tokenCounts.c2}） | ${stat.tokenRatios.c3.toFixed(1)}%（${stat.tokenCounts.c3}） | ${stat.tokenRatios.c4.toFixed(1)}%（${stat.tokenCounts.c4}） | ${stat.tokenRatios.c5plus.toFixed(1)}%（${stat.tokenCounts.c5plus}） |`,
			);
			lines.push(
				`| ${scheme.shortName} | 汉字覆盖 | ${stat.charRatios.c1.toFixed(1)}%（${stat.charCounts.c1} 字） | ${stat.charRatios.c2.toFixed(1)}%（${stat.charCounts.c2} 字） | ${stat.charRatios.c3.toFixed(1)}%（${stat.charCounts.c3} 字） | ${stat.charRatios.c4.toFixed(1)}%（${stat.charCounts.c4} 字） | ${stat.charRatios.c5plus.toFixed(1)}%（${stat.charCounts.c5plus} 字） |`,
			);
		}
		lines.push("", "## 逐句最优切分 / 键码对齐回放", "", "```text");
		article.lines.forEach((text, lineIndex) => {
			lines.push(`[${String(lineIndex + 1).padStart(2, "0")}]`);
			lines.push(renderAligned(text, replayMap(result, lineIndex), order), "");
		});
		lines.push("```");
		const filename = `篇${String(article.id).padStart(2, "0")}_${article.genre}_500字_当前十方案逐键对齐.md`;
		writeFileSync(join(replayDir, filename), lines.join("\n"), "utf8");
	}

	const comparison = [
		"冰雪当前十方案：十篇 500 字（共 5000 汉字）最优分词逐键实战测评回放汇编",
		"====================================================================================================",
		"口径：10 篇不同文体长文，每篇严格 500 汉字；标点计键；先最少选重次数，再最少实际按键；同为首选时优先最短标准码，不为节省一个 Space 多补辅助码。只有完全没有首选打法时，才允许前三候选选重兜底（+1 键）。",
		"记号：_ = Space（1 键）；⇧X = Shift+X（2 键）；排版空白不计键。",
		"",
	];
	for (const result of articleResults) {
		const article = result.article;
		comparison.push(
			"====================================================================================================",
		);
		comparison.push(
			`【篇 ${String(article.id).padStart(2, "0")}】${article.title}（${article.genre}·500 汉字）`,
		);
		for (const scheme of ALL_BENCHMARK_SCHEMES)
			comparison.push(
				`${scheme.name}：${statSummary(result.stats[scheme.id])}。`,
			);
		comparison.push(
			"----------------------------------------------------------------------------------------------------",
		);
		article.lines.forEach((text, lineIndex) => {
			comparison.push(
				`[${String(article.id).padStart(2, "0")}-${String(lineIndex + 1).padStart(2, "0")}]`,
			);
			comparison.push(
				renderAligned(text, replayMap(result, lineIndex), order),
				"",
			);
		});
	}
	const comparisonFilename =
		"十篇五百字_5000字_当前十方案最优切分实战测评对齐汇编.txt";
	writeFileSync(
		join(root, "reports", comparisonFilename),
		comparison.join("\n"),
		"utf8",
	);

	const aggregates = schemeRecord((scheme) =>
		aggregateStats(articleResults, scheme),
	);
	writeFileSync(
		join(root, "reports", "5000字_当前十方案最优切分实测结果.json"),
		`${JSON.stringify(
			{
				contract: resultContract,
				candidateCache: oracle.cacheDirectory(),
				candidateProtocol: "per-key-shift-readonly-terminal-commit-v3",
				reusedUnchangedCandidateCache: reuseDirectory,
				schemes: Object.fromEntries(
					ALL_BENCHMARK_SCHEMES.map((scheme) => [
						scheme.id,
						{
							name: scheme.name,
							schemaId: scheme.schemaId,
							capacity: scheme.capacity,
							auxiliaryMode: scheme.auxiliaryMode,
							auxiliaryOrder: scheme.auxiliaryOrder,
							singleCharacterFirstChoiceAudit:
								singleCharacterFirstChoiceAudits.get(scheme.id),
							total: aggregates[scheme.id],
							articles: articleResults.map((result) => result.stats[scheme.id]),
						},
					]),
				),
			},
			null,
			2,
		)}\n`,
		"utf8",
	);
	const report = [
		"# 十篇五百字（5000 字全语料）：冰雪当前十方案最优切分实战测评",
		"",
		"本报告已校正旧候选缓存：逐键读取候选，物理大写发送 Shift，方案间隔离会话，并关闭原生／方案用户词典学习。中途上屏的探针只记为不可用路径，不能将其尾段候选记在完整编码下；缓存同时保存拒绝原因，复跑另行实查首尾样本与两条『新时代』反例。",
		"",
		"> 本报告按当前运行合同重算十个仓库内方案：现行 RC26-39a5bfdc045342cd 与 UED-3158ce08b5bc 双拼、冰雪四拼、冰雪清韵，带调的冰雪莲道、冰雪鹮道，以及冰雪键道、冰雪三拼经典布局。当前十方案分别使用各自音码、形码、五辅语义、词语主码路由、方案专属 fixed 与辅序；标准词频共用 snow_pinyin。候选名次来自独立会话、空白且关闭学习的真实 librime 部署；路径先最少化选重次数，再最少化包含 Shift、Space 的实际按键，总按键相同才优先较短标准码。候选枚举不得按编码字符数过早截断。结果不等同真人输入速度。",
		"",
		"## 方案与总结果",
		"",
		"| 方案 | 键域 | 编码结构／辅序 | 总按键 | 平均码长 | Space | Shift | 选重 |",
		"| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |",
		...ALL_BENCHMARK_SCHEMES.map((scheme) => {
			const aggregate = aggregates[scheme.id];
			return `| ${scheme.name} | ${scheme.capacity.replace("x", "×")} | \`${scheme.auxiliaryOrder}\` | ${aggregate.keys} | ${(aggregate.keys / 5000).toFixed(4)} | ${aggregate.spaces} | ${aggregate.shifts} | ${aggregate.selections.total} |`;
		}),
		"",
		"选重审计按最终采用的词典序最优路径统计：先最少选重次数，再最少实际按键。冰雪四拼枚举变长带调音码、逐级缩码及单字笔画／部件补码；冰雪清韵的词语枚举九键韵音码，单字同时枚举形码；八个双拼方案继续按各自双拼主码、辅码和大写补韵合同枚举。五个 21×21 方案的三字及以上词允许前三字大写补韵，第五字起用物理大写继续声母，标准码不按六码截断。Shift 与字母分别计键；完整合法路径后仍非首选的候选会明确计入选重。",
		"",
		"## 选重审计",
		"",
		"| 方案 | 选重合计 | 单字 | 多字词 | 满六码单字 | 满六码多字词 |",
		"| --- | ---: | ---: | ---: | ---: | ---: |",
		...ALL_BENCHMARK_SCHEMES.map((scheme) => {
			const selections = aggregates[scheme.id].selections;
			return `| ${scheme.name} | ${selections.total} | ${selections.singleCharacter} | ${selections.multiCharacter} | ${selections.singleByCodeLength["6"] ?? 0} | ${selections.multiByCodeLength["6"] ?? 0} |`;
		}),
		"",
		...ALL_BENCHMARK_SCHEMES.filter(
			(scheme) => scheme.capacity === "21x26",
		).map((scheme) => {
			const examples = aggregates[scheme.id].selections.fullCodeSingleExamples;
			return `- ${scheme.name}的最短路径中，打满六码后仍需选重的单字：${examples.length > 0 ? examples.map((example) => `\`${example}\``).join("、") : "无"}。`;
		}),
		"",
		"### 单字不选重升首选审计",
		"",
		"下表逐一检查语料出现过的不同单字，从固顶码和各方案合法音码开始，再依次检查最多四个辅码；每一步均模拟首选后置，任一前缀成为首选就立即停止，不会为了凑满六码而继续输入。「仍非首选」表示该字的所有可用前缀都未升到首选；其中「有四辅」才表示补满六码后仍未解决，「无四辅」表示可用形码或笔画不足四辅。",
		"",
		"| 方案 | 不同单字 | 固顶首选 | 主码首选 | +1 辅 | +2 辅 | +3 辅 | +4 辅 | 仍非首选 | 有四辅仍未解 | 无四辅未解 | 未解出现次数 |",
		"| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
		...ALL_BENCHMARK_SCHEMES.map((scheme) => {
			const audit = singleCharacterFirstChoiceAudits.get(scheme.id)!;
			return `| ${scheme.name} | ${audit.targetCharacters} | ${audit.fixedCodeFirst} | ${audit.mainCodeFirst} | ${audit.promotedByAuxiliaryLength["1"]} | ${audit.promotedByAuxiliaryLength["2"]} | ${audit.promotedByAuxiliaryLength["3"]} | ${audit.promotedByAuxiliaryLength["4"]} | ${audit.unresolved} | ${audit.unresolvedWithFourAuxiliaries} | ${audit.unresolvedWithoutFourAuxiliaries} | ${audit.unresolvedOccurrences} |`;
		}),
		"",
		...ALL_BENCHMARK_SCHEMES.map((scheme) => {
			const audit = singleCharacterFirstChoiceAudits.get(scheme.id)!;
			return `- ${scheme.name}所有可用前缀仍非首选样例：${
				audit.unresolvedExamples.length > 0
					? audit.unresolvedExamples
							.slice(0, 20)
							.map((example) => `\`${example}\``)
							.join("、")
					: "无"
			}。`;
		}),
		"",
		"## 分文体结果",
		"",
		"| 篇号 | 文体 | 方案 | 按键 | 均码 | Space | 回放 |",
		"| ---: | --- | --- | ---: | ---: | ---: | --- |",
	];
	for (const result of articleResults) {
		const article = result.article;
		const link = `./十篇五百字_当前十方案逐键对齐回放/篇${String(article.id).padStart(2, "0")}_${article.genre}_500字_当前十方案逐键对齐.md`;
		for (const [index, scheme] of ALL_BENCHMARK_SCHEMES.entries()) {
			const stat = result.stats[scheme.id];
			report.push(
				`| P${article.id} | ${article.genre} | ${scheme.shortName} | ${stat.keys} | ${stat.avgLength.toFixed(4)} | ${stat.spaces} | ${index === 0 ? `[查看](${link})` : "同上"} |`,
			);
		}
	}
	report.push(
		"",
		"## 5000 字词长分布",
		"",
		"| 方案 | 维度 | 单字 | 二字 | 三字 | 四字 | 五字+ |",
		"| --- | --- | ---: | ---: | ---: | ---: | ---: |",
	);
	for (const scheme of ALL_BENCHMARK_SCHEMES) {
		const aggregate = aggregates[scheme.id];
		const tokenRatio = (field: keyof typeof aggregate.tokens) =>
			`${((aggregate.tokens[field] / aggregate.totalTokens) * 100).toFixed(2)}%（${aggregate.tokens[field]} 段）`;
		const characterRatio = (field: keyof typeof aggregate.characters) =>
			`${((aggregate.characters[field] / 5000) * 100).toFixed(2)}%（${aggregate.characters[field]} 字）`;
		report.push(
			`| ${scheme.shortName} | 词次 | ${tokenRatio("c1")} | ${tokenRatio("c2")} | ${tokenRatio("c3")} | ${tokenRatio("c4")} | ${tokenRatio("c5plus")} |`,
		);
		report.push(
			`| ${scheme.shortName} | 汉字覆盖 | ${characterRatio("c1")} | ${characterRatio("c2")} | ${characterRatio("c3")} | ${characterRatio("c4")} | ${characterRatio("c5plus")} |`,
		);
	}
	report.push("", "## 回放索引", "");
	for (const result of articleResults) {
		const article = result.article;
		report.push(
			`- [篇 ${String(article.id).padStart(2, "0")}：${article.title}（${article.genre}）](./十篇五百字_当前十方案逐键对齐回放/篇${String(article.id).padStart(2, "0")}_${article.genre}_500字_当前十方案逐键对齐.md)`,
		);
	}
	report.push("", `- [5000 字纯文本对齐汇编](./${comparisonFilename})`);
	const reportPath = join(
		root,
		"reports",
		"十篇五百字_当前十方案最优切分及字词比率报告.md",
	);
	writeFileSync(reportPath, report.join("\n"), "utf8");
	console.log(`主报告生成成功: ${reportPath}`);
}

if (import.meta.main)
	run().catch((error) => {
		console.error(error);
		process.exitCode = 1;
	});
