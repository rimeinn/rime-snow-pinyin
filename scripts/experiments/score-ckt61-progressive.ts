/** Current approximate CKT 6.1 production-layout scores; serial, no annealing. */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ckt61ErrorProfile } from "./ckt61-error-profile";

const { launch } = require("./benchmark-ckt61-resident.js");
const { SCHEMES } = require("../research/ckt_v6_production.js");
const { powerScores } = require("../research/ckt61-power.js");
const contract = require("../data/ckt61-contract.json");
const config = require("../data/ckt61-search-approximation.json");
const v7 = config.version === "ckt61-progressive-annealing-v7";
const benchmark =
	process.argv.slice(2).find((arg) => !arg.startsWith("--")) ||
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
const out = v7
	? "output/ckt61-progressive/scores-v7"
	: config.version === "ckt61-progressive-annealing-v6"
		? "output/ckt61-progressive/scores-v6"
		: config.version === "ckt61-progressive-annealing-v5"
			? "output/ckt61-progressive/scores-v5"
			: config.version === "ckt61-progressive-annealing-v4"
				? "output/ckt61-progressive/scores-v4"
				: config.version === "ckt61-progressive-annealing-v3"
					? "output/ckt61-progressive/scores-v3"
					: config.options.firstKeyMs === 0
						? "output/ckt61-progressive/scores-v2"
						: "output/ckt61-progressive/scores";
mkdirSync(out, { recursive: true });
const hash = (p: string) =>
	createHash("sha256").update(readFileSync(p)).digest("hex");
const alpha = "abcdefghijklmnopqrstuvwxyz",
	layout = { initial: alpha, final: alpha };
