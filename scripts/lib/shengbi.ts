import { allocateUnique } from "./shortcut-allocation";
import { readFileSync } from "node:fs";
import { SpellingAlgebra } from "./algebra";
import { loadAuxiliarySemantics } from "./auxiliary-semantics";
import { rootPath } from "./paths";
import { loadVacancyFallbackSyllables } from "./runtime-vacancy";
import {
	compareFunctional,
	compareNonPoppingFunctional,
} from "./shortcut-preference";
import {
	characterPositionRank,
	compareShengbiCharacters,
	modalCharacters,
	shengbiCharacterScore,
	type ShengbiSrContext,
} from "./character-shortcut-preference";
import {
	isCoreFixedCharacter,
	isExcludedShortcutCharacter,
	isGeneralFixedWord,
	isCurrentGeneralFixedWord,
	isSoftFilteredShortcutCharacter,
} from "./fixed-vocabulary";
import { currentCharacterCandidates } from "./current-fixed-characters";
import {
	schemaShengbiOverrides,
	schemaSoftFilterOverrides,
} from "./schema-character-overrides";
import { allocateShengbiWords, eligibleToneMultiword } from "./shengbi-words";
import { bracketCoveredUpperWords } from "./bracket-shortcuts";
import { cheaperDirectWords } from "./direct-shortcuts";
import {
	isSsbFallbackEligible,
	ssbFallbackMinWeight,
	ssbFallbackWeightTiers,
} from "./ssb-fallback";
import { readDictionary, readShapeCodes, toneOf } from "../固顶编译器";
import { isDirectlyComposableFixedWord } from "../固顶替代";
import { rejectedFixedWords } from "../固顶选优策略";

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const read = (file: string) => readFileSync(rootPath(file), "utf8");
const semantics = loadAuxiliarySemantics("21x21");
const strokeKeys = Object.fromEntries(
	["5", "1", "3", "2", "4"].map((digit, i) => [
		digit,
		semantics.shapeKeysByMeaning[i],
	]),
);
const characters = readDictionary(rootPath("snow_pinyin.dict.yaml"));
const strokes = new Map<string, string>();
for (const line of read("snow_bihua.dict.yaml").split(/\r?\n/u)) {
	const [word, code] = line.split("\t");
	if (!code || !/^\p{Script=Han}$/u.test(word)) continue;
	const tags = code.replace(/[1-5]/gu, "");
	if ((tags === "" || tags.includes("G")) && !strokes.has(word))
		strokes.set(word, code[0]);
}
export function firstStrokeKey(word: string) {
	return strokeKeys[strokes.get(word) ?? ""];
}

const elementKeys = Object.fromEntries(
	read("lua/snow/radical_jiandao.txt")
		.trim()
		.split(/\r?\n/u)
		.map((line) => line.split("\t")),
);
const shapes = readShapeCodes(
	rootPath("snow_landao_chaifen.dict.yaml"),
	elementKeys,
);
export function firstShapeKey(word: string) {
	return shapes.get(word)?.[0];
}
const baseTwoCharWords = readDictionary(
	rootPath("snow_pinyin.base.dict.yaml"),
).filter(
	(entry) =>
		/^\p{Script=Han}{2}$/u.test(entry.word) &&
		entry.syllables.length === 2 &&
		entry.weight >= ssbFallbackMinWeight &&
		isSsbFallbackEligible(entry.word),
);
const baseMultiWords = readDictionary(
	rootPath("snow_pinyin.base.dict.yaml"),
).filter(
	(entry) =>
		/^\p{Script=Han}{3,4}$/u.test(entry.word) &&
		entry.syllables.length === [...entry.word].length &&
		entry.weight >= ssbFallbackMinWeight &&
		isSsbFallbackEligible(entry.word),
);
const allWords = ["base", "ext", "user"]
	.flatMap((name) => readDictionary(rootPath(`snow_pinyin.${name}.dict.yaml`)))
	.filter(
		(entry) =>
			/^\p{Script=Han}{2}$/u.test(entry.word) &&
			entry.syllables.length === 2 &&
			!rejectedFixedWords.has(entry.word) &&
			!isDirectlyComposableFixedWord(entry.word),
	);
const words = allWords.filter((entry) => isGeneralFixedWord(entry.word));
const multiwords = ["base", "ext", "user"]
	.flatMap((name) => readDictionary(rootPath(`snow_pinyin.${name}.dict.yaml`)))
	.filter(eligibleToneMultiword);

export function toneMultiwordCode(
	initial: string,
	syllables: readonly string[],
): string | undefined {
	if (syllables.length < 3 || syllables.length > 4) return undefined;
	const second = semantics.toneKeysByTone[Number(toneOf(syllables[1])) - 1];
	const third = semantics.toneKeysByTone[Number(toneOf(syllables[2])) - 1];
	return initial && second && third ? initial + second + third : undefined;
}
// 空桶首选必须覆盖全部发布词典；候选选词仍优先基本、扩展与用户词库。
const coverageWords = [
	...allWords,
	...readDictionary(rootPath("snow_pinyin.tencent.dict.yaml")).filter(
		(entry) =>
			/^\p{Script=Han}{2}$/u.test(entry.word) &&
			entry.syllables.length === 2 &&
			!isDirectlyComposableFixedWord(entry.word),
	),
];

