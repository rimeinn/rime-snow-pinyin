/** 根据已经验证的普通路径裁掉不可能更短的查询；只生成请求，不调用 Rime。 */
import assert from "node:assert/strict";
import {
	readFileSync,
	readdirSync,
	existsSync,
	mkdirSync,
	writeFileSync,
	rmSync,
} from "node:fs";
import { join, resolve, dirname } from "node:path";
import { pronunciationCodes } from "../lib/benchmark-schemes";
import { reviewSegmentCost } from "../lib/connector-review";
import { rootPath } from "../lib/paths";
import { assertConnectorObservationProof } from "../lib/connector-observation-proof";
const directory = resolve(
	process.argv[2] ?? "output/connector-review-complete",
);
const runtime = process.argv[3] ?? "1.17.0";
const max = Number(process.argv[4] ?? "3000");
assert(Number.isInteger(max) && max > 0);
const excludeFiles = process.argv.slice(5);
const scheduled = new Map<string, Set<string>>();
for (const file of excludeFiles) {
	const prior = JSON.parse(readFileSync(resolve(file), "utf8"));
	for (const [schema, entry] of Object.entries(prior.schemas) as Array<
		[string, any]
	>) {
		const codes = entry.runtimeCodes?.[runtime] ?? entry.codes ?? [];
		assert(Array.isArray(codes) && codes.every((q) => typeof q === "string"));
		const seen = scheduled.get(schema) ?? new Set<string>();
		for (const code of codes) seen.add(code);
		scheduled.set(schema, seen);
	}
}
const model = JSON.parse(readFileSync(join(directory, "model.json"), "utf8"));
const schemas = ["snow_hedao", "snow_hepin", "snow_huandao"];
const targets = new Set<string>(),
	frequency = new Map<string, number>();
for (const d of model.domains)
	for (const text of d.segments) {
		const chars = [...text];
		for (let i = 0; i < chars.length; i++)
			for (let n = 1; n <= 5 && i + n <= chars.length; n++) {
				const word = chars.slice(i, i + n).join("");
				targets.add(word);
				frequency.set(word, (frequency.get(word) ?? 0) + 1);
			}
	}
const states: any = {};
for (const schema of schemas)
	states[schema] = {
		facts: new Map(),
		costs: new Map(),
		targets: new Map<string, Set<string>>(),
		allowed: new Set(model.schemas[schema].codes),
	};
for (const area of [
	"samples",
	"seed-samples",
	"normal-samples",
	"partial-native",
	"partial-seed",
]) {
	const parent = join(directory, area);
	if (!existsSync(parent)) continue;
	for (const name of readdirSync(parent, { recursive: true })) {
		if (
			typeof name !== "string" ||
			!name.endsWith("observations.jsonl") ||
			name.includes("audit-")
		)
			continue;
		const file = join(parent, name);
		let mp = join(dirname(file), "manifest.json");
		if (!existsSync(mp) && dirname(file).endsWith("bulk"))
			mp = join(dirname(dirname(file)), "manifest.json");
		if (!existsSync(mp)) continue;
		const m = JSON.parse(readFileSync(mp, "utf8"));
		if (m.runtime !== runtime || m.collectionContract !== "per-key-menu-v1")
			continue;
		assertConnectorObservationProof(m);
		for (const [path, hash] of Object.entries(model.sources))
			assert.equal(m.sources[path], hash, `输入资源变化：${path}`);
		for (const line of readFileSync(file, "utf8")
			.split(/\r?\n/u)
			.filter(Boolean)) {
			const row = JSON.parse(line),
				s = states[row.schema];
			if (!s || !/^(?:[a-z]+ ?|[;/])$/u.test(row.code)) continue;
			if (s.facts.has(row.code))
				assert.deepEqual(
					row,
					s.facts.get(row.code),
					`重复采集不一致：${row.schema}/${row.code}`,
				);
			s.facts.set(row.code, row);
			if (
				row.commit &&
				targets.has(row.commit) &&
				!row.candidates.length &&
				!row.preedit
			) {
				const cost = row.code.length;
				s.costs.set(
					row.commit,
					Math.min(s.costs.get(row.commit) ?? Infinity, cost),
				);
			}
		}
	}
}
const cache = join(directory, "normal-code-targets.json");
let mapping: any;
if (existsSync(cache)) {
	const c = JSON.parse(readFileSync(cache, "utf8"));
	assert.deepEqual(c.sources, model.sources);
	mapping = c.schemas;
} else {
	for (const file of [
		"snow_pinyin.dict.yaml",
		...["base", "ext", "tencent", "user"].map(
			(name) => `snow_pinyin.${name}.dict.yaml`,
		),
	]) {
		for (const line of readFileSync(rootPath(file), "utf8").split(/\r?\n/u)) {
			const [word, reading] = line.split("\t");
			if (
				!targets.has(word) ||
				!reading ||
				!/^\p{Script=Han}{1,5}$/u.test(word)
			)
				continue;
			const rs = reading.split(" ");
			if (
				rs.length !== [...word].length ||
				!rs.every((r) => /^[a-zê]+[1-5]$/u.test(r))
			)
				continue;
			for (const schema of schemas) {
				const s = states[schema];
				for (const row of pronunciationCodes(
					model.schemas[schema].id,
					word,
					rs,
					{ singleAuxiliaryLimit: 4 },
				)) {
					if (!s.allowed.has(row.code)) continue;
					const words = s.targets.get(row.code) ?? new Set();
					words.add(word);
					s.targets.set(row.code, words);
				}
			}
		}
		console.log(`映射 ${file}`);
	}
	for (const schema of schemas) {
		const s = states[schema];
		for (const line of readFileSync(
			rootPath(`${schema}.fixed.txt`),
			"utf8",
		).split(/\r?\n/u)) {
			const [code, list] = line.split("\t"),
				word = list?.split(" ")[0];
			if (!targets.has(word) || !s.allowed.has(code)) continue;
			const words = s.targets.get(code) ?? new Set();
			words.add(word);
			s.targets.set(code, words);
		}
	}
	mapping = Object.fromEntries(
		schemas.map((schema) => [
			schema,
			Object.fromEntries(
				[...states[schema].targets].map(([q, words]: any) => [q, [...words]]),
			),
		]),
	);
	writeFileSync(
		cache,
		JSON.stringify({ sources: model.sources, schemas: mapping }) + "\n",
	);
}
const requests: any = { schemas: {} },
	proof: any = { runtime, sourceFingerprint: model.sources, schemas: {} };