const records: any = {};
let taskHash: string | undefined;
const sources: any = {};
for (const id of SCHEMES) {
	if (!process.argv.includes("--prepared"))
		execFileSync(
			"bun",
			[
				v7
					? "scripts/experiments/prepare-ckt61-v7.ts"
					: "scripts/experiments/prepare-ckt61-progressive.ts",
				id,
				"--sbs-competition",
			],
			{ stdio: "inherit", windowsHide: true },
		);
	const input = `output/ckt61-progressive/${v7 ? "inputs-v7" : "inputs"}/${id}.sbs.json`;
	let data = JSON.parse(readFileSync(input, "utf8"));
	if (
		config.singlePolicy &&
		data.singlePolicy?.version !==
			JSON.parse(readFileSync(config.singlePolicy, "utf8")).version
	)
		throw Error("single policy mismatch");
	if (taskHash && taskHash !== data.taskHash) throw Error("task mismatch");
	if (
		config.singleReadingPolicy &&
		data.singleReadingPolicy?.version !==
			JSON.parse(readFileSync(config.singleReadingPolicy, "utf8")).version
	)
		throw Error("single reading policy mismatch");
	taskHash = data.taskHash;
	for (const [file, expected] of Object.entries({
		...data.motorHashes,
		...data.progressiveInput.hashes,
	})) {
		if (hash(file) !== expected) throw Error(`changed input ${file}`);
	}
	sources[id] = {
		inputHash: hash(input),
		taskHash: data.taskHash,
		progressiveInput: data.progressiveInput,
		motorHashes: data.motorHashes,
		singlePolicy: data.singlePolicy,
		singleReadingPolicy: data.singleReadingPolicy,
	};
	data = null;
	Bun.gc(true);
	const w = launch(
		resolve(
			`output/ckt61-speed/${v7 ? "rust-target-v7" : "rust-target"}/release/ckt61-stream.exe`,
		),
		[
			input,
			join(benchmark, "tools/ckt_v4_upstream_role_tables.json"),
			ckt61ErrorProfile(benchmark),
			"scripts/data/ckt61-search-approximation.json",
		],
	);
	try {
		const ready = await w.ready;
		const sample = await w.request({ id, layout });
		if (
			[
				"ckt61-progressive-annealing-v4",
				"ckt61-progressive-annealing-v5",
			].includes(config.version)
		)
			assert.deepEqual(
				sample.tracks.slice(1),
				JSON.parse(
					readFileSync(`output/ckt61-progressive/scores-v3/${id}.json`, "utf8"),
				).sample.tracks.slice(1),
				`${id}: multicharacter tracks changed during single-track migration`,
			);
		if (
			sample.algorithm !== "progressive" ||
			sample.standardFixed !== config.options.standardFixed ||
			sample.abaOwnership !== config.options.abaOwnership ||
			!sample.lengthBalance ||
			!sample.abaSelectable
		)
			throw Error("options mismatch");
		if (sample.taskHash !== taskHash) throw Error("worker task mismatch");
		records[id] = { ready, sample };
		writeFileSync(`${out}/${id}.json`, JSON.stringify(records[id], null, 2));
		console.log(
			JSON.stringify({
				id,
				seconds: sample.seconds,
				tracks: sample.tracks.map((t: any) => ({
					tasks: t.tasks,
					cost: (t.motor + t.cognitive) / t.mass,
				})),
				peakMiB: sample.memory.peakMiB,
			}),
		);
	} finally {
		w.child.stdin.end();
		if (w.child.exitCode === null)
			await new Promise((r) => w.child.once("exit", r));
	}
}
const costs = Object.fromEntries(
	SCHEMES.map((id: string) => [
		id,
		records[id].sample.tracks.map((t: any) => (t.motor + t.cognitive) / t.mass),
	]),
);
const matrix = Object.fromEntries(
	Object.entries(contract.profiles).map(([id, p]: any) => [
		id,
		powerScores(costs, p.q),
	]),
);
const names = [
	"冰雪兰道",
	"冰雪兰拼",
	"冰雪莲道",
	"冰雪键道",
	"冰雪三拼",
	"冰雪鹤道",
	"冰雪鹤拼",
	"冰雪鹮道",
];
const own: any = {
	"oc21-shape": "21x21-untoned",
	"oc21-tone": "21x21-untoned",
	liandao: "21x21-toned",
	"classic-shape": "21x21-untoned",
	"classic-tone": "21x21-untoned",
	"rc26-shape": "21x26-untoned",
	"rc26-tone": "21x26-untoned",
	huandao: "21x26-toned",
};
const rows = SCHEMES.map((id: string, i: number) => {
	const reference = matrix[own[id]],
		t = records[id].sample.tracks;
	return {
		id,
		name: names[i],
		profile: own[id],
		score: reference.scores[id],
		relativeTrackCost: costs[id].map(
			(v: number, j: number) => v / reference.baseline[j],
		),
		costs: costs[id],
		selectionRate: t.map((t: any) => t.selections / t.mass),
		auxiliaryMean: t.map((t: any) => t.aux / t.mass),
		motorCost: t.map((t: any) => t.motor / t.mass),
		cognitiveCost: t.map((t: any) => t.cognitive / t.mass),
	};
});
const result = {
	definition: config,
	taskHash,
	sources,
	rows,
	matrix,
	exeHash: hash(
		`output/ckt61-speed/${v7 ? "rust-target-v7" : "rust-target"}/release/ckt61-stream.exe`,
	),
	configHash: hash("scripts/data/ckt61-search-approximation.json"),
};
writeFileSync(`${out}/scores.json`, JSON.stringify(result, null, 2));
const lines = [
	"# 当前八方案 CKT 6.1 Rust 退火近似评分",
	"",
	"base＋99%；五轨；四次幂聚合；每个 q 口径下经典键道／三拼的主分均值为 10。低分更好。ABA 可选、21×26 声辅声仅作竞争、六槽均匀分页、Shift／Space 时间附加零；不同读音组守恒分配权重。",
	`生产标准单字固顶=${config.options.standardFixed}，ABA 简词归属保护=${config.options.abaOwnership}；补全动作采用 5.2 总附加费，不叠加固定 150 ms。`,
	config.singleReadingPolicy
		? config.options.singlePredictor === "lexical-prefix"
			? `单字冻结 5.2 主声韵入口；同入口按真实词典权重与读音流确定候选读音。保留兼读竞争、范围外汉字及笔画符号、前缀后置和补辅排序；英数与生产固顶不参与竞争。标准单字路径至 ${config.options.singleMaxCodeLength || 4} 码，按选重次数、按键数及运动成本择路，不开放其他廉价声韵入口。6244 字。词轨原生路径质量=${config.options.wordRouteQuality || false}，保留前缀候选=${config.options.wordCandidateHistory || false}。`
			: "单字改用 5.2 冻结主读音及二／三／四码逐档补全；不再让兼读共享整字质量择优。原 ng／m 主读音不在 5.2 音节合同内的嗯／呒／呣单列移出，单字轨共 6244 字。频率仍来自仓库，四条多字词轨逐字段与迁移前相同。"
		: "",
	`统一排除各方案一键直出字并集及其全部单字读音：${config.singlePolicy || "未启用"}；首键附加为 ${config.options.firstKeyMs ?? 120} ms。一键字只从单字目标与单字竞争移出，包含这些字的多字词仍计分。`,
	"",
	"| 方案 | 比例口径 | CKT 6.1 |",
	"| --- | --- | ---: |",
	...rows.map(
		(r: any) => `| ${r.name} | ${r.profile} | ${r.score.toFixed(4)} |`,
	),
	"",
	"## 各轨相对经典同轨平均成本",
	"",
	"低于 100% 表示该轨更低。各轨是未做四次幂的平均成本比，不等同于最终分数百分比。",
	"",
	"| 方案 | 单字 | 二字词 | 三字词 | 四字词 | 五字以上 |",
	"| --- | ---: | ---: | ---: | ---: | ---: |",
	...rows.map(
		(r: any) =>
			`| ${r.name} | ${r.relativeTrackCost.map((v: number) => (v * 100).toFixed(2) + "%").join(" | ")} |`,
	),
	"",
	"各自 q 的主分跨域比较含比例差异，不是纯布局比较。四口径交叉矩阵、选重率、运动／认知分解及来源哈希见 scores.json；每方案原始五轨在单独 JSON 中。初始化和一次评分耗时仅作记录，不把本次未预热样本当吞吐基准。",
	"",
	"本版包含生产校对后的竞争项与近似选路，不能把上一版标准码完整模型的主分变化直接解释为布局改善或退步。冻结生产固顶及简词归属不会随退火自动重选；兼读词频及实际翻译质量仍属代理建模，不声称等价真实输入延迟。",
	"",
];
writeFileSync(`${out}/report.md`, lines.join("\n"));
console.log(JSON.stringify(rows));
