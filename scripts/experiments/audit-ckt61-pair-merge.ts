/** Compare every v7 target before/after pair-stream ordering; audit changed endpoints natively. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { auditEndpoint } from "./ckt61-audit-metrics";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
const { launch } = require("./benchmark-ckt61-resident.js");
const { powerScores } = require("../research/ckt61-power.js");
const root = resolve("output/ckt61-pair-merge-v7");
mkdirSync(root, { recursive: true });
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const hash = (p: string) =>
	createHash("sha256").update(readFileSync(p)).digest("hex");
const exe = resolve(
	"output/ckt61-speed/rust-target-pair-merge-v7/release/ckt61-stream.exe",
);
const frozen = read("output/ckt61-progressive/scores-v7/scores.json");
const args = [
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark/tools/ckt_v4_upstream_role_tables.json",
	"output/ckt61-prediction-audit/rebuilt-errors/error-profile-all-roles.json",
	"scripts/data/ckt61-search-approximation.json",
];
const ids = process.argv.slice(2).filter((v) => !v.startsWith("--"));
if (process.argv.includes("--prepare"))
	for (const [capacity, source] of [
		["2121", "ckt61-samecol-2121-v7"],
		["2126", "ckt61-samecol-v7"],
	]) {
		const src = join("output", source),
			out = join(root, capacity);
		mkdirSync(out, { recursive: true });
		for (const name of [
			"atomic-input.json",
			"policy-input.json",
			"atomic-sounds.json",
			"task-masses.json",
			"candidates.json",
		])
			copyFileSync(join(src, name), join(out, name));
		if (capacity === "2126") {
			const p = read(join(src, "neighbors.json"));
			p.candidates = p.candidates.filter((r: any) =>
				["s8_qaz7_m15_rp34__er_to_0", "s8_direct_kC_sP__er_to_0"].includes(
					r.id,
				),
			);
			writeFileSync(join(out, "neighbors.json"), JSON.stringify(p));
		}
	}
if (process.argv.includes("--score")) {
	const names = read("output/ckt61-fix-v7/names-rc26-shape.json");
	const records: any[] = [];
	for (const row of frozen.rows) {
		const input = `output/ckt61-progressive/inputs-v7/${row.id}.sbs.json`;
		let d = read(input);
		const labels = d.targets.map((t: number, i: number) => ({
			text: names[t],
			length: d.taskLengths[i],
			weight: d.weights[i],
		}));
		d = null;
		Bun.gc(true);
		const run = async (binary: string) => {
			const w = launch(resolve(binary), [input, ...args]);
			try {
				await w.ready;
				return await w.request({
					id: row.id,
					layout: {
						initial: "abcdefghijklmnopqrstuvwxyz",
						final: "abcdefghijklmnopqrstuvwxyz",
					},
					options: { allOutcomes: true },
				});
			} finally {
				w.child.stdin.end();
				if (w.child.exitCode === null)
					await new Promise((r) => w.child.once("exit", r));
			}
		};
		let old = await run(
			"output/ckt61-speed/rust-target-policy-2121-v7/release/ckt61-stream.exe",
		);
		let next = await run(exe);
		assert.equal(old.allOutcomes.length, next.allOutcomes.length);
		const changed: any[] = [];
		for (let i = 0; i < next.allOutcomes.length; i++)
			if (
				JSON.stringify(old.allOutcomes[i]) !==
				JSON.stringify(next.allOutcomes[i])
			)
				changed.push({
					task: i,
					...labels[i],
					old: old.allOutcomes[i],
					new: next.allOutcomes[i],
				});
		writeFileSync(
			join(root, `${row.id}.outcomes.json`),
			JSON.stringify(next.allOutcomes),
		);
		const sample = { ...next, allOutcomes: null };
		const record = {
			...row,
			sample,
			oldScore: row.score,
			costs: next.tracks.map((t: any) => (t.motor + t.cognitive) / t.mass),
			changed,
			seconds: next.seconds,
			oldSeconds: old.seconds,
		};
		records.push(record);
		writeFileSync(
			join(root, `${row.id}.comparison.json`),
			JSON.stringify(record, null, 2),
		);
		console.log(
			JSON.stringify({
				id: row.id,
				changes: changed.length,
				lengths: [1, 2, 3, 4, 5].map(
					(n) => changed.filter((x) => Math.min(x.length, 5) === n).length,
				),
				seconds: next.seconds,
			}),
		);
		old = null;
		next = null;
		Bun.gc(true);
	}
	const contract = read("scripts/data/ckt61-contract.json");
	const ref = Object.fromEntries(
		records
			.filter((r) => r.id.startsWith("classic-"))
			.map((r) => [r.id, r.costs]),
	);
	for (const r of records) {
		r.score = powerScores(
			{ ...ref, [r.id]: r.costs },
			contract.profiles[r.profile].q,
		).scores[r.id];
	}
	writeFileSync(
		join(root, "scores.json"),
		JSON.stringify(
			{
				correction: "pair-reading-merge",
				exeHash: hash(exe),
				definition: frozen.definition,
				rows: records,
				references: ref,
			},
			null,
			2,
		),
	);
}
if (process.argv.includes("--native"))
	for (const id of ids) {
		const r = read(join(root, `${id}.comparison.json`)),
			outcomes = read(join(root, `${id}.outcomes.json`));
		const oldRoot = "output/ckt61-prediction-audit/v7";
		const results: any[] = [];
		for (const kind of ["single", "word"]) {
			const previous = read(join(oldRoot, `${id}.${kind}.json`));
			const cases = new Map(
				previous.cases.map((c: any) => [
					c.task,
					{ task: c.task, text: c.text, length: c.length },
				]),
			);
			for (const c of r.changed)
				if ((c.length === 1) === (kind === "single")) cases.set(c.task, c);
			const plan = read(join(oldRoot, `${id}.plan.json`));
			let oracle: RimeCandidateOracle | undefined;
			let queries = 0;
			try {
				for (const c of cases.values() as Iterable<any>) {
					const predicted = outcomes[c.task];
					let o = previous.observations[predicted[0]];
					let match = o ? auditEndpoint(o, c.text, predicted[1]) : null;
					if (!match?.match) {
						if (!oracle) {
							oracle = new RimeCandidateOracle([plan.schema], {
								sourceDirectory: resolve(
									kind === "single"
										? "output/ckt61-prediction-audit/v5/single-source"
										: "output/ckt61-prediction-audit/v6/words/source",
								),
								cacheRoot: join(root, "native", id, kind),
								compiledCacheRoot: resolve(
									kind === "single"
										? "output/ckt61-prediction-audit/v5/single-compiled"
										: "output/ckt61-prediction-audit/v6/words/compiled/aligned",
								),
								disabledFilters: ["snow.fix"],
							});
							oracle.selectSchema(plan.schema);
							oracle.setOptions({
								popping: true,
								buffered: false,
								character: false,
								ascii_mode: false,
								traditionalization: false,
							});
						}
						o = oracle.observeUncached(predicted[0], false);
						if (predicted[1] > 6 && o.completed && !o.commit)
							o = {
								...o,
								pages: oracle.observePages(
									predicted[0],
									Math.ceil(predicted[1] / 6) - 1,
								).pages,
							};
						match = auditEndpoint(o, c.text, predicted[1]);
						queries++;
					}
					results.push({
						...c,
						kind,
						predicted,
						match: match?.match,
						actualRank: match?.rank,
						...(!match?.match ? { observation: o } : {}),
					});
				}
			} finally {
				oracle?.close();
			}
			console.log(
				JSON.stringify({
					id,
					kind,
					cases: cases.size,
					queries,
					errors: results.filter((x) => x.kind === kind && !x.match).length,
				}),
			);
		}
		const result = {
			id,
			exeHash: hash(exe),
			cases: results,
			mismatches: results.filter((x) => x.match !== true),
		};
		writeFileSync(
			join(root, `${id}.native.json`),
			JSON.stringify(result, null, 2),
		);
		assert.equal(
			result.mismatches.length,
			0,
			`${id}: unresolved native mismatch`,
		);
	}
if (process.argv.includes("--report")) {
	const scores = read(join(root, "scores.json")),
		audits = scores.rows.map((r: any) =>
			read(join(root, `${r.id}.native.json`)),
		);
	assert(audits.every((a: any) => a.mismatches.length === 0));
	const names: any = {
		"oc21-shape": "冰雪兰道",
		"oc21-tone": "冰雪兰拼",
		liandao: "冰雪莲道",
		"classic-shape": "冰雪键道",
		"classic-tone": "冰雪三拼",
		"rc26-shape": "冰雪鹤道",
		"rc26-tone": "冰雪鹤拼",
		huandao: "冰雪鹮道",
	};
	const lines = [
		"# CKT 6.1 v7：二字词同频合流修正",
		"",
		"只按标准 AUAU 路径角色与词长识别桶，复用原生读音流合并顺序；形辅后筛选继承主桶，调辅先筛读音再合流。加辅继承仅作用于真正辅码后缀，不重排主码桶内的长词补全优先级。未加入具体字词或布局白名单。单字、各词长筛选、q、四次幂、选路目标、均匀分页及费用不变。",
		"",
		"原 v7 程序及证据保留，修正版编译到 rust-target-pair-merge-v7，数据另存 output/ckt61-pair-merge-v7。标记为 pair-reading-merge 修正，未另拟合公式。",
		"",
		"| 方案 | 原分 | 修正后 | 逐项变化 | 原生核查任务数 | 不符 |",
		"| --- | ---: | ---: | ---: | ---: | ---: |",
		...scores.rows.map((r: any) => {
			const a = audits.find((x: any) => x.id === r.id);
			return `| ${names[r.id]} | ${r.oldScore.toFixed(9)} | ${r.score.toFixed(9)} | ${r.changed.length} | ${a.cases.length} | ${a.mismatches.length} |`;
		}),
		"",
		`八方案全部 366800×8 个目标逐项比较，${scores.rows.reduce((s: number, r: any) => s + r.changed.length, 0)} 项结果改变；单字逐项结果不变。核查原 v7 全部抽样及新增改变任务，共 ${audits.reduce((s: number, a: any) => s + a.cases.length, 0)} 项，终点与名次全部相符。已保存的空白用户词典原生观察可复用；没有证据或观察不符的端点均重新查询，包含非首选分页。这个计数不是新增独立抽样数，也不是全库预测准确率。`,
		"",
		"修正餐盒为 cnhli 第三、cnhlii 首选；本例的最短免选重标准路径为六码。研究候选抽查与重新辅序网格另外保存在 2121/、2126/ 子目录。八方案经典参考也重新计价，平均分仍为 10。比较的秒数仅为串行执行记录，不是受控性能基准。",
		"",
		"复现：先运行 audit-ckt61-pair-merge.ts --prepare 和 --score，再用八个 ID 加 --native，最后 --report。研究复评分、辅序和原生审计沿用既有脚本，设置 CKT61_PAIR_MERGE=1。",
		"",
		`可执行文件 SHA-256：${hash(exe)}`,
	];
	writeFileSync(join(root, "report.md"), lines.join("\n") + "\n");
}
