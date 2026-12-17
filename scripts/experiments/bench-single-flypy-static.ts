import {
	singleBenchmarkCharacters,
	singleSample,
} from "../lib/single-benchmark-input";
import { preferredSingleRoutes } from "../lib/single-route-cost";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import {
	type FlypyRankedCode,
	parseFlypyCodetable,
	parseFlypyWdatDump,
	rankFlypyEntries,
	selectFlypyCacheId,
} from "../lib/flypy-benchmark";
import { ROOT } from "../lib/paths";
import assert from "node:assert/strict";

function argument(name: string): string | undefined {
	const index = process.argv.indexOf(name);
	return index >= 0 ? process.argv[index + 1] : undefined;
}

const knownSourceDirectories = [
	"C:\\Program Files\\WindInput\\data_custom",
	"F:\\Input_method\\清风小鹤便携版v1.26.7a\\WindInput\\data_custom",
	join(process.env.LOCALAPPDATA ?? "", "WindInput", "data_custom"),
];
const explicitCacheId = argument("--cache-id");
const sourceDirectory = resolve(
	argument("--source-dir") ??
		knownSourceDirectories.find((value) =>
			existsSync(join(value, "schemas", "flypy.schema.toml")),
		) ??
		"",
);
const wdatDump = resolve(
	argument("--wdat-dump") ??
		"D:\\C2D\\Temp\\WindInput-v0.130.1\\wind_input\\target\\release\\examples\\wdat_dump.exe",
);
const configText = readFileSync(join(sourceDirectory, "config.toml"), "utf8");
assert.match(
	configText,
	/^per_page\s*=\s*5\s*$/m,
	"小鹤页大小发生变化，需要重新核对选重口径",
);
const schemaPath = join(sourceDirectory, "schemas", "flypy.schema.toml");
const mainWdat = join(sourceDirectory, "schemas", "flypy", "00_xh.wdat");
if (!explicitCacheId && (!existsSync(schemaPath) || !existsSync(mainWdat)))
	throw new Error(`找不到小鹤音形清风方案：${sourceDirectory}`);

const audit = singleBenchmarkCharacters();
const selected = singleSample(audit);
const targetWords = new Set<string>(audit.map((r: any) => r.text));
const corpusText = [...targetWords].join("\n");
const extraLayers = [
	{ file: "11_fl.dict.yaml", id: "fl", baseOrder: 1, defaultWeight: 6500 },
	{ file: "21_yj.dict.yaml", id: "yj", baseOrder: 2, defaultWeight: 6000 },
	{ file: "31_vt.dict.yaml", id: "vt", baseOrder: 4, defaultWeight: 5500 },
	{ file: "32_yh.dict.yaml", id: "yh", baseOrder: 5, defaultWeight: 5000 },
	{ file: "41_fh.dict.yaml", id: "fh", baseOrder: 6, defaultWeight: 4500 },
	{ file: "61_ok.dict.yaml", id: "ok", baseOrder: 10 },
] as const;
const sourceFiles = [
	schemaPath,
	mainWdat,
	...extraLayers.map(({ file }) =>
		join(sourceDirectory, "schemas", "flypy", file),
	),
];
if (!explicitCacheId)
	for (const path of sourceFiles) {
		if (!existsSync(path)) throw new Error(`小鹤音形发布文件缺失：${path}`);
	}

