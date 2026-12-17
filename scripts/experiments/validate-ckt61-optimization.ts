/** Same inputs/options: compare every outcome, including changed/merged layouts. */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
const { launch } = require("./benchmark-ckt61-resident.js");
const root =
	process.argv.slice(2).find((a) => !a.startsWith("--")) ||
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
const out = "output/ckt61-progressive/optimization-v3";
mkdirSync(out, { recursive: true });
const a = "abcdefghijklmnopqrstuvwxyz";
const swap = (s: string, x: string, y: string) =>
	[...s].map((c) => (c === x ? y : c === y ? x : c)).join("");
const layouts = process.argv.includes("--quick")
	? [{ initial: a, final: a }]
	: [
			{ initial: a, final: a },
			{ initial: swap(a, "b", "p"), final: swap(a, "i", "o") },
			{ initial: a.replace("b", "p"), final: a.replace("a", "e") },
		];
const binaries = [
	`${out}/baseline-v2.exe`,
	"output/ckt61-speed/rust-target/release/ckt61-stream.exe",
];
const config = `${out}/baseline-options.json`;
const ids = process.argv.includes("--quick")
	? ["rc26-shape"]
	: require("../research/ckt_v6_production.js").SCHEMES;
const results: any = {
	definition:
		"identical old policy; serial; full seven-field outcomes and five tracks; identity, role swaps and non-bijective merge",
	binaries: Object.fromEntries(
		binaries.map((p) => [
			p,
			createHash("sha256").update(readFileSync(p)).digest("hex"),
		]),
	),
	members: {},
};
for (const id of ids) {
	const records = [];
	for (const exe of binaries) {
		const w = launch(resolve(exe), [
			`output/ckt61-progressive/inputs/${id}.sbs.json`,
			join(root, "tools/ckt_v4_upstream_role_tables.json"),
			join(
				root,
				"research/.cache/ckt-long-code-audit-20261118/error-profile-all-roles.json",
			),
			config,
		]);
		try {
			await w.ready;
			await w.request({ id: "warm", layout: layouts[0] });
			const times = [];
			for (let i = 0; i < 5; i++)
				times.push(await w.request({ id: String(i), layout: layouts[0] }));
			const profile = await w.request({
				id: "profile",
				layout: layouts[0],
				options: { profile: true },
			});
			const full = [];
			for (let i = 0; i < layouts.length; i++)
				full.push(
					await w.request({
						id: `layout${i}`,
						layout: layouts[i],
						options: { allOutcomes: true },
					}),
				);
			records.push({ times, profile, full });
		} finally {
			w.child.stdin.end();
			if (w.child.exitCode === null)
				await new Promise((r) => w.child.once("exit", r));
		}
	}
	for (let i = 0; i < layouts.length; i++) {
		assert.deepEqual(
			records[0].full[i].tracks,
			records[1].full[i].tracks,
			`${id} tracks/layout${i}`,
		);
		const x = records[0].full[i].allOutcomes,
			y = records[1].full[i].allOutcomes;
		assert.equal(x.length, y.length);
		for (let ti = 0; ti < x.length; ti++)
			assert.deepEqual(x[ti], y[ti], `${id}/layout${i}/task${ti}`);
	}
	const median = (s: any[]) => s.map((x) => x.seconds).sort((a, b) => a - b)[2];
	results.members[id] = {
		oldSeconds: median(records[0].times),
		newSeconds: median(records[1].times),
		samples: records.map((r) => r.times),
		profiles: records.map((r) => r.profile),
		outcomeHashes: records[1].full.map((s) =>
			createHash("sha256").update(JSON.stringify(s.allOutcomes)).digest("hex"),
		),
		tasks: records[1].full[0].allOutcomes.length,
		layouts: layouts.length,
	};
	writeFileSync(
		`${out}/${process.argv.includes("--quick") ? "quick" : "equivalence"}.json`,
		JSON.stringify(results, null, 2),
	);
	console.log(
		JSON.stringify({
			id,
			oldSeconds: results.members[id].oldSeconds,
			newSeconds: results.members[id].newSeconds,
			validatedFields: results.members[id].tasks * 7 * layouts.length,
			peakMiB: records[1].times[0].memory.peakMiB,
		}),
	);
	Bun.gc(true);
}
