import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { rootPath } from "./paths";
import {
	localBenchmarkNotes,
	metricNoteId,
	renderMetricNotes,
} from "./benchmark-metric-notes";
import {
	loadCurrentV7,
	validateCurrentV7,
	currentV7Metrics,
	renderV7Details,
} from "./current-ckt61-v7";

// biome-ignore-all lint/suspicious/noExplicitAny: 外部 benchmark 的各代合同是异构 JSON；冻结原始字段并逐项核对生产合同。
export type BenchmarkSnapshot = Record<string, any>;
export type BenchmarkLanguage = "zh" | "en" | "zht";
export type BenchmarkRow = readonly [
	string,
	Record<BenchmarkLanguage, string>,
	Record<BenchmarkLanguage, string>,
	string,
];

export const currentLayoutIds = {
	RC26: "FINAL_M2_D2_CGX",
	OC21: "10aaf1dda23f",
	S005: "S005",
	B04: "B04",
	Liandao: "T2121-WSX4-G8-M15-NV-QR",
	Huandao: "T2126-QAZ7-M15-RP34-ER",
} as const;

export const currentLayoutLabels: Record<string, string> = {
	RC26: "FINAL_M2_D2_CGX 21×26",
	OC21: "10aaf1dda23f 21×21",
	S005: "原键道 S005",
	B04: "首道 B04",
	Liandao: "冰雪莲道 T2121-WSX4-G8-M15-NV-QR 21×21",
	Huandao: "冰雪鹮道 T2126-QAZ7-M15-RP34-ER 21×26",
};

export function orderCurrentSchemes(schemes: readonly string[]) {
	const middle = schemes.filter((s) => s !== "Huandao" && s !== "Liandao");
	return [
		...(schemes.includes("Huandao") ? ["Huandao"] : []),
		...(schemes.includes("Liandao") ? ["Liandao"] : []),
		...middle,
	];
}

export function tonedInitialDisorder(
	firstByKey: Record<string, string[]>,
	finals: number,
) {
	const displaced = (name: string, home = name.toUpperCase()) => {
		const keys = Object.keys(firstByKey).filter((key) =>
			firstByKey[key].includes(name),
		);
		if (keys.length === 0) throw new Error(`带调布局缺少声母 ${name}`);
		return keys.length === 1 && keys[0] === home ? 0 : 1;
	};
	const traditional = [..."bpmfdtnlgkhjqxrzcs"].reduce(
		(sum, initial) => sum + displaced(initial),
		0,
	);
	const written =
		traditional + displaced("zero-W", "W") + displaced("zero-Y", "Y");
	const all =
		written +
		[..."AEO"].reduce((sum, key) => sum + displaced(`zero-${key}`, key), 0);
	return [all, written, traditional, finals];
}

const kinds = ["character", "word2", "word3", "word4"] as const;
const weights = { character: 1, word2: 3, word3: 1, word4: 1 };
const hash = (value: string | Buffer) =>
	createHash("sha256").update(value).digest("hex");
const average = (modes: any, field: string) => {
	const tracks = Object.values(modes) as any[];
	return (
		tracks.reduce(
			(sum, mode) =>
				sum +
				kinds.reduce(
					(n, kind) =>
						n +
						weights[kind] *
							(field === "cognitiveMs"
								? mode[kind].effectiveMs - mode[kind].motorUpperMs
								: (mode[kind][field] ?? 0)),
					0,
				),
			0,
		) /
		(6 * tracks.length)
	);
};

// 与页面 tonedGeneralizedScore 一致；每条轨分别相对 S005，不能先平均耗时再相除。
export function normalizedCostScore(
	modes: any,
	reference: any,
	multiplier = 1,
) {
	let sum = 0;
	let total = 0;
	for (const [mode, tracks] of Object.entries(modes) as [string, any][]) {
		for (const kind of kinds) {
			const cost = (track: any) =>
				track.motorUpperMs +
				multiplier * (track.effectiveMs - track.motorUpperMs);
			sum +=
				weights[kind] * (cost(tracks[kind]) / cost(reference[mode][kind])) ** 4;
			total += weights[kind];
		}
	}
	return 10 * (sum / total) ** 0.25;
}

function adaptedCompletionScore(
	candidate: any,
	reference: any,
	cognitive?: any,
) {
	let sum = 0;
	for (const mode of ["keytao", "sanpin"]) {
		for (const kind of kinds) {
			const time = (track: any) => {
				const first = track.firstAuxRate ?? 1 - track.stageWeight[0];
				const second =
					track.secondAuxRate ??
					Math.max(
						0,
						track.meanKeys -
							(kind === "character" ? 2 : kind === "word3" ? 3 : 4) -
							first,
					);
				const miss = track.selectionRate ?? track.p2;
				return (
					(track.motorUpperMs ?? track.completionUpperMs) +
					600 * miss +
					300 * (first + second) +
					(cognitive
						? cognitive.selectionActionMs * miss +
							cognitive.scanPerCandidateMs *
								(track.meanRejectedCandidates ?? 0) +
							cognitive.pageActionMs * (track.meanPageActions ?? 0)
						: 0)
				);
			};
			sum +=
				weights[kind] *
				(time(candidate[mode][kind]) / time(reference[mode][kind])) ** 4;
		}
	}
	return 10 * (sum / 12) ** 0.25;
}

function numeric(value: unknown, label: string): number {
	if (typeof value !== "number" || !Number.isFinite(value))
		throw new Error(`${label} 缺少有限数值`);
	return value;
}

// 页面 filterRowsPacked 冻结的是实际停止补辅后的终局码。按原生四轨
// 1:3:1:1 汇总期望键数及码内键对，沿用页面 aggregateCodes 的计数口径。
export function* tonedFilterRows(tone: any, payload: any): Generator<any[]> {
	if (tone.filterRows) {
		yield* tone.filterRows;
		return;
	}
	const packed = tone.filterRowsPacked;
	const pool = payload.tonedFilterRowPool.rows;
	if (packed.version === 1) {
		for (const [index, main, terminal] of packed.rows) {
			const [text, reading, weight, kind] = pool[index];
			yield [text, reading, main, terminal, weight, kind];
		}
		return;
	}
	if (packed.version !== 2) throw new Error("未知带调行打包版本");
	const lines = packed.codes ? packed.codes.split("\n") : [];
	const indices = packed.sequential
		? null
		: packed.indices
			? packed.indices.split(",").map((v: string) => Number.parseInt(v, 36))
			: [];
	if (indices && indices.length !== lines.length)
		throw new Error("带调行索引长度不一致");
	for (const [i, line] of lines.entries()) {
		const index = indices ? indices[i] : i;
		if (!Number.isInteger(index) || !pool[index])
			throw new Error("带调行索引越界");
		const tab = line.indexOf("\t"),
			space = line.indexOf(" ");
		const main =
			tab >= 0 ? line.slice(0, tab) : space >= 0 ? line.slice(0, space) : line;
		const terminal =
			tab >= 0
				? line.slice(tab + 1)
				: space >= 0
					? main + line.slice(space + 1)
					: main;
		const [text, reading, weight, kind] = pool[index];
		yield [text, reading, main, terminal, weight, kind];
	}
}

function tonedTerminalErgonomics(tone: any, payload: any) {
	const sums = Object.fromEntries(
		kinds.map((kind) => [
			kind,
			{
				weight: 0,
				keys: {} as Record<string, number>,
				pairs: {} as Record<string, number>,
			},
		]),
	);
	const add = (row: any[]) => {
		const [, , , rawCode, weight, kind] = row;
		const code = rawCode.toUpperCase();
		const sum = sums[kind as keyof typeof sums];
		sum.weight += weight;
		for (const key of code) sum.keys[key] = (sum.keys[key] ?? 0) + weight;
		for (let i = 1; i < code.length; i++) {
			const pair = code.slice(i - 1, i + 1);
			sum.pairs[pair] = (sum.pairs[pair] ?? 0) + weight;
		}
	};
	for (const row of tonedFilterRows(tone, payload)) add(row);
	const keys: Record<string, number> = {},
		pairs: Record<string, number> = {};
	for (const kind of kinds) {
		const sum = sums[kind];
		const mean =
			Object.values(sum.keys).reduce((a, b) => a + b, 0) / sum.weight;
		if (Math.abs(mean - tone.ckt.v52.tracks[kind].meanKeys) > 1e-9)
			throw new Error(`${tone.id}/${kind} 终局按键数不一致`);
		for (const [source, target] of [
			[sum.keys, keys],
			[sum.pairs, pairs],
		])
			for (const [key, count] of Object.entries(source))
				target[key] =
					(target[key] ?? 0) + (weights[kind] * count) / (6 * sum.weight);
	}
	const meanKeys = Object.values(keys).reduce((a, b) => a + b, 0);
	const meanPairs = Object.values(pairs).reduce((a, b) => a + b, 0);
	const groups = [
		"QAZ",
		"WSX",
		"EDC",
		"RFVTGB",
		"YHNUJM",
		"IK,",
		"OL.",
		"P;/[]\\'",
	];
	const finger = (key: string) => {
		const index = groups.findIndex((group) => group.includes(key));
		if (index < 0) throw new Error(`未知终局按键 ${key}`);
		return index;
	};
	const share = (group: string) =>
		[...group].reduce((n, key) => n + (keys[key] ?? 0), 0) / meanKeys;
	const fingers = groups.map(share);
	let sameFinger = 0,
		differentKeySameFinger = 0,
		sameHand = 0;
	for (const [pair, mass] of Object.entries(pairs)) {
		if (finger(pair[0]) === finger(pair[1])) {
			sameFinger += mass;
			if (pair[0] !== pair[1]) differentKeySameFinger += mass;
		}
		if (finger(pair[0]) < 4 === finger(pair[1]) < 4) sameHand += mass;
	}
	return {
		meanKeys,
		home: share("ASDFGHJKL;'"),
		upper: share("QWERTYUIOP[]\\"),
		lower: share("ZXCVBNM,./"),
		leftPinky: fingers[0],
		rightPinky: fingers[7],
		maxFinger: Math.max(...fingers),
		leftShare: fingers.slice(0, 4).reduce((a, b) => a + b, 0),
		differentKeySameFinger: differentKeySameFinger / meanPairs,
		sameFinger: sameFinger / meanPairs,
		sameHand: sameHand / meanPairs,
		alternation: 1 - sameHand / meanPairs,
		sufficientStatistics: { keys, pairs, meanKeys, meanPairs },
		source:
			"filterRowsPacked; native shape-only 1:3:1:1; within-code pairs; no spaces, selection/page keys or corrected-error strokes",
	};
}

