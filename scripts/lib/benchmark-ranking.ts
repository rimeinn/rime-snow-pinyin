import {
	type BenchmarkCode,
	type BenchmarkSchemeId,
	initialPairCodes,
	isPoppableCode,
	pronunciationCodes,
} from "./benchmark-schemes";
import { plainSyllable } from "../固顶编译器";

export interface BenchmarkDictionaryEntry {
	word: string;
	syllables: string[];
	weight: number;
}

export interface RankedBenchmarkCode extends BenchmarkCode {
	word: string;
	rank: number;
	popppable: boolean;
	candidates: string[];
	path: string[];
}

export type BenchmarkCandidateOracle = (code: string) => readonly string[];

interface TargetRoute {
	word: string;
	generated: BenchmarkCode;
	path: string[];
}

const fallbackSyllables = new Set([
	"biang",
	"bong",
	"cei",
	"chua",
	"din",
	"eng",
	"fiao",
	"gue",
	"hm",
	"len",
	"lvan",
	"n",
	"nia",
	"nui",
	"nun",
	"pia",
	"r",
	"rua",
	"sei",
	"tei",
	"wong",
	"yai",
	"zhei",
	"ê",
]);

function wordLength(word: string): number {
	return [...word].length;
}

function routeKey(word: string, code: string): string {
	return `${word}\t${code}`;
}

function singleMainCode(
	scheme: BenchmarkSchemeId,
	character: string,
	syllable: string,
): string | undefined {
	return pronunciationCodes(scheme, character, [syllable]).find(
		({ mainLength, auxiliaryLength }) =>
			mainLength === 2 && auxiliaryLength === 0,
	)?.code;
}

function occupiedSingleCodes(
	scheme: BenchmarkSchemeId,
	entries: BenchmarkDictionaryEntry[],
): Set<string> {
	const occupied = new Set<string>();
	for (const entry of entries) {
		if (wordLength(entry.word) !== 1 || entry.syllables.length !== 1) continue;
		if (fallbackSyllables.has(plainSyllable(entry.syllables[0]))) continue;
		const code = singleMainCode(scheme, entry.word, entry.syllables[0]);
		if (code) occupied.add(code);
	}
	return occupied;
}

function wordCodes(
	scheme: BenchmarkSchemeId,
	entry: BenchmarkDictionaryEntry,
	occupied: ReadonlySet<string>,
	fixed?: ReadonlyMap<string, { word: string }>,
): BenchmarkCode[] {
	const regular = pronunciationCodes(scheme, entry.word, entry.syllables);
	const result = new Map(
		regular.map((generated) => [generated.code, generated]),
	);
	const characters = [...entry.word];
	if (characters.length !== entry.syllables.length) return [...result.values()];
	const overall = scheme.startsWith("rc26-") || scheme === "huandao";
	if (characters.length === 2) {
		const regularMain = regular.find(
			({ mainLength, auxiliaryLength }) =>
				mainLength === 4 && auxiliaryLength === 0,
		)?.code;
		if (!regularMain) return [...result.values()];
		const shortMain = regularMain[0] + regularMain[2];
		const vacant = !occupied.has(shortMain);
		const fixedOwner = fixed?.get(shortMain)?.word === entry.word;
		if (vacant || fixedOwner) {
			result.set(shortMain, {
				code: shortMain,
				mainLength: shortMain.length,
				auxiliaryLength: 0,
			});
		}
		if (vacant) {
			for (const generated of initialPairCodes(
				scheme,
				entry.word,
				entry.syllables,
				undefined,
				occupied,
			)) {
				result.set(generated.code, generated);
			}
		}
	}
	const overallThreeMain = regular.find(
		({ mainLength, auxiliaryLength }) =>
			mainLength === 4 && auxiliaryLength === 0,
	)?.code;
	if (
		overall &&
		characters.length === 3 &&
		overallThreeMain &&
		!occupied.has(overallThreeMain.slice(2, 4))
	) {
		const shortMain = overallThreeMain.slice(0, 3);
		for (const generated of regular) {
			if (generated.mainLength === 4 && generated.auxiliaryLength > 0) {
				const suffix = generated.code.slice(4);
				const code = shortMain + suffix;
				result.set(code, {
					code,
					mainLength: shortMain.length,
					auxiliaryLength: suffix.length,
				});
			}
		}
	}
	return [...result.values()];
}

function uniquePath(codes: string[]): string[] {
	return [...new Set(codes)].sort(
		(left, right) => left.length - right.length || left.localeCompare(right),
	);
}

