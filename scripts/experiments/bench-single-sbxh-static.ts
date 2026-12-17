import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { rootPath } from "../lib/paths";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import { physicalKeys } from "../lib/character-first-choice";
import {
	bestSingleRoutes,
	preferredSingleRoutes,
} from "../lib/single-route-cost";
import { sbxhIsPoppable, sbxhSupplementalStrokes } from "../lib/sbxh-benchmark";
import {
	reusableSingleObservation,
	singleObservationBudget,
} from "../lib/single-observation-cache";
import {
	singleArgument,
	singleSample,
	singleBenchmarkCharacters,
} from "../lib/single-benchmark-input";
import { withReadOnlySbxhSource } from "../lib/sbxh-benchmark-source";
function main(sourceDirectory: string) {
	const referenceCache = process.argv.includes("--reference-cache");
	const schema = "sbxh",
		scheme = { id: "sbxh", shortName: "声笔小鹤" };
	const planArg = "-",
		plan: any = null,
		planPath: string | null = null;
	const allocationOptions = {
		ascii_mode: false,
		full_shape: false,
		traditionalization: false,
	};
	const json = (p: string) => JSON.parse(readFileSync(p, "utf8"));
	const audit = singleSample(singleBenchmarkCharacters());
	const output = resolve(
		singleArgument("--output-dir") ?? "output/single-bench-static/sbxh",
	);
	mkdirSync(output, { recursive: true });
	const words = audit.filter((r: any) => r.rank > 0).map((r: any) => r.text);
	const input = {
		targets: Object.fromEntries(
			words.map((w: string) => [w, { routes: [] as string[] }]),
		),
	};
	const add = (text: string, code: string) => {
		if (
			input.targets[text] &&
			code &&
			!input.targets[text].routes.includes(code)
		)
			input.targets[text].routes.push(code);
	};
	const reverse = new RimeCandidateOracle(["sbxh_reverse_benchmark"], {
		externalSbxhDirectory: sourceDirectory,
		externalSbxhReverseWords: words,
		cacheRoot: join(output, "reverse-cache"),
		compiledCacheRoot: singleArgument("--compiled-cache-root")
			? join(singleArgument("--compiled-cache-root")!, "reverse")
			: undefined,
	});
	const strokes = new Map(
		readFileSync(join(sourceDirectory, "lua/sbxlm/strokes.txt"), "utf8")
			.split(/\r?\n/)
			.map((l) => l.split("\t") as [string, string]),
	);
	try {
		reverse.selectSchema("sbxh_reverse_benchmark");
		for (const [i, text] of words.entries())
			for (const code of reverse.candidates(`w${i.toString(36)}`)) {
				if (!/^[a-z]{4}$/.test(code)) continue;
				add(text, code);
				let extended = code;
				for (const stroke of sbxhSupplementalStrokes([
					strokes.get(text) ?? "",
				])) {
					extended += stroke;
					add(text, extended);
				}
			}
	} finally {
		reverse.close();
	}
	for (const line of readFileSync(
		join(sourceDirectory, "sbxh.dict.yaml"),
		"utf8",
	).split(/\r?\n/)) {
		const [text, code] = line.split("\t");
		if (text && code) {
			add(text, code);
			add(text, code.replaceAll("'", ""));
		}
	}
	writeFileSync(join(output, "routes.json"), JSON.stringify(input) + "\n");
	const gb = new Set(
		readFileSync(rootPath("scripts/data/gb2312-hanzi.tsv"), "utf8")
			.split(/\r?\n/)
			.filter((l) => l && !l.startsWith("#"))
			.map((l) => l.split("\t")[0]),
	);
	const freq = new Map(
		readFileSync(
			rootPath("scripts/data/benchmark-character-frequency.tsv"),
			"utf8",
		)
			.split(/\r?\n/)
			.filter((l) => l && !l.startsWith("#"))
			.map((l) => {
				const [text, count, reading] = l.split("\t");
				return [text, { count: Number(count), reading }];
			}),
	);
	const oracle = new RimeCandidateOracle([schema], {
		externalSbxhDirectory: sourceDirectory,
		cacheRoot: join(output, "cache"),
		compiledCacheRoot: singleArgument("--compiled-cache-root")
			? join(singleArgument("--compiled-cache-root")!, "main")
			: undefined,
	});
	const users = new Map<string, number>();
	for (const row of audit) {
		const prefixes = new Set<string>();
		for (const route of input.targets[row.text].routes)
			for (let n = 1; n <= route.length; n++) prefixes.add(route.slice(0, n));
		for (const prefix of prefixes)
			users.set(prefix, (users.get(prefix) ?? 0) + 1);
	}
	const observed = new Map<string, any>();
	let executions = 0;
	function observe(code: string, budget: number, target: string) {
		const cached = observed.get(code);
		if (reusableSingleObservation(cached, budget, referenceCache, target))
			return cached.result;
		executions++;
		const queryBudget = singleObservationBudget(
			budget,
			physicalKeys(code),
			(users.get(code) ?? 0) > 1,
			referenceCache,
		);
		const result = oracle.observePages(code, queryBudget);
		for (const page of result.pages)
			(page as any).selections = oracle.observePageSelections(code, page.page);
		observed.set(code, { budget: queryBudget, result });
		return result;
	}
	const rows: any[] = [];
	let queryStartedAt = 0;
	try {
		oracle.selectSchema(schema);
		oracle.setOptions({
			...allocationOptions,
			character: false,
		});
		queryStartedAt = performance.now();
		for (const row of audit.filter((r: any) => r.rank > 0)) {
			const codes = new Set<string>();
			for (const route of input.targets[row.text].routes)
				for (let n = 1; n <= route.length; n++) codes.add(route.slice(0, n));
			const routes: any[] = [];
			let best: ReturnType<typeof bestSingleRoutes<any>> = {
				encoding: null,
				stream: null,
			};
			for (const code of [...codes].sort(
				(a, b) => physicalKeys(a) - physicalKeys(b) || a.localeCompare(b),
			)) {
				const encodingKeys = physicalKeys(code);
				const bound = Math.max(
					best.encoding?.keys ?? 12,
					best.stream?.keys ?? 13,
				);
				const preferred = preferredSingleRoutes(routes);
				const firstBound = preferred.selectionFallback
					? Infinity
					: Math.max(
							preferred.preferred.encoding?.keys ?? Infinity,
							preferred.preferred.stream?.keys ?? Infinity,
						);
				if (encodingKeys > Math.max(bound, firstBound)) break;
				const result = observe(
					code,
					Math.max(0, bound - encodingKeys),
					row.text,
				);
				if (!result.completed) continue;
				if (result.commit === row.text)
					routes.push({
						code,
						encodingKeys,
						pageKeys: 0,
						selectionKeys: 0,
						canPop: sbxhIsPoppable(code),
						directCommit: true,
					});
				if (!result.commit)
					for (const page of result.pages) {
						for (const [slot, selected] of (
							(page as any).selections as { key: string; text: string }[]
						).entries()) {
							const text = selected.text;
							if (text !== row.text) continue;
							routes.push({
								code,
								encodingKeys,
								pageKeys: page.page,
								selectionKeys: page.page === 0 && selected.key === " " ? 0 : 1,
								canPop:
									page.page === 0 &&
									selected.key === " " &&
									sbxhIsPoppable(code),
								pageSize: page.pageSize,
								slot,
								selectKeys: page.selectKeys,
								selectionKey: selected.key,
							});
						}
					}
				best = bestSingleRoutes(routes);
			}
			const choice = preferredSingleRoutes(routes);
			const f = freq.get(row.text);
			assert.ok(f);
			rows.push({
				text: row.text,
				rank: row.rank,
				frequency: f.count,
				frequencyReading: f.reading,
				gbIntersection: gb.has(row.text),
				best: choice.preferred,
				globalBest: choice.global,
				selectionFallback: choice.selectionFallback,
			});
			if (rows.length % 1000 === 0) {
				console.log(`${schema}: ${rows.length}/8105，实际查询 ${executions}`);
				writeFileSync(
					join(output, "progress.json"),
					JSON.stringify({ schema, processed: rows.length, executions }) + "\n",
				);
			}
		}
		const stats = (selected: any[]) =>
			Object.fromEntries(
				["encoding", "stream"].map((track) => {
					const covered = selected.filter((r) => r.best[track]);
					const frequency = covered.reduce((s, r) => s + r.frequency, 0);
					return [
						track,
						{
							total: selected.length,
							covered: covered.length,
							missing: selected
								.filter((r) => !r.best[track])
								.map((r) => r.text),
							mean:
								covered.reduce((s, r) => s + r.best[track].keys, 0) /
								covered.length,
							weightedMean:
								covered.reduce(
									(s, r) => s + r.frequency * r.best[track].keys,
									0,
								) / frequency,
							coveredFrequency: frequency,
							totalFrequency: selected.reduce((s, r) => s + r.frequency, 0),
						},
					];
				}),
			);
		const queryMs = performance.now() - queryStartedAt;
		assert.equal(rows.length, audit.length);
		if (!singleArgument("--sample")) {
			assert.equal(rows.length, 8105);
			assert.equal(rows.filter((r) => r.gbIntersection).length, 6638);
		}
		const report = {
			schema,
			name: scheme.shortName,
			variant: plan ? "isolated-allocation" : "production",
			contract:
				"static-single-v2-first-choice-priority: both tracks include selection and page keys; stream adds one space iff not poppable; first-choice routes preferred; selection fallback only if absent; global optimum separate; initial search bound 12 encoding / 13 stream keys, unresolved characters explicitly reported",
			options: { ...allocationOptions, character: false },
			fingerprint: oracle.cacheDirectory().split(/[\\/]/).at(-1),
			runtimeDll: oracle.runtimeDll,
			runtimeDllSha256: createHash("sha256")
				.update(readFileSync(oracle.runtimeDll))
				.digest("hex"),
			planSha256:
				planArg && plan
					? createHash("sha256").update(readFileSync(planPath!)).digest("hex")
					: null,
			executions,
			queryMs,
			cacheStrategy: referenceCache
				? "reference"
				: "target-pages-and-one-page-prefetch",
			observedCodes: observed.size,
			selectionFallbackCount: rows.filter((r: any) => r.selectionFallback)
				.length,
			sets: {
				globalNormative: stats(
					rows.map((r: any) => ({ ...r, best: r.globalBest })),
				),
				globalGbIntersection: stats(
					rows
						.filter((r: any) => r.gbIntersection)
						.map((r: any) => ({ ...r, best: r.globalBest })),
				),
				normative: stats(rows),
				gbIntersection: stats(rows.filter((r) => r.gbIntersection)),
			},
			rows,
		};
		writeFileSync(
			join(output, "bench.json"),
			JSON.stringify(report, null, 2) + "\n",
		);
		writeFileSync(
			join(output, "observations.jsonl"),
			[...observed]
				.map(([code, r]) => JSON.stringify({ code, ...r }))
				.join("\n") + "\n",
		);
		console.log(JSON.stringify({ schema, sets: report.sets }));
	} finally {
		oracle.close();
	}
}
withReadOnlySbxhSource(
	resolve(
		singleArgument("--source-dir") ?? join(process.env.APPDATA ?? "", "Rime"),
	),
	main,
);