const completed: string[] = [];
for (const schema of schemas) {
	const s = states[schema],
		pending: any[] = [],
		pruned: any[] = [];
	const upper = new Map<string, number | null>();
	for (const [code, words] of Object.entries(mapping[schema]) as Array<
		[string, string[]]
	>) {
		if (s.facts.has(code) && s.facts.has(code + " ")) continue;
		const unresolved = words.filter((word) => {
			if (!upper.has(word)) upper.set(word, reviewSegmentCost(word, s.costs));
			const cost = upper.get(word);
			return cost == null || cost > code.length;
		});
		if (!unresolved.length) {
			pruned.push({
				code,
				words,
				upperBounds: words.map((word) => upper.get(word)),
			});
			continue;
		}
		pending.push({
			code,
			targets: unresolved,
			single: unresolved.some((w) => [...w].length === 1),
			frequency: Math.max(...unresolved.map((w) => frequency.get(w) ?? 0)),
		});
	}
	pending.sort(
		(a, b) =>
			a.code.length - b.code.length ||
			Number(b.single) - Number(a.single) ||
			b.frequency - a.frequency ||
			a.code.localeCompare(b.code),
	);
	// 仅从本轮调度排除在途请求；它们仍属于未决项，不能因此输出完整模型。
	const held = scheduled.get(schema) ?? new Set<string>();
	const available = pending.filter((row) =>
		[row.code, row.code + " "].some((q) => !s.facts.has(q) && !held.has(q)),
	);
	const selected = available.slice(0, max),
		codes = selected
			.flatMap((row) => [row.code, row.code + " "])
			.filter((q) => !s.facts.has(q) && !held.has(q));
	for (const code of [";", "/"]) if (!s.facts.has(code)) codes.push(code);
	requests.schemas[schema] = { codes };
	proof.schemas[schema] = {
		actualFacts: s.facts.size,
		knownWords: s.costs.size,
		pending: pending.length,
		held: pending.length - available.length,
		selected,
		pruned,
	};
	if (pending.length === 0) completed.push(schema);
	console.log(
		`${schema}: 已知 ${s.costs.size} 字词；支配 ${pruned.length}，待查 ${pending.length}，本批 ${codes.length}`,
	);
}
const out = join(directory, `normal-${runtime}`);
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "requests.json"), JSON.stringify(requests) + "\n");
writeFileSync(join(out, "proof.json"), JSON.stringify(proof) + "\n");
// 新一轮缺测时不能残留上一轮标成完整的模型。
rmSync(join(out, "model.json"), { force: true });
if (completed.length) {
	const projected = structuredClone(model);
	projected.schemas = Object.fromEntries(
		completed.map((schema) => [
			schema,
			{
				...model.schemas[schema],
				codes: [...states[schema].facts.keys()]
					.filter(
						(code: any) =>
							/^[a-z]+$/u.test(code) && states[schema].facts.has(code + " "),
					)
					.sort(),
			},
		]),
	);
	projected.limits.push(
		"普通编码按已验证确认路径的组合上界逐项裁剪；仅在潜在改善查询全部完成时输出此模型，证据见 normal proof",
	);
	writeFileSync(join(out, "model.json"), JSON.stringify(projected) + "\n");
}
