"use strict";
const fs = require("node:fs"),
	path = require("node:path"),
	cp = require("node:child_process"),
	assert = require("node:assert/strict");
const { launch } = require("./benchmark-ckt61-resident");
const { SCHEMES } = require("../research/ckt_v6_production");
const benchmark =
	process.argv[2] ||
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
const out = "output/ckt61-rust",
	templates = "output/ckt61-base99/templates";
fs.mkdirSync(out, { recursive: true });
const alpha = "abcdefghijklmnopqrstuvwxyz",
	identity = { initial: alpha, final: alpha };
const swap = (s, a, b) =>
	[...s].map((c) => (c === a ? b : c === b ? a : c)).join("");
const variants = [
	identity,
	{ initial: swap(alpha, "b", "p"), final: alpha },
	{ initial: alpha, final: swap(alpha, "a", "e") },
	{ initial: swap(alpha, "z", "s"), final: swap(alpha, "i", "o") },
	{ initial: alpha.replace("b", "p"), final: alpha },
];
async function close(w) {
	w.child.stdin.end();
	if (w.child.exitCode === null && w.child.signalCode === null)
		await new Promise((r) => w.child.once("exit", r));
}
function equal(a, b) {
	assert.equal(a.taskHash, b.taskHash);
	for (let i = 0; i < 5; i++)
		for (const key of Object.keys(a.tracks[i])) {
			const x = a.tracks[i][key],
				y = b.tracks[i][key];
			assert.ok(
				Math.abs(x - y) <= 1e-10 * Math.max(1, Math.abs(y)),
				`${i}/${key}: ${x} != ${y}`,
			);
		}
}
const results = {};
const timingOnly = process.env.CKT61_TIMING_ONLY === "1";
const resultFile = path.join(out, timingOnly ? "timing.json" : "results.json");
async function main() {
	for (const id of timingOnly ? ["rc26-shape", "rc26-tone"] : SCHEMES) {
		const json = path.join(out, id + ".json");
		if (!timingOnly)
			cp.execFileSync(
				"bun",
				[
					"scripts/experiments/export-ckt61-rust.ts",
					path.join(templates, id + ".compact.bin"),
					json,
				],
				{ stdio: "inherit", windowsHide: true },
			);
		const w = launch(
			path.resolve("output/ckt61-speed/rust-target/release/ckt61-stream.exe"),
			[
				json,
				path.join(benchmark, "tools/ckt_v4_upstream_role_tables.json"),
				path.join(
					benchmark,
					"research/.cache/ckt-long-code-audit-20261118/error-profile-all-roles.json",
				),
			],
		);
		const row = { rust: [], bun: [], checks: [] };
		try {
			row.ready = await w.ready;
			const first = await w.request({ id: "warmup", layout: identity });
			equal(
				first,
				JSON.parse(fs.readFileSync(`output/ckt61-current/${id}.json`))
					.samples[0],
			);
			for (let i = 0; i < 3; i++)
				row.rust.push(await w.request({ id: String(i), layout: identity }));
			if (id.startsWith("rc26") && !timingOnly)
				for (let i = 1; i < variants.length; i++)
					row.checks.push(
						await w.request({ id: String(i), layout: variants[i] }),
					);
			if (id.startsWith("rc26"))
				row.force = await w.request({
					id: "force",
					layout: identity,
					options: { forceRebuildLong: true },
				});
			if (row.force) equal(row.force, first);
		} finally {
			await close(w);
		}
		if (id.startsWith("rc26")) {
			const b = launch("bun", [
				"scripts/experiments/ckt61-stream.ts",
				path.join(templates, id + ".compact.bin"),
				benchmark,
			]);
			try {
				await b.ready;
				await b.request({ id: "warmup", layout: identity });
				for (let i = 0; i < 3; i++) {
					const s = await b.request({ id: String(i), layout: identity });
					equal(s, row.rust[i]);
					row.bun.push(s);
				}
				if (!timingOnly)
					for (let i = 1; i < variants.length; i++)
						equal(
							await b.request({ id: String(i), layout: variants[i] }),
							row.checks[i - 1],
						);
				if (id === "rc26-shape" && !timingOnly)
					fs.writeFileSync(
						path.join(out, "audit.json"),
						JSON.stringify(
							await b.request({
								id: "audit",
								layout: identity,
								options: { audit: true },
							}),
							null,
							2,
						),
					);
			} finally {
				await close(b);
			}
		}
		results[id] = row;
		fs.writeFileSync(resultFile, JSON.stringify(results, null, 2));
		console.log(
			JSON.stringify({
				id,
				seconds: row.rust.map((s) => s.seconds),
				validated: true,
			}),
		);
	}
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
	const w = launch(
		path.resolve(
			"output/ckt61-speed/rust-target/release/score-untoned-r2-v52-stream.exe",
		),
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
		await w.ready;
		await w.request({ id: "warmup", state });
		results.ckt52 = [];
		for (let i = 0; i < 3; i++)
			results.ckt52.push(await w.request({ id: String(i), state }));
	} finally {
		await close(w);
	}
	fs.writeFileSync(resultFile, JSON.stringify(results, null, 2));
}
main().catch((e) => {
	console.error(e);
	process.exitCode = 1;
});
