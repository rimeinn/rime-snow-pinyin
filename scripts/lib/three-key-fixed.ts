import { shortcutScore } from "./shortcut-preference";
import {
	isExcludedShortcutCharacter,
	isGeneralFixedWord,
	isSoftFilteredShortcutCharacter,
} from "./fixed-vocabulary";

export interface ThreeKeyFixedCandidate {
	code: string;
	word: string;
	reading: string;
	weight: number;
	sipinLevel?: number;
}

// 使用当前读音权重及有限搭配偏好；四拼层级只作同分参考，不冒充独立使用频率。
function compareCandidates(
	a: ThreeKeyFixedCandidate,
	b: ThreeKeyFixedCandidate,
) {
	return (
		Number(isSoftFilteredShortcutCharacter(a.word)) -
			Number(isSoftFilteredShortcutCharacter(b.word)) ||
		shortcutScore(b.word, b.weight) - shortcutScore(a.word, a.weight) ||
		b.weight - a.weight ||
		(a.sipinLevel ?? 100) - (b.sipinLevel ?? 100) ||
		a.word.localeCompare(b.word, "zh-CN") ||
		a.reading.localeCompare(b.reading)
	);
}

export function selectThreeKeyFixed(
	candidates: readonly ThreeKeyFixedCandidate[],
	reservedWords: Iterable<string>,
	minimumWeight = 0,
): Map<string, string> {
	const pools = new Map<string, ThreeKeyFixedCandidate[]>();
	const usedWords = new Set(reservedWords);
	for (const candidate of candidates) {
		if (
			!isGeneralFixedWord(candidate.word) ||
			isExcludedShortcutCharacter(candidate.word) ||
			usedWords.has(candidate.word) ||
			candidate.weight < minimumWeight
		)
			continue;
		const pool = pools.get(candidate.code) ?? [];
		pool.push(candidate);
		pools.set(candidate.code, pool);
	}
	const result = new Map<string, string>();
	const poolSizes = new Map(
		[...pools].map(([code, pool]) => [
			code,
			new Set(pool.map(({ word }) => word)).size,
		]),
	);
	// 先分配可选字较少的桶，避免多音字提前占走窄桶唯一的可用字。
	for (const code of [...pools.keys()].sort(
		(a, b) =>
			(poolSizes.get(a) ?? 0) - (poolSizes.get(b) ?? 0) || a.localeCompare(b),
	)) {
		const selected = pools
			.get(code)
			?.sort(compareCandidates)
			.find(({ word }) => !usedWords.has(word));
		if (!selected) continue;
		result.set(code, selected.word);
		usedWords.add(selected.word);
	}
	return result;
}
