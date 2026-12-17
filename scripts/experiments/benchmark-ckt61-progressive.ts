import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { deserialize, serialize } from "bun:jsc";
const { launch } = require("./benchmark-ckt61-resident.js");
const scheme = process.argv[2] || "rc26-shape";
const benchmark =
	process.argv[3] ||
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
const out = "output/ckt61-progressive";
mkdirSync(out, { recursive: true });
const file = existsSync(`output/ckt61-aba/${scheme}.json`)
	? `output/ckt61-aba/${scheme}.json`
	: `output/ckt61-rust/${scheme}.json`;
const alpha = "abcdefghijklmnopqrstuvwxyz",
	layout = { initial: alpha, final: alpha };
const worker = launch(
	resolve("output/ckt61-speed/rust-target/release/ckt61-stream.exe"),
	[
		file,
		join(benchmark, "tools/ckt_v4_upstream_role_tables.json"),
		join(
			benchmark,
			"research/.cache/ckt-long-code-audit-20261118/error-profile-all-roles.json",
		),
	],
);
const result: any = { scheme };
try {
	result.ready = await worker.ready;
	const validation = await worker.request({
		id: "validate",
		layout,
		options: { algorithm: "progressive", allOutcomes: true },
	});
	const expected = deserialize(
		readFileSync(`output/ckt-equivalence/${scheme}/progressive.bin`),
	);
	writeFileSync(
		`${out}/${scheme}-validation.bin`,
		serialize(validation.allOutcomes),
	);
	if (validation.allOutcomes.length !== expected.length)
		throw Error("task count mismatch");
	for (let ti = 0; ti < expected.length; ti++)
		for (let k = 0; k < 7; k++) {
			const a = validation.allOutcomes[ti][k],
				b = expected[ti][k];
			if (
				typeof a === "number"
					? Math.abs(a - b) > 1e-10 * Math.max(1, Math.abs(b))
					: a !== b
			)
				throw Error(`${scheme} task ${ti} field ${k}: ${a} != ${b}`);
		}
	result.validatedTasks = expected.length;
	for (const [name, options] of [
		["exact", {}],
		["progressive", { algorithm: "progressive" }],
		["unbalanced", { algorithm: "progressive", lengthBalance: false }],
		["standardOnly", { algorithm: "progressive", abaSelectable: false }],
	]) {
		await worker.request({ id: "warm", layout, options });
		const samples = [];
		for (let i = 0; i < 3; i++)
			samples.push(
				await worker.request({ id: `${name}${i}`, layout, options }),
			);
		result[name] = { samples };
	}
	result.profile = await worker.request({
		id: "profile",
		layout,
		options: { algorithm: "progressive", profile: true },
	});
	const med = (x: any[]) => x.map((s) => s.seconds).sort((a, b) => a - b)[1];
	console.log(
		JSON.stringify({
			scheme,
			validated: result.validatedTasks,
			exact: med(result.exact.samples),
			progressive: med(result.progressive.samples),
			unbalanced: med(result.unbalanced.samples),
			profile: result.profile.profile,
			peak: result.profile.memory.peakMiB,
		}),
	);
	writeFileSync(`${out}/${scheme}.json`, JSON.stringify(result, null, 2));
} finally {
	worker.child.stdin.end();
	if (worker.child.exitCode === null)
		await new Promise((r) => worker.child.once("exit", r));
}
