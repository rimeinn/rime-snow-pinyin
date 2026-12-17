/** Instrument an output-only source copy; production scorer and scores stay frozen. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { deserialize } from "bun:jsc";
import { createHash } from "node:crypto";
const { launch } = require("./benchmark-ckt61-resident.js");
const root =
	process.argv.slice(2).find((a) => !a.startsWith("--")) ||
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
const out = "output/ckt61-progressive/deep-profile",
	native = `${out}/native`;
mkdirSync(`${native}/src`, { recursive: true });
const source = "scripts/experiments/ckt61-rust";
function nativeFile(file: string, content: string | Buffer) {
	const next = Buffer.from(content);
	if (!existsSync(file) || !readFileSync(file).equals(next))
		writeFileSync(file, next);
}
let rust = readFileSync(`${source}/src/progressive.rs`, "utf8");
function patch(a: string, b: string) {
	assert.equal(
		rust.split(a).length,
		2,
		`nonunique instrumentation anchor: ${a}`,
	);
	rust = rust.replace(a, b);
}
patch(
	"        let mut keys = vec![Key([0; 3]); self.aba.len()];",
	"        let prep_start = Instant::now();\n        let mut keys = vec![Key([0; 3]); self.aba.len()];",
);
patch(
	"        let owners: HashMap<usize, Option<Key>>",
	"        let decode_ms = prep_start.elapsed().as_secs_f64()*1000.0;\n        let policy_start=Instant::now();\n        let owners: HashMap<usize, Option<Key>>",
);
patch(
	"        let mut remaining = self.remaining.clone();",
	"        let policy_ms=policy_start.elapsed().as_secs_f64()*1000.0;\n        let buffers_start=Instant::now();\n        let mut remaining = self.remaining.clone();",
);
patch(
	"        let build_seconds = began.elapsed().as_secs_f64();",
	"        let buffers_ms=buffers_start.elapsed().as_secs_f64()*1000.0;\n        let mut collect_ms=0.0; let mut sort_ms=0.0; let mut policy_bucket_ms=0.0; let mut rank_write_ms=0.0;\n        let mut counts=Vec::new();\n        let build_seconds = began.elapsed().as_secs_f64();",
);
patch(
	"            let mut bucket_index: NumericMap<Key, usize>",
	"            let mut scanned=0usize; let mut retained=0usize; let mut written=0usize;\n            let mut bucket_index: NumericMap<Key, usize>",
);
patch(
	"                let mut ids = d.competitor_ids",
	"                scanned += d.competitor_offsets[s+1]-d.competitor_offsets[s];\n                let mut ids = d.competitor_ids",
);
patch(
	"            for (key, ids, head) in buckets.iter_mut() {",
	"            if let Some(t)=bucket_start {collect_ms+=t.elapsed().as_secs_f64()*1000.0;}\n            retained+=buckets.iter().map(|b|b.1.len()).sum::<usize>();\n            for (key, ids, head) in buckets.iter_mut() {\n                let sort_start=profiling.then(Instant::now);",
);
patch(
	"                ids.dedup();",
	"                ids.dedup();\n                if let Some(t)=sort_start {sort_ms+=t.elapsed().as_secs_f64()*1000.0;}",
);
patch(
	'                if n == 3 && d.capacity == "21x26" {',
	'                let policy_bucket_start=profiling.then(Instant::now);\n                if n == 3 && d.capacity == "21x26" {',
);
patch(
	"                for (i, &id) in ids.iter().enumerate() {",
	"                if let Some(t)=policy_bucket_start {policy_bucket_ms+=t.elapsed().as_secs_f64()*1000.0;}\n                let rank_write_start=profiling.then(Instant::now);\n                for (i, &id) in ids.iter().enumerate() {",
);
patch(
	"                        let id = d.competitor_ids[j];",
	"                        written+=1;\n                        let id = d.competitor_ids[j];",
);
patch(
	"                    s = signature_next[s];\n                }",
	"                    s = signature_next[s];\n                }\n                if let Some(t)=rank_write_start {rank_write_ms+=t.elapsed().as_secs_f64()*1000.0;}",
);
patch(
	"            let route_start = profiling.then(Instant::now);",
	'            counts.push(json!({"length":n,"signatures":self.by_length[n].len(),"scanned":scanned,"retained":retained,"rankWritten":written,"buckets":buckets.len(),"active":active.len()}));\n            let route_start = profiling.then(Instant::now);',
);
patch(
	'"routeMs":route_ms',
	'"routeMs":route_ms,"deep":{"decodeMs":decode_ms,"policyMs":policy_ms,"buffersMs":buffers_ms,"collectMs":collect_ms,"sortDedupMs":sort_ms,"bucketPolicyMs":policy_bucket_ms,"rankWriteMs":rank_write_ms,"counts":counts}',
);
// Batch independent bucket operations into phases in this diagnostic copy.
// This needs only four timers per code length instead of millions of timers.
// Keep text_rank assignment and edge writeback together within each bucket.
const bucketBegin = rust.indexOf(
	"            for (key, ids, head) in buckets.iter_mut() {",
);
const bucketEnd = rust.indexOf(
	"            if let Some(t) = bucket_start {",
	bucketBegin,
);
assert(bucketBegin >= 0 && bucketEnd > bucketBegin);
const bucketBody = rust.slice(bucketBegin, bucketEnd);
const policyBody = bucketBody.slice(
	bucketBody.indexOf("                if n == 3"),
	bucketBody.indexOf("                if let Some(t)=policy_bucket_start"),
);
const rankBody = bucketBody.slice(
	bucketBody.indexOf("                for (i, &id)"),
	bucketBody.indexOf("                if let Some(t)=rank_write_start"),
);
assert(
	policyBody.includes("fixed.get(key)") && rankBody.includes("edge_ranks[j]"),
);
rust =
	rust.slice(0, bucketBegin) +
	`
            let sort_start=profiling.then(Instant::now);
            for (_,ids,_) in buckets.iter_mut() {ids.sort_unstable_by_key(|&id| d.order[id]); ids.dedup();}
            if let Some(t)=sort_start {sort_ms+=t.elapsed().as_secs_f64()*1000.0;}
            let balance_start=profiling.then(Instant::now);
            if balanced && d.capacity=="21x26" && n>=4 {
                for (key,ids,_) in buckets.iter_mut() {
                    if (0..n).all(|i|key_at(*key,i)<26) {*ids=balance(std::mem::take(ids),&d.lengths);}
                }
            }
            if let Some(t)=balance_start {balance_ms+=t.elapsed().as_secs_f64()*1000.0;}
            let policy_start=profiling.then(Instant::now);
            for (key,ids,_) in buckets.iter_mut() {
${policyBody}
            }
            if let Some(t)=policy_start {policy_bucket_ms+=t.elapsed().as_secs_f64()*1000.0;}
            let rank_start=profiling.then(Instant::now);
            for (_,ids,head) in buckets.iter_mut() {
${rankBody}
            }
            if let Some(t)=rank_start {rank_write_ms+=t.elapsed().as_secs_f64()*1000.0;}
` +
	rust.slice(bucketEnd);
nativeFile(`${native}/src/progressive.rs`, rust);
nativeFile(`${native}/src/main.rs`, readFileSync(`${source}/src/main.rs`));
nativeFile(
	`${native}/Cargo.toml`,
	readFileSync(`${source}/Cargo.toml`, "utf8").replace(
		'name = "ckt61-stream"',
		'name = "ckt61-deep-profile"',
	),
);
nativeFile(`${native}/Cargo.lock`, readFileSync(`${source}/Cargo.lock`));
execFileSync(
	"cargo",
	[
		"build",
		"--release",
		"--offline",
		"--manifest-path",
		`${native}/Cargo.toml`,
		"--target-dir",
		`${out}/target`,
	],
	{ stdio: "inherit", windowsHide: true },
);
const alpha = "abcdefghijklmnopqrstuvwxyz",
	layout = { initial: alpha, final: alpha };
for (const id of ["oc21-shape", "oc21-tone", "rc26-shape", "rc26-tone"]) {
	// Drop the deserialized source before launching the resident process.
	const names: string[] = deserialize(
		readFileSync(`output/ckt61-base99/templates/${id}.bin`),
	).names;
	const input = `output/ckt61-progressive/inputs/${id}.sbs.json`;
	let d = JSON.parse(readFileSync(input, "utf8"));
	const wanted = new Set([
		"模式",
		"实时",
		"时区",
		"比",
		"可以",
		"什么",
		"因为",
		"这些",
	]);
	const auditTasks: number[] = [];
	for (let ti = 0; ti < d.targets.length; ti++)
		if (d.taskLengths[ti] === 1 || wanted.has(names[d.targets[ti]]))
			auditTasks.push(ti);
	const labels = Object.fromEntries(
		auditTasks.map((ti) => [
			ti,
			{
				text: names[d.targets[ti]],
				weight: d.weights[ti],
				length: d.taskLengths[ti],
			},
		]),
	);
	const taskHash = d.taskHash;
	const example = names.indexOf("模式"),
		ti = d.targets.indexOf(example);
	const lookup = alpha.repeat(3) + alpha.toUpperCase().repeat(3);
	const modeRoutes = d.routeIds
		.slice(d.taskOffsets[ti], d.taskOffsets[ti + 1])
		.map((s: number) =>
			[...d.tokens.slice(d.signatureOffsets[s], d.signatureOffsets[s + 1])]
				.map((t: number) => lookup[t])
				.join(""),
		);
	d = null;
	Bun.gc(true);
	const w = launch(resolve(`${out}/target/release/ckt61-deep-profile.exe`), [
		input,
		join(root, "tools/ckt_v4_upstream_role_tables.json"),
		join(
			root,
			"research/.cache/ckt-long-code-audit-20261118/error-profile-all-roles.json",
		),
		"scripts/data/ckt61-search-approximation.json",
	]);
	try {
		await w.ready;
		await w.request({ id: "warm", layout });
		const samples = process.argv.includes("--ablation-only")
			? JSON.parse(readFileSync(`${out}/${id}.json`, "utf8")).samples
			: [];
		for (
			let i = 0;
			i < (process.argv.includes("--ablation-only") ? 0 : 3);
			i++
		) {
			const sample = await w.request({
				id: `deep${i}`,
				layout,
				options: { profile: true },
			});
			assert.equal(sample.taskHash, taskHash);
			assert.deepEqual(
				sample.tracks,
				JSON.parse(
					readFileSync(`output/ckt61-progressive/scores-v2/${id}.json`, "utf8"),
				).sample.tracks,
			);
			samples.push(sample);
		}
		const audit = await w.request({
			id: "examples",
			layout,
			options: { auditTasks },
		});
		assert.deepEqual(audit.tracks, samples[0].tracks);
		const withoutStandardFixed = await w.request({
			id: "without-standard-pins",
			layout,
			options: { standardFixed: false },
		});
		const hashes = Object.fromEntries(
			[
				`${source}/src/main.rs`,
				`${source}/src/progressive.rs`,
				`${native}/src/main.rs`,
				`${native}/src/progressive.rs`,
				"scripts/data/ckt61-search-approximation.json",
				input,
			].map((file) => [
				file,
				createHash("sha256").update(readFileSync(file)).digest("hex"),
			]),
		);
		writeFileSync(
			`${out}/${id}.json`,
			JSON.stringify(
				{
					definition:
						"output-only diagnostic copy batches independent bucket phases; exact scored-track equality required; not the ordinary-throughput binary",
					hashes,
					samples,
					labels,
					audit: audit.audit,
					modeRoutes,
					withoutStandardFixed,
				},
				null,
				2,
			),
		);
		console.log(
			JSON.stringify({
				id,
				withoutStandardFixedCosts: withoutStandardFixed.tracks.map(
					(t: any) => (t.motor + t.cognitive) / t.mass,
				),
				modeRoutes,
			}),
		);
	} finally {
		w.child.stdin.end();
		if (w.child.exitCode === null)
			await new Promise((r) => w.child.once("exit", r));
	}
	Bun.gc(true);
}
console.log(`Deep profiles and single-character examples saved to ${out}`);
