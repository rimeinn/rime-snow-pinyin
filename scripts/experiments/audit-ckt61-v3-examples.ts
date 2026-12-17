/** Frozen legacy rows vs current unfixed standard-route approximation. */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { deserialize } from "bun:jsc";
import { execFileSync } from "node:child_process";
import { ckt61StandardCodes, sbsCodes } from "../lib/benchmark-schemes";
const { launch } = require("./benchmark-ckt61-resident.js");
const root =
		process.argv[2] ||
		"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark",
	out = "output/ckt61-progressive/scores-v3";
mkdirSync(out, { recursive: true });
const wanted = new Set([
	"模式",
	"实施",
	"实时",
	"事实",
	"试试",
	"时区",
	"比",
	"好",
	"输入法",
	"人工智能",
]);
async function legacyExamples() {
	const scorer = require(join(root, "tools/score_completion_ckt_v4"));
	let data = scorer.loadPayload(join(root, "a7_CKT_R11.html"));
	const entry = data.entries.find((e: any) => e.id === "RC26-39a5bfdc045342cd");
	// Reuse one collator; semantics match localeCompare's same locale/options.
	const collator = new Intl.Collator("zh-Hans-CN");
	const wordsSource = scorer.multiwords
		.toString()
		.replace(
			"a.text.localeCompare(b.text, 'zh-Hans-CN')",
			"collator.compare(a.text,b.text)",
		);
	let words = new Function("fs", "collator", `return (${wordsSource});`)(
		require("node:fs"),
		collator,
	)("snow_pinyin.base.dict.yaml", data, 0.99);
	let chars = scorer.buildRows(
		entry,
		data,
		new Map(),
		{ word2: [], word3: [], word4: [] },
		"keytao",
	);
	const fixture = JSON.parse(
		readFileSync(
			join(root, "research/.cache/untoned-r2-v52-templates.json"),
			"utf8",
		),
	);
	const labels = new Map<number, any>();
	chars.forEach((x: any, i: number) => {
		if (wanted.has(x.text)) labels.set(i, { text: x.text, reading: x.id });
	});
	let offset = chars.length;
	for (const kind of ["word2", "word3", "word4"]) {
		words[kind].forEach((x: any, i: number) => {
			if (wanted.has(x.text)) {
				if (fixture.modes[0][offset + i][2] !== x.weight)
					throw Error("legacy template row mismatch");
				labels.set(offset + i, { text: x.text, reading: x.reading });
			}
		});
		offset += words[kind].length;
	}
	if (offset !== fixture.modes[0].length)
		throw Error("legacy row count mismatch");
	const { HEADS, FINALS } = require(join(root, "tools/ckt_v4_scheme_fixture"));
	const state = [
		...HEADS.map((h: string) => entry.initialMap[h]),
		...FINALS.map((f: string) => entry.finalMap[f]),
	].map((k) => k.charCodeAt(0) - 65);
	data = null;
	words = null;
	chars = null;
	Bun.gc(true);
	const dir = "output/ckt61-progressive/optimization-v3/native52-audit";
	mkdirSync(`${dir}/src`, { recursive: true });
	let native = readFileSync(
		join(root, "research/ckt-v4-core/src/bin/score-untoned-r2-v52-stream.rs"),
		"utf8",
	);
	function patch(a: string, b: string) {
		if (native.split(a).length !== 2) throw Error(`legacy audit anchor: ${a}`);
		native = native.replace(a, b);
	}
	patch(
		") -> Result<[Track; 4], String> {",
		"    audit_rows: &[usize],\n) -> Result<([Track; 4], Vec<serde_json::Value>), String> {\n let mut audit=Vec::new();",
	);
	patch("pool > 6", "pool > 7");
	patch(
		"                outcomes[i] = (rank, order, cost + errors.correction(code));",
		'                outcomes[i] = (rank, order, cost + errors.correction(code));\n if audit_rows.contains(&i) {audit.push(json!({"row":i,"code":code.indices().map(|k|(b\'a\'+k) as char).collect::<String>(),"rank":rank}));}',
	);
	patch("    Ok(tracks)", "    Ok((tracks,audit))");
	patch(
		"    state: Vec<u8>,",
		"    state: Vec<u8>,\n    #[serde(default)] rows:Vec<usize>,",
	);
	patch(
		"        let mut all = Vec::new();",
		"        let mut all = Vec::new(); let mut audits=Vec::new();",
	);
	patch(
		"let tracks = evaluate(mode, &request.state, &motor, &errors)?;",
		"let (tracks,audit) = evaluate(mode, &request.state, &motor, &errors,&request.rows)?; audits.push(audit);",
	);
	patch(
		'json!({"id":request.id,"score":',
		'json!({"audit":audits,"id":request.id,"score":',
	);
	writeFileSync(`${dir}/src/main.rs`, native);
	writeFileSync(
		`${dir}/Cargo.toml`,
		`[package]\nname="ckt52-audit"\nversion="0.1.0"\nedition="2024"\n[dependencies]\nckt-v4-core={path=${JSON.stringify(join(root, "research/ckt-v4-core").replaceAll("\\", "/"))}}\nserde={version="1.0",features=["derive"]}\nserde_json="1.0"\nbase64="0.22"\n`,
	);
	execFileSync(
		"cargo",
		[
			"build",
			"--release",
			"--offline",
			"--manifest-path",
			`${dir}/Cargo.toml`,
			"--target-dir",
			"output/ckt61-speed/rust-target",
		],
		{ stdio: "inherit", windowsHide: true },
	);
	const variants = [
		join(root, "research/.cache/untoned-r2-v52-templates.json"),
		`${dir}/aba-templates.json`,
	];
	fixture.modes = fixture.modes.map((mode: any[]) =>
		mode.map((row: any[]) => {
			if (row[1] !== 1) return row;
			const codes = row[4]
				.filter((s: any[]) => s[0] === 4)
				.flatMap((s: any[]) => s[2].map((c: number[]) => c.slice(0, 3)))
				.filter((c: number[]) =>
					/^[b-df-hj-np-tv-z][aeuio][b-df-hj-np-tv-z]$/.test(
						c
							.map((t) =>
								String.fromCharCode(97 + (t < 62 ? state[t] : t - 62)),
							)
							.join(""),
					),
				);
			return codes.length
				? [...row.slice(0, 4), [[3, 7, codes], ...row[4]]]
				: row;
		}),
	);
	writeFileSync(variants[1], JSON.stringify(fixture));
	const result = [];
	for (const file of variants) {
		const worker = launch(
			resolve("output/ckt61-speed/rust-target/release/ckt52-audit.exe"),
			[
				file,
				join(root, "tools/ckt_v4_upstream_role_tables.json"),
				join(
					root,
					"research/.cache/ckt-long-code-audit-20261118/error-profile-all-roles.json",
				),
			],
		);
		try {
			await worker.ready;
			const sample = await worker.request({
				id: "legacy-examples",
				state,
				rows: [...labels.keys()],
			});
			result.push(
				sample.audit[0].map((x: any) => ({
					...labels.get(x.row),
					code: x.code,
					rank: x.rank,
				})),
			);
		} finally {
			worker.child.stdin.end();
			if (worker.child.exitCode === null)
				await new Promise((r) => worker.child.once("exit", r));
		}
	}
	const [legacy, legacyAba] = result;
	return { legacy, legacyAba };
}
const { legacy, legacyAba } = await legacyExamples();
Bun.gc(true);
const names: string[] = deserialize(
	readFileSync("output/ckt61-base99/templates/rc26-shape.bin"),
).names;
const d = JSON.parse(
	readFileSync("output/ckt61-progressive/inputs/rc26-shape.sbs.json", "utf8"),
);
const auditTasks: number[] = [];
for (let ti = 0; ti < d.targets.length; ti++)
	if (wanted.has(names[d.targets[ti]])) auditTasks.push(ti);
