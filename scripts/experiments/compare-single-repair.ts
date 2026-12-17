/** 同字集比较修复前后的首选覆盖；只输出八套21键声母方案，不混入旧部署结果。 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { ALL_BENCHMARK_SCHEMES } from "../lib/benchmark-schemes";
import { rootPath } from "../lib/paths";
const before = resolve(process.argv[2] ?? "output/character-8105");
const after = resolve(process.argv[3] ?? "output/single-repair-v4");
const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const gb = new Set(
	readFileSync(rootPath("scripts/data/gb2312-hanzi.tsv"), "utf8")
		.split(/\r?\n/u)
		.filter((line) => line && !line.startsWith("#"))
		.map((line) => line.split("\t")[0]),
);
const result = [];
let fingerprint: string | undefined;
for (const scheme of ALL_BENCHMARK_SCHEMES.filter((s) =>
	["21x21", "21x26"].includes(s.capacity),
)) {
	const dir = join(after, "run", scheme.schemaId);
	const audit = spawnSync(
		"bun",
		[rootPath("scripts/audit-character-conflict-probes.ts"), dir],
		{ stdio: "inherit" },
	);
	assert.equal(audit.status, 0);
	const manifest = read(join(dir, "results/manifest.json"));
	if (fingerprint) assert.equal(manifest.fingerprint, fingerprint);
	fingerprint = manifest.fingerprint;
	const old = read(join(before, "run", scheme.schemaId, "audit.json"))
		.results[0].characters;
	const current = read(join(dir, "audit.json")).results[0].characters;
	const oldMap = new Map<string, any>(old.map((row: any) => [row.text, row]));
	assert.deepEqual(
		new Set(current.map((row: any) => row.text)),
		new Set(oldMap.keys()),
	);
	const normative = current.filter((row: any) => row.rank > 0);
	assert.equal(normative.length, 8105);
	assert.equal(normative.filter((row: any) => gb.has(row.text)).length, 6638);
	const gained = current.filter(
		(row: any) => row.choice && !oldMap.get(row.text).choice,
	);
	const lost = current.filter(
		(row: any) => !row.choice && oldMap.get(row.text).choice,
	);
	const lengthChanges = normative
		.filter((row: any) => row.choice && oldMap.get(row.text).choice)
		.map((row: any) => ({
			text: row.text,
			before: oldMap.get(row.text).choice,
			after: row.choice,
			delta: row.choice.keys - oldMap.get(row.text).choice.keys,
		}))
		.filter((row: any) => row.delta !== 0);
	result.push({
		name: scheme.shortName,
		schema: scheme.schemaId,
		fingerprint,
		revision: manifest.revision,
		gained,
		lost,
		lengthChanges,
		requestedCases: ["嗯", "吋", "矽", "砲", "丶"].map((text) =>
			current.find((row: any) => row.text === text),
		),
		missing: normative.filter((row: any) => !row.choice),
		intersectionMissing: normative.filter(
			(row: any) => gb.has(row.text) && !row.choice,
		),
		oldMissing: old.filter((row: any) => row.rank > 0 && !row.choice).length,
	});
}
writeFileSync(
	join(after, "comparison.json"),
	JSON.stringify({ before, after, fingerprint, result }, null, 2) + "\n",
);
const lines = [
	"# 21×21／21×26 单字数据与排序修复复测",
	"",
	"按原固顶、简码、首选后置逐键查询，未扩展编码。未获首选不等于不可输入；真重码允许选重。清韵、四拼不纳入本轮。",
	"",
	"本轮枚举词典全部读音，包含罕见读音；结果用于核对可达性，不代表常用读音下的日常平均码长。6638 字是 GB2312 与通用规范字的交集，不能称为完整 GB2312 的 6763 字验证。",
	"",
	"| 方案 | 原8105字未获首选 | 修复后 | 6638交集未获首选 | 新获首选（含补查） | 丢失首选（含补查） | 原有首选变短／变长 |",
	"| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
	...result.map(
		(row) =>
			`| ${row.name} | ${row.oldMissing} | ${row.missing.length} | ${row.intersectionMissing.length} | ${row.gained.length} | ${row.lost.length} | ${row.lengthChanges.filter((r: any) => r.delta < 0).length}／${row.lengthChanges.filter((r: any) => r.delta > 0).length} |`,
	),
	"",
	"用户补查字的本轮首选路径（NA 只表示未找到首选）：",
	"",
	"| 方案 | 嗯（规范字） | 吋 | 矽 | 砲 | 丶 |",
	"| --- | --- | --- | --- | --- | --- |",
	...result.map(
		(row) =>
			`| ${row.name} | ${row.requestedCases.map((r: any) => r.choice?.code ?? "NA").join(" | ")} |`,
	),
	"",
	`部署指纹：\`${fingerprint}\`。逐字新增、退化、原有首选码长变化及未获首选清单见 comparison.json；原始观测在本轮 run/ 下。码长仅计输入码，不含确认键；最短仅指当前枚举并逐键核验的路径。`,
];
writeFileSync(join(after, "comparison.md"), lines.join("\n") + "\n");
console.log(lines.join("\n"));
if (result.some((row) => row.lost.length)) process.exitCode = 2;