function addTopCandidate(
	top: Map<string, Array<{ word: string; weight: number }>>,
	code: string,
	entry: BenchmarkDictionaryEntry,
): void {
	const candidates = top.get(code) ?? [];
	const existing = candidates.find(
		(candidate) => candidate.word === entry.word,
	);
	if (existing) {
		existing.weight = Math.max(existing.weight, entry.weight);
	} else {
		candidates.push({ word: entry.word, weight: entry.weight });
	}
	candidates.sort(
		(left, right) =>
			right.weight - left.weight ||
			left.word.localeCompare(right.word, "zh-CN"),
	);
	if (candidates.length > 10) candidates.length = 10;
	top.set(code, candidates);
}

function postponedCandidates(
	path: string[],
	top: ReadonlyMap<string, Array<{ word: string; weight: number }>>,
	fixed: ReadonlyMap<string, { word: string }>,
): string[] {
	const knownCandidates = new Map<string, number>();
	let result: string[] = [];
	for (const code of path) {
		for (const [word, length] of knownCandidates) {
			if (length >= code.length) knownCandidates.delete(word);
		}
		const fixedOwner = fixed.get(code)?.word;
		const freeCandidates = (top.get(code) ?? [])
			.map((candidate) => candidate.word)
			.filter((word) => word !== fixedOwner);
		const postponed = freeCandidates
			.filter((word) => knownCandidates.has(word))
			.sort(
				(left, right) =>
					(knownCandidates.get(right) ?? 0) - (knownCandidates.get(left) ?? 0),
			);
		const regular = freeCandidates.filter((word) => !knownCandidates.has(word));
		const reordered =
			regular.length > 0
				? [regular[0], ...postponed, ...regular.slice(1)]
				: postponed;
		result = fixedOwner ? [fixedOwner, ...reordered] : reordered;
		const first = result[0];
		if (first) knownCandidates.set(first, code.length);
	}
	return result;
}

