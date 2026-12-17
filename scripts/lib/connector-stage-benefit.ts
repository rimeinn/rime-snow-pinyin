import assert from "node:assert/strict";
import {
	allocateConnectorStages,
	physicalStageRoutes,
	type BaselineRoute,
	type StageSlot,
} from "./connector-stage-review";
import {
	reviewMenu,
	reviewPools,
	type ReviewSchema,
	type ReviewKey,
} from "./connector-review";
import type { StageObservation } from "./connector-stage-observations";

/** 固定默认字的匹配桶搜索。没有原生默认追加证据的提案直接拒绝。 */
export function bucketProjector(
	config: ReviewSchema,
	observed: ReadonlyMap<string, StageObservation>,
) {
	const pools = new Map(
		Object.keys(config.keys).map((key) => [key, reviewPools(config, key)]),
	);
	const fallbacks = new Map<string, string>();
	const conflicts = new Set<string>();
	for (const core of config.coreCodes) {
		for (const [key, setting] of Object.entries(config.keys)) {
			if (key === "[" || reviewMenu(pools.get(key)!, setting, core).length)
				continue;
			const raw = observed.get(core + key.toUpperCase());
			if (!raw || raw.commit || !raw.candidates[0]?.comment.startsWith("__"))
				continue;
			const text = raw.candidates[0].text;
			assert(text.endsWith(setting.default));
			const base = text.slice(0, -setting.default.length);
			if (fallbacks.has(core) && fallbacks.get(core) !== base)
				conflicts.add(core);
			fallbacks.set(core, base);
		}
	}
	return {
		pools,
		conflicts,
		project(key: string, setting: ReviewKey): StageSlot[] | undefined {
			assert(
				key !== "[" && setting.default === config.keys[key].default,
				"不得改[或默认追加字",
			);
			const slots: StageSlot[] = [];
			for (const core of config.coreCodes) {
				const code = core + key.toUpperCase(),
					menu = reviewMenu(pools.get(key)!, setting, core);
				if (!menu.length) {
					if (conflicts.has(core) || !fallbacks.has(core)) return undefined;
					const word = fallbacks.get(core)! + setting.default;
					// 保留其他标点分工；不能对跨标准码名单猜测追加首选。
					if (config.easy[word] && config.easy[word] !== code) return undefined;
					slots.push({
						stage: "uppercase",
						code,
						cost: core.length + 3,
						fixed: true,
						candidates: [{ word, rank: 0 }],
					});
				} else
					slots.push({
						stage: "uppercase",
						unassignedWord: menu[0].word,
						code,
						cost: core.length + 3,
						candidates: menu
							.filter(
								(entry) =>
									!config.easy[entry.word] || config.easy[entry.word] === code,
							)
							.map((entry, rank) => ({ word: entry.word, rank })),
					});
			}
			return slots;
		},
	};
}

/** 预编码分段图，所有提案共用同一缺测排除集合，不能靠填缺测获得收益。 */
export function corpusEvaluator(
	domains: Array<{ id: string; segments: string[] }>,
	baseline: BaselineRoute[],
) {
	const words = new Map<string, number>();
	const id = (word: string) => {
		if (!words.has(word)) words.set(word, words.size);
		return words.get(word)!;
	};
	const encoded = domains.map((domain) => ({
		id: domain.id,
		segments: domain.segments.map((text) => {
			const chars = [...text];
			return {
				text,
				edges: Array.from({ length: chars.length + 1 }, (_, end) =>
					Array.from(
						{ length: Math.min(5, end) },
						(_, n) =>
							[
								end - n - 1,
								id(chars.slice(end - n - 1, end).join("")),
							] as const,
					),
				),
			};
		}),
	}));
	const base = new Float64Array(words.size).fill(Infinity);
	for (const row of baseline)
		if (row.kind === "natural" && words.has(row.word))
			base[words.get(row.word)!] = Math.min(
				base[words.get(row.word)!],
				row.cost,
			);
	const segmentCost = (
		edges: ReadonlyArray<ReadonlyArray<readonly [number, number]>>,
		costs: Float64Array,
	) => {
		const dp = new Float64Array(edges.length).fill(Infinity);
		dp[0] = 0;
		for (let end = 1; end < edges.length; end++)
			for (const [start, word] of edges[end])
				dp[end] = Math.min(dp[end], dp[start] + costs[word]);
		return dp[dp.length - 1];
	};
	const missing: Array<{ domain: string; index: number; text: string }> = [];
	const included = encoded.map((domain) =>
		domain.segments.filter((segment, index) => {
			if (Number.isFinite(segmentCost(segment.edges, base))) return true;
			missing.push({ domain: domain.id, index, text: segment.text });
			return false;
		}),
	);
	return {
		missing,
		coverage: encoded.map((domain, i) => ({
			id: domain.id,
			segments: domain.segments.length,
			included: included[i].length,
			characters: included[i].reduce((n, s) => n + [...s.text].length, 0),
		})),
		evaluate(slots: StageSlot[]) {
			const plan = allocateConnectorStages(slots),
				costs = base.slice();
			const add = (word: string, cost: number) => {
				const i = words.get(word);
				if (i !== undefined) costs[i] = Math.min(costs[i], cost);
			};
			for (const row of physicalStageRoutes(slots, plan.selected))
				add(row.word, row.cost);
			return {
				values: included.map((segments) =>
					segments.reduce(
						(n, segment) => n + segmentCost(segment.edges, costs),
						0,
					),
				),
				plan,
			};
		},
	};
}

