/** 仅消费云端候选事实；显式确认口径用于筛选，生产迁移另验顶屏与长核心。 */
import assert from "node:assert/strict";
import {
	readFileSync,
	readdirSync,
	writeFileSync,
	mkdirSync,
	existsSync,
} from "node:fs";
import { join, resolve, dirname } from "node:path";
import { assertConnectorObservationProof } from "../lib/connector-observation-proof";
import {
	reviewPools,
	reviewMenu,
	reviewFirst,
	reviewNeighbours,
	reviewBuckets,
	type ReviewSchema,
	type ReviewKey,
	type ReviewEntry,
} from "../lib/connector-review";
import {
	pronunciationCodes,
	type BenchmarkSchemeId,
} from "../lib/benchmark-schemes";

const arg = (name: string, fallback?: string) =>
	process.argv.includes(name)
		? process.argv[process.argv.indexOf(name) + 1]
		: fallback;
const directory = resolve(arg("--directory", "output/connector-review")!);
const model = JSON.parse(readFileSync(join(directory, "model.json"), "utf8"));
const samples = resolve(arg("--samples", join(directory, "samples"))!);
const runtime = arg("--runtime", "1.17.0")!;
const only = arg("--schema");
const label = arg("--label");
assert(!label || /^[a-z0-9-]+$/u.test(label), "无效分析标签");
const resultDirectory = join(
	directory,
	`analysis-${runtime}${label ? "-" + label : ""}`,
);
mkdirSync(resultDirectory, { recursive: true });
const contexts = new Map<string, Map<string, any>>();
for (const name of readdirSync(samples, { recursive: true })) {
	if (typeof name !== "string" || !name.endsWith("observations.jsonl"))
		continue;
	const file = join(samples, name),
		manifestPath = join(dirname(file), "manifest.json");
	if (!existsSync(manifestPath)) continue; // 子目录的审计原件不是完整批量结果。
	const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
	if (manifest.runtime !== runtime) continue;
	if (only && !manifest.probes.some((p: any) => p.schema === only)) continue;
	assertConnectorObservationProof(manifest);
	if (manifest.samplingOptions)
		assert.equal(
			manifest.samplingOptions.connector_mode,
			true,
			"要求启用大写连接",
		);
	assert(manifest.sessionAudit.requests > 0, "缺少独立会话交叉核验");
	assert(
		manifest.exactCodes && manifest.sourceHashFormat === "utf8-lf-sha256",
		"要求逐条采集及可核对的 LF 指纹",
	);
	for (const [name, hash] of Object.entries(model.sources))
		assert.equal(manifest.sources[name], hash, `输入已变化：${name}`);
	for (const line of readFileSync(file, "utf8")
		.split(/\r?\n/u)
		.filter(Boolean)) {
		const row = JSON.parse(line);
		if (only && row.schema !== only) continue;
		const observed = contexts.get(row.schema) ?? new Map();
		if (observed.has(row.code))
			assert.deepEqual(
				row,
				observed.get(row.code),
				`重复采集不一致：${row.schema}/${row.code}`,
			);
		observed.set(row.code, row);
		contexts.set(row.schema, observed);
	}
}
assert(contexts.size, "没有该内核的候选事实");
const targets = new Set<string>();
for (const d of model.domains)
	for (const text of d.segments) {
		const chars = [...text] as string[];
		for (let i = 0; i < chars.length; i++)
			for (let n = 1; n <= 5 && i + n <= chars.length; n++)
				targets.add(chars.slice(i, i + n).join(""));
	}
const vocabulary = [...targets],
	wordId = new Map(vocabulary.map((w, i) => [w, i]));