export function buildCurrentBenchmark(
	payload: any,
	sourceSha256: string,
	baseline: BenchmarkSnapshot,
	onlySchemes?: readonly (keyof typeof currentLayoutIds)[],
): BenchmarkSnapshot {
	for (const [scheme, id] of Object.entries(currentLayoutIds))
		if (
			baseline.layoutIds[scheme] !== id &&
			!onlySchemes?.includes(scheme as keyof typeof currentLayoutIds)
		)
			throw new Error(`${scheme} 当前基准布局不匹配，需重新测量`);
	const metrics: Record<string, any> = structuredClone(baseline.metrics);
	const contracts: Record<string, any> = onlySchemes
		? structuredClone(baseline.contracts)
		: {};
	const native: Record<string, any> = onlySchemes
		? structuredClone(baseline.native)
		: {};
	const details: Record<string, any> = onlySchemes
		? structuredClone(baseline.details)
		: {};
	const put = (key: string, scheme: string, value: unknown) => {
		metrics[key] ??= {};
		metrics[key][scheme] = value ?? null;
	};
	for (const [scheme, id] of Object.entries(currentLayoutIds)) {
		if (
			onlySchemes &&
			!onlySchemes.includes(scheme as keyof typeof currentLayoutIds)
		)
			continue;
		const toned = scheme === "Liandao" || scheme === "Huandao";
		const entry = payload.entries.find((entry: any) => entry.id === id);
		const tone =
			payload.toned?.[id] ??
			payload.tonedContractBenchmark?.schemes.research[id];
		const v52 = payload.cktV52.schemes[id];
		const columns = tone?.columns;
		const production = entry?.productionCandidateMetrics;
		if (toned && !tone) throw new Error(`缺少带调布局 ${id}`);
		if (!toned && !entry) throw new Error(`缺少无调布局 ${id}`);
		const modes =
			v52?.v52.modes ??
			(scheme === "S005" ? payload.cktV52.references.v52 : null);
		const aggregate = modes
			? Object.fromEntries(
					[
						"motorUpperMs",
						"effectiveMs",
						"cognitiveMs",
						"firstAuxRate",
						"secondAuxRate",
						"thirdAuxRate",
						"selectionRate",
						"meanRejectedCandidates",
						"meanPageActions",
						"meanKeys",
					].map((field) => [field, average(modes, field)]),
				)
			: null;
		contracts[scheme] =
			v52?.contract ?? structuredClone(baseline.contracts[scheme]);
		if (toned) {
			native[scheme] = {
				memory: tone.memory,
				inventory: tone.inventory,
				contract: tone.contract,
				policy:
					tone.publication?.wordAuxiliaryPolicy ??
					tone.contract.wordAuxiliaryPolicy,
				columnsPolicy: columns.policy,
			};
			put("M-R2", scheme, `${tone.memory.lower} / ${tone.memory.guard} (M-T1)`);
			const disorder = tonedInitialDisorder(
				tone.keyboards.firstByKey,
				columns.rules.V,
			);
			if (disorder[2] !== tone.memory.D)
				throw new Error(`${id} 传统声母乱序度不一致`);
			put("initialDisorderAIDV", scheme, disorder);
			native[scheme].initialDisorderAudit = {
				firstByKey: tone.keyboards.firstByKey,
				vowels: columns.rules.vowels,
				AIDV: disorder,
			};
			put("flyingKeyComponents", scheme, [0, 0, 0]);
			put("logicAuditFA1", scheme, columns.rules.fa.score);
			put("logicUniformityLUv1r", scheme, columns.rules.lu.score);
			const buckets = new Map<string, number>();
			for (const code of (
				Object.values(tone.tonedCodes) as (string | null)[][]
			).flat()) {
				if (code !== null) buckets.set(code, (buckets.get(code) ?? 0) + 1);
			}
			if (
				buckets.size !== tone.inventory.occupiedBuckets ||
				[...buckets.values()].reduce((a, b) => a + b, 0) !==
					tone.inventory.legalTonedSyllables
			)
				throw new Error(`${id} 带调音节域与码桶清点不一致`);
			const collision = [...buckets.values()].filter((n) => n > 1);
			put("common399UniqueCodes", scheme, tone.inventory.occupiedBuckets);
			put(
				"common399UniqueRate",
				scheme,
				tone.inventory.occupiedBuckets / tone.inventory.legalTonedSyllables,
			);
			put("common399CollisionBuckets", scheme, collision.length);
			put(
				"common399AffectedSyllables",
				scheme,
				collision.reduce((a, b) => a + b, 0),
			);
			put(
				"common399AffectedRate",
				scheme,
				collision.reduce((a, b) => a + b, 0) /
					tone.inventory.legalTonedSyllables,
			);
			put("s2FrequencyWeightedMiss", scheme, columns.tracks.S2.miss);
			put("s2CompletionMeanKeys", scheme, columns.sound.meanKeys);
			put("s2CompletionCenterMs", scheme, columns.sound.upperMs);
			put("s2DifferentKeySameFingerRate", scheme, columns.tracks.S2.sfb);
			put(
				"cktV3",
				scheme,
				adaptedCompletionScore(
					columns.completion.independent.v3,
					payload.completionBV3.schemes.S005.modes,
				),
			);
			put(
				"cktV4",
				scheme,
				adaptedCompletionScore(
					columns.completion.modern,
					payload.completionBV4.schemes.S005.modes,
					payload.completionBV4.cognitiveDefaults,
				),
			);
			put("cktV5", scheme, tone.ckt.v5.score);
			put("cktV51", scheme, tone.ckt.v51.score);
			for (const version of [3, 4, 5])
				put(`ensembleV${version}`, scheme, columns.ensemble[`v${version}`]);
			put("ensembleV6CW150", scheme, columns.ensemble.v6);
			for (const [key, field] of Object.entries({
				leftPinkyQAZPeak20Contracts: "leftPinkyMax20",
				rightPinkyPeak20Contracts: "rightPinkyMax20",
				maxFingerPeak20Contracts: "maxFinger20",
				indexFingerTYBPeak20Contracts: "indexFingerTYBMax20",
				homeFloor20Contracts: "homeFloor",
				homeShareS2: "homeS2",
			}))
				put(key, scheme, columns.load[field]);
			details[scheme] = {
				adaptedV4: columns.completion.modern,
				collision: columns.collision,
				nativeErgonomics: tone.ergonomics,
			};
		} else {
			if (scheme === "RC26" || scheme === "OC21") {
				for (const version of [3, 4, 5, 51])
					put(`cktV${version}`, scheme, production[`replayedCktV${version}`]);
			}
			put("M-R2", scheme, entry.memoryAuditR2.M);
			put("logicAuditFA1", scheme, entry.logicAudit.score);
			put("logicUniformityLUv1r", scheme, entry.logicUniformity.score);
			const collision = Object.values(
				entry.memoryAuditR2.collisionBuckets,
			) as string[][];
			put("common399UniqueCodes", scheme, entry.memoryAuditR2.unique);
			put("common399UniqueRate", scheme, entry.memoryAuditR2.unique / 399);
			put("common399CollisionBuckets", scheme, collision.length);
			put(
				"common399AffectedSyllables",
				scheme,
				collision.reduce((sum, bucket) => sum + bucket.length, 0),
			);
			put(
				"common399AffectedRate",
				scheme,
				metrics.common399AffectedSyllables[scheme] / 399,
			);
			const fair = payload.fairCKT.values[id];
			put("s2FrequencyWeightedMiss", scheme, fair.S2miss);
			put("s2CompletionMeanKeys", scheme, fair.S2Completion.meanKeys);
			put("s2CompletionCenterMs", scheme, fair.S2Completion.centerMs);
			put(
				"s2DifferentKeySameFingerRate",
				scheme,
				payload.ckt.tracks[id].S2.sfb,
			);
			for (const version of [3, 4, 5, 6])
				put(
					version === 6 ? "ensembleV6CW150" : `ensembleV${version}`,
					scheme,
					payload[`ensembleV${version}`].values[id].score,
				);
			const load = payload.r11LoadSummaries[id];
			for (const [key, field] of Object.entries({
				rightPinkyPeak20Contracts: "rightPinkyMax20",
				maxFingerPeak20Contracts: "maxFinger20",
				homeFloor20Contracts: "homeFloor",
				homeShareS2: "homeS2",
			}))
				put(key, scheme, load[field]);
			for (const [key, group] of [
				["leftPinkyQAZPeak20Contracts", "QAZ"],
				["indexFingerTYBPeak20Contracts", "TYB"],
			]) {
				put(
					key,
					scheme,
					Math.max(
						...Object.values(payload.ckt.tracks[id]).map((track: any) =>
							[...group].reduce(
								(sum, char) => sum + track.load[payload.ckt.keys.indexOf(char)],
								0,
							),
						),
					),
				);
			}
			details[scheme] = {
				adaptedV4: payload.completionBV4.schemes[id].modes,
				terminalErgonomics: production?.cktV52Ergonomics,
				collisionRates: production?.cktV52CollisionRates,
			};
		}
		const macro = (toned ? tone.macro : payload.macroxue.values[id])[
			"daily|native-punctuation"
		];
		if (toned)
			native[scheme].dailyHeat = {
				hits: macro.hits,
				heat_map: macro.heat_map,
				toneSource: macro.toneSource,
				strokeSha256: macro.strokeSha256,
				shapeIncluded: macro.shapeIncluded,
				spaceIncluded: macro.spaceIncluded,
				selectionIncluded: macro.selectionIncluded,
			};
		if (
			macro.hits !== 2149 ||
			Object.values(macro.heat_map).reduce((a: number, b: any) => a + b, 0) !==
				2149
		)
			throw new Error(`${id} 日常语料键频不完整`);
		put("dailyLeftRightLoad", scheme, {
			left: macro.left_load,
			right: macro.right_load,
			leftShare: macro.left_load / macro.hits,
		});
		put("dailySameHandRate", scheme, macro.same_hand_rate);
		put("dailyMeanEffectiveDistance", scheme, macro.avg_effective_distance);
		put("dailyEightScenarioMovingHand", scheme, macro.score);
		put(
			"legalSyllables",
			scheme,
			toned ? tone.inventory.legalTonedSyllables : 399,
		);
		put(
			"staticVacancies",
			scheme,
			toned
				? tone.inventory.emptyBuckets
				: entry.capacity[0] * entry.capacity[1] - entry.memoryAuditR2.unique,
		);
		if (modes) {
			const expected = scheme === "S005" ? 10 : v52.v52.score;
			const actual = normalizedCostScore(modes, payload.cktV52.references.v52);
			if (Math.abs(expected - actual) > 1e-9)
				throw new Error(
					`${id} CKT v5.2 逐轨归一化不一致：${actual} != ${expected}`,
				);
			put("cktV52", scheme, actual);
			for (const [multiplier, field] of [
				[2, "Doubled"],
				[3, "Tripled"],
				[5, "Quintupled"],
			] as const)
				put(
					`cktV52Cost${field}`,
					scheme,
					normalizedCostScore(modes, payload.cktV52.references.v52, multiplier),
				);
			for (const [field, value] of Object.entries(aggregate!))
				put(`v52${field[0].toUpperCase()}${field.slice(1)}`, scheme, value);
			details[scheme].v52 = modes;
			details[scheme].v52Scores = v52?.v52.trackScores;
		}
		const ergonomic = toned
			? tonedTerminalErgonomics(tone, payload)
			: production?.cktV52Ergonomics;
		if (toned) details[scheme].terminalErgonomics = ergonomic;
		for (const [field, key] of Object.entries({
			home: "terminalHome",
			upper: "terminalUpper",
			lower: "terminalLower",
			leftPinky: "terminalLeftPinky",
			rightPinky: "terminalRightPinky",
			maxFinger: "terminalMaxFinger",
			leftShare: "terminalLeftShare",
			differentKeySameFinger: "terminalDifferentKeySameFinger",
			sameFinger: "terminalSameFinger",
			sameHand: "terminalSameHand",
			alternation: "terminalAlternation",
		}))
			put(key, scheme, ergonomic?.[field]);
		const collision = toned ? columns.collision : entry?.fourCodeCollision;
		details[scheme].fourCodeCollision = collision ?? null;
		put(
			"fourCodeCrossAffected",
			scheme,
			collision?.fiveCutAverageCrossAffectedRate,
		);
		put(
			"fourCodeCrossFirstChoiceLoss",
			scheme,
			collision?.fiveCutAverageCrossFirstChoiceLossRate,
		);
		put(
			"v52PointOptimalDefault",
			scheme,
			production?.cktV52DefaultPointOptimal?.score,
		);
		put(
			"v52PointOptimalDoubled",
			scheme,
			production?.cktV52DoubledPointOptimal?.score,
		);
		if (toned) {
			for (const [field, key] of Object.entries({
				homeFloor4NativeTracks: "nativeHomeFloor",
				leftPinkyQAZPeak4NativeTracks: "nativeLeftPinkyPeak",
				rightPinkyPeak4NativeTracks: "nativeRightPinkyPeak",
				maxFingerPeak4NativeTracks: "nativeMaxFingerPeak",
				indexFingerTYBPeak4NativeTracks: "nativeTYBPeak",
			})) {
				const value = tone.ergonomics[field];
				put(key, scheme, typeof value === "number" ? value : value?.value);
			}
		}
	}
	// 缺测是显式 null，不用上一代分数填补 v5.2。
	for (const row of Object.values(metrics))
		for (const scheme of Object.keys(currentLayoutIds)) row[scheme] ??= null;
	const mappingFiles = [
		"config/shenyun-21x26-mapping.json",
		"config/shenyun-21x21-mapping.json",
		"config/snow-jiandao-toned-mapping.json",
		"config/snow-huandao-mapping.json",
	];
	const inputs = Object.fromEntries(
		mappingFiles.map((file) => [file, hash(readFileSync(rootPath(file)))]),
	);
	const snapshot = {
		comparisonHistory: structuredClone(baseline.comparisonHistory ?? []),
		version: "current-layout-benchmark-v2",
		date: "2026-11-21",
		sourceSha256,
		inputs,
		layoutIds: currentLayoutIds,
		contracts,
		native,
		metrics,
		details,
		v4Audits: structuredClone(baseline.v4Audits),
		v52Definition: payload.cktV52.definition,
		references: payload.cktV52.references,
		sourcePolicy:
			"a7_CKT_R11.html 原列公式适配；带调主码＋纯形辅与无调形/调辅系综跨合同列示；S005 v5.2 为逐轨归一化锚点10；缺测保留null",
	};
	synchronizeDerivedBenchmarkMetrics(snapshot);
	return snapshot;
}