export const shengbiAudit = new Map<
	string,
	{
		characters: Record<string, string>;
		fallbackCharacters: Record<string, string>;
		strokeCodes?: string[];
		words: Record<string, string>;
		coveredWithinThreeKeys: Record<string, string>;
		initialPairs?: Record<string, string>;
		multiwordInitialCodes?: Record<string, string[]>;
		vacantWordCodes: string[];
	}
>();

// Each augmentation maximizes the change in the sum of log weights. A path can
// reassign already occupied slots, including readings shared across initials.
export function maximumProduct(
	pools: Map<string, Map<string, number>>,
	positions: ReadonlyMap<string, ReadonlyMap<string, number>> = new Map(),
) {
	const owner = new Map<string, string>();
	const chosen = new Map<string, string>();
	for (const start of [...pools.keys()].sort()) {
		const gain = new Map([[start, 0]]);
		const positionGain = new Map([[start, 0]]);
		const parent = new Map<string, string>();
		const queue = [start];
		const pending = new Set(queue);
		let best = -Infinity,
			bestPosition = -Infinity,
			last = "",
			free = "";
		for (let i = 0; i < queue.length; i++) {
			const code = queue[i];
			pending.delete(code);
			for (const [word, score] of pools.get(code)!) {
				const value = gain.get(code)! + score;
				const positionValue =
					positionGain.get(code)! + (positions.get(code)?.get(word) ?? 0);
				const previous = owner.get(word);
				if (!previous) {
					if (
						value > best + 1e-10 ||
						(Math.abs(value - best) <= 1e-10 && positionValue > bestPosition)
					) {
						best = value;
						bestPosition = positionValue;
						last = code;
						free = word;
					}
					continue;
				}
				const delta = value - pools.get(previous)!.get(word)!;
				const positionDelta =
					positionValue - (positions.get(previous)?.get(word) ?? 0);
				const previousGain = gain.get(previous) ?? -Infinity;
				if (
					delta < previousGain - 1e-10 ||
					(Math.abs(delta - previousGain) <= 1e-10 &&
						positionDelta <= (positionGain.get(previous) ?? -Infinity))
				)
					continue;
				gain.set(previous, delta);
				positionGain.set(previous, positionDelta);
				parent.set(previous, code);
				if (!pending.has(previous)) {
					queue.push(previous);
					pending.add(previous);
				}
			}
		}
		if (!last) throw new Error(`无法为 ${start} 分配声辅单字`);
		while (true) {
			const displaced = chosen.get(last);
			chosen.set(last, free);
			owner.set(free, last);
			if (last === start) break;
			free = displaced!;
			last = parent.get(last)!;
		}
	}
	return chosen;
}

// 为可顶声辅选字构建普通声韵二码（SR）桶序索引，供孤峰塌方保护（w2 < 500）与高频阻塞补救使用。
function buildSrBucketIndex(
	algebra: SpellingAlgebra,
	reserved: ReadonlySet<string>,
	current: boolean,
	isSoft: (word: string) => boolean,
) {
	const buckets = new Map<string, Array<{ word: string; weight: number }>>();
	for (const e of characters) {
		if (
			e.weight <= 2 ||
			reserved.has(e.word) ||
			!/^\p{Script=Han}$/u.test(e.word) ||
			!(current
				? isCurrentGeneralFixedWord(e.word)
				: isGeneralFixedWord(e.word)) ||
			isExcludedShortcutCharacter(e.word) ||
			isSoft(e.word)
		)
			continue;
		const sound = algebra.apply(e.syllables[0]);
		if (!/^[a-z]{2,3}$/u.test(sound)) continue;
		const code = sound.slice(0, 2);
		const list = buckets.get(code) ?? [];
		list.push({ word: e.word, weight: e.weight });
		buckets.set(code, list);
	}
	for (const [code, list] of buckets) {
		list.sort((a, b) => b.weight - a.weight);
		const seen = new Set<string>();
		buckets.set(
			code,
			list.filter(
				(item) => !seen.has(item.word) && (seen.add(item.word), true),
			),
		);
	}
	return buckets;
}

function resolveSrContext(
	word: string,
	sound: string,
	srBuckets: ReadonlyMap<
		string,
		ReadonlyArray<{ word: string; weight: number }>
	>,
	takenInSb: ReadonlySet<string>,
	isSoft: (word: string) => boolean,
): ShengbiSrContext | undefined {
	if (isSoft(word)) {
		return { isTopInSr: false, replacementWeight: 0, isSoftFiltered: true };
	}
	if (!/^[a-z]{2,3}$/u.test(sound)) return undefined;
	const bucket = (srBuckets.get(sound.slice(0, 2)) ?? []).filter(
		(item) => !takenInSb.has(item.word),
	);
	if (bucket.length === 0) return undefined;
	if (bucket[0].word === word) {
		return { isTopInSr: true, replacementWeight: bucket[1]?.weight ?? 0 };
	}
	return { isTopInSr: false, replacementWeight: 0 };
}

