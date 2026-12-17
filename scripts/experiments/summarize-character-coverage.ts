/** 汇总当前单字首选采集；8000 字与补查字分列，不把 NA 解释成输入法缺字。 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { ALL_BENCHMARK_SCHEMES } from "../lib/benchmark-schemes";
import { benchmarkCharacters } from "../lib/benchmark-characters";
import { rootPath } from "../lib/paths";

const base = resolve(
	process.argv[2] ?? "output/character-current-no-selection",
);
const read = (path: string) =>
	readFileSync(path, "utf8").replace(/^\ufeff/, "");
const json = (path: string) => JSON.parse(read(path));
const inputPath = join(base, "input.json");
const input = json(inputPath);
const normative = input.characterSet === "normative-8105";
const count = normative ? 8105 : 8000;
const frozen = benchmarkCharacters(
	read(rootPath("scripts/data/benchmark-character-frequency.tsv")),
	count,
	normative,
);
const frozenSet = new Set(frozen.map((row) => row.text));
const gbRows = read(rootPath("scripts/data/gb2312-hanzi.tsv"))
	.split(/\r?\n/u)
	.filter((line) => line && !line.startsWith("#"))
	.map((line) => {
		const [text, position, level] = line.split("\t");
		return { text, position, level: Number(level) };
	});
const gbSet = new Set(gbRows.map((row) => row.text));
assert.equal(gbSet.size, 6763);
const intersection = [...gbSet].filter((text) => frozenSet.has(text));
if (normative) assert.equal(intersection.length, 6638);
const primarySets = normative
	? [
			...(input.includeGb2312 ? [{ name: "GB2312", texts: [...gbSet] }] : []),
			{ name: "GB2312∩通用规范", texts: intersection },
			{ name: "通用规范", texts: [...frozenSet] },
			{
				name: input.includeGb2312 ? "GB2312一级" : "GB2312一级∩规范",
				texts: gbRows
					.filter(
						(row) =>
							row.level === 1 &&
							(input.includeGb2312 || frozenSet.has(row.text)),
					)
					.map((row) => row.text),
			},
			{
				name: input.includeGb2312 ? "GB2312二级" : "GB2312二级∩规范",
				texts: gbRows
					.filter(
						(row) =>
							row.level === 2 &&
							(input.includeGb2312 || frozenSet.has(row.text)),
					)
					.map((row) => row.text),
			},
		]
	: [];
assert.equal(frozenSet.size, count);
if (normative) {
	const standard = new Set(
		read(rootPath("scripts/data/tygf-pinyin.tsv"))
			.trim()
			.split(/\r?\n/u)
			.map((line) => line.split("\t")[0]),
	);
	assert.deepEqual(frozenSet, standard, "规范字集不一致");
}
const results = [];
const details = ["方案\t字\t字集\t字频序\t首选输入\t输入键数"];
const missing = ["方案\t字\t字集\t字频序"];
let common: any;
for (const scheme of ALL_BENCHMARK_SCHEMES) {
	const directory = join(base, "run", scheme.schemaId);
	const audit = spawnSync(
		"bun",
		[rootPath("scripts/audit-character-conflict-probes.ts"), directory],
		{ stdio: "inherit", cwd: rootPath() },
	);
	assert.equal(audit.status, 0);
	const manifest = json(join(directory, "results/manifest.json"));
	assert.equal(
		manifest.queryOptions.character,
		input.schemas[scheme.schemaId].options?.character === true,
	);
	if (common) {
		assert.equal(manifest.fingerprint, common.fingerprint);
		assert.equal(manifest.revision, common.revision);
		assert.deepEqual(manifest.sources, common.sources);
	} else common = manifest;
	const data = json(join(directory, "audit.json")).results[0];
	const collection = json(join(directory, "report.json"));
	assert.equal(data.found, collection.found);
	assert.equal(
		data.targets,
		Object.keys(input.schemas[scheme.schemaId].targets).length,
	);
	const byText = new Map<string, any>(
		data.characters.map((row: any) => [row.text, row]),
	);
	const observations = read(join(directory, "results/observations.jsonl"));
	// 交叉检查所有已采集编码，防止某字实际曾获首选却漏挂在自身路径下。
	for (const line of observations.trimEnd().split("\n")) {
		const row = JSON.parse(line);
		const first = row.completed
			? row.commit || row.candidates[0]?.text
			: undefined;
		if (first && byText.has(first))
			assert.ok(
				byText.get(first).choice,
				`${scheme.schemaId}/${first} 在 ${row.code} 已获首选却未计入`,
			);
	}
	assert.equal(byText.size, data.targets);
	for (const { text } of frozen)
		assert.ok(byText.has(text), `${scheme.schemaId}/${text}`);
	const cohorts = [
		...new Set([500, 1000, 1500, 2000, 3000, 4000, 5000, 6000, 8000, count]),
	].map((count) => {
		const absent = frozen
			.slice(0, count)
			.filter((row) => !byText.get(row.text).choice)
			.map((row) => row.text);
		return { count, found: count - absent.length, missing: absent };
	});
	const extras = data.characters.filter(
		(row: any) =>
			!frozenSet.has(row.text) && !(input.includeGb2312 && gbSet.has(row.text)),
	);
	const standards = primarySets.map((set) => {
		for (const text of set.texts)
			assert.ok(byText.has(text), `${scheme.schemaId}/${set.name}/${text}`);
		const missing = set.texts.filter((text) => !byText.get(text).choice);
		return {
			name: set.name,
			count: set.texts.length,
			found: set.texts.length - missing.length,
			missing,
		};
	});
	for (const row of data.characters) {
		const group =
			[
				frozenSet.has(row.text) ? `${count}字` : "",
				gbSet.has(row.text) ? "GB2312" : "",
			]
				.filter(Boolean)
				.join("+") || "表外补查";
		details.push(
			[
				scheme.shortName,
				row.text,
				group,
				row.rank,
				row.choice?.code ?? "NA",
				row.choice?.keys ?? "NA",
			].join("\t"),
		);
		if (!row.choice)
			missing.push([scheme.shortName, row.text, group, row.rank].join("\t"));
	}
	const totalFrequency = frozen.reduce((sum, row) => sum + row.frequency, 0);
	const coveredFrequency = frozen.reduce(
		(sum, row) => sum + (byText.get(row.text).choice ? row.frequency : 0),
		0,
	);
	const weightedKeys = frozen.reduce(
		(sum, row) =>
			sum + row.frequency * (byText.get(row.text).choice?.keys ?? 0),
		0,
	);
	results.push({
		name: scheme.shortName,
		schema: scheme.schemaId,
		queryOptions: manifest.queryOptions,
		observationsSha256: createHash("sha256").update(observations).digest("hex"),
		cohorts,
		standards,
		weighted: {
			totalFrequency,
			coveredFrequency,
			coverage: coveredFrequency / totalFrequency,
			meanInputKeysAmongCovered: weightedKeys / coveredFrequency,
			fullSetMeanInputKeys:
				coveredFrequency === totalFrequency
					? weightedKeys / totalFrequency
					: null,
		},
		focus: data.characters.filter((row: any) =>
			[..."嗯俩嗲欸呒耨剋尢呣扽"].includes(row.text),
		),
		extras,
	});
}
const report = {
	contract: "character-first-choice-coverage-v1",
	characterSet: input.characterSet ?? "legacy-8000",
	includeGb2312: input.includeGb2312 === true,
	gb2312SourceSha256: createHash("sha256")
		.update(readFileSync(rootPath("scripts/data/gb2312-hanzi.tsv")))
		.digest("hex"),
	revision: common.revision,
	fingerprint: common.fingerprint,
	sources: common.sources,
	inputSha256: createHash("sha256")
		.update(readFileSync(inputPath))
		.digest("hex"),
	results,
};
writeFileSync(
	join(base, "coverage.json"),
	JSON.stringify(report, null, 2) + "\n",
);
writeFileSync(join(base, "characters.tsv"), details.join("\n") + "\n");
writeFileSync(
	join(base, "missing-first-choice.tsv"),
	missing.join("\n") + "\n",
);
const lines = [
	"# 当前生产方案单字首选覆盖率",
	"",
	`生产来源提交：\`${common.revision}\`。全部方案使用同一部署指纹，逐字从空输入查询，不加载本机用户词典。`,
	"",
	"首选含直接上屏及完整输入后的第一候选，不允许翻页或数字选重。键数不含末尾确认空格；本报告评估首选覆盖率，不给出实际上屏总码长排名。NA 仅表示枚举路径中未找到首选，不能解释成输入法无法输入。无部件字额外枚举一至四位任意形辅。",
	"",
	`清韵单字模式：${input.schemas.snow_qingyun.options?.character === true ? "开启（沿用现有单字报告口径）" : "关闭（字词模式）"}；其余方案使用默认字词模式。`,
	"",
	...(normative
		? [
				"主要口径为 GB2312 与通用规范的 6638 字交集、完整通用规范 8105 字。下表填写未获首选字数，分母按真实字集成员，不按频次截取。GB2312 两级与规范的交集另列；频次前 k 字仅作为 JSON 辅助统计。" +
					(input.includeGb2312
						? "完整 GB2312 6763 字也已采集。"
						: "GB2312 全集为 6763 字，本轮未完成其中表外 125 字的实测，不以交集冒充全集。"),
				"",
				`| 方案 | ${primarySets.map((set) => `${set.name} ${set.texts.length}字`).join(" | ")} |`,
				`| --- | ${primarySets.map(() => "---:").join(" | ")} |`,
				...results.map(
					(row) =>
						`| ${row.name} | ${row.standards.map((set) => set.missing.length).join(" | ")} |`,
				),
				"",
				"GB2312 比规范字表多出的 125 字没有本轮冻结频次，完整 GB2312 不计算加权均键，也不以零频填充。以下加权表仅针对规范 8105 字。",
				"",
			]
		: []),
	`字集：${count} 字${normative ? "（完整规范字集，不按旧 common 标记过滤）" : "（旧筛选口径）"}。加权使用冻结字频，不能直接视为现代日常输入分布；条件均键仅针对有首选的字，不含确认键，不用于不同覆盖范围的排名。选重上屏尚未在本轮补证，未获首选保持待核实。`,
	"",
	`| 方案 | ${count} 字有首选 | 未找到首选 | 字频覆盖率 | 有首选字条件均键 | 表外补查首选 |`,
	"| --- | ---: | ---: | ---: | ---: | --- |",
	...results.map((row) => {
		const cohort = row.cohorts.at(-1)!;
		return `| ${row.name} | ${cohort.found} | ${cohort.missing.length} | ${(100 * row.weighted.coverage).toFixed(4)}% | ${row.weighted.meanInputKeysAmongCovered.toFixed(4)} | ${row.extras.map((extra: any) => `${extra.text}：${extra.choice?.code ?? "NA"}`).join("；")} |`;
	}),
	"",
	"冰雪一拼尚未接入当前评测器；声笔小鹤、小鹤音形未在本轮复测，不用旧数据填充。逐字结果见 characters.tsv，未找到首选清单见 missing-first-choice.tsv，各字频范围结果及来源哈希见 coverage.json。",
];
writeFileSync(join(base, "coverage.md"), lines.join("\n") + "\n");
console.log(lines.join("\n"));