function row(
	key: string,
	zh: string,
	en: string,
	zht: string,
	format = "six",
	good = "min",
): BenchmarkRow {
	const directions = {
		max: { zh: "越高越好", en: "Higher", zht: "越高越好" },
		min: { zh: "越低越好", en: "Lower", zht: "越低越好" },
		observe: {
			zh: "观察分布，不单独判优",
			en: "Distribution only",
			zht: "觀察分布，不單獨判優",
		},
		balance: {
			zh: "越接近 50% 越平衡",
			en: "Closer to 50%",
			zht: "越接近 50% 越平衡",
		},
	};
	return [
		key,
		{ zh, en, zht },
		directions[good as keyof typeof directions],
		format,
	];
}

export const additionalBenchmarkRows: BenchmarkRow[] = [
	row(
		"legalSyllables",
		"音节域大小（无调／带调）",
		"Inventory size (untoned / toned)",
		"音節域大小（無調／帶調）",
		"integer",
		"observe",
	),
	row(
		"staticVacancies",
		"静态空码（399／1407 音节域）",
		"Static vacancies (399 / 1407 inventory)",
		"靜態空碼（399／1407 音節域）",
		"vacancies",
		"observe",
	),
	row(
		"cktV61",
		"综合补全 CKT 6.1 v7",
		"CKT 6.1 v7 completion",
		"綜合補全 CKT 6.1 v7",
	),
	row(
		"cktV61CostDoubled",
		"CKT 6.1 v7 认知成本 ×2",
		"CKT 6.1 v7 cognitive costs ×2",
		"CKT 6.1 v7 認知成本 ×2",
	),
	row(
		"cktV61CostTripled",
		"CKT 6.1 v7 认知成本 ×3",
		"CKT 6.1 v7 cognitive costs ×3",
		"CKT 6.1 v7 認知成本 ×3",
	),
	row(
		"cktV61CostQuintupled",
		"CKT 6.1 v7 认知成本 ×5",
		"CKT 6.1 v7 cognitive costs ×5",
		"CKT 6.1 v7 認知成本 ×5",
	),
	row(
		"cktV52",
		"综合补全 CKT v5.2",
		"CKT v5.2 completion",
		"綜合補全 CKT v5.2",
	),
	row(
		"cktV52CostDoubled",
		"CKT v5.2 认知成本 ×2",
		"CKT v5.2 cognitive costs ×2",
		"CKT v5.2 認知成本 ×2",
	),
	row(
		"cktV52CostTripled",
		"CKT v5.2 认知成本 ×3",
		"CKT v5.2 cognitive costs ×3",
		"CKT v5.2 認知成本 ×3",
	),
	row(
		"cktV52CostQuintupled",
		"CKT v5.2 认知成本 ×5",
		"CKT v5.2 cognitive costs ×5",
		"CKT v5.2 認知成本 ×5",
	),
	row(
		"v52MotorUpperMs",
		"v5.2 加权运动耗时（ms）",
		"v5.2 weighted motor time (ms)",
		"v5.2 加權運動耗時（ms）",
		"three",
	),
	row(
		"v52CognitiveMs",
		"v5.2 加权认知耗时（ms）",
		"v5.2 weighted cognitive time (ms)",
		"v5.2 加權認知耗時（ms）",
		"three",
	),
	row(
		"v52EffectiveMs",
		"v5.2 加权有效耗时（ms）",
		"v5.2 weighted effective time (ms)",
		"v5.2 加權有效耗時（ms）",
		"three",
	),
	row(
		"v52FirstAuxRate",
		"v5.2 第一辅键率",
		"v5.2 first auxiliary rate",
		"v5.2 第一輔鍵率",
		"percent",
	),
	row(
		"v52SecondAuxRate",
		"v5.2 第二辅键率",
		"v5.2 second auxiliary rate",
		"v5.2 第二輔鍵率",
		"percent",
	),
	row(
		"v52ThirdAuxRate",
		"v5.2 第三辅键率",
		"v5.2 third auxiliary rate",
		"v5.2 第三輔鍵率",
		"percent",
	),
	row(
		"v52SelectionRate",
		"v5.2 终局选重率",
		"v5.2 terminal selection rate",
		"v5.2 終局選重率",
		"percent",
	),
	row(
		"v52MeanRejectedCandidates",
		"v5.2 平均扫描排除候选数",
		"v5.2 mean rejected candidates",
		"v5.2 平均掃描排除候選數",
	),
	row(
		"v52MeanPageActions",
		"v5.2 平均翻页次数",
		"v5.2 mean page actions",
		"v5.2 平均翻頁次數",
	),
	row(
		"v52MeanKeys",
		"v5.2 平均编码按键数",
		"v5.2 mean code keys",
		"v5.2 平均編碼按鍵數",
	),
	row(
		"v52PointOptimalDefault",
		"v5.2 单倍成本点最优（非生产辅序）",
		"v5.2 point optimum ×1 (not production)",
		"v5.2 單倍成本點最優（非生產輔序）",
	),
	row(
		"v52PointOptimalDoubled",
		"v5.2 加倍成本点最优（非生产辅序）",
		"v5.2 point optimum ×2 (not production)",
		"v5.2 加倍成本點最優（非生產輔序）",
	),
	row(
		"terminalHome",
		"v5.2 终局主键区占比",
		"v5.2 terminal home-row share",
		"v5.2 終局主鍵區占比",
		"percent",
		"max",
	),
	row(
		"terminalUpper",
		"v5.2 终局上排占比",
		"v5.2 terminal upper-row share",
		"v5.2 終局上排占比",
		"percent",
		"observe",
	),
	row(
		"terminalLower",
		"v5.2 终局下排占比",
		"v5.2 terminal lower-row share",
		"v5.2 終局下排占比",
		"percent",
		"observe",
	),
	row(
		"terminalLeftPinky",
		"v5.2 终局左小指负载",
		"v5.2 terminal left-pinky load",
		"v5.2 終局左小指負載",
		"percent",
	),
	row(
		"terminalRightPinky",
		"v5.2 终局右小指负载",
		"v5.2 terminal right-pinky load",
		"v5.2 終局右小指負載",
		"percent",
	),
	row(
		"terminalMaxFinger",
		"v5.2 终局最大单指负载",
		"v5.2 terminal maximum finger load",
		"v5.2 終局最大單指負載",
		"percent",
	),
	row(
		"terminalLeftShare",
		"v5.2 终局左手占比",
		"v5.2 terminal left-hand share",
		"v5.2 終局左手占比",
		"percent",
		"balance",
	),
	row(
		"terminalDifferentKeySameFinger",
		"v5.2 终局异键同指率",
		"v5.2 terminal different-key same-finger rate",
		"v5.2 終局異鍵同指率",
		"percent",
	),
	row(
		"terminalSameFinger",
		"v5.2 终局同指率",
		"v5.2 terminal same-finger rate",
		"v5.2 終局同指率",
		"percent",
	),
	row(
		"terminalSameHand",
		"v5.2 终局同手率",
		"v5.2 terminal same-hand rate",
		"v5.2 終局同手率",
		"percent",
	),
	row(
		"terminalAlternation",
		"v5.2 终局交替率",
		"v5.2 terminal hand alternation",
		"v5.2 終局交替率",
		"percent",
		"max",
	),
	row(
		"nativeHomeFloor",
		"带调原生四轨主键区下限",
		"Toned native four-track home-row floor",
		"帶調原生四軌主鍵區下限",
		"percent",
		"max",
	),
	row(
		"nativeLeftPinkyPeak",
		"带调原生四轨左小指峰值",
		"Toned native four-track left-pinky peak",
		"帶調原生四軌左小指峰值",
		"percent",
	),
	row(
		"nativeRightPinkyPeak",
		"带调原生四轨右小指峰值",
		"Toned native four-track right-pinky peak",
		"帶調原生四軌右小指峰值",
		"percent",
	),
	row(
		"nativeMaxFingerPeak",
		"带调原生四轨最大单指峰值",
		"Toned native four-track maximum finger peak",
		"帶調原生四軌最大單指峰值",
		"percent",
	),
	row(
		"nativeTYBPeak",
		"带调原生四轨 TYB 峰值",
		"Toned native four-track TYB peak",
		"帶調原生四軌 TYB 峰值",
		"percent",
	),
	row(
		"fourCodeCrossAffected",
		"四码五截面平均跨词长受影响率",
		"Four-code five-cut mean cross-length affected rate",
		"四碼五截面平均跨詞長受影響率",
		"percent",
	),
	row(
		"fourCodeCrossFirstChoiceLoss",
		"四码五截面平均跨词长首选损失率",
		"Four-code five-cut mean cross-length first-choice loss",
		"四碼五截面平均跨詞長首選損失率",
		"percent",
	),
];

