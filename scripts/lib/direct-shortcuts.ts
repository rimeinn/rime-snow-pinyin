export interface DirectShortcut {
	word: string;
	code: string;
	cost: number;
	mechanism: "tail" | "repeat";
}

/** 已确定首选核心的直接输出；标点键确认核心并输出，无需再计空格。 */
export function directShortcuts(
	cores: ReadonlyMap<string, string>,
): DirectShortcut[] {
	const result: DirectShortcut[] = [];
	for (const [core, word] of cores) {
		if (!/^\p{Script=Han}+$/u.test(word)) continue;
		for (const [tail, key] of [
			["的", ";"],
			["了", "/"],
		] as const)
			result.push({
				word: word + tail,
				code: core + key,
				cost: core.length + 1,
				mechanism: "tail",
			});
		if ([...word].length === 1) {
			result.push({
				word: word + word,
				code: core + "]",
				cost: core.length + 1,
				mechanism: "repeat",
			});
		}
	}
	return result;
}

export function cheaperDirectWords(
	cores: ReadonlyMap<string, string>,
	maximumCost: number,
) {
	return new Set(
		directShortcuts(cores)
			.filter((entry) => entry.cost <= maximumCost)
			.map((entry) => entry.word),
	);
}