const cacheContract = "flypy-windinput-benchmark-v1";
const cacheId = selectFlypyCacheId(explicitCacheId, () => {
	const sourceHash = new Bun.CryptoHasher("sha256")
		.update(cacheContract)
		.update("\0")
		.update(corpusText);
	for (const path of sourceFiles)
		sourceHash.update("\0").update(basename(path)).update(readFileSync(path));
	return sourceHash.digest("hex");
});
const cacheDirectory = join(ROOT, "output", "benchmark-flypy-cache");
const cachePath = join(cacheDirectory, `${cacheId}.json`);
let ranked: FlypyRankedCode[];
let entryCount = 0;
if (existsSync(cachePath)) {
	const cache = JSON.parse(readFileSync(cachePath, "utf8")) as {
		contract: string;
		entryCount: number;
		ranked: FlypyRankedCode[];
	};
	if (cache.contract !== cacheContract)
		throw new Error(`小鹤音形缓存合同不匹配：${cache.contract}`);
	ranked = cache.ranked;
	entryCount = cache.entryCount;
	console.log(`复用小鹤音形缓存：${cachePath}`);
} else {
	if (!existsSync(wdatDump))
		throw new Error(`找不到官方 wdat_dump：${wdatDump}`);
	const dumped = Bun.spawnSync({
		cmd: [wdatDump, mainWdat],
		stdout: "pipe",
		stderr: "pipe",
	});
	if (dumped.exitCode !== 0)
		throw new Error(
			`官方 wdat_dump 失败：${new TextDecoder().decode(dumped.stderr)}`,
		);
	const entries = parseFlypyWdatDump(new TextDecoder().decode(dumped.stdout), {
		id: "xh",
		baseOrder: 0,
		defaultWeight: 7000,
	});
	for (const layer of extraLayers) {
		entries.push(
			...parseFlypyCodetable(
				readFileSync(
					join(sourceDirectory, "schemas", "flypy", layer.file),
					"utf8",
				),
				layer,
			),
		);
	}
	entryCount = entries.length;
	ranked = rankFlypyEntries(entries, targetWords);
	mkdirSync(cacheDirectory, { recursive: true });
	writeFileSync(
		cachePath,
		`${JSON.stringify({ contract: cacheContract, entryCount, ranked })}\n`,
		"utf8",
	);
	console.log(`写入小鹤音形缓存：${cachePath}`);
}

const frequency = new Map(
	readFileSync(
		join(ROOT, "scripts/data/benchmark-character-frequency.tsv"),
		"utf8",
	)
		.split(/\r?\n/)
		.filter((l) => l && !l.startsWith("#"))
		.map((l) => {
			const [text, count] = l.split("\t");
			return [text, Number(count)];
		}),
);
const gb = new Set(
	readFileSync(join(ROOT, "scripts/data/gb2312-hanzi.tsv"), "utf8")
		.split(/\r?\n/)
		.filter((l) => l && !l.startsWith("#"))
		.map((l) => l.split("\t")[0]),
);
const byText = new Map<string, any[]>();
for (const r of ranked) {
	const routes = byText.get(r.word) ?? [];
	routes.push({
		...r,
		encodingKeys: r.code.length,
		pageKeys: Math.floor((r.rank - 1) / 5),
		selectionKeys: r.rank > 1 ? 1 : 0,
		canPop: false,
	});
	byText.set(r.word, routes);
}
const rows = selected.map((r: any) => {
	const choice = preferredSingleRoutes(byText.get(r.text) ?? [], {
		spaceEveryCharacter: true,
	});
	return {
		text: r.text,
		rank: r.rank,
		frequency: frequency.get(r.text) ?? 0,
		gbIntersection: gb.has(r.text),
		best: choice.preferred,
		globalBest: choice.global,
		selectionFallback: choice.selectionFallback,
	};
});
const stats = (rs: any[]) =>
	Object.fromEntries(
		["encoding", "stream"].map((t) => {
			const covered = rs.filter((r) => r.best[t]);
			const f = covered.reduce((s, r) => s + r.frequency, 0);
			return [
				t,
				{
					total: rs.length,
					covered: covered.length,
					missing: rs.filter((r) => !r.best[t]).map((r) => r.text),
					mean:
						covered.reduce((s, r) => s + r.best[t].keys, 0) / covered.length,
					weightedMean:
						covered.reduce((s, r) => s + r.frequency * r.best[t].keys, 0) / f,
					coveredFrequency: f,
					totalFrequency: rs.reduce((s, r) => s + r.frequency, 0),
				},
			];
		}),
	);
const output = resolve(
	argument("--output-dir") ?? join(ROOT, "output/single-bench-static/flypy"),
);
mkdirSync(output, { recursive: true });
const report = {
	schema: "flypy",
	name: "小鹤音形",
	variant: "production-static-table",
	contract:
		"static-single-v2-first-choice-priority; all ranked codes including short-code selection; page size 5; stream adds one per character",
	sourceDirectory,
	cacheId,
	selectionFallbackCount: rows.filter((r: any) => r.selectionFallback).length,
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
		gbIntersection: stats(rows.filter((r: any) => r.gbIntersection)),
	},
	rows,
};
writeFileSync(
	join(output, "bench.json"),
	JSON.stringify(report, null, 2) + "\n",
);
console.log(JSON.stringify(report.sets));