export function latestCurrentBenchmark(): BenchmarkSnapshot | undefined {
	const report = JSON.parse(
		readFileSync(rootPath("reports/shenyun-comparison.json"), "utf8"),
	);
	const v7 = loadCurrentV7();
	validateCurrentV7(v7, report.layoutIds);
	Object.assign(report.metrics, currentV7Metrics(v7));
	synchronizeDerivedBenchmarkMetrics(report);
	return report;
}

// 旧总览的八轨汇总沿用 v4，不得混入含第三辅的 v5.2 汇总。
// 从当前逐轨原值推导，避免迁移布局后继承上一代总览的标量。
function synchronizeDerivedBenchmarkMetrics(snapshot: BenchmarkSnapshot) {
	for (const scheme of ["RC26", "OC21", "S005", "B04"]) {
		const put = (key: string, value: number) => {
			const previous = snapshot.metrics[key]?.[scheme];
			if (typeof previous !== "number" || Math.abs(previous - value) > 1e-12)
				snapshot.metrics[key][scheme] = value;
		};
		put(
			"common399CollisionExcess",
			snapshot.metrics.legalSyllables[scheme] -
				snapshot.metrics.common399UniqueCodes[scheme],
		);
		for (const field of ["selectionRate", "firstAuxRate", "secondAuxRate"])
			put(
				`aggregate${field[0].toUpperCase()}${field.slice(1)}`,
				average(snapshot.details[scheme].adaptedV4, field),
			);
	}
}

