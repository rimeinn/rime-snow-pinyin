export interface CandidatePage {
	page: number;
	pageSize: number;
	last: boolean;
	candidates: string[];
	selectKeys: string;
}

/** 保留真实页大小；上限由可改善当前最优解的按键预算决定。 */
export function collectCandidatePages(
	readPage: () => CandidatePage,
	nextPage: () => void,
	maxPageKeys: number,
) {
	if (!Number.isInteger(maxPageKeys) || maxPageKeys < 0)
		throw new Error("无效翻页预算");
	const pages: CandidatePage[] = [];
	for (let pageKeys = 0; pageKeys <= maxPageKeys; pageKeys++) {
		const page = readPage();
		if (page.page !== pageKeys)
			throw new Error(`翻页未到达预期页：${pageKeys} -> ${page.page}`);
		pages.push(page);
		if (page.last || page.candidates.length === 0) break;
		if (pageKeys < maxPageKeys) nextPage();
	}
	return pages;
}