/** 为原生回放导出语料最优分段实际用到的输入；分数之后必须逐路径核验。 */
export function corpusReplayRoutes(
	domains: Array<{ id: string; segments: string[] }>,
	baseline: Array<BaselineRoute & { input: string }>,
	slots: StageSlot[],
) {
	const options = new Map<
		string,
		{ word: string; input: string; cost: number }
	>();
	const add = (word: string, input: string, cost: number) => {
		const old = options.get(word);
		if (!old || cost < old.cost) options.set(word, { word, input, cost });
	};
	for (const row of baseline)
		if (row.kind === "natural") add(row.word, row.input, row.cost);
	for (const row of physicalStageRoutes(
		slots,
		allocateConnectorStages(slots).selected,
	))
		add(row.word, row.code + " ", row.cost);
	const used = new Map<string, { word: string; input: string; cost: number }>();
	let missing = 0;
	const values: number[] = [];
	for (const domain of domains) {
		let total = 0;
		for (const text of domain.segments) {
			const chars = [...text],
				best = Array(chars.length + 1).fill(Infinity),
				prev: Array<{ start: number; word: string } | undefined> = Array(
					chars.length + 1,
				);
			best[0] = 0;
			for (let end = 1; end <= chars.length; end++)
				for (let n = 1; n <= Math.min(5, end); n++) {
					const word = chars.slice(end - n, end).join(""),
						route = options.get(word);
					if (route && best[end - n] + route.cost < best[end]) {
						best[end] = best[end - n] + route.cost;
						prev[end] = { start: end - n, word };
					}
				}
			if (!Number.isFinite(best[chars.length])) {
				missing++;
				total = Infinity;
				continue;
			}
			total += best[chars.length];
			for (let end = chars.length; end > 0; ) {
				const edge = prev[end]!;
				const route = options.get(edge.word)!;
				used.set(route.input + "\t" + route.word, route);
				end = edge.start;
			}
		}
		values.push(total);
	}
	return { missing, values, routes: [...used.values()] };
}

/** 原生观测覆盖旧首选；迭代直到分段实际用到的所有路径均已核验。 */
export function refineCorpusRoutes(
	domains: Array<{ id: string; segments: string[] }>,
	routes: Array<{ word: string; input: string; cost: number }>,
	observed: ReadonlyMap<string, StageObservation>,
) {
	const effective = routes.flatMap((route) => {
		const actual = observed.get(route.input);
		if (!actual) return [{ ...route, kind: "natural" as const }];
		const word = actual.commit;
		return /^\p{Script=Han}{1,5}$/u.test(word) &&
			!actual.preedit &&
			!actual.candidates.length
			? [{ ...route, word, kind: "natural" as const }]
			: [];
	});
	const result = corpusReplayRoutes(domains, effective, []);
	return {
		...result,
		pending: result.routes.filter((route) => !observed.has(route.input)),
	};
}