function supplementReplay(snapshot: BenchmarkSnapshot) {
	const path = rootPath("reports/current-layout-replay.json");
	if (!existsSync(path)) return;
	const replay = JSON.parse(readFileSync(path, "utf8"));
	if (replay.sourceSha256 !== snapshot.sourceSha256)
		throw new Error(
			"补充复算与 HTML 来源摘要不一致，请重新运行 replay-current-layout-benchmark.ts",
		);
	for (const [scheme, result] of Object.entries(replay.schemes) as [
		string,
		any,
	][]) {
		const modes = result.v52.modes;
		snapshot.details[scheme].v52 = modes;
		snapshot.details[scheme].v52Scores = result.v52.trackScores;
		snapshot.details[scheme].terminalErgonomics = result.ergonomics;
		snapshot.contracts[scheme].policies = { candidate: result.policies };
		snapshot.contracts[scheme].routes = result.routes;
		for (const [multiplier, key] of [
			[1, "cktV52"],
			[2, "cktV52CostDoubled"],
			[3, "cktV52CostTripled"],
			[5, "cktV52CostQuintupled"],
		] as const)
			snapshot.metrics[key][scheme] = normalizedCostScore(
				modes,
				snapshot.references.v52,
				multiplier,
			);
		if (scheme === "S005")
			for (const key of [
				"cktV52",
				"cktV52CostDoubled",
				"cktV52CostTripled",
				"cktV52CostQuintupled",
			]) {
				if (Math.abs(snapshot.metrics[key][scheme] - 10) > 1e-9)
					throw new Error("S005 补充复算与参考不一致");
				snapshot.metrics[key][scheme] = 10;
			}
		for (const [field, value] of Object.entries(result.v52.aggregate))
			snapshot.metrics[`v52${field[0].toUpperCase()}${field.slice(1)}`][
				scheme
			] = value;
		for (const [field, key] of Object.entries({
			home: "terminalHome",
			upper: "terminalUpper",
			lower: "terminalLower",
			leftPinky: "terminalLeftPinky",
			rightPinky: "terminalRightPinky",
			maxFinger: "terminalMaxFinger",
			leftShare: "terminalLeftShare",
			differentKeySameFinger: "terminalDifferentKeySameFinger",
			sameFinger: "terminalSameFinger",
			sameHand: "terminalSameHand",
			alternation: "terminalAlternation",
		}))
			snapshot.metrics[key][scheme] = result.ergonomics[field];
	}
	snapshot.version = "current-layout-benchmark-v2-complete-replay";
	snapshot.supplement = {
		file: "current-layout-replay.json",
		sha256: hash(readFileSync(path)),
		sourceHashes: replay.sourceHashes,
		scope: replay.scope,
	};
}

export function currentBenchmarkAnchor(snapshot: BenchmarkSnapshot) {
	return `current-layout-${hash(JSON.stringify(snapshot)).slice(0, 12)}`;
}

export function formatCurrentMetric(
	snapshot: BenchmarkSnapshot,
	key: string,
	scheme: string,
	format: string,
	language: BenchmarkLanguage = "zh",
): string {
	const value = snapshot.metrics[key]?.[scheme];
	if (value === null || value === undefined) {
		let label = "—";
		if (
			key.startsWith("native") &&
			scheme !== "Liandao" &&
			scheme !== "Huandao"
		)
			label = { zh: "不适用", en: "N/A", zht: "不適用" }[language];
		else if (key.startsWith("v52PointOptimal"))
			label = {
				zh: "未重选辅序",
				en: "Policy search not repeated",
				zht: "未重選輔序",
			}[language];
		return `${label}[^${language}-benchmark-missing]`;
	}
	const toned = scheme === "Liandao" || scheme === "Huandao";
	let text: string;
	if (typeof value === "string") text = value;
	else if (format === "flying" || format === "disorder")
		text = value.join(" / ");
	else if (format === "left-right")
		text = `${value.left}:${value.right} / ${(100 * value.leftShare).toFixed(3)}%`;
	else if (format === "unique" || format === "affected")
		text = `${value} / ${(100 * snapshot.metrics[format === "unique" ? "common399UniqueRate" : "common399AffectedRate"][scheme]).toFixed(3)}%`;
	else if (format === "vacancies") {
		const capacity = value + snapshot.metrics.common399UniqueCodes[scheme];
		text = `${value} / ${capacity} (${((100 * value) / capacity).toFixed(3)}%)`;
	} else if (format === "percent")
		text = `${(100 * numeric(value, key)).toFixed(3)}%`;
	else
		text = numeric(value, key).toFixed(
			format === "integer" ? 0 : format === "three" ? 3 : 6,
		);
	if (toned) text += `[^${language}-benchmark-toned]`;
	return text;
}

export function decorateCurrentValues(
	values: { scheme: string; display: string; score: number | null }[],
) {
	const valid = values.filter(
		(value) => value.score !== null && Number.isFinite(value.score),
	);
	const toned = (scheme: string) =>
		scheme === "Liandao" || scheme === "Huandao";
	const best = Math.min(...valid.map((value) => value.score!));
	const diamondPool = valid.filter((value) => value.scheme !== "B04");
	const starPool = diamondPool.filter((value) => !toned(value.scheme));
	return values.map((value) => {
		if (value.score === null || !Number.isFinite(value.score))
			return value.display;
		const rank = (pool: typeof valid) =>
			1 + pool.filter((other) => other.score! < value.score! - 1e-12).length;
		const awards = [];
		if (starPool.includes(value) && rank(starPool) <= 2)
			awards.push(rank(starPool) === 1 ? "★★" : "★");
		if (diamondPool.includes(value) && rank(diamondPool) <= 2)
			awards.push(rank(diamondPool) === 1 ? "🔷" : "🔹");
		let display = value.display;
		if (awards.length > 0) {
			const at = display.indexOf("[^");
			display =
				at >= 0
					? `**${display.slice(0, at)}**${display.slice(at)}`
					: `**${display}**`;
			display += ` ${awards.join(" ")}`;
		}
		if (Math.abs(value.score! - best) <= 1e-12) display += " 🥇";
		return display;
	});
}

export function benchmarkRankingLegend(language: BenchmarkLanguage) {
	return {
		zh: "★★／★：无调方案中除首道 B04 外的第一／第二名；🔷／🔹：除首道外可比方案的第一／第二名；🥇：所有可比有效值（含首道）的最优值。三个范围独立，并列采用竞赛排名；按未舍入原值排名，显示值相同不一定并列。记忆账本与音节域不同时不跨口径颁奖，带调值在这四行不参评；静态空码、音节域大小和上下排分布不判优。其余跨合同模型分只表示所列任务成本，不等于真人速度。详见逐项注释。",
		en: "★★/★: first/second among untoned layouts except B04. 🔷/🔹: first/second among comparable layouts except B04. 🥇: best comparable valid value including B04. Independent groups; competition ties use unrounded source values, so equal displayed values may differ. No awards across different memory ledgers or syllable inventories: toned values do not compete in those four rows. Vacancies, inventory size and upper/lower-row distributions receive no awards. Other cross-contract model scores describe task costs, not human speed. See individual notes.",
		zht: "★★／★：無調方案中除首道 B04 外的第一／第二名；🔷／🔹：除首道外可比方案的第一／第二名；🥇：所有可比有效值（含首道）的最優值。三個範圍獨立，並列採競賽排名；按未捨入原值排名，顯示值相同不一定並列。記憶帳本與音節域不同時不跨口徑頒獎，帶調值在這四行不參評；靜態空碼、音節域大小和上下排分布不判優。其餘跨合同模型分只表示所列任務成本，不等於真人速度。詳見逐項註釋。",
	}[language];
}

export function benchmarkSummaryLegend(language: BenchmarkLanguage) {
	return {
		zh: "奖牌按各行「何为好」及可比性约束标记；记忆账本与音节域不跨口径，静态空码与分布项不判优。范围、并列和指标含义见表后逐项注释。",
		en: "Awards follow each row's direction and comparability limits. Different memory ledgers and syllable inventories do not compete; vacancies and distribution-only rows receive no awards. See the legend and individual metric notes below.",
		zht: "獎牌按各行「何者為佳」及可比性約束標記；記憶帳本與音節域不跨口徑，靜態空碼與分布項不判優。範圍、並列和指標含義見表後逐項註釋。",
	}[language];
}

function rankedMetricCells(
	snapshot: BenchmarkSnapshot,
	key: string,
	format: string,
	schemes: string[],
	language: BenchmarkLanguage,
	better: string,
) {
	return decorateCurrentValues(
		schemes.map((scheme) => {
			const value = snapshot.metrics[key]?.[scheme];
			// 两种记忆账本与两种音节域不构成同一排名总体。
			const incomparableToned =
				(scheme === "Liandao" || scheme === "Huandao") &&
				[
					"M-R2",
					"common399UniqueCodes",
					"common399CollisionBuckets",
					"common399AffectedSyllables",
				].includes(key);
			let score: number | null =
				value === null ||
				value === undefined ||
				better === "Distribution only" ||
				incomparableToned
					? null
					: typeof value === "number"
						? value
						: Array.isArray(value)
							? (key === "initialDisorderAIDV" ? value.slice(2) : value).reduce(
									(a, b) => a + b,
									0,
								)
							: typeof value === "string"
								? key === "initialDisorderAIDV"
									? [...value.matchAll(/\d+/g)].reduce(
											(n, x) => n + Number(x[0]),
											0,
										)
									: Number.parseFloat(value)
								: Math.abs(value.leftShare - 0.5);
			if (score !== null && key === "common399UniqueCodes")
				score = snapshot.metrics.common399UniqueRate[scheme];
			if (score !== null && key === "common399AffectedSyllables")
				score = snapshot.metrics.common399AffectedRate[scheme];
			if (
				score !== null &&
				(better === "Higher" ||
					[
						"logicAuditFA1",
						"logicUniformityLUv1r",
						"common399UniqueCodes",
						"dailyEightScenarioMovingHand",
						"homeShareS2",
						"homeFloor20Contracts",
					].includes(key))
			)
				score = -score;
			if (score !== null && key === "terminalLeftShare")
				score = Math.abs(score - 0.5);
			return {
				scheme,
				display: formatCurrentMetric(
					snapshot,
					key,
					scheme,
					format,
					language,
				).replace(/\[\^[^\]]+-benchmark-toned\]/g, ""),
				score,
			};
		}),
	);
}

