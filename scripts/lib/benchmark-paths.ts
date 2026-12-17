import type { RankedBenchmarkCode } from "./benchmark-ranking";

export interface BenchmarkAlternative<Source extends string = string> {
	word: string;
	displayCode: string;
	rawCode: string;
	keyCost: number;
	instant: boolean;
	popppable: boolean;
	source: Source;
	shift: number;
	selectionCount: number;
	punctuationNeedsSeparator?: boolean;
	popBefore?: string;
	canPopBefore?: (key: string) => boolean;
}

export interface BenchmarkToken<Source extends string = string>
	extends BenchmarkAlternative<Source> {
	start: number;
	end: number;
	separator: boolean;
}

export interface BenchmarkPathResult<Source extends string = string> {
	tokens: BenchmarkToken<Source>[];
	keys: number;
	spaces: number;
	shifts: number;
	fixedCount: number;
	selectionCount: number;
	codeLength: number;
}

const fixedSources = new Set(["一简", "二简单字", "二简词", "630"]);

/** 同字词、同首键时，显式确认成本仍严格更低的路径支配较长路径。 */
export function undominatedBenchmarkAlternatives<
	T extends BenchmarkAlternative,
>(paths: T[], preserveSelectionPriority = false): T[] {
	if (preserveSelectionPriority) {
		// Invoke only after actual route validation and all derived routes exist.
		// Same word: fewer selections always wins, regardless of one separator.
		const minimum = new Map<string, number>();
		for (const p of paths)
			minimum.set(
				p.word,
				Math.min(minimum.get(p.word) ?? Infinity, p.selectionCount),
			);
		paths = paths.filter((p) => p.selectionCount === minimum.get(p.word));
	}
	const groupKey = (path: T) =>
		path.word +
		"\t" +
		path.displayCode.replace(/^[⇧?]/u, "")[0] +
		(preserveSelectionPriority ? "\t" + path.selectionCount : "");
	const bounds = new Map<string, number>();
	for (const path of paths) {
		const key = groupKey(path);
		bounds.set(
			key,
			Math.min(
				bounds.get(key) ?? Infinity,
				path.keyCost + Number(!path.instant),
			),
		);
	}
	return paths.filter((path) => path.keyCost <= bounds.get(groupKey(path))!);
}

export function preferredRankedCodes<
	T extends Pick<RankedBenchmarkCode, "word" | "code" | "rank">,
>(codes: T[], maximumFallbackRank = 3): T[] {
	if (
		process.env.BENCHMARK_SHORTEST === "1" ||
		process.env.BENCHMARK_PHYSICAL === "1"
	)
		return codes.filter((c) => c.rank >= 1 && c.rank <= maximumFallbackRank);
	const byWord = new Map<string, T[]>();
	for (const code of codes) {
		const values = byWord.get(code.word) ?? [];
		values.push(code);
		byWord.set(code.word, values);
	}
	const result: T[] = [];
	for (const values of byWord.values()) {
		const firstChoices = values.filter(({ rank }) => rank === 1);
		if (firstChoices.length > 0) {
			// 编码字符数不等于实际键数；Shift 和后续 Space 交给完整路径比较。
			result.push(...firstChoices);
		} else {
			result.push(
				...values.filter(
					({ rank }) => rank >= 2 && rank <= maximumFallbackRank,
				),
			);
		}
	}
	return result;
}

function punctuationCode(
	character: string,
	codes?: Readonly<Record<string, string>>,
): string {
	if (codes?.[character]) return codes[character];
	if (character === "，") return ",";
	if (character === "。") return ".";
	if (character === "、") return "\\";
	return character;
}

export function optimizeBenchmarkLine<Source extends string>(
	text: string,
	alternatives: Map<string, BenchmarkAlternative<Source>[]>,
	punctuationCodes?: Readonly<Record<string, string>>,
): BenchmarkPathResult<Source> {
	if (
		process.env.BENCHMARK_SHORTEST === "1" ||
		process.env.BENCHMARK_PHYSICAL === "1"
	)
		return shortestBenchmarkLine(
			text,
			alternatives,
			process.env.BENCHMARK_SHORTEST !== "1",
			punctuationCodes,
		);
	const characters = [...text];
	const best: Array<BenchmarkPathResult<Source> | undefined> = new Array(
		characters.length + 1,
	);
	best[characters.length] = {
		tokens: [],
		keys: 0,
		spaces: 0,
		shifts: 0,
		fixedCount: 0,
		selectionCount: 0,
		codeLength: 0,
	};
	for (let start = characters.length - 1; start >= 0; start -= 1) {
		const character = characters[start];
		if (!/\p{Script=Han}/u.test(character)) {
			const rest = best[start + 1];
			if (!rest) continue;
			const code = punctuationCode(character, punctuationCodes);
			best[start] = {
				tokens: [
					{
						word: character,
						displayCode: code,
						rawCode: character,
						keyCost: 1,
						instant: true,
						popppable: false,
						source: "普通码" as Source,
						shift: 0,
						selectionCount: 0,
						start,
						end: start + 1,
						separator: false,
					},
					...rest.tokens,
				],
				keys: rest.keys + 1,
				spaces: rest.spaces,
				shifts: rest.shifts,
				fixedCount: rest.fixedCount,
				selectionCount: rest.selectionCount,
				codeLength: rest.codeLength + 1,
			};
			continue;
		}
		for (let end = start + 1; end <= characters.length; end += 1) {
			const word = characters.slice(start, end).join("");
			if (!/^\p{Script=Han}+$/u.test(word)) break;
			const values = alternatives.get(word);
			const rest = best[end];
			if (!values || !rest) continue;
			for (const alternative of values) {
				const followedByHan =
					end < characters.length && /\p{Script=Han}/u.test(characters[end]);
				const followedByUnsafePunctuation =
					alternative.punctuationNeedsSeparator === true &&
					(characters[end] === "，" || characters[end] === "。");
				const separator =
					(followedByHan || followedByUnsafePunctuation) &&
					!alternative.instant &&
					!alternative.popppable;
				const candidate: BenchmarkPathResult<Source> = {
					tokens: [{ ...alternative, start, end, separator }, ...rest.tokens],
					keys: alternative.keyCost + Number(separator) + rest.keys,
					spaces: Number(separator) + rest.spaces,
					shifts: alternative.shift + rest.shifts,
					fixedCount:
						rest.fixedCount + Number(fixedSources.has(alternative.source)),
					selectionCount: alternative.selectionCount + rest.selectionCount,
					codeLength: alternative.rawCode.length + rest.codeLength,
				};
				const current = best[start];
				if (!current || isBetter(candidate, current)) best[start] = candidate;
			}
		}
	}
	const result = best[0];
	if (!result) throw new Error(`无法求得最优路径: ${text}`);
	return result;
}

