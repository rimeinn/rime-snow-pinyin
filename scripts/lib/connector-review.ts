import { insertCandidate } from "../generate-connectors";

export type ReviewEntry = {
	word: string;
	weight: number;
	tier: number;
	side: string;
	priority?: number;
	pinned?: boolean;
};
export type ReviewKey = {
	default: string;
	roles: Array<{ char: string; readings?: string[] }>;
	buckets?: string[][];
	ordered?: boolean;
	singleOnly?: boolean;
};
export type ReviewSchema = {
	id: string;
	codes: string[];
	coreCodes: string[];
	menus: Record<string, Record<string, number>>;
	keys: Record<string, ReviewKey>;
	owners: Record<string, { word: string; cost: number }>;
	easy: Record<string, string>;
};
export type Pool = Map<string, Map<string, ReviewEntry[]>>;
const ownerCache = new WeakMap<
	object,
	Map<string, { code: string; cost: number }>
>();

export function reviewPools(schema: ReviewSchema, key: string): Pool {
	const result: Pool = new Map();
	for (const [index, words] of Object.entries(schema.menus)) {
		const [initial, tail, core] = index.split("\t");
		if (key !== "[" && key !== initial) continue;
		const byCore = result.get(tail) ?? new Map();
		const entries = byCore.get(core) ?? [];
		for (const [word, weight] of Object.entries(words)) {
			const tier = [...word].length - 2;
			if (key === "[" && tier !== 0) continue;
			const old = entries.find((e: ReviewEntry) => e.word === word);
			if (old) old.weight = Math.max(old.weight, weight);
			else entries.push({ word, weight, tier, side: "post" });
		}
		byCore.set(core, entries);
		result.set(tail, byCore);
	}
	return result;
}

/** 与生成器一致：解析层级在桶优先级之前；每层只保留首个非空桶与六项。 */
export function reviewMenu(
	pool: Pool,
	key: ReviewKey,
	core: string,
): ReviewEntry[] {
	const buckets =
		key.buckets ??
		(key.ordered
			? key.roles.map((r) => [r.char])
			: [key.roles.map((r) => r.char)]);
	let menu: ReviewEntry[] = [];
	for (let priority = 0; priority < buckets.length; priority++)
		for (const tail of buckets[priority]) {
			for (const entry of pool.get(tail)?.get(core) ?? [])
				menu = insertCandidate(menu, { ...entry, priority }, 6);
		}
	return menu.length ? menu.filter((e) => e.tier === menu[0].tier) : [];
}

/** 复现 shortcut_order 的首选让位，不删除后续候选；独立默认追加不参与普通归属。 */
export function reviewFirst(
	menu: ReviewEntry[],
	core: string,
	key: string,
	schema: Pick<ReviewSchema, "owners" | "easy">,
	fallback = false,
): ReviewEntry | undefined {
	const code = core + key.toUpperCase(),
		cost = core.length + (key === "[" ? 1 : 2);
	const blocked = (entry: ReviewEntry) => {
		const easy = schema.easy[entry.word];
		if (easy && !easy.endsWith("[")) return easy !== code;
		if (fallback) return false;
		const selected = schema.owners[code];
		if (selected) return selected.word !== entry.word;
		let owners = ownerCache.get(schema);
		if (!owners) {
			owners = new Map(
				Object.entries(schema.owners).map(([code, row]) => [
					row.word,
					{ code, cost: row.cost },
				]),
			);
			ownerCache.set(schema, owners);
		}
		const owner = owners.get(entry.word);
		return owner !== undefined && owner.code !== code && owner.cost <= cost;
	};
	if (menu[0]?.pinned) return menu[0];
	return menu.find((entry) => !entry.pinned && !blocked(entry)) ?? menu[0];
}

/** 必须覆盖完整片段；缺字不赋无限收益，调用者应排除同一个未覆盖片段。 */
export function reviewSegmentCost(
	text: string,
	costs: ReadonlyMap<string, number>,
): number | null {
	const chars = [...text],
		best = Array(chars.length + 1).fill(Infinity);
	best[0] = 0;
	for (let end = 1; end <= chars.length; end++)
		for (let n = 1; n <= 5 && n <= end; n++) {
			const cost = costs.get(chars.slice(end - n, end).join(""));
			if (cost !== undefined)
				best[end] = Math.min(best[end], best[end - n] + cost);
		}
	return Number.isFinite(best[chars.length]) ? best[chars.length] : null;
}

export function reviewBuckets(key: ReviewKey): string[][] {
	return (
		key.buckets ??
		(key.ordered
			? key.roles.map((r) => [r.char])
			: [key.roles.map((r) => r.char)]
		).filter((b) => b.length)
	);
}

export function reviewVariant(
	original: ReviewKey,
	buckets: string[][],
	defaultTail = original.default,
): ReviewKey {
	return {
		default: defaultTail,
		roles: [...new Set(buckets.flat())].map((char) => ({ char })),
		buckets: buckets.filter((b) => b.length),
		...(original.singleOnly ? { singleOnly: true } : {}),
	};
}

/** 从现表出发做一次增／删／换桶／合桶的邻域，不宣称全局最优。 */
export function reviewNeighbours(
	original: ReviewKey,
	chars: readonly string[],
	includeDefaults: boolean,
): ReviewKey[] {
	const result = new Map<string, ReviewKey>();
	const add = (buckets: string[][], tail = original.default) => {
		if (new Set(buckets.flat()).size !== buckets.flat().length) return;
		const candidate = reviewVariant(original, buckets, tail);
		result.set(JSON.stringify([candidate.buckets, tail]), candidate);
	};
	const base = reviewBuckets(original);
	add(base);
	for (const char of chars) {
		add([[char]]);
		if (!base.flat().includes(char) && base.flat().length < 5) {
			for (let i = 0; i <= base.length; i++)
				add([...base.slice(0, i), [char], ...base.slice(i)]);
			for (let i = 0; i < base.length; i++)
				add(base.map((b, j) => (i === j ? [...b, char] : b)));
		}
		if (includeDefaults) add(base, char);
	}
	for (const char of base.flat())
		add(base.map((b) => b.filter((c) => c !== char)).filter((b) => b.length));
	for (let i = 0; i < base.length; i++)
		for (let j = i + 1; j < base.length; j++) {
			const reordered = base.map((b) => [...b]);
			[reordered[i], reordered[j]] = [reordered[j], reordered[i]];
			add(reordered);
			add(
				base
					.filter((_, n) => n !== j)
					.map((b, n) => (n === i ? [...b, ...base[j]] : b)),
			);
		}
	return [...result.values()];
}