export function renderCurrentOverview(
	snapshot: BenchmarkSnapshot,
	rows: readonly BenchmarkRow[],
	language: BenchmarkLanguage,
	schemes = ["RC26", "OC21", "S005", "B04", "Liandao", "Huandao"],
	layoutLabels = currentLayoutLabels,
): string {
	schemes = orderCurrentSchemes(schemes);
	const headers = {
		zh: ["指标", "何为好"],
		en: ["Metric", "Better"],
		zht: ["指標", "何者為佳"],
	}[language];
	const allRows = [...rows, ...additionalBenchmarkRows].filter(
		([key]) => snapshot.metrics[key],
	);
	const lines = [
		table(
			[
				headers[0],
				...schemes.map(
					(scheme) =>
						layoutLabels[scheme] +
						(scheme === "Liandao" || scheme === "Huandao"
							? `[^${language}-benchmark-toned]`
							: ""),
				),
				headers[1],
			],
			allRows.map(([key, labels, better, format], index) => [
				`${labels[language]} [${index + 1}](#${metricNoteId(language, key)})`,
				...rankedMetricCells(
					snapshot,
					key,
					format,
					schemes,
					language,
					better.en,
				),
				better[language],
			]),
		),
		benchmarkRankingLegend(language),
		snapshot.metrics.cktV61
			? {
					zh: "CKT 6.1 v7 采用已修正的五轨模型（含五字以上词），按键域冻结 q；每一费用倍率下经典键道／三拼的主分均值为 10，无调布局列为形、调两成员最终主分的算术平均。首道 B04 缺少同口径 v7 数据，显示「—」。CKT 5.2 沿用原四轨及各模式归一化，两代分数不作差；方案成员值与五轨成本见 reports 的本轮新方案详细表。",
					en: "CKT 6.1 v7 uses the corrected five-track model, including words of five or more characters, with frozen capacity-specific q. The classic shape/tone pair averages 10 at each cost multiplier; untoned layout columns average the two final member scores. B04 has no matching v7 data and remains —. CKT 5.2 retains its four-track, per-mode normalization; do not subtract scores across versions. Member scores and five-track costs are listed in the latest scheme comparison in reports.",
					zht: "CKT 6.1 v7 採已修正五軌模型（含五字以上詞），依鍵域凍結 q；每個費用倍率下經典鍵道／三拼的主分均值為 10，無調布局欄為形、調兩成員最終主分的算術平均。首道 B04 缺同口徑 v7 資料，顯示「—」。CKT 5.2 沿用原四軌及各模式歸一化，不跨代作差；成員值與五軌成本見 reports 本輪新方案詳細表。",
				}[language]
			: "",
		{
			zh: "#### 本表指标注释（简体中文）",
			en: "#### Metric notes (English)",
			zht: "#### 本表指標註釋（繁體中文）",
		}[language],
		renderMetricNotes(allRows, language),
		currentBenchmarkNotes(language),
	];
	return localBenchmarkNotes(lines.filter(Boolean).join("\n\n"));
}

export function currentBenchmarkNotes(language: BenchmarkLanguage) {
	const notes = {
		zh: [
			"带调主码含声调，后置为纯形辅；无调布局列通常汇总形／调辅两成员。v5～v5.2 无调八轨、带调纯形四轨，词长权重 1:3:1:1。表中是相应任务合同的模型值，不能将跨合同差异单独归因于声韵布局；各行边界见编号注释。",
			"「—」表示未发布或缺测，「不适用」表示不存在该生产合同，「未重选辅序」表示未做该成本点的独立搜索；均不是 0，不参评。单一有效列只能说明已知值，不能证明优于缺测方案。S005 的 v5.2 参考辅序为形 12/213/24、调 12/213/23。",
			"v5.2 的具体定义见本行编号注释。报告的逐轨复合单元格以表前说明为准，不对运动／有效耗时／按键数这类复合值颁单一奖牌。",
		],
		en: [
			"Toned main codes include tone and use shape auxiliaries only; untoned layout columns usually aggregate shape/tone members. v5–v5.2 use eight untoned or four toned tracks, with 1:3:1:1 length weights. These are contract-specific model values; cross-contract differences do not isolate layout effects. See each numbered note.",
			"A dash means unpublished/missing; N/A means no such production contract; policy search not repeated means no separate search at that cost point. None is zero or eligible for awards. One available column does not establish superiority over missing layouts. S005 v5.2 uses reference policies shape 12/213/24 and tone 12/213/23.",
			"See the numbered v5.2 note for its definition. Compound report cells follow their local explanations; motor/effective time/code-key tuples receive no single award.",
		],
		zht: [
			"帶調主碼含聲調，後置為純形輔；無調布局欄通常彙總形／調輔兩成員。v5～v5.2 無調八軌、帶調純形四軌，詞長權重 1:3:1:1。表中是相應任務合同的模型值，不能將跨合同差異單獨歸因於聲韻布局；各行邊界見編號註釋。",
			"「—」表示未發布或缺測，「不適用」表示不存在該生產合同，「未重選輔序」表示未做該成本點的獨立搜尋；均不是 0，不參評。單一有效欄只能說明已知值，不能證明優於缺測方案。S005 的 v5.2 參考輔序為形 12/213/24、調 12/213/23。",
			"v5.2 的具體定義見本行編號註釋。報告的逐軌複合儲存格以表前說明為準，不對運動／有效耗時／按鍵數這類複合值頒單一獎牌。",
		],
	}[language];
	return [
		`[^${language}-benchmark-toned]: ${notes[0]}`,
		`[^${language}-benchmark-missing]: ${notes[1]}`,
		`[^${language}-benchmark-v52]: ${notes[2]}`,
	].join("\n\n");
}

export function table(headers: string[], rows: string[][]) {
	const schemeOf = (header: string) =>
		Object.keys(currentLayoutLabels).find(
			(scheme) =>
				header === currentLayoutLabels[scheme] ||
				(scheme === "Huandao" && header === "冰雪鹮道") ||
				(scheme === "Liandao" && header === "冰雪莲道"),
		);
	const indices = headers.flatMap((header, index) =>
		schemeOf(header) ? [index] : [],
	);
	const schemes = indices.map((index) => schemeOf(headers[index])!);
	if (schemes.includes("Huandao") || schemes.includes("Liandao")) {
		const order = orderCurrentSchemes(schemes).map(
			(scheme) => indices[schemes.indexOf(scheme)],
		);
		const reorder = (cells: string[]) => {
			const result = [...cells];
			indices.forEach((index, i) => {
				result[index] = cells[order[i]];
			});
			return result;
		};
		headers = reorder(headers);
		rows = rows.map(reorder);
	}
	return [
		`| ${headers.join(" | ")} |`,
		`| ${headers.map(() => "---").join(" | ")} |`,
		...rows.map((row) => `| ${row.join(" | ")} |`),
	].join("\n");
}

// README 只展示当前方案；reports 保留旧方案整组表格，按布局组合更新当前章节。
export function writeCurrentBenchmarkReport(
	rows: readonly BenchmarkRow[],
	check = false,
) {
	const snapshot = latestCurrentBenchmark();
	if (!snapshot) throw new Error("缺少当前布局快照");
	validateProductionContracts(snapshot);
	const schemes = orderCurrentSchemes(Object.keys(currentLayoutIds));
	const historical = (snapshot.comparisonHistory ?? [])
		.map((entry: any) => {
			if (hash(entry.markdown) !== entry.markdownSha256)
				throw new Error("历史方案比较正文摘要不一致");
			if (hash(JSON.stringify(entry.snapshot)) !== entry.snapshotSha256)
				throw new Error("历史方案比较数据摘要不一致");
			return renderHistoricalBenchmark(entry, rows) + "\n";
		})
		.join("");
	const output =
		historical +
		renderCurrentReport(
			snapshot,
			rows,
			schemes,
			hash(JSON.stringify(snapshot)),
		) +
		"\n";
	const path = rootPath("reports/shenyun-comparison.md");
	if (check) {
		if (output !== readFileSync(path, "utf8").replaceAll("\r\n", "\n"))
			throw new Error("当前布局比较报告需要重新生成");
	} else {
		writeFileSync(path, output);
	}
	console.log("当前布局比较报告已同步。");
}