function makeSoftFilterPredicate(schema: string) {
	const overrides = schemaSoftFilterOverrides(schema);
	return (word: string) =>
		(isSoftFilteredShortcutCharacter(word) || overrides.additions.has(word)) &&
		!overrides.exemptions.has(word);
}

export function toneCharacters(
	algebra: SpellingAlgebra,
	reserved: Iterable<string>,
	current = false,
	locked: ReadonlyMap<string, string> = new Map(),
	schema = "",
) {
	const reservedSet = new Set(reserved);
	const isSoft = makeSoftFilterPredicate(schema);
	const srBuckets = buildSrBucketIndex(algebra, reservedSet, current, isSoft);
	const used = new Set([
		...reservedSet,
		...locked.values(),
		..."零一二三四五六七八九十",
	]);
	let short = new Map<string, string>();
	let strokeCodes: string[] = [];
	let prevTaken = new Set<string>(locked.values());
	// 两轮迭代感知同 SR 桶动态占用，避免声辅连抽同音桶造成次高字误判。
	for (let iter = 0; iter < 2; iter++) {
		const pools = new Map<string, Map<string, number>>();
		const byStroke = new Map<string, Map<string, number>>();
		const neutralWeights = new Map<string, Map<string, number>>();
		const pointWeights = new Map<string, number>();
		const positionTables = new Map<
			typeof pools,
			Map<string, Map<string, number>>
		>();
		function add(
			table: typeof pools,
			code: string,
			word: string,
			weight: number,
			position: number,
		) {
			const options = table.get(code) ?? new Map<string, number>();
			const positions =
				positionTables.get(table) ?? new Map<string, Map<string, number>>();
			const ranks = positions.get(code) ?? new Map<string, number>();
			const score = Math.log(Math.max(1, weight)),
				previous = options.get(word) ?? -Infinity;
			if (
				score > previous ||
				(score === previous && position > (ranks.get(word) ?? -Infinity))
			) {
				options.set(word, score);
				ranks.set(word, position);
			}
			positions.set(code, ranks);
			positionTables.set(table, positions);
			table.set(code, options);
		}
		for (const e of characters) {
			if (
				e.weight <= 2 ||
				used.has(e.word) ||
				!isCoreFixedCharacter(e.word) ||
				!(current
					? isCurrentGeneralFixedWord(e.word)
					: isGeneralFixedWord(e.word)) ||
				!/^\p{Script=Han}$/u.test(e.word)
			)
				continue;
			const reading = e.syllables[0],
				sound = algebra.apply(reading);
			const tone = Number(toneOf(reading));
			if (!tone || !sound) continue;
			const isModal = modalCharacters.has(e.word);
			// 声辅字一般不放语气词；仅拼系轻声（tone === 5）在无更强点笔字时兜底保留。
			if (isModal && tone !== 5) continue;
			const weight = e.weight;
			const takenOthers = new Set(iter === 0 ? locked.values() : prevTaken);
			takenOthers.delete(e.word);
			const srContext = resolveSrContext(
				e.word,
				sound,
				srBuckets,
				takenOthers,
				isSoft,
			);
			const pop = shengbiCharacterScore(e.word, reading, weight, srContext);
			const position = characterPositionRank(e.word, reading);
			const initial = sound[0];
			add(
				pools,
				initial + semantics.toneKeysByTone[tone - 1],
				e.word,
				pop,
				position,
			);
			const stroke = firstStrokeKey(e.word);
			if (tone === 5)
				add(neutralWeights, initial + "o", e.word, weight, position);
			if (stroke === "o" && !isModal)
				pointWeights.set(
					initial + "o",
					Math.max(pointWeights.get(initial + "o") ?? 0, weight),
				);
			if (stroke && !isModal)
				add(byStroke, initial + stroke, e.word, pop, position);
		}
		for (const [code, options] of byStroke) {
			if (!pools.has(code)) {
				pools.set(code, options);
				positionTables
					.get(pools)!
					.set(code, positionTables.get(byStroke)!.get(code)!);
			} else if (code[1] === "o") {
				const target = pools.get(code)!;
				for (const [word, logWeight] of neutralWeights.get(code) ?? []) {
					if (Math.exp(logWeight) * 2 < (pointWeights.get(code) ?? 0))
						target.delete(word);
				}
				for (const [word, value] of options) {
					const rank = positionTables.get(byStroke)!.get(code)!.get(word)!;
					add(pools, code, word, Math.exp(value), rank);
				}
			}
		}
		for (const [code] of locked) pools.delete(code);
		// 先确定全部声辅字，普通声韵二码只能使用其余字。
		short = new Map([
			...locked,
			...maximumProduct(pools, positionTables.get(pools)),
		]);
		if (short.size !== 105) throw new Error(`调辅单字只有 ${short.size} 槽`);
		prevTaken = new Set(short.values());
		if (iter === 1) {
			strokeCodes = [...short]
				.filter(([code, word]) => {
					if (locked.has(code)) return false;
					if (code[1] === "o") {
						const logWeight = neutralWeights.get(code)?.get(word);
						return (
							logWeight === undefined ||
							Math.exp(logWeight) * 2 < (pointWeights.get(code) ?? 0)
						);
					}
					return pools.get(code) === byStroke.get(code);
				})
				.map(([code]) => code)
				.sort();
		}
	}
	return { short, strokeCodes };
}

