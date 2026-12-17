import { readFileSync } from "node:fs";
import { SpellingAlgebra } from "./algebra";
import { allocateUnique } from "./shortcut-allocation";
import { compareFunctional } from "./shortcut-preference";
import {
	isCoreFixedCharacter,
	isCurrentGeneralFixedWord,
	isExcludedShortcutCharacter,
	isSoftFilteredShortcutCharacter,
} from "./fixed-vocabulary";
import { rootPath } from "./paths";
import { readDictionary } from "../固顶编译器";

const characters = readDictionary(rootPath("snow_pinyin.dict.yaml"));
const narrowBucketBaseWeightFloor = 100_000;

let baseReadingWeightsCache: Map<string, number> | undefined;
function baseWordReadingWeights(): ReadonlyMap<string, number> {
	if (baseReadingWeightsCache) return baseReadingWeightsCache;
	const totals = new Map<string, number>();
	for (const line of readFileSync(
		rootPath("snow_pinyin.base.dict.yaml"),
		"utf8",
	).split(/\r?\n/u)) {
		if (!line || line.startsWith("#") || !line.includes("\t")) continue;
		const [word, reading, rawWeight] = line.split("\t");
		const weight = Number(rawWeight) || 0;
		if (weight <= 0 || !reading) continue;
		const chars = [...word];
		const syllables = reading.split(" ");
		if (chars.length !== syllables.length || chars.length < 2) continue;
		for (let i = 0; i < chars.length; i++) {
			const key = `${chars[i]}\t${syllables[i]}`;
			totals.set(key, (totals.get(key) ?? 0) + weight);
		}
	}
	baseReadingWeightsCache = totals;
	return totals;
}

/** 使用上游词典中本字本读音的一字词权重，不混入外部单字参考频率。 */
export function currentCharacterCandidates(
	algebra: SpellingAlgebra,
	includeShortcutExtension = false,
) {
	const sounds = new Map<string, string>();
	return characters.flatMap((entry) => {
		if (
			entry.weight <= 2 ||
			!/^\p{Script=Han}$/u.test(entry.word) ||
			!isCurrentGeneralFixedWord(entry.word) ||
			(!includeShortcutExtension && !isCoreFixedCharacter(entry.word)) ||
			"的了".includes(entry.word)
		)
			return [];
		const reading = entry.syllables[0];
		let sound = sounds.get(reading);
		if (sound === undefined) {
			sound = algebra.apply(reading);
			sounds.set(reading, sound);
		}
		return [
			{
				word: entry.word,
				reading,
				sound,
				weight: entry.weight,
			},
		];
	});
}

/** 一简只比上游字音权重，其他简字可取有限功能偏好与同桶软过滤降级；不继承其他方案固定表。 */
export function selectCurrentCharacters(
	algebra: SpellingAlgebra,
	length: 1 | 2,
	reserved: Iterable<string> = [],
	locked: ReadonlyMap<string, string> = new Map(),
	softFilterExemptions: ReadonlySet<string> = new Set(),
	softFilterAdditions: ReadonlySet<string> = new Set(),
) {
	type Choice = ReturnType<typeof currentCharacterCandidates>[number];
	const pools = new Map<string, Choice[]>();
	for (const choice of currentCharacterCandidates(algebra, length === 2)) {
		if (!/^[a-z]{2,3}$/u.test(choice.sound)) continue;
		if (length === 2 && isExcludedShortcutCharacter(choice.word)) continue;
		const code = choice.sound.slice(0, length);
		if (locked.has(code)) continue;
		const pool = pools.get(code) ?? [];
		pool.push(choice);
		pools.set(code, pool);
	}
	// 无高频单字的窄二码桶（如 dei），允许词库高频规范读音（如 得/dei3）参与唯一归属，
	// 避免运行时自然首选与其他二简字重字。
	if (length === 2) {
		const sounds = new Map<string, string>();
		const highWeightCodes = new Set<string>();
		const narrowChoices = new Map<string, Choice[]>();
		for (const entry of characters) {
			if (!/^\p{Script=Han}$/u.test(entry.word) || entry.weight <= 0) continue;
			const reading = entry.syllables[0];
			let sound = sounds.get(reading);
			if (sound === undefined) {
				sound = algebra.apply(reading);
				sounds.set(reading, sound);
			}
			if (!/^[a-z]{2,3}$/u.test(sound)) continue;
			const code = sound.slice(0, 2);
			if (entry.weight > 2) {
				highWeightCodes.add(code);
				continue;
			}
			if (
				entry.weight === 2 &&
				!locked.has(code) &&
				isCurrentGeneralFixedWord(entry.word) &&
				!isExcludedShortcutCharacter(entry.word) &&
				!"的了".includes(entry.word)
			) {
				const list = narrowChoices.get(code) ?? [];
				list.push({
					word: entry.word,
					reading,
					sound,
					weight: entry.weight,
				});
				narrowChoices.set(code, list);
			}
		}
		if (narrowChoices.size > 0) {
			const baseWeights = baseWordReadingWeights();
			for (const [code, list] of narrowChoices) {
				if (highWeightCodes.has(code)) continue;
				for (const choice of list) {
					const baseWeight =
						baseWeights.get(`${choice.word}\t${choice.reading}`) ?? 0;
					if (baseWeight < narrowBucketBaseWeightFloor) continue;
					const pool = pools.get(code) ?? [];
					pool.push({ ...choice, weight: baseWeight });
					pools.set(code, pool);
				}
			}
		}
	}
	const isSoft = (word: string) =>
		(isSoftFilteredShortcutCharacter(word) || softFilterAdditions.has(word)) &&
		!softFilterExemptions.has(word);
	return new Map([
		...locked,
		...[
			...allocateUnique(
				pools,
				() => length,
				length === 1
					? (a, b) =>
							b.weight - a.weight ||
							(a.word < b.word ? -1 : a.word > b.word ? 1 : 0)
					: (a, b) =>
							Number(isSoft(a.word)) - Number(isSoft(b.word)) ||
							compareFunctional(a, b),
				new Set([...reserved, ...locked.values()]),
			),
		].map(([code, entry]) => [code, entry.word] as const),
	]);
}
