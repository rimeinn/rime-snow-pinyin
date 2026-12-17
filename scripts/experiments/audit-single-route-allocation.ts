/** 已观测候选中的路径分配潜力；不把二分图匹配当作真实排序可实现性证明。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ALL_BENCHMARK_SCHEMES } from "../lib/benchmark-schemes";
import { rootPath } from "../lib/paths";
import { physicalKeys } from "../lib/character-first-choice";
const base = resolve(process.argv[2] ?? "output/single-repair-v4");
const preserveLength = process.argv.includes("--preserve-length");
const outputStem = preserveLength
	? "route-allocation-preserve-length"
	: "route-allocation";
const read = (path: string) => readFileSync(path, "utf8");
const json = (path: string) => JSON.parse(read(path));
const input = json(join(base, "input.json"));
const diagnostics = json(join(base, "missing-route-audit.json"));
const frequency = new Map(
	read(rootPath("scripts/data/benchmark-character-frequency.tsv"))
		.split(/\r?\n/)
		.filter((line) => line && !line.startsWith("#"))
		.map((line) => {
			const [text, count, reading] = line.split("\t");
			return [text, { count: Number(count), reading }];
		}),
);
const shapes = new Map(
	read(rootPath("snow_landao_chaifen.dict.yaml"))
		.split(/\r?\n/)
		.filter((line) => line.includes("\t"))
		.map((line) => line.split("\t")),
);
const readings = new Map<string, string[]>();
for (const line of read(rootPath("snow_pinyin.dict.yaml")).split(/\r?\n/)) {
	const [text, reading] = line.split("\t");
	if (!reading || !/^\p{Script=Han}$/u.test(text)) continue;
	readings.set(text, [...(readings.get(text) ?? []), reading]);
}
const result = [];
const exportEdges = process.argv.includes("--export-edges");
for (const scheme of ALL_BENCHMARK_SCHEMES.filter(
	(s) => ["21x21", "21x26"].includes(s.capacity) && s.auxiliaryMode === "shape",
)) {
	const directory = join(base, "run", scheme.schemaId);
	const rows = json(join(directory, "audit.json")).results[0].characters;
	const manifest = json(join(directory, "results/manifest.json"));
	for (const name of [
		"snow_pinyin.dict.yaml",
		"snow_landao_chaifen.dict.yaml",
		scheme.fixedFile,
	]) {
		assert.equal(
			createHash("sha256")
				.update(read(rootPath(name)).replaceAll("\r\n", "\n"))
				.digest("hex"),
			manifest.sources[name],
			`数据已变化，不能与旧观测混用：${name}`,
		);
	}
	const observed = new Map<string, any>(
		read(join(directory, "results/observations.jsonl"))
			.trim()
			.split("\n")
			.map((line) => {
				const row = JSON.parse(line);
				return [row.code, row];
			}),
	);
	const fixed = new Map(
		read(rootPath(scheme.fixedFile))
			.split(/\r?\n/)
			.filter((line) => line.includes("\t"))
			.map((line) => {
				const [code, words] = line.split("\t");
				return [code, words.split(" ")[0]];
			}),
	);
	const edges = new Map<string, string[]>();
	const owner = new Map<string, string>();
	const assigned = new Map<string, string>();
	for (const row of rows) {
		const codes = new Set<string>();
		if (row.choice) {
			assert.ok(!owner.has(row.choice.code));
			owner.set(row.choice.code, row.text);
			assigned.set(row.text, row.choice.code);
			codes.add(row.choice.code);
		}
		for (const route of input.schemas[scheme.schemaId].targets[row.text]
			.routes) {
			for (let n = 1; n <= route.length; n++) {
				const code = route.slice(0, n),
					o = observed.get(code);
				if (!o) break;
				if (
					preserveLength &&
					row.choice &&
					physicalKeys(code) > row.choice.keys
				)
					break;
				if (o.commit) {
					if (o.completed && o.commit === row.text) codes.add(code);
					break;
				}
				// 不重新分配已固顶首位、词语首位；只用当前已证实存在的候选。
				if (
					!o.completed ||
					(fixed.has(code) && fixed.get(code) !== row.text) ||
					[...(o.candidates[0]?.text ?? "")].length !== 1
				)
					continue;
				if (o.candidates.some((c: any) => c.text === row.text)) codes.add(code);
			}
		}
		edges.set(row.text, [...codes]);
	}
	const augment = (text: string, seen: Set<string>): boolean => {
		for (const code of edges.get(text) ?? []) {
			if (seen.has(code)) continue;
			seen.add(code);
			const incumbent = owner.get(code);
			if (!incumbent || augment(incumbent, seen)) {
				owner.set(code, text);
				assigned.set(text, code);
				return true;
			}
		}
		return false;
	};
	const missing = rows.filter((r: any) => r.rank > 0 && !r.choice);
	const witnesses = [];
	for (const row of missing) {
		const before = new Map(assigned);
		if (augment(row.text, new Set()))
			witnesses.push({
				text: row.text,
				changes: [...assigned]
					.filter(([text, code]) => before.get(text) !== code)
					.map(([text, code]) => ({
						text,
						before: before.get(text) ?? null,
						after: code,
					})),
			});
	}
	const characters = diagnostics.results
		.find((s: any) => s.scheme === scheme.schemaId)
		.characters.map((row: any) => ({
			...row,
			primaryReading: frequency.get(row.text)?.reading,
			frequency: frequency.get(row.text)?.count,
			dictionaryReadings: readings.get(row.text),
			decomposition: shapes.get(row.text) ?? null,
			hasTerminalWithoutEnumeratedCollision: row.terminal.some(
				(r: any) => r.sameCodeCharacters.length === 0,
			),
			terminalTargetVisible: row.terminal.some((r: any) =>
				r.prefixes.at(-1)?.candidates?.includes(row.text),
			),
			graphAssigned: assigned.get(row.text) ?? null,
		}));
	const displaced = rows
		.filter((r: any) => r.choice && assigned.get(r.text) !== r.choice.code)
		.map((r: any) => ({
			text: r.text,
			before: r.choice.code,
			after: assigned.get(r.text),
		}));
	assert.equal(new Set(assigned.values()).size, assigned.size);
	assert.ok(
		rows.filter((r: any) => r.choice).every((r: any) => assigned.has(r.text)),
	);
	if (preserveLength)
		assert.ok(
			rows
				.filter((r: any) => r.choice)
				.every(
					(r: any) => physicalKeys(assigned.get(r.text)!) <= r.choice.keys,
				),
		);
	result.push({
		...(exportEdges ? { edges: Object.fromEntries(edges) } : {}),
		name: scheme.shortName,
		schema: scheme.schemaId,
		fingerprint: manifest.fingerprint,
		missing: missing.length,
		graphRecovered: witnesses.length,
		graphRemaining: missing.length - witnesses.length,
		characters,
		witnesses,
		displaced,
	});
}
const note =
	(preserveLength
		? "本轮额外约束：已有首选字的分配路径物理键数不得增加。"
		: "") +
	"路径分配只使用已观测候选，保留已有首选字的可分配性；不跨固顶或词语首位。观测仅首页，未找到分配不证明无解；找到分配也不证明生产首选后置、动态学习和固定全局排序能实现。全部读音包含罕见读音。不得把图分配结果计入实测覆盖。";
writeFileSync(
	join(base, `${outputStem}.json`),
	JSON.stringify({ note, result }, null, 2) + "\n",
);
const summary = [
	"# 五个道系列剩余单字路径审计",
	"",
	note,
	"",
	"| 方案 | 实测未获首选 | 已观测候选图可增加分配 | 图分配后仍未分配 | 缺部件记录 |",
	"| --- | ---: | ---: | ---: | ---: |",
	...result.map(
		(r) =>
			`| ${r.name} | ${r.missing} | ${r.graphRecovered} | ${r.graphRemaining} | ${r.characters.filter((c: any) => !c.decomposition).length} |`,
	),
	"",
	"逐字主读音取冻结字频表，未宣称为唯一规范读音。逐条末码及同码字、各前缀首选、固定槽和候选保存在 JSON；TSV 提供便于筛选的逐字摘要。" +
		(preserveLength
			? "本轮禁止已有首选字增加物理键数，但仍可能改变读音路径。"
			: "图分配可能让高频字改走更长或罕见读音路径。") +
		"图分配不作为未经实测的生产优化建议。",
	"",
	"## 路径分配实例",
	"",
	...result.flatMap((r) => [
		...r.witnesses
			.slice(0, 3)
			.map(
				(w: any) =>
					`- ${r.name}「${w.text}」：${w.changes.map((c: any) => `${c.text} ${c.before ?? "无"} → ${c.after}`).join("；")}。`,
			),
	]),
	"",
];
writeFileSync(join(base, `${outputStem}.md`), summary.join("\n"));
const tsv = [
	"方案\t字\t字频表主读音\t词典全部读音\t部件记录\t末码及枚举同码字\t各前缀首选\t图分配路径（非实测）",
];
for (const r of result)
	for (const c of r.characters)
		tsv.push(
			[
				r.name,
				c.text,
				c.primaryReading,
				c.dictionaryReadings.join(" "),
				c.decomposition ?? "NA",
				c.terminal
					.map(
						(t: any) =>
							`${t.code}:${t.sameCodeCharacters.join("/") || "无枚举同码"}`,
					)
					.join("；"),
				c.terminal
					.map((t: any) =>
						t.prefixes
							.map(
								(p: any) =>
									`${p.code}:${p.commit || p.candidates?.[0] || "NA"}`,
							)
							.join(" → "),
					)
					.join("；"),
				c.graphAssigned ?? "NA",
			].join("\t"),
		);
writeFileSync(join(base, `${outputStem}.tsv`), tsv.join("\n") + "\n");
console.log(note);
for (const row of result)
	console.log(
		JSON.stringify({
			schema: row.schema,
			missing: row.missing,
			graphRecovered: row.graphRecovered,
			graphRemaining: row.graphRemaining,
			noShape: row.characters.filter((c: any) => !c.decomposition).length,
			noCollisionRoute: row.characters
				.filter((c: any) => c.hasTerminalWithoutEnumeratedCollision)
				.map((c: any) => c.text),
		}),
	);
