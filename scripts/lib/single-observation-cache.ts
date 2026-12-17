import type { CandidatePage } from "./single-candidate-pages";

export interface SingleObservation {
	completed: boolean;
	commit: string;
	pages: (CandidatePage & { selections?: { text: string }[] })[];
}

/** 共享编码只预读一页，合并相邻预算请求；不超出合同的初始页界。 */
export function singleObservationBudget(
	requested: number,
	encodingKeys: number,
	shared: boolean,
	reference = false,
) {
	if (
		!Number.isInteger(requested) ||
		requested < 0 ||
		!Number.isInteger(encodingKeys) ||
		encodingKeys < 1
	)
		throw new Error("无效按键预算");
	return shared && !reference
		? Math.max(requested, Math.min(13 - encodingKeys, requested + 1))
		: requested;
}

/** 对照模式保留旧预算判断；新策略只复用已经证明结束的候选枚举。 */
export function reusableSingleObservation(
	cached: { budget: number; result: SingleObservation } | undefined,
	budget: number,
	reference = false,
	target?: string,
) {
	if (!Number.isInteger(budget) || budget < 0) throw new Error("无效翻页预算");
	if (!cached) return false;
	if (cached.budget >= budget) return true;
	if (reference) return false;
	const { completed, commit, pages } = cached.result;
	const last = pages.at(-1);
	return (
		!completed ||
		!!commit ||
		(!!last && (last.last || last.candidates.length === 0)) ||
		(!!target &&
			pages.some((page) =>
				page.selections
					? page.selections.some((choice) => choice.text === target)
					: page.candidates.includes(target),
			))
	);
}
