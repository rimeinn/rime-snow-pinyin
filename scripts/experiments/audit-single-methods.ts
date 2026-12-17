/** Character-only 5.2 fixtures vs current 6.1; no full word-row object graph. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { deserialize } from "bun:jsc";
import { createHash } from "node:crypto";
const { launch } = require("./benchmark-ckt61-resident.js");
const root =
	process.argv[2] ||
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
const out = "output/ckt61-single-methods";
mkdirSync(out, { recursive: true });
const families = [
	{
		entry: "UED-3158ce08b5bc",
		ids: ["oc21-shape", "oc21-tone"],
		schemas: ["snow_landao", "snow_lanpin"],
	},
	{
		entry: "RC26-39a5bfdc045342cd",
		ids: ["rc26-shape", "rc26-tone"],
		schemas: ["snow_hedao", "snow_hepin"],
	},
];
const scorer = require(join(root, "tools/score_completion_ckt_v4"));
const { compileRows } = require(
	join(root, "tools/export_untoned_r2_v52_templates.js"),
);
const { HEADS, FINALS, ALPHABET } = require(
	join(root, "tools/ckt_v4_scheme_fixture"),
);
const excluded = new Set(
	require("../data/ckt61-single-policy.json").excludedCharacters,
);
function prepare() {
	const data = scorer.loadPayload(join(root, "a7_CKT_R11.html"));
	const strokes = scorer.strokeOptions("rime-stroke/stroke.dict.yaml");
	const result = [];
	for (const family of families) {
		const entry = data.entries.find((x: any) => x.id === family.entry);
		assert(entry, `missing ${family.entry}`);
		const rows = ["keytao", "sanpin"].map((mode) =>
			scorer.buildRows(
				entry,
				data,
				strokes,
				{ word2: [], word3: [], word4: [] },
				mode,
			),
		);
		const labels = rows.map((items) =>
			items.map((r: any) => ({
				text: r.text,
				weight: r.weight,
				reading: data.pinyin[Number(r.id.split(":").at(-1))],
				sourceId: r.id,
			})),
		);
		const modes = rows.map((items) => {
			const compiled = compileRows(items, {}, data, entry);
			// Three isolated dummy word rows only satisfy the original four-track
			// nonempty invariant. Their pools cannot affect character competition.
			for (let kind = 1; kind <= 3; kind++)
				compiled.push([
					compiled.length,
					kind,
					1,
					kind === 2 ? 3 : 4,
					[
						[
							kind === 2 ? 3 : 4,
							kind === 2 ? 6 : 3,
							[Array(kind === 2 ? 3 : 4).fill(kind - 1)],
						],
					],
				]);
			return compiled;
		});
		const fixture = {
			version: "untoned-r2-v52-physical-row-templates-1",
			keyAlphabet: ALPHABET,
			toneKeysByTone: entry.tone,
			references: [Array(4).fill(1), Array(4).fill(1)],
			references2: [Array(4).fill(1), Array(4).fill(1)],
			modes,
		};
		const file = `${out}/${family.ids[0]}.legacy.json`;
		writeFileSync(file, JSON.stringify(fixture));
		const state = [
			...HEADS.map((h: string) => entry.initialMap[h]),
			...FINALS.map((f: string) => entry.finalMap[f]),
		].map((k) => k.charCodeAt(0) - 65);
		result.push({ ...family, labels, state, file });
	}
	return result;
}
const prepared = prepare();
Bun.gc(true);
// Reuse the output-only native audit port, permitting the other five-aux set.
const native = "output/ckt61-progressive/optimization-v3/native52-audit";
if (!existsSync(`${native}/src/main.rs`))
	throw Error(
		"先运行 bun scripts/experiments/audit-ckt61-v3-examples.ts，生成输出目录内的原版 5.2 审计端。",
	);
let rust = readFileSync(`${native}/src/main.rs`, "utf8");
const old = 'fixture.tone_keys_by_tone != "IEUAO"';
if (rust.includes(old)) {
	rust = rust.replace(
		old,
		'!["IEUAO", "IVUAO"].contains(&fixture.tone_keys_by_tone.as_str())',
	);
	writeFileSync(`${native}/src/main.rs`, rust);
}
execFileSync(
	"cargo",
	[
		"build",
		"--release",
		"--offline",
		"--manifest-path",
		`${native}/Cargo.toml`,
		"--target-dir",
		"output/ckt61-speed/rust-target",
	],
	{ stdio: "inherit", windowsHide: true },
);
const args = (file: string) => [
	file,
	join(root, "tools/ckt_v4_upstream_role_tables.json"),
	join(
		root,
		"research/.cache/ckt-long-code-audit-20261118/error-profile-all-roles.json",
	),
];
async function close(w: any) {
	w.child.stdin.end();
	if (w.child.exitCode === null)
		await new Promise((r) => w.child.once("exit", r));
}
for (const family of prepared) {
	const old = launch(
		resolve("output/ckt61-speed/rust-target/release/ckt52-audit.exe"),
		args(family.file),
	);
	let result: any;
	try {
		await old.ready;
		result = await old.request({
			id: "single-legacy",
			state: family.state,
			rows: Array.from(
				{ length: Math.max(...family.labels.map((x) => x.length)) },
				(_, i) => i,
			),
		});
	} finally {
		await close(old);
	}
	if (family.ids[0] === "rc26-shape") {
		const saved = JSON.parse(
			readFileSync("output/ckt61-progressive/scores-v3/timing.json", "utf8"),
		).plain.samples[0].modes;
		assert.deepEqual(result.modes.keytao.character, saved.keytao.character);
		assert.deepEqual(result.modes.sanpin.character, saved.sanpin.character);
	}
	for (let mode = 0; mode < 2; mode++) {
		const id = family.ids[mode],
			schema = family.schemas[mode];
		const oldRows = result.audit[mode]
			.filter((x: any) => x.row < family.labels[mode].length)
			.map((x: any) => ({
				...family.labels[mode][x.row],
				code: x.code,
				rank: x.rank,
			}));
		const groups = new Map<string, any[]>();
		for (const x of oldRows) {
			const a = groups.get(x.text) || [];
			a.push(x);
			groups.set(x.text, a);
		}
		const sourceNames: string[] = deserialize(
			readFileSync(`output/ckt61-base99/templates/${id}.bin`),
		).names;
		let d = JSON.parse(
			readFileSync(`output/ckt61-progressive/inputs/${id}.sbs.json`, "utf8"),
		);
		const tasks: number[] = [];
		const labels: any = {};
		for (let ti = 0; ti < d.targets.length; ti++)
			if (d.taskLengths[ti] === 1) {
				tasks.push(ti);
				labels[ti] = {
					text: sourceNames[d.targets[ti]],
					weight: d.weights[ti],
				};
			}
		d = null;
		Bun.gc(true);
		const w = launch(
			resolve("output/ckt61-speed/rust-target/release/ckt61-stream.exe"),
			[
				...args(`output/ckt61-progressive/inputs/${id}.sbs.json`),
				"scripts/data/ckt61-search-approximation.json",
			],
		);
		let current: any;
		try {
			await w.ready;
			const a = "abcdefghijklmnopqrstuvwxyz";
			current = await w.request({
				id: "single-current",
				layout: { initial: a, final: a },
				options: { auditTasks: tasks },
			});
		} finally {
			await close(w);
		}
		const all = current.audit.map((x: any) => {
			const label = labels[x.task];
			return {
				...label,
				current: { code: x.outcome[0], rank: x.outcome[1], aux: x.outcome[2] },
				legacy: groups.get(label.text) || [],
			};
		});
		const common = all.filter(
			(x: any) => x.legacy.length && !excluded.has(x.text),
		);
		const differences = common
			.filter((x: any) =>
				x.legacy.some(
					(y: any) => y.code !== x.current.code || y.rank !== x.current.rank,
				),
			)
			.sort(
				(a: any, b: any) => b.weight - a.weight || a.text.localeCompare(b.text),
			);
		const totalMass = common.reduce((s: number, x: any) => s + x.weight, 0),
			diffMass = differences.reduce((s: number, x: any) => s + x.weight, 0);
		const artifact = {
			id,
			schema,
			definition:
				"5.2 character rows retain positive common-pinyin reading targets; current 6.1 text tasks choose among all supplied readings; compare only shared characters after current one-key exclusion",
			legacyRows: oldRows.length,
			currentRows: all.length,
			commonCharacters: common.length,
			totalMass,
			differenceCharacters: differences.length,
			differenceMass: diffMass,
			common,
			differences,
			sourceHashes: Object.fromEntries(
				[
					"scripts/data/ckt61-search-approximation.json",
					"scripts/data/tygf-pinyin.tsv",
					"snow_pinyin.dict.yaml",
					`${out}/${family.ids[0]}.legacy.json`,
				].map((p) => [
					p,
					createHash("sha256").update(readFileSync(p)).digest("hex"),
				]),
			),
		};
		writeFileSync(`${out}/${id}.json`, JSON.stringify(artifact, null, 2));
		console.log(
			JSON.stringify({
				id,
				legacyRows: oldRows.length,
				common: common.length,
				differences: differences.length,
				massFraction: diffMass / totalMass,
				examples: differences.slice(0, 8).map((x: any) => ({
					text: x.text,
					old: x.legacy.map((y: any) => y.code + "/" + y.rank),
					current: x.current,
				})),
			}),
		);
		Bun.gc(true);
	}
}
