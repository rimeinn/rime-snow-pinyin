/** Serial warm timing with a controlled same-input comparison; no DLL activity. */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { ckt61ErrorProfile } from "./ckt61-error-profile";
const { launch } = require("./benchmark-ckt61-resident.js");
const benchmark =
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
const exe = resolve("output/ckt61-speed/rust-target/release/ckt61-stream.exe");
const alpha = "abcdefghijklmnopqrstuvwxyz",
	layout = { initial: alpha, final: alpha };
const baseline = {
	singleMaxCodeLength: 4,
	wordRouteQuality: false,
	wordCandidateHistory: false,
	wordShortest: false,
};
const hash = (p: string) =>
	createHash("sha256").update(readFileSync(p)).digest("hex");
const members: any[] = [];
for (const id of ["oc21-shape", "oc21-tone", "rc26-shape", "rc26-tone"]) {
	const result: any = { id };
	for (const variant of ["baseline", "current"]) {
		const worker = launch(exe, [
			`output/ckt61-progressive/inputs/${id}.sbs.json`,
			join(benchmark, "tools/ckt_v4_upstream_role_tables.json"),
			ckt61ErrorProfile(benchmark),
			"scripts/data/ckt61-search-approximation.json",
		]);
		try {
			const ready = await worker.ready,
				options = variant === "baseline" ? baseline : {};
			await worker.request({ id: "warm", layout, options });
			const samples = [];
			for (let i = 0; i < 5; i++)
				samples.push(await worker.request({ id: String(i), layout, options }));
			for (const x of samples) assert.deepEqual(x.tracks, samples[0].tracks);
			if (variant === "current")
				assert.deepEqual(
					samples[0].tracks,
					JSON.parse(
						readFileSync(
							`output/ckt61-progressive/scores-v6/${id}.json`,
							"utf8",
						),
					).sample.tracks,
				);
			const profile = await worker.request({
				id: "profile",
				layout,
				options: { ...options, profile: true },
			});
			assert.deepEqual(profile.tracks, samples[0].tracks);
			const times = samples.map((x) => x.seconds).sort((a, b) => a - b);
			result[variant] = {
				median: times[2],
				peakMiB: Math.max(...samples.map((x) => x.memory.peakMiB)),
				ready,
				samples,
				profile,
			};
		} finally {
			worker.child.stdin.end();
			if (worker.child.exitCode === null)
				await new Promise((r) => worker.child.once("exit", r));
		}
	}
	members.push(result);
	console.log(
		JSON.stringify({
			id,
			current: result.current.median,
			baseline: result.baseline.median,
			ratio: result.current.median / result.baseline.median,
			peakMiB: result.current.peakMiB,
		}),
	);
}
writeFileSync(
	"output/ckt61-prediction-audit/v6/timing.json",
	JSON.stringify(
		{
			definition:
				"同机串行常驻请求，一次预热、五次普通请求中位数，初始化不计，另次剖析；同输入 v5 选项关闭本轮词轨修正并限单字四码，仅隔离新增算法开销，不冒充旧 CKT 5.2 的同轮倍率。",
			baseline,
			exeHash: hash(exe),
			configHash: hash("scripts/data/ckt61-search-approximation.json"),
			members,
		},
		null,
		2,
	),
);
