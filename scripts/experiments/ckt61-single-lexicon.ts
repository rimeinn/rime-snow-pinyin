/** Compile raw dictionary candidates, not DLL answers, for the small single-prefix tree. */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
	ALL_BENCHMARK_SCHEMES,
	type BenchmarkSchemeId,
	ckt61StandardCodes,
	singlePredictionMetadata,
} from "../lib/benchmark-schemes";
import { rootPath } from "../lib/paths";
export function buildSingleLexicon(d: any, names: string[]) {
	const id = d.id as BenchmarkSchemeId,
		schema = ALL_BENCHMARK_SCHEMES.find((x) => x.id === id)!;
	const excluded = new Set([
		...require("../data/ckt61-single-policy.json").excludedCharacters,
		...require("../data/ckt61-single-main-readings.json").excludedNonSyllabic,
	]);
	const textIds = new Map<string, number>(),
		texts: string[] = [],
		rows: any[] = [];
	const textId = (s: string) => {
		if (!textIds.has(s)) {
			textIds.set(s, texts.length);
			texts.push(s);
		}
		return textIds.get(s)!;
	};
	const source = readFileSync(rootPath("snow_pinyin.dict.yaml"), "utf8");
	const vacancySource = readFileSync(rootPath("lua/snow/vacancy.lua"), "utf8");
	const fallbackTable = vacancySource.match(
		/local fallback_syllables = \{([\s\S]*?)\n\}/,
	)?.[1];
	if (!fallbackTable) throw Error("Missing production vacancy fallback table");
	const fallback = new Set(
		[...fallbackTable.matchAll(/(?:\["([^"]+)"\]|([a-z]+))\s*=\s*true/g)].map(
			(m) => m[1] || m[2],
		),
	);
	let order = 0;
	for (const line of source.split(/\r?\n/)) {
		const [text, reading, w] = line.split("\t");
		order++;
		if (
			!reading ||
			[...text].length !== 1 ||
			text.codePointAt(0)! < 128 ||
			excluded.has(text) ||
			!Number.isFinite(Number(w))
		)
			continue;
		const routes = ckt61StandardCodes(id, text, [reading]),
			metadata = singlePredictionMetadata(id, text);
		for (const main of routes.filter((r) => r.auxiliaryLength === 0)) {
			const suffixes = [
				...new Set(
					routes
						.filter((r) => r.code.startsWith(main.code))
						.map((r) => r.code.slice(2)),
				),
			];
			const sequences = suffixes.filter(
				(s) => !suffixes.some((t) => t.length > s.length && t.startsWith(s)),
			);
			rows.push({
				text: textId(text),
				sound: [
					main.code.charCodeAt(0) - 97,
					main.code.charCodeAt(1) - 97 + 26,
				],
				reading,
				weight: Number(w),
				order,
				sequences,
				unknown: metadata.unknownShape,
				unknownStroke: metadata.unknownStroke,
				exact: metadata.exactStrokeKeys,
				literal: false,
				occupiesBucket: !fallback.has(reading.replace(/[0-9]$/, "")),
			});
		}
	}
	const syllables = [...new Set(rows.map((r) => r.reading))].sort(),
		syllableIds = new Map(syllables.map((s, i) => [s, i]));
	const entries = rows.map(({ reading, ...r }) => ({
		...r,
		reading: syllableIds.get(reading),
	}));
	const targets = [];
	for (let ti = 0; ti < d.targets.length; ti++)
		if (d.taskLengths[ti] === 1) {
			const ri = d.taskOffsets[ti],
				s = d.routeIds[ri],
				start = d.signatureOffsets[s];
			const tokens = d.tokens.slice(start, start + 2);
			if (tokens.length !== 2) throw Error("missing primary sound");
			const text = names[d.targets[ti]];
			if (!textIds.has(text)) throw Error(`missing lexical candidate ${text}`);
			targets.push([ti, textIds.get(text), ...tokens]);
		}
	const sourceHashes = Object.fromEntries(
		[
			"snow_pinyin.dict.yaml",
			"scripts/lib/benchmark-schemes.ts",
			"scripts/experiments/ckt61-single-lexicon.ts",
			"lua/snow/vacancy.lua",
			`${schema.schemaId}.schema.yaml`,
		].map((p) => [
			p,
			createHash("sha256")
				.update(readFileSync(rootPath(p)))
				.digest("hex"),
		]),
	);
	return {
		version: "single-lexical-prefix-v1",
		excludeAlphanumeric: true,
		tone: schema.auxiliaryMode === "tone",
		toneInSound: schema.auxiliaryMode === "tone" && schema.capacity === "21x21",
		texts,
		entries,
		targets,
		sourceHashes,
	};
}