export function renderHistoricalBenchmark(
	entry: BenchmarkSnapshot,
	rows: readonly BenchmarkRow[],
) {
	const schemes = orderCurrentSchemes(Object.keys(entry.layoutIds));
	const normalized = entry.markdown.replace(
		/\[\^zh-benchmark-(toned|missing|v52)-[a-f0-9]+\]/g,
		"[^zh-benchmark-$1]",
	);
	const overview = normalized.match(
		/### Benchmark 总览\n\n([\s\S]*?)(?=### v5\.2)/,
	);
	if (!overview) throw new Error("历史报告缺少总览区间");
	const header = overview[1]
		.split("\n")[0]
		.split("|")
		.map((cell: string) => cell.trim());
	const labels = Object.fromEntries(
		schemes.map((scheme) => [
			scheme,
			header.find((cell: string) => cell.includes(entry.layoutIds[scheme]))!,
		]),
	);
	if (Object.values(labels).some((label) => !label))
		throw new Error("历史报告缺少方案表头");
	// 原始正文、原始数值与摘要保留在 JSON；仅重渲染展示层以纠正定义及奖牌。
	const corrected = normalized.replace(
		overview[0],
		"### Benchmark 总览\n\n历史展示勘误：保留本轮布局与全部原始数值，按现行指标定义校正名称、分母、方向和奖牌；原始正文及摘要仍保存在 JSON 的 comparisonHistory。\n\n" +
			renderCurrentOverview(entry.snapshot, rows, "zh", schemes, labels) +
			"\n\n",
	);
	return localBenchmarkNotes(
		decorateReportPercentTables(corrected, schemes, entry.snapshot, labels),
	).replaceAll(
		"zh-benchmark-",
		`zh-${entry.snapshotSha256.slice(0, 12)}-benchmark-`,
	);
}

export function generateCurrentBenchmark(
	htmlPath: string,
	rows: readonly BenchmarkRow[],
) {
	const source = readFileSync(htmlPath);
	const htmlText = source.toString("utf8");
	const startTag = htmlText.indexOf('<script id="payload"');
	if (startTag < 0) throw new Error("HTML 缺少 benchmark payload");
	const contentStart = htmlText.indexOf(">", startTag) + 1;
	const contentEnd = htmlText.indexOf("</script>", contentStart);
	if (contentStart <= 0 || contentEnd < contentStart)
		throw new Error("HTML 缺少 benchmark payload");
	const payload = JSON.parse(
		gunzipSync(
			Buffer.from(htmlText.slice(contentStart, contentEnd).trim(), "base64"),
		).toString("utf8"),
	);
	const baseline = latestCurrentBenchmark();
	if (!baseline) throw new Error("缺少当前布局基准");
	const snapshot = buildCurrentBenchmark(payload, hash(source), baseline);
	supplementReplay(snapshot);
	snapshot.rankingPolicy = baseline.rankingPolicy;
	snapshot.columnOrder = orderCurrentSchemes(Object.keys(currentLayoutIds));
	Object.assign(snapshot.metrics, currentV7Metrics(loadCurrentV7()));
	validateProductionContracts(snapshot);
	writeFileSync(
		rootPath("reports/shenyun-comparison.json"),
		JSON.stringify(snapshot, null, 2) + "\n",
	);
	writeCurrentBenchmarkReport(rows);
}

export function validateProductionContracts(snapshot: BenchmarkSnapshot) {
	const expected: Record<string, string[]> = {
		RC26: ["12/12/24", "21/12/21"],
		OC21: ["12/231/23", "12/213/21"],
		Liandao: ["21/231/14"],
		Huandao: ["21/12/42"],
	};
	for (const [scheme, orders] of Object.entries(expected)) {
		const contract = snapshot.contracts[scheme];
		const policies = contract.policies?.candidate ?? {
			keytao: contract.wordAuxiliaryPolicy,
		};
		const actual = Object.values(policies).map((policy: any) =>
			[policy.word2, policy.word3, policy.word4].join("/"),
		);
		if (JSON.stringify(actual) !== JSON.stringify(orders))
			throw new Error(`${scheme} 发布辅序不一致：${actual}`);
		const semantics = contract.auxiliarySemantics ?? contract;
		if (semantics.toneDigitsByShapeMeaning !== "42310")
			throw new Error(`${scheme} 五辅语义错误`);
	}
}