function isBetter<Source extends string>(
	candidate: BenchmarkPathResult<Source>,
	current: BenchmarkPathResult<Source>,
): boolean {
	if (candidate.selectionCount !== current.selectionCount)
		return candidate.selectionCount < current.selectionCount;
	if (candidate.keys !== current.keys) return candidate.keys < current.keys;
	if (candidate.codeLength !== current.codeLength)
		return candidate.codeLength < current.codeLength;
	if (candidate.tokens.length !== current.tokens.length)
		return candidate.tokens.length < current.tokens.length;
	if (candidate.fixedCount !== current.fixedCount)
		return candidate.fixedCount > current.fixedCount;
	if (candidate.spaces !== current.spaces)
		return candidate.spaces < current.spaces;
	return candidate.shifts < current.shifts;
}

/** Each suffix retains a winner per first physical input, since a preceding preview can consume a separator. */
export function shortestBenchmarkLine<S extends string>(
	text: string,
	alternatives: Map<string, BenchmarkAlternative<S>[]>,
	preferSelection = false,
	punctuationCodes?: Readonly<Record<string, string>>,
): BenchmarkPathResult<S> {
	const chars = [...text];
	const suffix = Array.from(
		{ length: chars.length + 1 },
		() => new Map<string, BenchmarkPathResult<S>>(),
	);
	suffix[chars.length].set("", {
		tokens: [],
		keys: 0,
		spaces: 0,
		shifts: 0,
		fixedCount: 0,
		selectionCount: 0,
		codeLength: 0,
	});
	function better(a: BenchmarkPathResult<S>, b: BenchmarkPathResult<S>) {
		return preferSelection
			? isBetter(a, b)
			: a.keys !== b.keys
				? a.keys < b.keys
				: isBetter(a, b);
	}
	for (let i = chars.length - 1; i >= 0; i--) {
		const han = /\p{Script=Han}/u.test(chars[i]);
		for (let end = i + 1; end <= chars.length; end++) {
			if (han && !/\p{Script=Han}/u.test(chars[end - 1])) break;
			const word = chars.slice(i, end).join("");
			const opts: BenchmarkAlternative<S>[] = han
				? (alternatives.get(word) ?? [])
				: [
						{
							word,
							displayCode: punctuationCode(word, punctuationCodes),
							rawCode: word,
							keyCost: 1,
							instant: true,
							popppable: false,
							source: "普通码" as S,
							shift: 0,
							selectionCount: 0,
						},
					];
			for (const a of opts)
				for (const [next, rest] of suffix[end]) {
					const first = a.displayCode.replace(/^[⇧?]/u, "")[0];
					const punct =
						end < chars.length && !/\p{Script=Han}/u.test(chars[end]);
					const auto = a.canPopBefore
						? a.canPopBefore(next)
						: a.popBefore !== undefined
							? !!next && a.popBefore.includes(next)
							: a.popppable && /^[a-z]$/u.test(next);
					const sep =
						!a.instant &&
						!auto &&
						(!punct ||
							a.popBefore !== undefined ||
							a.canPopBefore !== undefined ||
							a.punctuationNeedsSeparator === true);
					const keys = a.keyCost + Number(sep) + rest.keys;
					const prev = suffix[i].get(first);
					if (!preferSelection && prev && prev.keys < keys) continue;
					const res = {
						tokens: [{ ...a, start: i, end, separator: sep }, ...rest.tokens],
						keys,
						spaces: rest.spaces + Number(sep),
						shifts: rest.shifts + a.shift,
						selectionCount: rest.selectionCount + a.selectionCount,
						codeLength: rest.codeLength + a.rawCode.length,
						fixedCount: rest.fixedCount + Number(fixedSources.has(a.source)),
					};
					if (!prev || better(res, prev)) suffix[i].set(first, res);
				}
			if (!han) break;
		}
	}
	const result = [...suffix[0].values()].reduce<
		BenchmarkPathResult<S> | undefined
	>((a, b) => (!a || better(b, a) ? b : a), undefined);
	if (!result) throw Error("无法求得最优路径: " + text);
	return result;
}
