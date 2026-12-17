// 定向更新带调说明与当前模型表，避免重写其他方案正在迁移的规则正文。
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { updateGiteeReadme } from "./generate-gitee-readme";
import {
	latestCurrentBenchmark,
	renderCurrentOverview,
} from "./lib/current-layout-benchmark";
import { updateTonedReadmeDocumentation } from "./lib/toned-readme-documentation";
import { readmeBenchmarkRows } from "./lib/readme-benchmark-rows";
import {
	readHeatmapReport,
	updateBenchmarkHeatmapReadme,
} from "./lib/benchmark-heatmaps";
import { rootPath } from "./lib/paths";
import { linkReadmeFiles, linkShenyunTerms } from "./lib/shenyun-markdown";

const path = rootPath("README.md");
const source = readFileSync(path, "utf8").replace(/\r\n/gu, "\n");
let output = updateTonedReadmeDocumentation(source);
for (const [language, caption] of [
	["zh", "指标"],
	["en", "Metric"],
	["zht", "指標"],
] as const) {
	const pattern = new RegExp(
		`^\\| ${caption} \\| 冰雪鹮道 [^\\n]+\\n[\\s\\S]*?^\\[\\^${language}-benchmark-v52\\]:[^\\n]*`,
		"gmu",
	);
	assert.equal(
		[...output.matchAll(pattern)].length,
		1,
		`${language} 当前模型表`,
	);
	output = output.replace(
		pattern,
		renderCurrentOverview(
			latestCurrentBenchmark()!,
			readmeBenchmarkRows,
			language,
		),
	);
}
output = updateBenchmarkHeatmapReadme(output, readHeatmapReport());
output = linkReadmeFiles(output, "github");
for (const language of ["zh", "en", "zht"] as const)
	output = linkShenyunTerms(output, language, "github");
if (process.argv.includes("--check"))
	assert.equal(source, output, "README 冰雪莲道内容未同步");
else writeFileSync(path, output);
updateGiteeReadme(process.argv.includes("--check"));
