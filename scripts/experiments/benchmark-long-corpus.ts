import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
	readFileSync,
	writeFileSync,
	mkdirSync,
	existsSync,
	renameSync,
} from "node:fs";
import { join, resolve } from "node:path";
import {
	buildAlternatives,
	buildBenchmarkCorpus,
} from "../generate_full_benchmark_reports";
import { exact500Articles } from "../exact_500_articles";
import { ALL_BENCHMARK_SCHEMES } from "../lib/benchmark-schemes";
import {
	optimizeBenchmarkLine,
	type BenchmarkAlternative,
} from "../lib/benchmark-paths";
import { countBenchmarkKeys } from "../lib/benchmark-key-counts";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import { rootPath } from "../lib/paths";

const [id, outputArg = "output/corpus-benchmark-current"] =
	process.argv.slice(2);
const output = resolve(outputArg);
mkdirSync(output, { recursive: true });
const mixed5500 = process.env.BENCHMARK_CORPUS === "mixed5500";
const prepared = mixed5500
	? { corpora: [] }
	: JSON.parse(
			readFileSync(
				rootPath("output/append-generalization/corpora.json"),
				"utf8",
			),
		);
const groups: Array<{ id: string; segments: string[]; hanCharacters: number }> =
	[
		{
			id: "original5500",
			hanCharacters: 5500,
			segments: [...exact500Articles, exact500Articles[9]].flatMap((a) =>
				a.lines.flatMap((line) => line.match(/\p{Script=Han}{1,80}/gu) ?? []),
			),
		},
		...prepared.corpora.map((c: any) => ({ id: c.id, ...c.sample })),
	];
if (mixed5500)
	groups.splice(
		0,
		groups.length,
		...[...exact500Articles, exact500Articles[9]].map((article, index) => ({
			id: `scene${index + 1}`,
			hanCharacters: 500,
			segments: article.lines,
		})),
	);
for (const group of groups)
	assert.equal(
		group.segments.reduce(
			(s, t) => s + (t.match(/\p{Script=Han}/gu) ?? []).length,
			0,
		),
		group.hanCharacters,
	);