export function renderCurrentReport(
	snapshot: BenchmarkSnapshot,
	rows: readonly BenchmarkRow[],
	schemes: string[],
	identity: string,
) {
	const sections = [
		`<!-- current-layout-benchmark:${identity} -->`,
		`<a id="${currentBenchmarkAnchor(snapshot)}"></a>`,
		`## 2026-12-09 新生产布局整组追加比较（CKT 5.2 与 CKT 6.1 v7）`,
		"上文保留迁移前方案的整组表格及原始数值，仅校正展示定义和奖牌；本节追加迁移后生产方案的完整比较。冰雪兰道／冰雪兰拼共用 10aaf1dda23f，冰雪鹤道／冰雪鹤拼共用 FINAL_M2_D2_CGX，冰雪莲道与冰雪鹮道分别使用现行带调布局。各列共用冻结语料及错误模型；S005 在 v5.2 使用页面归一化参考辅序，B04 为外部对照。历史原文与原始快照保存在 JSON 的 comparisonHistory，当前表仍由顶层快照生成。",
		`来源为用户指定的 a7_CKT_R11.html，基准页面 SHA-256：\`${snapshot.sourceSha256}\`。机器可读当前快照保存在 [shenyun-comparison.json](shenyun-comparison.json)，包括输入摘要、定义、参考轨、辅序与各轨原始测值；单独迁移的列以 sourcesByScheme 的页面摘要为准，其他列保留原始复算。`,
		`本节兰系全部表格采用 \`${snapshot.layoutIds.OC21}\`，对应页面 SHA-256：\`${snapshot.sourcesByScheme?.OC21?.sourceSha256 ?? snapshot.sourceSha256}\`。总览的三项八轨汇总率按当前 CKT v4 逐轨原值及 1:3:1:1 词长权重重算；v5.2 的第三辅与选重率另列，不能混用。上文 UED 表组属于历史快照。`,
		"### 布局与生产合同",
		table(
			["属性", ...schemes.map((s) => currentLayoutLabels[s])],
			[
				[
					"声调与后置辅码",
					...schemes.map((s) =>
						s === "Liandao" || s === "Huandao"
							? "主码带调＋纯形辅[^zh-benchmark-toned]"
							: "无调主码＋形／调辅系综",
					),
				],
				[
					"二／三／四字辅序（形；调）",
					...schemes.map((s) => {
						const c = snapshot.contracts[s];
						const p =
							c.policies?.candidate ??
							(c.wordAuxiliaryPolicy
								? { keytao: c.wordAuxiliaryPolicy }
								: c.policies);
						return (
							Object.values(p ?? {})
								.map((x: any) => [x.word2, x.word3, x.word4].join("/"))
								.join("；") || "未提供辅序"
						);
					}),
				],
			],
		),
		"### Benchmark 总览",
		renderCurrentOverview(snapshot, rows, "zh", schemes),
		"### v5.2 逐轨模型耗时与辅键贡献[^zh-benchmark-v52]",
		"同一行比较同词长和编码轨。带调方案没有生产调辅轨，其对应格明确标为不适用；不复制形辅轨来凑八轨。单元格为「运动 ms／有效 ms／平均编码按键」。",
		table(
			["编码轨", "词长", ...schemes.map((s) => currentLayoutLabels[s])],
			["keytao", "sanpin"].flatMap((mode) =>
				kinds.map((kind) => [
					mode === "keytao" ? "形辅" : "调辅",
					kind,
					...schemes.map((s) => {
						const t = snapshot.details[s].v52?.[mode]?.[kind];
						return t
							? `${t.motorUpperMs.toFixed(3)} / ${t.effectiveMs.toFixed(3)} / ${t.meanKeys.toFixed(6)}${s === "Liandao" || s === "Huandao" ? "[^zh-benchmark-toned]" : ""}`
							: "—[^zh-benchmark-missing]";
					}),
				]),
			),
		),
		"### v5.2 逐级辅键率与终局选重",
		"单元格为「第一辅／第二辅／第三辅／终局选重」，均为频率加权百分比。第三辅为零表示合同不存在第三辅或该语料无需第三辅，与缺测不同；不把第一辅键率当作裸码非首选率（21×26 还存在三键至四键补主码阶段）。",
		table(
			["编码轨", "词长", ...schemes.map((s) => currentLayoutLabels[s])],
			["keytao", "sanpin"].flatMap((mode) =>
				kinds.map((kind) => [
					mode === "keytao" ? "形辅" : "调辅",
					kind,
					...schemes.map((s) => {
						const t = snapshot.details[s].v52?.[mode]?.[kind];
						return t
							? [
									t.firstAuxRate,
									t.secondAuxRate,
									t.thirdAuxRate ?? 0,
									t.selectionRate,
								]
									.map((n) => `${(100 * n).toFixed(3)}%`)
									.join(" / ")
							: "—[^zh-benchmark-missing]";
					}),
				]),
			),
		),
		renderV7Details(loadCurrentV7()),
		"### CKT v4 成本分解（原列带调适配）",
		"本表继续原报告的八轨观察面；带调的 sanpin 是页面移除已内含声调重复击键后的研究适配轨，不代表新增了带调调辅生产方案。单元格为「运动 ms／第一辅率／第二辅率／终局选重率」。",
		table(
			["编码轨", "词长", ...schemes.map((s) => currentLayoutLabels[s])],
			["keytao", "sanpin"].flatMap((mode) =>
				kinds.map((kind) => [
					mode,
					kind,
					...schemes.map((s) => {
						const t = snapshot.details[s].adaptedV4[mode][kind];
						return `${t.motorUpperMs.toFixed(3)} / ${[t.firstAuxRate, t.secondAuxRate, t.selectionRate].map((n) => `${(100 * n).toFixed(3)}%`).join(" / ")}${s === "Liandao" || s === "Huandao" ? "[^zh-benchmark-toned]" : ""}`;
					}),
				]),
			),
		),
		"### 当前结果的读法",
		`日常纯双拼移动手分数可按同一 2149 击键文稿对照：FINAL_M2_D2_CGX ${snapshot.metrics.dailyEightScenarioMovingHand.RC26.toFixed(3)}、10aaf1dda23f ${snapshot.metrics.dailyEightScenarioMovingHand.OC21.toFixed(3)}、冰雪莲道 ${snapshot.metrics.dailyEightScenarioMovingHand.Liandao.toFixed(3)}、冰雪鹮道 ${snapshot.metrics.dailyEightScenarioMovingHand.Huandao.toFixed(3)}。冰雪鹮道的 v5.2 任务分数低于 FINAL_M2_D2_CGX，冰雪莲道低于 10aaf1dda23f，但这种差异同时包含主码声调信息、形辅合同和候选池贡献，不能单独归因于双拼键位更优。`,
		"模型分数不代表真人速度。当前规则的实际按键与逐场景回放见 [5500 字十二方案评测](十一场景_5500字_当前十二方案对比评测.md)；Rime 候选与性能门禁由 GitHub Actions 验证。",
	];
	// 当前各布局按相同观察面列示；缺少原始桶审计时明确留空。
	const modes = ["keytao", "sanpin"];
	const audits = snapshot.v4Audits;
	const percent = (n: number) => `${(100 * n).toFixed(3)}%`;
	const isToned = (s: string) => s === "Liandao" || s === "Huandao";
	const note = (s: string) => (isToned(s) ? "[^zh-benchmark-toned]" : "");
	const headers = [
		"编码轨",
		"词长",
		...schemes.map((s) => currentLayoutLabels[s]),
	];
	const beforeReading = sections.indexOf("### 当前结果的读法");
	sections.splice(
		beforeReading,
		0,
		"### 冻结语料加权非首选率（v4 终局两辅观察面）",
		table(
			headers,
			modes.flatMap((mode) =>
				kinds.map((kind) => [
					mode,
					kind,
					...schemes.map(
						(s) =>
							percent(
								isToned(s)
									? snapshot.details[s].adaptedV4[mode][kind].selectionRate
									: audits.weightedNonfirstRates[mode][
											kind === "character" ? "char" : kind
										][s],
							) + note(s),
					),
				]),
			),
		),
		"### 逐级辅键后的加权残余非首选率（v4）",
		"使用零／一／二辅观察面；带调列取页面适配轨的第一辅率、第二辅率和终局选重率，声调已在主码内的阶段不重复追加。v5.2 的三辅行为以上方原生逐轨表为准。",
		table(
			["编码轨", "词长", "阶段", ...schemes.map((s) => currentLayoutLabels[s])],
			modes.flatMap((mode) =>
				kinds.flatMap((kind) =>
					["afterZeroAux", "afterOneAux", "afterTwoAux"].map((stage, index) => [
						mode,
						kind,
						["零辅后", "一辅后", "二辅后"][index],
						...schemes.map(
							(s) =>
								percent(
									isToned(s)
										? snapshot.details[s].adaptedV4[mode][kind][
												["firstAuxRate", "secondAuxRate", "selectionRate"][
													index
												]
											]
										: audits.stagedResidualNonfirstRates[mode][
												kind === "character" ? "char" : kind
											][stage][s],
								) + note(s),
						),
					]),
				),
			),
		),
		"### 二／三／四字词终局碰撞桶（v4）",
		"单元格为「碰撞桶／残余条目／跨词长桶／最大桶」。带调适配包未发布该组终局桶计数，不能用四码截面的桶数代填；下面另列已发布的四码截面，继续尝试对照跨词长贡献。",
		table(
			headers,
			modes.flatMap((mode) =>
				kinds
					.filter((kind) => kind !== "character")
					.map((kind) => [
						mode,
						kind,
						...schemes.map((s) => {
							if (isToned(s)) return "—[^zh-benchmark-missing]";
							const b = audits.terminalWordCollisionBuckets[mode][kind][s];
							return [
								b.buckets,
								b.residualEntries,
								b.crossLengthBuckets,
								b.maxBucketSize,
							].join(" / ");
						}),
					]),
			),
		),
		"### 四码五截面碰撞对照",
		"按各词长 Top 500／1000／2000／5000／10000 的标准四码截面，单元格为「跨词长受影响率／首选损失率／碰撞桶／跨词长桶」。它衡量主码的跨词长贡献，不等于补辅后的终局选重率。",
		table(
			["每类词条截面", ...schemes.map((s) => currentLayoutLabels[s])],
			[500, 1000, 2000, 5000, 10000].map((cut) => [
				String(cut),
				...schemes.map((s) => {
					const c = snapshot.details[s].fourCodeCollision?.cuts?.[cut];
					return c
						? `${percent(c.crossAffectedRate)} / ${percent(c.crossFirstChoiceLossRate)} / ${c.collisionBuckets} / ${c.crossBuckets}${note(s)}`
						: "—[^zh-benchmark-missing]";
				}),
			]),
		),
	);
	return localBenchmarkNotes(
		decorateReportPercentTables(sections.join("\n\n"), schemes, snapshot),
	).replaceAll("zh-benchmark-", `zh-${identity.slice(0, 12)}-benchmark-`);
}

function decorateReportPercentTables(
	markdown: string,
	schemes: string[],
	snapshot: BenchmarkSnapshot,
	labels = currentLayoutLabels,
) {
	return markdown.replace(
		/\|[^\n]+\n\|[\s:|-]+\n(?:\|[^\n]+\n?)+/g,
		(block, offset: number) => {
			const heading = [
				...markdown.slice(0, offset).matchAll(/^### (.+)$/gm),
			].at(-1)?.[1];
			const staged = heading === "逐级辅键后的加权残余非首选率（v4）";
			if (!staged && heading !== "冻结语料加权非首选率（v4 终局两辅观察面）")
				return block;
			const lines = block.trimEnd().split("\n");
			const headers = lines[0].split("|").map((cell) => cell.trim());
			const indices = schemes.map((scheme) => headers.indexOf(labels[scheme]));
			if (indices.some((index) => index < 0)) return block;
			for (let i = 2; i < lines.length; i++) {
				const cells = lines[i].split("|").map((cell) => cell.trim());
				const mode = cells[1];
				const kind = cells[2];
				const stageIndex = staged
					? ["零辅后", "一辅后", "二辅后"].indexOf(cells[3])
					: 2;
				if (stageIndex < 0) throw new Error("报告非首选率阶段不明");
				const values = schemes.map((scheme, index) => {
					const display = cells[indices[index]]
						.replace(/\*\*|★|🔷|🔹|🥇/gu, "")
						.trim();
					const toned = scheme === "Huandao" || scheme === "Liandao";
					// 显示百分数已舍入，不能用于并列判定；读取本轮冻结原值。
					const score = toned
						? snapshot.details[scheme].adaptedV4[mode][kind][
								["firstAuxRate", "secondAuxRate", "selectionRate"][stageIndex]
							]
						: staged
							? snapshot.v4Audits.stagedResidualNonfirstRates[mode][
									kind === "character" ? "char" : kind
								][["afterZeroAux", "afterOneAux", "afterTwoAux"][stageIndex]][
									scheme
								]
							: snapshot.v4Audits.weightedNonfirstRates[mode][
									kind === "character" ? "char" : kind
								][scheme];
					return {
						scheme,
						display,
						score: numeric(score, `${heading}/${scheme}/${mode}/${kind}`),
					};
				});
				const decorated = decorateCurrentValues(values);
				indices.forEach((index, j) => {
					cells[index] = decorated[j];
				});
				lines[i] = `| ${cells.slice(1, -1).join(" | ")} |`;
			}
			return (
				"何为好：同一编码轨、词长与阶段下，频率加权非首选率越低越好；奖牌按未舍入原值计算，显示相同不一定并列。\n\n" +
				lines.join("\n") +
				(block.endsWith("\n") ? "\n" : "")
			);
		},
	);
}