export function rankBenchmarkCodes(
	scheme: BenchmarkSchemeId,
	targetEntries: Iterable<BenchmarkDictionaryEntry>,
	allEntries: Iterable<BenchmarkDictionaryEntry>,
	fixed: ReadonlyMap<string, { word: string }>,
	candidateOracle?: BenchmarkCandidateOracle,
	commitOracle?: (code: string) => string,
): RankedBenchmarkCode[] {
	const targets = [...targetEntries];
	const entries = [...allEntries];
	const occupied = occupiedSingleCodes(scheme, entries);
	const relevantCodes = new Set<string>();
	const routes = new Map<string, TargetRoute[]>();
	for (const entry of targets) {
		const generatedCodes = wordCodes(scheme, entry, occupied, fixed);
		for (const generated of generatedCodes) {
			const path = generatedCodes
				.filter(
					(stage) =>
						stage.code.length <= generated.code.length &&
						generated.code.startsWith(stage.code),
				)
				.map((stage) => stage.code);
			for (let length = 1; length < generated.code.length; length += 1) {
				const prefix = generated.code.slice(0, length);
				const fixedWord = fixed.get(prefix)?.word;
				if (fixedWord && wordLength(fixedWord) === wordLength(entry.word)) {
					path.push(prefix);
				}
			}
			const normalizedPath = uniquePath(path);
			for (const code of normalizedPath) relevantCodes.add(code);
			const key = routeKey(entry.word, generated.code);
			const values = routes.get(key) ?? [];
			if (
				!values.some(
					(value) => value.path.join("\t") === normalizedPath.join("\t"),
				)
			) {
				values.push({ word: entry.word, generated, path: normalizedPath });
				routes.set(key, values);
			}
		}
	}
	if (candidateOracle) {
		const routesByWord = new Map<string, TargetRoute[]>();
		for (const values of routes.values()) {
			const route = values[0];
			if (!route) continue;
			const wordRoutes = routesByWord.get(route.word) ?? [];
			wordRoutes.push(route);
			routesByWord.set(route.word, wordRoutes);
		}
		const candidateCache = new Map<string, string[]>();
		const commitCache = new Map<string, string>();
		const commit = (code: string) => {
			if (!commitCache.has(code)) commitCache.set(code, commitOracle!(code));
			return commitCache.get(code)!;
		};
		const result: RankedBenchmarkCode[] = [];
		for (const [word, wordRoutes] of routesByWord) {
			const byCost = new Map<number, TargetRoute[]>();
			for (const route of wordRoutes) {
				const code = route.generated.code;
				const cost = code.length + (code.match(/[A-Z]/gu)?.length ?? 0);
				const routesAtCost = byCost.get(cost) ?? [];
				routesAtCost.push(route);
				byCost.set(cost, routesAtCost);
			}
			const fallback: RankedBenchmarkCode[] = [];
			// Same word and first key: verified explicit confirmation is an upper
			// bound independent of the successor's popping behavior.
			const verifiedUpper = new Map<string, number>();
			let firstCost = Number.POSITIVE_INFINITY;
			let minimumFirstChoices: RankedBenchmarkCode[] = [];
			for (const cost of [...byCost.keys()].sort(
				(left, right) => left - right,
			)) {
				// 分隔空格最多一键；超过最小物理成本一键的路径不可能更优。
				if (
					process.env.BENCHMARK_SHORTEST !== "1" &&
					process.env.BENCHMARK_PHYSICAL !== "1" &&
					cost > firstCost + 1
				)
					break;
				const routesAtCost = (byCost.get(cost) ?? []).filter((route) => {
					if (process.env.BENCHMARK_PHYSICAL === "1" && commitOracle)
						return (
							cost <= (verifiedUpper.get(route.generated.code[0]) ?? Infinity)
						);
					if (
						process.env.BENCHMARK_SHORTEST === "1" ||
						process.env.BENCHMARK_PHYSICAL === "1" ||
						cost <= firstCost
					)
						return true;
					// 多花一键只能与「最小成本＋Space」打平；还须能顶屏且标准码不更长。
					return (
						!minimumFirstChoices.some((choice) => choice.popppable) &&
						isPoppableCode(scheme, route.generated) &&
						route.generated.code.length <=
							Math.min(
								...minimumFirstChoices.map((choice) => choice.code.length),
							)
					);
				});
				const firstChoices: RankedBenchmarkCode[] = [];
				for (const route of routesAtCost) {
					let candidates = candidateCache.get(route.generated.code);
					if (!candidates) {
						candidates = [...candidateOracle(route.generated.code)];
						candidateCache.set(route.generated.code, candidates);
					}
					const index = candidates.indexOf(word);
					const ranked: RankedBenchmarkCode = {
						...route.generated,
						word,
						rank: index >= 0 ? index + 1 : 11,
						popppable: isPoppableCode(scheme, route.generated),
						candidates: candidates.slice(0, 3),
						path: route.path,
					};
					if (ranked.rank === 1) {
						if (process.env.BENCHMARK_PHYSICAL === "1" && commitOracle) {
							const direct = commit(ranked.code);
							if (
								direct !== word &&
								(direct !== "" || commit(ranked.code + " ") !== word)
							)
								continue;
							const upper = cost + Number(direct !== word);
							verifiedUpper.set(
								ranked.code[0],
								Math.min(verifiedUpper.get(ranked.code[0]) ?? Infinity, upper),
							);
						}
						firstChoices.push(ranked);
					} else if (
						ranked.rank >= 2 &&
						ranked.rank <=
							(process.env.BENCHMARK_SHORTEST === "1" ||
							process.env.BENCHMARK_PHYSICAL === "1"
								? 6
								: 3)
					)
						fallback.push(ranked);
				}
				if (firstChoices.length > 0) {
					result.push(...firstChoices);
					if (cost < firstCost) minimumFirstChoices = firstChoices;
					firstCost = Math.min(firstCost, cost);
				}
			}
			if (
				process.env.BENCHMARK_SHORTEST === "1" ||
				process.env.BENCHMARK_PHYSICAL === "1" ||
				!Number.isFinite(firstCost)
			)
				result.push(...fallback);
		}
		return result;
	}

	const top = new Map<string, Array<{ word: string; weight: number }>>();
	for (const entry of entries) {
		for (const generated of wordCodes(scheme, entry, occupied, fixed)) {
			if (relevantCodes.has(generated.code)) {
				addTopCandidate(top, generated.code, entry);
			}
		}
	}

	const pathCache = new Map<string, string[]>();
	const result: RankedBenchmarkCode[] = [];
	for (const values of routes.values()) {
		let best: RankedBenchmarkCode | undefined;
		for (const route of values) {
			const pathKey = route.path.join("\t");
			let candidates = pathCache.get(pathKey);
			if (!candidates) {
				candidates = postponedCandidates(route.path, top, fixed);
				pathCache.set(pathKey, candidates);
			}
			const index = candidates.indexOf(route.word);
			const ranked: RankedBenchmarkCode = {
				...route.generated,
				word: route.word,
				rank: index >= 0 ? index + 1 : 11,
				popppable: isPoppableCode(scheme, route.generated),
				candidates: candidates.slice(0, 3),
				path: route.path,
			};
			if (!best || ranked.rank < best.rank) best = ranked;
		}
		if (best) result.push(best);
	}
	return result;
}