const scheme = ALL_BENCHMARK_SCHEMES.find((s) => s.id === id);
const legacyNoOpt = process.env.BENCHMARK_LEGACY_NO_OPT === "1";
let alternatives: Map<string, BenchmarkAlternative[]>;
let evidence: unknown;
const started = Date.now();
if (scheme) {
	const corpus = buildBenchmarkCorpus(groups.flatMap((g) => g.segments));
	const oracle = new RimeCandidateOracle([scheme.schemaId], {
		reusePreviewConfirmation: !legacyNoOpt,
		cacheRoot: join(process.env.BENCHMARK_CACHE_BASE ?? output, "cache", id),
		compiledCacheRoot: join(
			process.env.BENCHMARK_CACHE_BASE ?? output,
			"compiled",
			id,
		),
	});
	try {
		oracle.selectSchema(scheme.schemaId);
		oracle.setOptions({
			popping: true,
			buffered: false,
			character: false,
			ascii_mode: false,
			full_shape: false,
			traditionalization: false,
		});
		let calls = 0;
		const operations: Record<string, number> = {};
		const progress = (stage: string) => {
			operations[stage] = (operations[stage] ?? 0) + 1;
			if (operations[stage] % 1000 !== 0) return;
			Bun.gc(true);
			console.log(
				JSON.stringify({
					id,
					stage,
					operations: operations[stage],
					seconds: (Date.now() - started) / 1000,
					rss: process.memoryUsage().rss,
					...oracle.cacheStats(),
				}),
			);
		};
		const boundaries = new Map<string, boolean>();
		let boundaryDifferentialChecks = 0;
		const checkpoint = join(output, `${id}-validated-alternatives.json`);
		const checkpointContract = createHash("sha256")
			.update(readFileSync(join(output, "production-inputs.json")))
			.update(
				JSON.stringify([
					id,
					oracle.cacheDirectory(),
					process.env.BENCHMARK_PHYSICAL,
					process.env.BENCHMARK_SHORTEST,
					process.env.BENCHMARK_CORPUS,
					process.env.BENCHMARK_LEGACY_NO_OPT,
				]),
			)
			.digest("hex");
		const saved = existsSync(checkpoint)
			? JSON.parse(readFileSync(checkpoint, "utf8"))
			: undefined;
		if (saved)
			assert.equal(
				saved.contract,
				checkpointContract,
				"候选检查点输入或口径变化",
			);
		const result = saved
			? {
					alternatives: new Map<string, BenchmarkAlternative[]>(
						saved.alternatives,
					),
					singleCharacterFirstChoiceAudit:
						saved.singleCharacterFirstChoiceAudit,
				}
			: buildAlternatives(
					corpus,
					scheme.id,
					(code) => {
						if (++calls % 2000 === 0) {
							Bun.gc(true);
							console.log(
								JSON.stringify({
									id,
									calls,
									seconds: (Date.now() - started) / 1000,
									...oracle.cacheStats(),
								}),
							);
						}
						return oracle.candidates(code);
					},
					(code) => {
						progress("commit");
						return oracle.committedText(code);
					},
					(input, key, word) => {
						const cacheKey = JSON.stringify([input, key, word]);
						if (boundaries.has(cacheKey)) return boundaries.get(cacheKey)!;
						progress("boundary");
						const result = oracle.boundaryMatches(
							input,
							key,
							word,
							!legacyNoOpt,
						);
						if (!legacyNoOpt && boundaryDifferentialChecks < 64) {
							assert.equal(
								result,
								oracle.boundaryMatches(input, key, word, false),
								`边界优化改变结果：${input}/${key}/${word}`,
							);
							boundaryDifferentialChecks++;
						}
						boundaries.set(cacheKey, result);
						return result;
					},
				);
		if (!saved) {
			writeFileSync(
				checkpoint + ".next",
				JSON.stringify({
					contract: checkpointContract,
					alternatives: [...result.alternatives],
					singleCharacterFirstChoiceAudit:
						result.singleCharacterFirstChoiceAudit,
				}),
			);
			renameSync(checkpoint + ".next", checkpoint);
		}
		console.log(
			JSON.stringify({
				id,
				stage: "validated-alternatives",
				restored: !!saved,
				words: result.alternatives.size,
			}),
		);
		alternatives = result.alternatives;
		// Do not infer physical selection keys from a legacy candidate slot map.
		const selectionChecks = new Map<
			string,
			ReturnType<typeof oracle.observePageSelections>
		>();
		let checkedSelections = 0,
			rejectedSelections = 0;
		for (const [word, paths] of alternatives) {
			const verified = paths.filter((path) => {
				if (!path.selectionCount) return true;
				progress("selection");
				const match = path.displayCode.match(
					/^(.*?)(?:\{PageDown\})*\[(?:Space|[0-9])\]$/u,
				);
				if (!match) {
					// A suffix shortcut may follow an already selected base word.
					const input = path.displayCode
						.replace(/[⇧?]/gu, "")
						.replace(/\{PageDown\}/gu, "\uff56")
						.replace(/\[Space\]/gu, " ")
						.replace(/\[([0-9])\]/gu, "$1");
					checkedSelections++;
					if (oracle.committedText(input) === word) return true;
					rejectedSelections++;
					return false;
				}
				const code = match[1],
					pages = (path.displayCode.match(/\{PageDown\}/gu) ?? []).length;
				const cacheKey = code + "\t" + pages;
				let outputs = selectionChecks.get(cacheKey);
				if (!outputs) {
					outputs = oracle.observePageSelections(code, pages);
					selectionChecks.set(cacheKey, outputs);
				}
				checkedSelections++;
				const selected = outputs.find((item) => item.text === word);
				if (!selected) {
					rejectedSelections++;
					return false;
				}
				path.displayCode =
					code +
					"{PageDown}".repeat(pages) +
					`[${selected.key === " " ? "Space" : selected.key}]`;
				return true;
			});
			alternatives.set(word, verified);
		}
		console.log(JSON.stringify({ id, checkedSelections, rejectedSelections }));
		if (
			process.env.BENCHMARK_SHORTEST === "1" ||
			process.env.BENCHMARK_PHYSICAL === "1"
		) {
			for (const group of groups) {
				for (const text of group.segments) {
					progress("replay");
					let path;
					try {
						path = optimizeBenchmarkLine(text, alternatives);
					} catch (error) {
						if (!String(error).includes("无法求得最优路径")) throw error;
						continue;
					}
					const input = path.tokens
						.map(
							(token) =>
								token.displayCode
									.replace(/[⇧?]/gu, "")
									.replace(/\[Space\]/gu, " ")
									.replace(/\{PageDown\}/gu, "\uff56")
									.replace(/\[([0-9])\]/gu, "$1") +
								(token.separator ? " " : ""),
						)
						.join("");
					assert.equal(
						oracle.replayCommittedText(input),
						text,
						`${scheme.schemaId}/${input}`,
					);
				}
			}
		}
		oracle.auditCachedQueries();
		evidence = {
			cache: oracle.cacheDirectory(),
			stats: oracle.cacheStats(),
			singleCharacterAudit: result.singleCharacterFirstChoiceAudit,
			checkedSelections,
			rejectedSelections,
			boundaryDifferentialChecks,
		};
	} finally {
		oracle.close();
	}
} else {
	assert.ok(id === "sbxh" || id === "flypy");
	const articles = join(output, `${id}-articles.json`),
		result = join(output, `${id}-alternatives.json`);
	writeFileSync(
		articles,
		JSON.stringify(
			groups.map((g, i) => ({
				id: i + 1,
				title: g.id,
				genre: g.id,
				lines: g.segments,
			})),
		),
	);
	process.env.BENCHMARK_ARTICLES = articles;
	process.env.BENCHMARK_ALTERNATIVES = result;
	await import(
		id === "sbxh" ? "../benchmark-sbxh-5000" : "../benchmark-flypy-5000"
	);
	const data = JSON.parse(readFileSync(result, "utf8"));
	alternatives = new Map(data.alternatives);
	evidence = { cache: data.candidateCache };
}
const records: any[] = [];
const summaries: any[] = [];
for (const group of groups) {
	const excluded: any[] = [];
	const selected: any[] = [];
	for (const [index, text] of group.segments.entries()) {
		try {
			const path = optimizeBenchmarkLine(
				text,
				alternatives,
				id === "sbxh" ? { "、": "/" } : undefined,
			);
			assert.equal(path.tokens.map((t) => t.word).join(""), text);
			const counts = countBenchmarkKeys(
				path.tokens.map((t) => t.displayCode + (t.separator ? "_" : "")),
			);
			assert.equal(counts.keys, path.keys);
			assert.equal(counts.selections, path.selectionCount);
			const row = { group: group.id, index, text, ...path, counts };
			selected.push(row);
			records.push(row);
		} catch (error) {
			if (!String(error).includes("无法求得最优路径")) throw error;
			excluded.push({ index, text, error: String(error) });
		}
	}
	summaries.push({
		group: group.id,
		requested: group.hanCharacters,
		characters: selected.reduce(
			(s, r) => s + (r.text.match(/\p{Script=Han}/gu) ?? []).length,
			0,
		),
		keys: selected.reduce((s, r) => s + r.keys, 0),
		selections: selected.reduce((s, r) => s + r.selectionCount, 0),
		excluded,
	});
}
writeFileSync(
	join(output, `${id}-paths.jsonl`),
	records.map((r) => JSON.stringify(r)).join("\n") + "\n",
);
writeFileSync(
	join(output, `${id}-paths.tsv`),
	[
		"语料\t片段\t原文\t切分\t编码（_为空格）\t键数\t选重",
		...records.map((r) =>
			[
				r.group,
				r.index + 1,
				r.text,
				r.tokens.map((t: any) => t.word).join(" | "),
				r.tokens
					.map((t: any) => t.displayCode + (t.separator ? "_" : ""))
					.join(" | "),
				r.keys,
				r.selectionCount,
			].join("\t"),
		),
	].join("\n") + "\n",
);
writeFileSync(
	join(output, `${id}-summary.json`),
	JSON.stringify(
		{
			id,
			name:
				scheme?.shortName ??
				(id === "sbxh" ? "声笔小鹤" : "小鹤音形（清风版）"),
			definition:
				(process.env.BENCHMARK_SHORTEST === "1"
					? "已枚举路径内先最少按键再最少选重"
					: "已枚举路径内先最少选重再最少按键") +
				(process.env.BENCHMARK_PHYSICAL === "1"
					? "；真实边界及末段确认"
					: "；旧静态边界") +
				(mixed5500
					? "；5500汉字及392标点；十一场景（第十篇重复计入）"
					: "；纯汉字段；标点分界且最长80字") +
				"；空词典关闭学习；缺测片段明确排除",
			sampleSha256: createHash("sha256")
				.update(JSON.stringify(groups))
				.digest("hex"),
			elapsedSeconds: (Date.now() - started) / 1000,
			evidence,
			summaries,
		},
		null,
		2,
	) + "\n",
);
console.log(`${id} 完成，${(Date.now() - started) / 1000} 秒`);
