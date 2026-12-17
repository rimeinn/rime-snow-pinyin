"use strict";
const fs = require("node:fs"),
	path = require("node:path"),
	assert = require("node:assert/strict");
const { launch } = require("./benchmark-ckt61-resident");
const { SCHEMES } = require("../research/ckt_v6_production");
const { powerScores } = require("../research/ckt61-power");
const contract = require("../data/ckt61-contract.json");
const root = path.resolve(__dirname, "../.."),
	out = path.join(root, "output/ckt61-current");
fs.mkdirSync(out, { recursive: true });
const benchmark =
	process.argv[2] ||
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
const identity = {
	initial: "abcdefghijklmnopqrstuvwxyz",
	final: "abcdefghijklmnopqrstuvwxyz",
};
async function close(w) {
	w.child.stdin.end();
	if (w.child.exitCode === null && w.child.signalCode === null)
		await new Promise((r) => w.child.once("exit", r));
}
const median = (values) =>
	[...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
async function main() {
	const records = {};
	for (const id of SCHEMES) {
		const w = launch("bun", [
			"scripts/experiments/ckt61-stream.ts",
			path.join(root, "output/ckt61-base99/templates", id + ".compact.bin"),
			benchmark,
		]);
		try {
			const ready = await w.ready;
			await w.request({ id: "warmup", layout: identity });
			const samples = [];
			for (let i = 0; i < 3; i++)
				samples.push(await w.request({ id: String(i), layout: identity }));
			const profile = await w.request({
				id: "profile",
				layout: identity,
				options: { profile: true },
			});
			assert.deepEqual(profile.tracks, samples[0].tracks);
			records[id] = {
				ready,
				samples,
				profile,
				seconds: median(samples.map((s) => s.seconds)),
			};
			fs.writeFileSync(
				path.join(out, id + ".json"),
				JSON.stringify(records[id], null, 2),
			);
			console.log(
				JSON.stringify({
					id,
					seconds: records[id].seconds,
					profile: profile.profile.tracks.map((t) => t.totalMs),
				}),
			);
		} finally {
			await close(w);
		}
	}
	assert.equal(
		new Set(Object.values(records).map((r) => r.profile.taskHash)).size,
		1,
	);
	const costs = Object.fromEntries(
		SCHEMES.map((id) => [
			id,
			records[id].samples[0].tracks.map(
				(t) => (t.motor + t.cognitive) / t.mass,
			),
		]),
	);
	const matrix = Object.fromEntries(
		Object.entries(contract.profiles).map(([g, p]) => [
			g,
			powerScores(costs, p.q),
		]),
	);
	const own = {
		"oc21-shape": "21x21-untoned",
		"oc21-tone": "21x21-untoned",
		"classic-shape": "21x21-untoned",
		"classic-tone": "21x21-untoned",
		liandao: "21x21-toned",
		"rc26-shape": "21x26-untoned",
		"rc26-tone": "21x26-untoned",
		huandao: "21x26-toned",
	};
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
	const rows = SCHEMES.map((id, i) => ({
		id,
		name: names[i],
		profile: own[id],
		score: matrix[own[id]].scores[id],
		seconds: records[id].seconds,
	}));
	const payload = require(
		path.join(benchmark, "tools/score_completion_ckt_v4"),
	).loadPayload(path.join(benchmark, "a7_CKT_R11.html"));
	const { HEADS, FINALS } = require(
		path.join(benchmark, "tools/ckt_v4_scheme_fixture"),
	);
	const entry = payload.entries.find((e) => e.id === "RC26-39a5bfdc045342cd");
	const state = [
		...HEADS.map((h) => entry.initialMap[h]),
		...FINALS.map((f) => entry.finalMap[f]),
	].map((k) => k.charCodeAt(0) - 65);
	const native = {};
	for (const [label, exe] of [
		["plain", "score-untoned-r2-v52-stream.exe"],
		["profile", "ckt52-profile.exe"],
	]) {
		const w = launch(
			path.join(root, "output/ckt61-speed/rust-target/release", exe),
			[
				path.join(benchmark, "research/.cache/untoned-r2-v52-templates.json"),
				path.join(benchmark, "tools/ckt_v4_upstream_role_tables.json"),
				path.join(
					benchmark,
					"research/.cache/ckt-long-code-audit-20261118/error-profile-all-roles.json",
				),
			],
		);
		try {
			const ready = await w.ready;
			await w.request({ id: "warmup", state });
			const samples = [];
			for (let i = 0; i < 3; i++)
				samples.push(await w.request({ id: String(i), state }));
			native[label] = { ready, samples };
		} finally {
			await close(w);
		}
	}
	assert.deepEqual(
		native.plain.samples[0].modes,
		native.profile.samples[0].modes,
	);
	fs.writeFileSync(
		path.join(out, "scores-profile.json"),
		JSON.stringify({ rows, matrix, native }, null, 2),
	);
	const lines = [
		"# 当前 CKT 6.1 八方案评分",
		"",
		"base＋99%；不同读音组守恒分配文本权重；Space／Shift 时间附加为零；四次幂聚合。每个口径经典键道与三拼的均值为 10。低分更好。",
		"",
		"| 方案 | 口径 | CKT 6.1 | 单次秒数中位数 |",
		"| --- | --- | ---: | ---: |",
		...rows.map(
			(r) =>
				`| ${r.name} | ${r.profile} | ${r.score.toFixed(4)} | ${r.seconds.toFixed(3)} |`,
		),
		"",
		"跨口径的主分不可直接当作纯布局差异。四口径交叉矩阵与计时原始值见 scores-profile.json；逐方案分项见同目录 JSON。",
	];
	fs.writeFileSync(path.join(out, "scores.md"), lines.join("\n") + "\n");
	console.log(JSON.stringify(rows));
}
main().catch((e) => {
	console.error(e);
	process.exitCode = 1;
});