export function shengbiCharacters(
	algebra: SpellingAlgebra,
	reserved: Iterable<string>,
	auxiliary: "shape" | "tone",
	_source = "",
	current = false,
	locked: ReadonlyMap<string, string> = new Map(),
	schema = "",
) {
	if (auxiliary === "tone")
		return toneCharacters(algebra, reserved, current, locked, schema).short;
	const reservedSet = new Set(reserved);
	const isSoft = makeSoftFilterPredicate(schema);
	const srBuckets = buildSrBucketIndex(algebra, reservedSet, current, isSoft);
	const used = new Set([...reservedSet, ...locked.values()]);
	type Choice = {
		word: string;
		reading: string;
		sound: string;
		weight: number;
	};
	const pool = new Map<string, Choice[]>();
	for (const entry of current
		? currentCharacterCandidates(algebra).map((e) => ({
				...e,
				syllables: [e.reading],
			}))
		: characters) {
		if (
			entry.weight <= 2 ||
			!isGeneralFixedWord(entry.word) ||
			used.has(entry.word) ||
			modalCharacters.has(entry.word) ||
			!/^\p{Script=Han}$/u.test(entry.word)
		)
			continue;
		const stroke = shapes.get(entry.word)?.[0];
		const sound = algebra.apply(entry.syllables[0]);
		const first = sound[0];
		if (!first) continue;
		const weight = entry.weight;
		if (!stroke) continue;
		const code = first + stroke;
		const values = pool.get(code) ?? [];
		values.push({
			word: entry.word,
			reading: entry.syllables[0],
			sound,
			weight,
		});
		pool.set(code, values);
	}
	const result = new Map<string, string>(locked);
	const takenInSb = new Set<string>(locked.values());
	for (const code of [...pool.keys()].sort(
		(a, b) => pool.get(a)!.length - pool.get(b)!.length || a.localeCompare(b),
	)) {
		if (result.has(code)) continue;
		const selected = pool
			.get(code)!
			.filter((entry) => !used.has(entry.word))
			.map((entry) => ({
				...entry,
				srContext: resolveSrContext(
					entry.word,
					entry.sound,
					srBuckets,
					takenInSb,
					isSoft,
				),
			}))
			.sort(compareShengbiCharacters)[0];
		if (!selected) continue;
		result.set(code, selected.word);
		used.add(selected.word);
		takenInSb.add(selected.word);
	}
	if (result.size !== 105)
		throw new Error(
			`声笔码必须覆盖 105 桶，实际 ${result.size}；空桶：${[
				..."bpmfdtnlgkhjqxzcsrywe",
			]
				.flatMap((initial) =>
					[...semantics.shapeKeysByMeaning].map((key) => initial + key),
				)
				.filter((code) => !result.has(code))
				.join("、")}`,
		);
	return result;
}

