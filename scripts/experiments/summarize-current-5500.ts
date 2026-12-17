import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ALL_BENCHMARK_SCHEMES } from "../lib/benchmark-schemes";
import { countBenchmarkKeys } from "../lib/benchmark-key-counts";
import { benchmarkReplay } from "../lib/benchmark-replay";
import { benchmarkWordStatistics } from "../lib/benchmark-word-statistics";
import { rootPath } from "../lib/paths";
import { checkExternalInputs } from "./current-5500-external-inputs";

const base = resolve(process.argv[2] ?? "output/current-5500");
checkExternalInputs(base);
const ids = [
	...ALL_BENCHMARK_SCHEMES.map((scheme) => scheme.id),
	"sbxh",
	"flypy",
];
const schemes = Object.fromEntries(
	ids.map((id) => {
		const summary = JSON.parse(
			readFileSync(join(base, `${id}-summary.json`), "utf8"),
		);
		const rows = readFileSync(join(base, `${id}-paths.jsonl`), "utf8")
			.trim()
			.split("\n")
			.map((line) => JSON.parse(line));
		assert.match(summary.definition, /5500汉字及392标点/u);
		assert.equal(summary.summaries.length, 11);
		assert.equal(
			summary.summaries.reduce((n: number, row: any) => n + row.characters, 0),
			5500,
		);
		assert.ok(summary.summaries.every((row: any) => row.excluded.length === 0));
		for (const row of rows) {
			assert.equal(
				row.tokens.map((token: any) => token.word).join(""),
				row.text,
			);
			assert.equal(
				countBenchmarkKeys(benchmarkReplay(row).map(([, code]) => code)).keys,
				row.keys,
			);
		}
		if (id !== "flypy") {
			const replay = JSON.parse(
				readFileSync(join(base, `${id}-replay-validation.json`), "utf8"),
			);
			assert.equal(replay.sourceSampleSha256, summary.sampleSha256);
			assert.equal(replay.tested, rows.length);
			assert.deepEqual(replay.failures, []);
		}
		const total = countBenchmarkKeys(
			rows.flatMap((row: any) => benchmarkReplay(row).map(([, code]) => code)),
		);
		const wordStatistics = benchmarkWordStatistics(
			rows.map((row: any) => ({
				text: row.text,
				replay: benchmarkReplay(row),
			})),
		);
		assert.equal(wordStatistics.total.hanCharacters, 5500);
		return [
			id,
			{
				...summary,
				total: { ...total, averageLength: total.keys / 5500 },
				wordStatistics,
			},
		];
	}),
);
assert.equal(
	new Set(Object.values(schemes).map((scheme: any) => scheme.sampleSha256))
		.size,
	1,
);
const input = readFileSync(join(base, "production-inputs.json"));
const report = {
	contract: "mixed-5500-physical-v1",
	sourceCommit: process.env.BENCHMARK_SOURCE_COMMIT,
	inputManifestSha256: createHash("sha256").update(input).digest("hex"),
	corpus: { hanCharacters: 5500, punctuationCharacters: 392, scenes: 11 },
	schemes,
};
writeFileSync(
	join(base, "results.json"),
	JSON.stringify(report, null, 2) + "\n",
);
writeFileSync(
	rootPath("reports/5500字_当前生产方案复测.json"),
	JSON.stringify(report, null, 2) + "\n",
);
const resources = JSON.parse(
	readFileSync(join(base, "resources.json"), "utf8"),
);
const lines = [
	"# 当前生产方案 5500 字复测",
	"",
	"固定十篇 500 字文章，并将第十篇作为独立场景再计一次，共 5500 汉字、392 标点。使用空用户词典并关闭学习；在已枚举路径内先最少选重，再最少实际按键，包含确认空格、Shift、标点及选重。不能据此宣称穷尽所有可输入路径。",
	"",
	"冰雪方案和声笔小鹤核验真实提交、后继首键边界及整行连续回放；小鹤音形（清风版）使用官方码表模型。待确认的单字 [、是／上连接和补辅入口参与枚举。新口径修正旧静态顶屏及段尾确认，不把与旧报告的全部差值归因于短码更新。",
	"",
	`原始逐键路径、候选及检查点位于本机批次 \`${base}\`；输入清单 SHA-256：\`${report.inputManifestSha256}\`。十一套 Rime 方案均另建环境独立回放通过，无排除片段。`,
	"",
	"| 方案 | 总按键 | 均键 | 空格 | Shift | 选重 |",
	"| --- | ---: | ---: | ---: | ---: | ---: |",
];
for (const id of [...ids].sort(
	(a, b) => schemes[a].total.averageLength - schemes[b].total.averageLength,
)) {
	const s = schemes[id];
	lines.push(
		`| ${s.name} | ${s.total.keys} | ${s.total.averageLength.toFixed(5)} | ${s.total.spaces} | ${s.total.shifts} | ${s.total.selections} |`,
	);
}
lines.push(
	"",
	`采集串行执行，资源采样峰值工作集 ${(resources.sampledPeakWorkerBytes / 1024 ** 3).toFixed(2)} GiB；采集墙钟累计 ${(resources.wallSeconds / 60).toFixed(2)} 分钟（不含独立回放）。实际耗时受部署、磁盘缓存和机器负载影响，不能由缓存命中数推算提速比例。`,
	"",
	"[完整统计与来源](./5500字_当前生产方案复测.json)",
	"",
);
writeFileSync(rootPath("reports/5500字_当前生产方案复测.md"), lines.join("\n"));
console.log(lines.join("\n"));
