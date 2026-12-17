/** Preserve cheaper assignments, then augment equal-cost buckets to maximize coverage.
 * Input candidate order expresses vocabulary preference. This is not maximum-weight matching.
 */
export function allocateUnique<T extends { word: string }>(
	pools: ReadonlyMap<string, readonly T[]>,
	cost: (code: string) => number,
	compare: (a: T, b: T) => number,
	reserved: ReadonlySet<string> = new Set(),
	tie: (a: string, b: string) => number = () => 0,
): Map<string, T> {
	const options = new Map(
		[...pools].map(([code, values]) => [
			code,
			[
				...new Map(
					values
						.filter((v) => !reserved.has(v.word))
						.sort(compare)
						.reverse()
						.map((v) => [v.word, v]),
				).values(),
			].sort(compare),
		]),
	);
	const codes = [...options.keys()]
		.filter((code) => options.get(code)!.length)
		.sort(
			(a, b) =>
				cost(a) - cost(b) ||
				options.get(a)!.length - options.get(b)!.length ||
				tie(a, b) ||
				a.localeCompare(b),
		);
	const selected = new Map<string, T>(),
		owner = new Map<string, string>();
	for (const tier of [...new Set(codes.map(cost))]) {
		const group = codes.filter((code) => cost(code) === tier);
		const place = (code: string, choice: T) => {
			const old = selected.get(code);
			if (old) owner.delete(old.word);
			selected.set(code, choice);
			owner.set(choice.word, code);
		};
		// Prefer a free choice before disturbing any equally cheap existing assignment.
		const augment = (code: string, visited: Set<string>): boolean => {
			if (visited.has(code)) return false;
			visited.add(code);
			const choices = options.get(code)!;
			const free = choices.find((choice) => !owner.has(choice.word));
			if (free) {
				place(code, free);
				return true;
			}
			for (const choice of choices) {
				const other = owner.get(choice.word)!;
				if (cost(other) !== tier || !augment(other, visited)) continue;
				place(code, choice);
				return true;
			}
			return false;
		};
		for (const code of group) {
			const choice = options
				.get(code)!
				.find((choice) => !owner.has(choice.word));
			if (choice) place(code, choice);
		}
		for (const code of group) if (!selected.has(code)) augment(code, new Set());
	}
	return selected;
}