// 所有布局从语义重新生成，不把上一次产物当作选词偏好。
export function migrateShengbiFixed(
	source: string,
	algebra: SpellingAlgebra,
	auxiliary: "shape" | "tone",
	schema: string,
) {
	const lines = source.trimEnd().split("\n");
	const ones = new Map(
		lines
			.filter((line) => /^[a-z]\t/u.test(line))
			.map((line) => {
				const [code, text] = line.split("\t");
				return [code, text.split(" ")[0]];
			}),
	);
	const reserved = [...ones.values(), "的", "了"];
	const current = ["snow_landao", "snow_lanpin", "snow_liandao"].includes(
		schema,
	);
	const shengbiLocked = schemaShengbiOverrides(schema);
	// 五套 21×21 的 105 个声辅单字统一按本布局上游字音权重与通用单字白名单独立生成。
	const toneSelection =
		auxiliary === "tone"
			? toneCharacters(algebra, reserved, true, shengbiLocked, schema)
			: undefined;
	const shengbi =
		toneSelection?.short ??
		shengbiCharacters(
			algebra,
			reserved,
			"shape",
			"",
			true,
			shengbiLocked,
			schema,
		);
	const shortWords = new Set([...ones.values(), ...shengbi.values()]);
	const bracketUpper = bracketCoveredUpperWords(schema);
	const used = new Set<string>();
	const covered = new Map<string, string>();
	const firstShortcuts = new Map<string, { word: string; weight: number }>();
	if (current) {
		const composed = cheaperDirectWords(new Map([...ones, ...shengbi]), 3);
		const pools = new Map<string, Array<{ word: string; weight: number }>>();
		for (const entry of words) {
			if (
				entry.weight < 1_000 ||
				!isCurrentGeneralFixedWord(entry.word) ||
				composed.has(entry.word) ||
				bracketUpper.has(entry.word)
			)
				continue;
			const first = algebra.apply(entry.syllables[0])[0];
			const suffix =
				auxiliary === "shape"
					? shapes.get([...entry.word][1])?.slice(0, 2)
					: (semantics.toneKeysByTone[Number(toneOf(entry.syllables[1])) - 1] ??
							"") + (firstStrokeKey([...entry.word][1]) ?? "");
			if (!first || suffix?.length !== 2) continue;
			const code = first + suffix;
			const pool = pools.get(code) ?? [];
			pool.push(entry);
			pools.set(code, pool);
		}
		const multiPools = new Map<
			string,
			Array<{ word: string; weight: number }>
		>();
		if (auxiliary === "tone") {
			for (const entry of multiwords) {
				if (composed.has(entry.word)) continue;
				const code = toneMultiwordCode(
					algebra.apply(entry.syllables[0])[0],
					entry.syllables,
				);
				if (!code) continue;
				const pool = multiPools.get(code) ?? [];
				pool.push(entry);
				multiPools.set(code, pool);
			}
		}
		for (const [code, choice] of allocateShengbiWords(pools, multiPools))
			firstShortcuts.set(code, choice);
	}
	let section = "";
	for (const line of lines) {
		if (line.startsWith("#")) {
			section = line.slice(1).trim();
			continue;
		}
		if (!current && section === "二简词" && line.includes("\t"))
			used.add(line.split("\t")[1].split(" ")[0]);
		if (!current && section !== "630" && line.includes("\t")) {
			const [code, text] = line.split("\t");
			if (code.length <= 3 && /^\p{Script=Han}{2}$/u.test(text.split(" ")[0]))
				covered.set(text.split(" ")[0], code);
		}
	}
	// 空桶的 SS 与 SSB 也是简词入口：按原生词频确定首选，显式固顶优先；
	// 补辅时让出 SS 首选，不能把同一词的另一条路径重复计作收益。
	const pairPools = new Map<string, Map<string, number>>();
	const reservedPattern = read(`${schema}.schema.yaml`).match(
		/reserved_initial_pair_pattern:\s*"([^"]+)"/u,
	)?.[1];
	const reservedPairs = reservedPattern
		? new RegExp(reservedPattern)
		: undefined;
	const reservedLetterPattern = read(`${schema}.schema.yaml`).match(
		/reserved_letter_pattern:\s*"([^"]+)"/u,
	)?.[1];
	const reservedLetters = reservedLetterPattern
		? new RegExp(reservedLetterPattern)
		: undefined;
	const fallback = loadVacancyFallbackSyllables();
	// Rime Projection 逐项改写 derive；规范占桶取最终分支，不能把只接受
	// 旧拼写的其他分支也算作占桶。词语查询则必须覆盖所有 derive 声母。
	const projection = new SpellingAlgebra(
		rootPath(`${schema}.schema.yaml`),
		"vacancy/canonical_format",
	);
	const spellings = new SpellingAlgebra(
		rootPath(`${schema}.schema.yaml`),
		"speller/algebra",
	);
	const initialOptions = new Map<string, string[]>();
	const initialsFor = (reading: string) => {
		let options = initialOptions.get(reading);
		if (!options) {
			options = [
				...new Set(
					spellings
						.applyAll(reading)
						.filter((code) => /^[bpmfdtnlgkhjqxzcsrywe][a-z]+$/u.test(code))
						.map((code) => code[0]),
				),
			];
			initialOptions.set(reading, options);
		}
		return options;
	};
	const occupied = new Set(
		characters
			.filter(
				(entry) => !fallback.has(entry.syllables[0].replace(/[1-5]$/u, "")),
			)
			.map((entry) => projection.apply(entry.syllables[0]).slice(0, 2)),
	);
	const firstAuxiliaryPosition = schema === "snow_liandao" ? 0 : 1;
	for (const entry of coverageWords) {
		const firstAuxiliary =
			auxiliary === "shape"
				? shapes.get([...entry.word][firstAuxiliaryPosition])?.[0]
				: semantics.toneKeysByTone[
						Number(toneOf(entry.syllables[firstAuxiliaryPosition])) - 1
					];
		for (const first of initialsFor(entry.syllables[0])) {
			for (const second of initialsFor(entry.syllables[1])) {
				const main = first + second;
				if (occupied.has(main) || reservedPairs?.test(main)) continue;
				for (const code of firstAuxiliary
					? [main, main + firstAuxiliary]
					: [main]) {
					if (reservedLetters?.test(code)) continue;
					const pool = pairPools.get(code) ?? new Map<string, number>();
					pool.set(
						entry.word,
						Math.max(pool.get(entry.word) ?? 0, entry.weight),
					);
					pairPools.set(code, pool);
				}
			}
		}
	}
	const fixedRows = new Map(
		lines
			.filter((line) => !line.startsWith("#") && line.includes("\t"))
			.map((line) => {
				const [code, text] = line.split("\t");
				return [code, text.split(" ")[0]];
			}),
	);
	// 莲道、兰道、兰拼联合分配 SS／SSB；显式首选也不能在另一声声路径重复占位。
	// 经典键道与经典三拼继续保留各自现有合同。
	const usesUniquePairs =
		schema === "snow_liandao" ||
		schema === "snow_landao" ||
		schema === "snow_lanpin";
	const uniquePairs = usesUniquePairs
		? new Map(
				[
					...allocateUnique(
						new Map(
							[...pairPools].map(([code, pool]) => [
								code,
								[...pool]
									.filter(
										([word, weight]) =>
											weight >= 1_000 &&
											!bracketUpper.has(word) &&
											(current
												? isCurrentGeneralFixedWord(word)
												: isGeneralFixedWord(word)),
									)
									.map(([word, weight]) => ({
										code,
										word,
										weight,
										preferred: fixedRows.get(code) === word,
									})),
							]),
						),
						(code) => code.length,
						(a, b) =>
							Number(b.preferred) - Number(a.preferred) ||
							(a.code.length === 2
								? compareNonPoppingFunctional(a, b)
								: compareFunctional(a, b)),
						new Set([...firstShortcuts.values()].map((e) => e.word)),
					),
				].map(([code, choice]) => [code, choice.word]),
			)
		: undefined;
	// 白名单分完 SBB／SS／第一轮 SSB 后，仍空的 3 码 SSB 槽按阶梯门槛（10,000 → 5,000 → 1,000）
	// 从 snow_pinyin.base 依次以「二字常规 → 三四字常规 →（拼系）二字首笔」去重补满。
	if (uniquePairs) {
		const reservedAll = new Set([
			...[...firstShortcuts.values()].map((e) => e.word),
			...uniquePairs.values(),
		]);
		const fillSsbPool = (source: Map<string, Map<string, number>>) => {
			for (const [code, choice] of allocateUnique(
				new Map(
					[...source]
						.filter(([code]) => !uniquePairs.has(code))
						.map(([code, pool]) => [
							code,
							[...pool].map(([word, weight]) => ({ word, weight })),
						]),
				),
				() => 3,
				compareFunctional,
				reservedAll,
			)) {
				uniquePairs.set(code, choice.word);
				reservedAll.add(choice.word);
			}
		};
		for (const minWeight of ssbFallbackWeightTiers) {
			const fallbackPools = new Map<string, Map<string, number>>();
			for (const entry of baseTwoCharWords) {
				if (entry.weight < minWeight || bracketUpper.has(entry.word)) continue;
				const firstAuxiliary =
					auxiliary === "shape"
						? shapes.get([...entry.word][firstAuxiliaryPosition])?.[0]
						: semantics.toneKeysByTone[
								Number(toneOf(entry.syllables[firstAuxiliaryPosition])) - 1
							];
				if (!firstAuxiliary) continue;
				for (const first of initialsFor(entry.syllables[0])) {
					for (const second of initialsFor(entry.syllables[1])) {
						const main = first + second;
						const code = main + firstAuxiliary;
						if (
							occupied.has(main) ||
							reservedPairs?.test(main) ||
							reservedLetters?.test(code) ||
							uniquePairs.has(code)
						)
							continue;
						const pool = fallbackPools.get(code) ?? new Map<string, number>();
						pool.set(
							entry.word,
							Math.max(pool.get(entry.word) ?? 0, entry.weight),
						);
						fallbackPools.set(code, pool);
					}
				}
			}
			fillSsbPool(fallbackPools);

			const multiSsbPools = new Map<string, Map<string, number>>();
			for (const entry of baseMultiWords) {
				if (entry.weight < minWeight || reservedAll.has(entry.word)) continue;
				const auxKey =
					auxiliary === "shape"
						? shapes.get([...entry.word][2])?.[0]
						: semantics.toneKeysByTone[Number(toneOf(entry.syllables[2])) - 1];
				if (!auxKey) continue;
				for (const first of initialsFor(entry.syllables[0])) {
					for (const second of initialsFor(entry.syllables[1])) {
						const main = first + second;
						const code = main + auxKey;
						if (
							occupied.has(main) ||
							reservedPairs?.test(main) ||
							reservedLetters?.test(code) ||
							uniquePairs.has(code)
						)
							continue;
						const pool = multiSsbPools.get(code) ?? new Map<string, number>();
						pool.set(
							entry.word,
							Math.max(pool.get(entry.word) ?? 0, entry.weight),
						);
						multiSsbPools.set(code, pool);
					}
				}
			}
			fillSsbPool(multiSsbPools);

			if (auxiliary === "tone") {
				const strokeSsbPools = new Map<string, Map<string, number>>();
				for (const entry of baseTwoCharWords) {
					if (
						entry.weight < minWeight ||
						bracketUpper.has(entry.word) ||
						reservedAll.has(entry.word)
					)
						continue;
					const strokeKey = firstStrokeKey(
						[...entry.word][firstAuxiliaryPosition],
					);
					if (!strokeKey) continue;
					for (const first of initialsFor(entry.syllables[0])) {
						for (const second of initialsFor(entry.syllables[1])) {
							const main = first + second;
							const code = main + strokeKey;
							if (
								occupied.has(main) ||
								reservedPairs?.test(main) ||
								reservedLetters?.test(code) ||
								uniquePairs.has(code)
							)
								continue;
							const pool =
								strokeSsbPools.get(code) ?? new Map<string, number>();
							pool.set(
								entry.word,
								Math.max(pool.get(entry.word) ?? 0, entry.weight),
							);
							strokeSsbPools.set(code, pool);
						}
					}
				}
				fillSsbPool(strokeSsbPools);
			}
		}
	}
	if (uniquePairs) {
		used.clear();
		for (const [word, code] of covered)
			if (pairPools.has(code)) covered.delete(word);
		for (const [code, word] of uniquePairs) covered.set(word, code);
	}
	for (const [code, pool] of uniquePairs
		? []
		: [...pairPools].sort(
				([a], [b]) => a.length - b.length || a.localeCompare(b),
			)) {
		// 空桶路径在 shape_filter 中只保留二字词；旧兼容音码上的单字固顶
		// 也会被过滤，不能把它当作拦住简词的首选。
		const fixed = fixedRows.get(code);
		const choice =
			(fixed && /^\p{Script=Han}{2}$/u.test(fixed) ? fixed : undefined) ??
			[...pool]
				.sort((a, b) => b[1] - a[1] || compareText(a[0], b[0]))
				.find(
					([word]) =>
						code.length === 2 || covered.get(word) !== code.slice(0, 2),
				)?.[0];
		if (choice && /^\p{Script=Han}{2}$/u.test(choice))
			covered.set(choice, code);
	}
	// 末轮补位把「揉搓」的自然三键首选迁到 rov，同码长不重复占位。
	// short_character.lua 同步回收旧三键声声路径；已有二键入口和人工固顶不动。
	if (
		auxiliary === "tone" &&
		covered.get("揉搓")?.length === 3 &&
		![...fixedRows].some(
			([code, word]) => code.length <= 3 && code !== "rov" && word === "揉搓",
		)
	)
		covered.delete("揉搓");
	for (const word of covered.keys()) used.add(word);
	const soundCache = new Map<string, string>();
	const initial = (reading: string) => {
		if (!soundCache.has(reading))
			soundCache.set(reading, algebra.apply(reading)[0] ?? "");
		return soundCache.get(reading)!;
	};
	const pools = new Map<string, Array<{ word: string; weight: number }>>();
	for (const entry of current ? [] : words) {
		// 不为填槽采用「啊嗷／吧务」等低频项；沿用原调辅简词的千频门槛。
		if (
			used.has(entry.word) ||
			entry.weight < 1_000 ||
			bracketUpper.has(entry.word)
		)
			continue;
		const first = initial(entry.syllables[0]);
		const suffix =
			auxiliary === "shape"
				? shapes.get([...entry.word][1])?.slice(0, 2)
				: (semantics.toneKeysByTone[Number(toneOf(entry.syllables[1])) - 1] ??
						"") + (firstStrokeKey([...entry.word][1]) ?? "");
		if (!first || suffix?.length !== 2) continue;
		const code = first + suffix;
		const values = pools.get(code) ?? [];
		values.push({
			word: entry.word,
			weight: entry.weight,
		});
		pools.set(code, values);
	}
	const shortcuts = new Map(shengbi);
	for (const [code, entry] of firstShortcuts) shortcuts.set(code, entry.word);
	for (const [code, candidate] of allocateUnique(
		pools,
		() => 3,
		compareFunctional,
		used,
	)) {
		shortcuts.set(code, candidate.word);
		used.add(candidate.word);
	}
	// 仅为仍空的调笔槽补入可前置连接多种对象的「讲」，不占用已有两键入口。
	const fallbackCharacters = new Map<string, string>();
	if (auxiliary === "tone" && !current) {
		const shorter = new Set([
			// ; 和 / 已提供一键尾字入口，不在字母固顶表中，也必须计入。
			"的",
			"了",
			...lines
				.filter((line) => /^[a-z]{1,2}\t/u.test(line))
				.map((line) => line.split("\t")[1].split(" ")[0]),
		]);
		for (const entry of characters) {
			if (
				entry.word !== "讲" ||
				entry.syllables[0] !== "jiang3" ||
				shorter.has(entry.word) ||
				shortWords.has(entry.word)
			)
				continue;
			const code =
				initial(entry.syllables[0]) +
				semantics.toneKeysByTone[2] +
				firstStrokeKey(entry.word);
			if (code.length !== 3 || shortcuts.has(code)) continue;
			shortcuts.set(code, entry.word);
			fallbackCharacters.set(code, entry.word);
			shortWords.add(entry.word);
		}
	}
	const initials = "bpmfdtnlgkhjqxzcsrywe";
	shengbiAudit.set(schema, {
		...(current && {
			multiwordInitialCodes: Object.fromEntries(
				[...firstShortcuts]
					.filter(([, entry]) => [...entry.word].length > 2)
					.map(([, entry]) => [
						entry.word,
						[
							...new Set(
								multiwords
									.filter((e) => e.word === entry.word)
									.flatMap((e) => {
										let prefixes = [""];
										for (const reading of e.syllables.slice(0, 3))
											prefixes = prefixes.flatMap((prefix) =>
												initialsFor(reading).map((initial) => prefix + initial),
											);
										return prefixes;
									}),
							),
						],
					]),
			),
		}),
		...(toneSelection && { strokeCodes: toneSelection.strokeCodes }),
		characters: Object.fromEntries([...shengbi].sort()),
		fallbackCharacters: Object.fromEntries(fallbackCharacters),
		words: Object.fromEntries(
			[...shortcuts]
				.filter(([code, word]) => code.length === 3 && [...word].length >= 2)
				.sort(),
		),
		coveredWithinThreeKeys: Object.fromEntries(
			[...covered].sort(([a], [b]) => compareText(a, b)),
		),
		...(uniquePairs && {
			initialPairs: Object.fromEntries([...uniquePairs].sort()),
		}),
		vacantWordCodes: [...initials]
			.flatMap((first) =>
				[...semantics.shapeKeysByMeaning].flatMap((second) =>
					[...semantics.shapeKeysByMeaning].map(
						(third) => first + second + third,
					),
				),
			)
			.filter((code) => !shortcuts.has(code))
			.sort(),
	});
	// 固顶全码不再占用简码字；其他真实单字按词典读音权重递补，英数别名保留。
	const assignedSingles = new Set(
		lines
			.filter((line) => !line.startsWith("#") && line.includes("\t"))
			.flatMap((line) => {
				const [code, text] = line.split("\t");
				return code.length >= 2 &&
					/^[a-z]{2}[aviuo]*$/u.test(code) &&
					!/[aviuo]/u.test(code[1])
					? text
							.split(" ")
							.filter(
								(word) =>
									/^\p{Script=Han}$/u.test(word) && !shortWords.has(word),
							)
					: [];
			}),
	);
	const singles = new Map<string, Array<{ word: string; weight: number }>>();
	for (const entry of characters) {
		if (
			!isCurrentGeneralFixedWord(entry.word) ||
			shortWords.has(entry.word) ||
			!/^\p{Script=Han}$/u.test(entry.word)
		)
			continue;
		const sound = algebra.apply(entry.syllables[0]).slice(0, 2);
		if (sound.length !== 2) continue;
		const pool = singles.get(sound) ?? [];
		pool.push({ word: entry.word, weight: entry.weight });
		singles.set(sound, pool);
	}
	for (const pool of singles.values())
		pool.sort((a, b) => b.weight - a.weight || compareText(a.word, b.word));
	const nonHanSuffixes = new Map<string, string[]>();
	const erjianPreservedLetters = new Map<string, string[]>();
	section = "";
	for (const line of lines) {
		if (line.startsWith("#")) {
			section = line.slice(1).trim();
			continue;
		}
		if (!line.includes("\t")) continue;
		const [code, text] = line.split("\t");
		const suffixes = text
			.split(" ")
			.filter(
				(word) => word && word !== "∅" && !/^\p{Script=Han}+$/u.test(word),
			);
		if (suffixes.length > 0) {
			nonHanSuffixes.set(code, suffixes);
			if (section === "二简词" && code.length === 2) {
				erjianPreservedLetters.set(code, suffixes);
			}
		}
	}
	section = "";
	const output: string[] = [];
	for (const line of lines) {
		if (line.startsWith("#")) {
			section = line.slice(1).trim();
			if (uniquePairs && section === "声声辅简词") continue;
			output.push(line);
			if (uniquePairs && section === "二简词") {
				const emittedPairCodes = new Set<string>();
				const twoKeyPairs = [...uniquePairs]
					.filter(([code]) => code.length === 2)
					.sort();
				for (const [code, word] of twoKeyPairs) {
					emittedPairCodes.add(code);
					const suffixes = nonHanSuffixes.get(code);
					output.push(
						suffixes
							? `${code}\t${word} ${suffixes.join(" ")}`
							: `${code}\t${word}`,
					);
				}
				for (const [code, suffixes] of [...erjianPreservedLetters].sort()) {
					if (!emittedPairCodes.has(code)) {
						output.push(`${code}\t∅ ${suffixes.join(" ")}`);
					}
				}
				output.push(
					"# 声声辅简词",
					...[...uniquePairs]
						.filter(([code]) => code.length === 3)
						.sort()
						.map(([code, word]) => `${code}\t${word}`),
				);
			}
			if (section === "630")
				output.push(
					...[...shortcuts].sort().map(([code, word]) => `${code}\t${word}`),
				);
			continue;
		}
		if (
			section === "630" ||
			(uniquePairs && (section === "二简词" || section === "声声辅简词"))
		)
			continue;
		if (!line.includes("\t")) {
			output.push(line);
			continue;
		}
		const [code, text] = line.split("\t");
		if (code.length <= 1) {
			output.push(line);
			continue;
		}
		// 声声词行已合并该码的英数字后缀，后面的字母占位不能覆盖新首选。
		if (current && section === "字母" && uniquePairs?.has(code)) continue;
		const values = text.split(" ").filter((word) => !shortWords.has(word));
		if (
			values.length !== text.split(" ").length &&
			!values.some((word) => /^\p{Script=Han}$/u.test(word))
		) {
			const replacement = singles.get(code.slice(0, 2))?.find((entry) => {
				if (assignedSingles.has(entry.word)) return false;
				if (code.length === 2) return true;
				if (auxiliary === "shape")
					return shapes.get(entry.word)?.startsWith(code.slice(2));
				return characters.some(
					(c) =>
						c.word === entry.word && algebra.apply(c.syllables[0]) === code,
				);
			});
			if (replacement) {
				values.unshift(replacement.word);
				assignedSingles.add(replacement.word);
			} else if (values.length) values.unshift("∅");
		}
		if (values.length) output.push(`${code}\t${values.join(" ")}`);
	}
	return `${output.join("\n")}\n`;
}
