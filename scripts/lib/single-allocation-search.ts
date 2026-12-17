// 每个候选增广链使用独立副本；引擎拒绝后继续探索其他码位，而非保留部分改动。
export function* allocationProposals(
	edges: Record<string, string[]>,
	text: string,
	map: Map<string, string>,
	seen: Set<string> = new Set(),
): Generator<Map<string, string>> {
	const owner = new Map([...map].map(([t, c]) => [c, t]));
	for (const code of edges[text] ?? []) {
		if (seen.has(code) || map.get(text) === code) continue;
		const nextSeen = new Set(seen).add(code);
		const incumbent = owner.get(code);
		if (!incumbent) {
			const next = new Map(map);
			next.set(text, code);
			yield next;
		} else if (incumbent !== text) {
			for (const next of allocationProposals(edges, incumbent, map, nextSeen)) {
				next.set(text, code);
				yield next;
			}
		}
	}
}

/** 原码位的排序保护也是运行时改动，不能因码位未变而被差量映射省略。 */
export function allocationOverrides(
	original: Map<string, string>,
	assigned: Map<string, string>,
	guards = new Set<string>(),
) {
	return new Map(
		[...assigned].filter(
			([text, code]) => original.get(text) !== code || guards.has(text),
		),
	);
}
