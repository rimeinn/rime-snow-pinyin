import { allocateUnique } from "./shortcut-allocation";
import { compareFunctional } from "./shortcut-preference";
import { isCurrentGeneralFixedWord } from "./fixed-vocabulary";

export type ShortWord = { word: string; weight: number };

export function eligibleToneMultiword(
	entry: ShortWord & { syllables: readonly string[] },
) {
	const length = [...entry.word].length;
	return (
		length >= 3 &&
		length <= 4 &&
		entry.syllables.length === length &&
		/^\p{Script=Han}+$/u.test(entry.word) &&
		!/[的了是]$/u.test(entry.word) &&
		entry.weight >= 1_000 &&
		isCurrentGeneralFixedWord(entry.word)
	);
}

/** 二字词优先；多字词仅补空槽，且不重复占用已分配的字词。 */
export function allocateShengbiWords(
	pairs: ReadonlyMap<string, readonly ShortWord[]>,
	multiwords: ReadonlyMap<string, readonly ShortWord[]> = new Map(),
) {
	const selected = allocateUnique(pairs, () => 3, compareFunctional);
	const remaining = new Map(
		[...multiwords].filter(([code]) => !selected.has(code)),
	);
	for (const [code, choice] of allocateUnique(
		remaining,
		() => 3,
		compareFunctional,
		new Set([...selected.values()].map((entry) => entry.word)),
	))
		selected.set(code, choice);
	return selected;
}
