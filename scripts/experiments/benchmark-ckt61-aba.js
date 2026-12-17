"use strict";
const fs = require("node:fs"),
	path = require("node:path"),
	cp = require("node:child_process"),
	assert = require("node:assert/strict");
const { launch } = require("./benchmark-ckt61-resident");
const root =
	process.argv[2] ||
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
const out = "output/ckt61-aba",
	alpha = "abcdefghijklmnopqrstuvwxyz",
	layout = { initial: alpha, final: alpha };
async function close(w) {
	w.child.stdin.end();
	if (w.child.exitCode === null && w.child.signalCode === null)
		await new Promise((r) => w.child.once("exit", r));
}
function equal(a, b) {
	assert.equal(a.taskHash, b.taskHash);
	for (let i = 0; i < 5; i++)
		for (const [k, v] of Object.entries(a.tracks[i]))
			assert.ok(
				Math.abs(v - b.tracks[i][k]) <= 1e-10 * Math.max(1, Math.abs(v)),
				`${i}/${k}`,
			);
}
async function main() {
	for (const id of ["rc26-shape", "rc26-tone", "huandao"]) {
		if (!fs.existsSync(`${out}/${id}.json`)) {
			cp.execFileSync(
				"bun",
				[
					"scripts/experiments/augment-ckt61-aba.ts",
					`output/ckt61-base99/templates/${id}.bin`,
					`${out}/templates/${id}.bin`,
				],
				{ stdio: "inherit", windowsHide: true },
			);
			cp.execFileSync(
				"bun",
				[
					"scripts/experiments/pack-ckt61.ts",
					`${out}/templates/${id}.bin`,
					`${out}/templates/${id}.compact.bin`,
				],
				{ stdio: "inherit", windowsHide: true },
			);
			cp.execFileSync(
				"bun",
				[
					"scripts/experiments/export-ckt61-rust.ts",
					`${out}/templates/${id}.compact.bin`,
					`${out}/${id}.json`,
				],
				{ stdio: "inherit", windowsHide: true },
			);
		}
		const result = { samples: [], disabled: [] };
		const w = launch(
			path.resolve("output/ckt61-speed/rust-target/release/ckt61-stream.exe"),
			[
				`${out}/${id}.json`,
				path.join(root, "tools/ckt_v4_upstream_role_tables.json"),
				path.join(
					root,
					"research/.cache/ckt-long-code-audit-20261118/error-profile-all-roles.json",
				),
			],
		);
		try {
			await w.ready;
			await w.request({ id: "warm", layout });
			for (let i = 0; i < 3; i++)
				result.samples.push(await w.request({ id: String(i), layout }));
			result.profile = await w.request({
				id: "profile",
				layout,
				options: { profile: true },
			});
			equal(result.profile, result.samples[0]);
			for (let i = 0; i < 3; i++)
				result.disabled.push(
					await w.request({
						id: `off${i}`,
						layout,
						options: { disableAba: true },
					}),
				);
			equal(
				result.disabled[0],
				JSON.parse(fs.readFileSync(`output/ckt61-current/${id}.json`))
					.samples[0],
			);
		} finally {
			await close(w);
		}
		const b = launch("bun", [
			"scripts/experiments/ckt61-stream.ts",
			`${out}/templates/${id}.compact.bin`,
			root,
		]);
		try {
			await b.ready;
			result.bun = await b.request({
				id: "audit",
				layout,
				options: {
					profile: true,
					audit: true,
					auditTargets: id === "rc26-shape" ? [10680] : [],
				},
			});
			equal(result.bun, result.samples[0]);
		} finally {
			await close(b);
		}
		fs.writeFileSync(
			`${out}/${id}-result.json`,
			JSON.stringify(result, null, 2),
		);
		console.log(
			JSON.stringify({
				id,
				seconds: result.samples.map((s) => s.seconds),
				profile: result.profile.profile,
				validated: true,
			}),
		);
	}
	const payload = require(
		path.join(root, "tools/score_completion_ckt_v4"),
	).loadPayload(path.join(root, "a7_CKT_R11.html"));
	const { HEADS, FINALS } = require(
		path.join(root, "tools/ckt_v4_scheme_fixture"),
	);
	const e = payload.entries.find((e) => e.id === "RC26-39a5bfdc045342cd");
	const state = [
		...HEADS.map((h) => e.initialMap[h]),
		...FINALS.map((f) => e.finalMap[f]),
	].map((k) => k.charCodeAt(0) - 65);
	const w = launch(
		path.resolve(
			"output/ckt61-speed/rust-target/release/score-untoned-r2-v52-stream.exe",
		),
		[
			path.join(root, "research/.cache/untoned-r2-v52-templates.json"),
			path.join(root, "tools/ckt_v4_upstream_role_tables.json"),
			path.join(
				root,
				"research/.cache/ckt-long-code-audit-20261118/error-profile-all-roles.json",
			),
		],
	);
	try {
		await w.ready;
		await w.request({ id: "warm", state });
		const samples = [];
		for (let i = 0; i < 3; i++)
			samples.push(await w.request({ id: String(i), state }));
		fs.writeFileSync(
			`${out}/ckt52-timing.json`,
			JSON.stringify(samples, null, 2),
		);
	} finally {
		await close(w);
	}
}
main().catch((e) => {
	console.error(e);
	process.exitCode = 1;
});
