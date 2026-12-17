import {
	bookishFunctionalCharacters,
	functionalFrequencyFloor,
	modernCoreFunctionalCharacters,
	sentenceFinalCharacters,
} from "./shortcut-preference";

// 仅审阅单字独立用法；词内首字位置不能自动取得前置偏好。
const preceding = new Set([
	..."把被将从向对给让使与和及并且而但若如因虽即则才仅只亦仍更还就都很最别为以按凭据经在有是没不未无非勿莫能可会要应需须肯敢愿曾已正常总先刚再又",
	..."这那我你他她它也太越连跟像谁哪怎几每全各往随",
]);
// 句中高频轻声助词（常接后续成分，非句末停顿字）：在可顶声辅层保持中性位置权重（1.0×），不叠日常倍率。
const midSentenceNeutralReadings = new Set([
	"地/de5",
	"得/de5",
	"着/zhe5",
	"过/guo5",
	"儿/er5",
	"子/zi5",
	"头/tou5",
]);

// 语气词／叹词集合：声辅字（形辅全部槽及拼系非轻声槽）不放语气词，仅拼系轻声 o 槽在无更强点笔字时兜底。
export const modalCharacters = new Set([
	...sentenceFinalCharacters,
	..."哇哈嘿哼哎唉呐噢咦",
]);

export interface ShengbiSrContext {
	readonly isTopInSr: boolean;
	readonly replacementWeight: number;
	readonly isSoftFiltered?: boolean;
}

export const shengbiCollapseFloor = 500;
export const shengbiBlockedRescueFloor = 30_000;

export function characterPositionRank(word: string, reading: string): number {
	if (sentenceFinalCharacters.has(word)) return 0;
	if ((word === "得" && reading === "dei3") || preceding.has(word)) return 2;
	return 1;
}

/**
 * 可顶声辅层（SB）评分：前置位置主导 + 现代／书面正交日常度 + 绝对接班门槛孤峰塌方保护。
 * - 一简不调用；
 * - 强前置（≥10k）：位置 3.0×，叠加现代核心 1.30×（3.90×）或书面功能 1.15×（3.45×）；
 * - 自由字与句中轻声助词：位置 1.0×（句中轻声助词与「们」不叠日常倍率）；
 * - 纯句末语气词：位置 0.55×，鼓励让位给高频可顶字并退回不可顶普通二码；
 * - 孤峰保护：仅当抽走普通二码桶首选会导致接班字落入生僻区（w2 < 500，如「更→颈」「冷→棱」）时平滑降权至 0.45..1.00；
 * - 高频阻塞补救：被同音字挡在普通二码之外且字频 ≥ 30,000 时给温和 1.15× 补救。
 */
export function shengbiCharacterScore(
	word: string,
	reading: string,
	weight: number,
	srContext?: ShengbiSrContext,
): number {
	if (srContext?.isSoftFiltered) return weight * 0.5;
	const position = characterPositionRank(word, reading);
	const isMidNeutral =
		midSentenceNeutralReadings.has(`${word}/${reading}`) || word === "们";
	const mPos =
		position === 2 && weight >= functionalFrequencyFloor
			? 3.0
			: position === 0
				? 0.55
				: 1.0;
	let mDaily = 1.0;
	if (weight >= functionalFrequencyFloor && position !== 0 && !isMidNeutral) {
		if (modernCoreFunctionalCharacters.has(word)) mDaily = 1.3;
		else if (bookishFunctionalCharacters.has(word)) mDaily = 1.15;
	}
	let phi = 1.0;
	if (srContext) {
		if (srContext.isTopInSr) {
			if (srContext.replacementWeight < shengbiCollapseFloor) {
				phi =
					0.45 + 0.55 * (srContext.replacementWeight / shengbiCollapseFloor);
			}
		} else if (weight >= shengbiBlockedRescueFloor) {
			phi = 1.15;
		}
	}
	return weight * mPos * mDaily * phi;
}

export function compareShengbiCharacters(
	a: {
		word: string;
		reading: string;
		weight: number;
		srContext?: ShengbiSrContext;
	},
	b: {
		word: string;
		reading: string;
		weight: number;
		srContext?: ShengbiSrContext;
	},
): number {
	return (
		shengbiCharacterScore(b.word, b.reading, b.weight, b.srContext) -
			shengbiCharacterScore(a.word, a.reading, a.weight, a.srContext) ||
		characterPositionRank(b.word, b.reading) -
			characterPositionRank(a.word, a.reading) ||
		b.weight - a.weight ||
		(a.word < b.word ? -1 : a.word > b.word ? 1 : 0)
	);
}