const w = launch(
	resolve("output/ckt61-speed/rust-target/release/ckt61-stream.exe"),
	[
		"output/ckt61-progressive/inputs/rc26-shape.sbs.json",
		join(root, "tools/ckt_v4_upstream_role_tables.json"),
		join(
			root,
			"research/.cache/ckt-long-code-audit-20261118/error-profile-all-roles.json",
		),
		"scripts/data/ckt61-search-approximation.json",
	],
);
let current: any;
try {
	await w.ready;
	const a = "abcdefghijklmnopqrstuvwxyz";
	current = await w.request({
		id: "examples",
		layout: { initial: a, final: a },
		options: { auditTasks },
	});
} finally {
	w.child.stdin.end();
	if (w.child.exitCode === null)
		await new Promise((r) => w.child.once("exit", r));
}
const currentRows = current.audit.map((x: any) => ({
	text: names[d.targets[x.task]],
	code: x.outcome[0],
	rank: x.outcome[1],
	aux: x.outcome[2],
}));
const lookup =
	"abcdefghijklmnopqrstuvwxyz".repeat(3) +
	"ABCDEFGHIJKLMNOPQRSTUVWXYZ".repeat(3);
const coverage = [];
for (const [text, reading] of [
	["模式", "mo2 shi4"],
	["输入法", "shu1 ru4 fa3"],
	["人工智能", "ren2 gong1 zhi4 neng2"],
]) {
	const nameId = names.indexOf(text),
		ti = d.targets.indexOf(nameId);
	const selectable = new Set(
		d.routeIds
			.slice(d.taskOffsets[ti], d.taskOffsets[ti + 1])
			.map((s: number) =>
				d.tokens
					.slice(d.signatureOffsets[s], d.signatureOffsets[s + 1])
					.map((t: number) => lookup[t])
					.join(""),
			),
	);
	if ([...text].length === 2)
		for (const code of [...selectable])
			if (
				code.length === 4 &&
				/^[b-df-hj-np-tv-z][aeuio][b-df-hj-np-tv-z]/.test(code)
			)
				selectable.add(code.slice(0, 3));
	coverage.push({
		text,
		standard: ckt61StandardCodes("rc26-shape", text, reading.split(" ")),
		sbs: sbsCodes("rc26-shape", text, reading.split(" ")).map((r) => ({
			...r,
			selectable: selectable.has(r.code),
			currentlyCompetitionOnly: !selectable.has(r.code),
		})),
	});
}
// Print only short executable-source excerpts, never the embedded payload.
const html = readFileSync(join(root, "a7_CKT_R11.html"), "utf8");
const patterns = [
	/pageActionMs.{0,100}/g,
	/selectionRate.{0,120}/g,
	/加辅.{0,110}/g,
	/翻页.{0,110}/g,
];
const htmlExcerpts = patterns.flatMap((re) =>
	[...html.matchAll(re)].slice(0, 8).map((m) => m[0]),
);
writeFileSync(
	`${out}/examples.json`,
	JSON.stringify(
		{
			definition:
				"5.2 without production pins or ABA ownership; current 6.1 v3 unfixed; legacy-with-ABA isolates a missing stage, not a fully aligned task set",
			legacy,
			legacyAba,
			current: currentRows,
			coverage,
			htmlExcerpts,
		},
		null,
		2,
	),
);
console.log(
	JSON.stringify(
		{ legacy, legacyAba, current: currentRows, coverage },
		null,
		2,
	),
);