const encodedDomains = model.domains.map((d: any) => ({
	id: d.id,
	segments: d.segments.map((text: string) => {
		const chars = [...text],
			edges: Array<Array<[number, number]>> = Array.from(
				{ length: chars.length + 1 },
				() => [],
			);
		for (let end = 1; end <= chars.length; end++)
			for (let n = 1; n <= 5 && n <= end; n++)
				edges[end].push([
					end - n,
					wordId.get(chars.slice(end - n, end).join(""))!,
				]);
		return { text, edges };
	}),
}));
const han = (s: unknown): s is string =>
	typeof s === "string" && /^\p{Script=Han}{1,5}$/u.test(s);
const reports: any[] = [];
for (const [schema, observed] of contexts) {
	const config: ReviewSchema = model.schemas[schema];
	assert(config, schema);
	const base = new Float64Array(vocabulary.length).fill(Infinity);
	const routeInputs = new Map<string, string>();
	const add = (word: string, cost: number, input: string) => {
		const index = wordId.get(word);
		if (index === undefined) return;
		if (cost < base[index]) {
			base[index] = cost;
			routeInputs.set(word, input);
		}
	};
	for (const code of [...config.codes, ";", "/"]) {
		if (
			process.argv.includes("--calibrate-only") &&
			(!observed.has(code) || !observed.has(code + " "))
		)
			continue;
		assert(
			(observed.has(code) && observed.has(code + " ")) ||
				[";", "/"].includes(code),
			`缺普通请求：${schema}/${code}`,
		);
		const raw = observed.get(code),
			confirmed = observed.get(code + " ");
		if (han(raw?.commit) && !raw.candidates.length)
			add(raw.commit, code.length, code);
		if (han(confirmed?.commit) && !confirmed.candidates.length)
			add(confirmed.commit, code.length + 1, code + " ");
	}
	const keys = Object.keys(config.keys),
		pools = new Map(keys.map((k) => [k, reviewPools(config, k)]));
	const actualRoutes = new Map<
		string,
		Map<string, { cost: number; input: string }>
	>();
	const fallbacks = new Map<string, Array<{ word: string; pinned: boolean }>>(),
		usable = new Map<string, string[]>();
	const fallbackId = (core: string, key: string) =>
		`${key === "[" ? "single" : "any"}\t${core}`;
	const mismatches: any[] = [];
	for (const key of keys) {
		const routes = new Map<string, { cost: number; input: string }>(),
			cores: string[] = [];
		for (const core of config.coreCodes) {
			const input = core + key.toUpperCase(),
				raw = observed.get(input),
				confirmed = observed.get(input + " ");
			assert(raw && confirmed, `缺连接请求：${schema}/${input}`);
			if (raw.commit || !raw.candidates[0]?.comment.startsWith("__")) continue;
			const top = raw.candidates[0].text;
			assert.equal(confirmed.commit, top, `连接确认失败：${schema}/${input}`);
			cores.push(core);
			const menu = reviewMenu(pools.get(key)!, config.keys[key], core);
			if (menu.length) {
				const predicted = reviewFirst(menu, core, key, config)?.word;
				if (predicted !== top)
					mismatches.push({
						input,
						predicted,
						actual: top,
						menu: menu.map((e) => e.word),
					});
			}
			if (!menu.length && key === "[")
				fallbacks.set(
					fallbackId(core, key),
					raw.candidates
						.filter((c: any) => c.text.endsWith(config.keys[key].default))
						.map((c: any) => ({
							word: c.text.slice(0, -1),
							pinned: /[📌📍]/u.test(c.comment),
						}))
						.filter((r: any) => [...r.word].length === 1),
				);
			if (key === "c" && !menu.length)
				fallbacks.set(
					fallbackId(core, key),
					raw.candidates
						.filter((c: any) => c.text.endsWith(config.keys[key].default))
						.map((c: any) => ({
							word: c.text.slice(0, -1),
							pinned: /[📌📍]/u.test(c.comment),
						})),
				);
			const cost = core.length + (key === "[" ? 1 : 2) + 1;
			if (
				targets.has(top) &&
				(!routes.has(top) || routes.get(top)!.cost > cost)
			)
				routes.set(top, { cost, input: input + " " });
		}
		actualRoutes.set(key, routes);
		usable.set(key, cores);
	}
	for (const key of keys)
		for (const core of usable.get(key)!) {
			if (
				reviewMenu(pools.get(key)!, config.keys[key], core).length ||
				!fallbacks.has(fallbackId(core, key))
			)
				continue;
			const menu = fallbacks
				.get(fallbackId(core, key))!
				.map(({ word, pinned }) => ({
					word: word + config.keys[key].default,
					pinned,
					weight: 0,
					tier: 0,
					side: "post",
				}));
			const predicted = reviewFirst(menu, core, key, config, true)?.word;
			const input = core + key.toUpperCase(),
				actual = observed.get(input).candidates[0].text;
			if (predicted !== actual)
				mismatches.push({ input, predicted, actual, fallback: true });
		}
	writeFileSync(
		join(resultDirectory, `${schema}-calibration.json`),
		JSON.stringify(
			{
				mismatches: mismatches.slice(0, 100),
				count: mismatches.length,
				usable: Object.fromEntries([...usable].map(([k, v]) => [k, v.length])),
			},
			null,
			2,
		) + "\n",
	);
	assert.equal(
		mismatches.length,
		0,
		`${schema} 的模型未能复现现有菜单，停止选优`,
	);
	const minimumEntries = Number(arg("--minimum-entries", "100"));
	assert(Number.isInteger(minimumEntries) && minimumEntries > 0);
	assert(
		[...usable.values()].reduce((n, rows) => n + rows.length, 0) >=
			minimumEntries,
		`${schema} 没有足够的真实连接入口`,
	);
	if (process.argv.includes("--calibrate-only")) {
		reports.push({
			schema,
			calibrationMismatches: 0,
			usable: Object.fromEntries([...usable].map(([k, v]) => [k, v.length])),
		});
		continue;
	}
	const evaluate = (costs: Float64Array, exclusion?: Set<string>) => {
		const values: number[] = [],
			missing: any[] = [],
			used: string[] = [];
		for (const d of encodedDomains) {
			let total = 0;
			for (let i = 0; i < d.segments.length; i++) {
				const id = `${d.id}/${i}`;
				if (exclusion?.has(id)) continue;
				const s = d.segments[i],
					best = new Float64Array(s.edges.length).fill(Infinity);
				best[0] = 0;
				for (let end = 1; end < s.edges.length; end++)
					for (const [start, word] of s.edges[end])
						best[end] = Math.min(best[end], best[start] + costs[word]);
				const value = best[best.length - 1];
				if (Number.isFinite(value)) {
					total += value;
					used.push(id);
				} else missing.push({ id, text: s.text });
			}
			values.push(total);
		}
		return { values, missing, used };
	};
	const routes = new Map(actualRoutes),
		selected = structuredClone(config.keys);
	const costsWith = (
		all: Map<string, Map<string, { cost: number; input: string }>>,
	) => {
		const costs = base.slice();
		for (const entries of all.values())
			for (const [word, row] of entries) {
				const i = wordId.get(word);
				if (i !== undefined) costs[i] = Math.min(costs[i], row.cost);
			}
		return costs;
	};
	// 排除集合只由普通基线确定，不能靠连接补齐缺测字符后伪造更高覆盖率。
	const excluded = new Set<string>(
		evaluate(base).missing.map((x: any) => x.id),
	);
	if (arg("--exclude-segments")) {
		const extra: unknown = JSON.parse(
			readFileSync(resolve(arg("--exclude-segments")!), "utf8"),
		);
		assert(
			Array.isArray(extra) && extra.every((id) => typeof id === "string"),
			"排除片段必须是字符串数组",
		);
		const valid = new Set(
			encodedDomains.flatMap((d: any) =>
				d.segments.map((_: unknown, i: number) => `${d.id}/${i}`),
			),
		);
		for (const id of extra) {
			assert(valid.has(id), `未知片段：${id}`);
			excluded.add(id);
		}
	}
	const ordinary = evaluate(base, excluded).values,
		before = evaluate(costsWith(routes), excluded).values;
	const perKey: any[] = [];
	const predict = (key: string, setting: ReviewKey, core: string) => {
		const menu = reviewMenu(pools.get(key)!, setting, core);
		const fallback = !menu.length;
		const entries: ReviewEntry[] = fallback
			? (fallbacks.get(fallbackId(core, key)) ?? []).map(
					({ word, pinned }) => ({
						word: word + setting.default,
						pinned,
						weight: 0,
						tier: 0,
						side: "post",
					}),
				)
			: menu;
		return reviewFirst(entries, core, key, config, fallback)?.word;
	};
	const projected = (key: string, setting: ReviewKey) => {
		const result = new Map<string, { cost: number; input: string }>();
		for (const core of usable.get(key)!) {
			const first = predict(key, setting, core);
			if (!first || !targets.has(first)) continue;
			const cost = core.length + (key === "[" ? 1 : 2) + 1;
			if (!result.has(first) || result.get(first)!.cost > cost)
				result.set(first, { cost, input: core + key.toUpperCase() + " " });
		}
		return result;
	};
	const evaluation = arg("--evaluate-proposal")
		? JSON.parse(readFileSync(resolve(arg("--evaluate-proposal")!), "utf8"))
		: undefined;
	if (evaluation) {
		const proposal =
			evaluation.schemas?.[schema]?.proposal ??
			evaluation.schemas?.[schema] ??
			(evaluation.schema === schema ? evaluation.proposal : undefined);
		assert(proposal, `缺指定提案：${schema}`);
		assert.deepEqual(
			Object.keys(proposal).sort(),
			keys.toSorted(),
			"提案连接键不匹配",
		);
		for (const key of keys) {
			selected[key] = proposal[key];
			routes.set(key, projected(key, selected[key]));
		}
	}
	for (let pass = 0; pass < (evaluation ? 0 : 2); pass++)
		for (const key of keys) {
			const original = selected[key],
				current = evaluate(costsWith(routes), excluded).values;
			const variants = reviewNeighbours(
				original,
				[...pools.get(key)!.keys()].sort(),
				key !== "[" || process.argv.includes("--review-bracket-default"),
			);
			let winner: ReviewKey | undefined,
				winnerRoutes: Map<string, { cost: number; input: string }> | undefined,
				bestGain = 0;
			const trials: any[] = [];
			for (const variant of variants) {
				if (
					JSON.stringify([reviewBuckets(variant), variant.default]) ===
					JSON.stringify([reviewBuckets(original), original.default])
				)
					continue;
				const proposed = projected(key, variant),
					all = new Map(routes);
				all.set(key, proposed);
				const after = evaluate(costsWith(all), excluded).values,
					gains = current.map((n: number, i: number) => n - after[i]);
				const total = gains.reduce((a: number, b: number) => a + b, 0),
					worst = Math.min(...gains);
				if (total > 0)
					trials.push({
						buckets: reviewBuckets(variant),
						default: variant.default,
						total,
						worst,
						gains,
					});
				if (worst >= 0 && total > bestGain) {
					bestGain = total;
					winner = variant;
					winnerRoutes = proposed;
				}
			}
			trials.sort((a, b) => b.total - a.total);
			perKey.push({
				pass,
				key,
				before: { buckets: reviewBuckets(original), default: original.default },
				selected: winner
					? { buckets: reviewBuckets(winner), default: winner.default }
					: null,
				gain: bestGain,
				trials: trials.slice(0, 8),
			});
			if (winner && winnerRoutes) {
				selected[key] = winner;
				routes.set(key, winnerRoutes);
			}
			console.log(
				`${schema}/${key}/轮${pass + 1}：${variants.length} 个邻域，候选节省 ${bestGain} 键`,
			);
		}
	const after = evaluate(costsWith(routes), excluded).values;
	const proposal = Object.fromEntries(
		keys.map((key) => [
			key,
			{
				...selected[key],
				roles: selected[key].roles.map((r: any) => {
					const readings = model.roles.roles
						.find((v: any) => v.char === r.char)
						.readings.filter(
							(reading: string) =>
								key === "[" ||
								pronunciationCodes(config.id as BenchmarkSchemeId, r.char, [
									reading,
								]).some(
									(c) =>
										c.mainLength === 2 &&
										c.auxiliaryLength === 0 &&
										c.code[0] === key,
								),
						);
					assert(readings.length, `${schema}/${key}/${r.char} 无合格读音`);
					return { char: r.char, side: "post", readings };
				}),
			},
		]),
	);
	const planned = [...routes].flatMap(([key, rows]) =>
		[...rows].map(([word, r]) => ({ key, word, ...r })),
	);
	const changedEntries = keys
		.filter(
			(key) =>
				JSON.stringify([
					reviewBuckets(config.keys[key]),
					config.keys[key].default,
				]) !==
				JSON.stringify([reviewBuckets(selected[key]), selected[key].default]),
		)
		.flatMap((key) =>
			usable.get(key)!.flatMap((core) => {
				const input = core + key.toUpperCase(),
					before = observed.get(input).candidates[0].text,
					after = predict(key, selected[key], core);
				return before === after
					? []
					: [
							{
								input,
								before,
								after: after ?? null,
								unmodeledFallback: after === undefined,
							},
						];
			}),
		);
	const report = {
		schema,
		runtime,
		contract: "explicit-confirmation-short-core-screen-v1",
		limits: [
			...model.limits,
			"普通输入及连接均逐词显式确认，不将此结果冒充连续流净省键；顶屏边界必须另行实测",
			"19 组样本全部参与非退步门槛，5500 对照不是未见泛化成绩",
			"只做两轮贪心邻域搜索，不宣称全局最优",
			"当前生产配置与简词归属暂冻结；提案需补验长核心与重分配",
		],
		calibrationMismatches: 0,
		evaluatedProposal: !!evaluation,
		allDomainsNonRegressing: before.every(
			(n: number, i: number) => n >= after[i],
		),
		corpusSha256: model.corpusSha256,
		sessionPolicy: "isolated-per-request",
		sourceFingerprint: model.sources,
		excluded: [...excluded],
		domains: encodedDomains.map((d: any, i: number) => ({
			id: d.id,
			ordinary: ordinary[i],
			before: before[i],
			after: after[i],
			gain: before[i] - after[i],
		})),
		perKey,
		proposal,
		planned,
		changedEntries,
		ordinaryRoutes: [...routeInputs].map(([word, input]) => ({
			word,
			input,
			cost: base[wordId.get(word)!],
		})),
		currentConnectionRoutes: [...actualRoutes].flatMap(([key, rows]) =>
			[...rows].map(([word, row]) => ({ key, word, ...row })),
		),
	};
	writeFileSync(
		join(resultDirectory, `${schema}.json`),
		JSON.stringify(report, null, 2) + "\n",
	);
	reports.push({
		schema,
		domains: report.domains,
		changes: perKey.filter((k) => k.selected),
		excluded: excluded.size,
	});
	const codes = [
		...new Set([
			...planned.map((r: any) => r.input),
			...changedEntries.flatMap((row) => [row.input, row.input + " "]),
		]),
	];
	writeFileSync(
		join(resultDirectory, `${schema}-proposal-probes.json`),
		JSON.stringify({ schemas: { [schema]: { codes } } }) + "\n",
	);
}
writeFileSync(
	join(resultDirectory, "summary.json"),
	JSON.stringify(
		{ runtime, sourceFingerprint: model.sources, reports },
		null,
		2,
	) + "\n",
);
