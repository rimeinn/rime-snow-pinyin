"use strict";
const fs = require("node:fs"),
	path = require("node:path"),
	cp = require("node:child_process"),
	rl = require("node:readline"),
	assert = require("node:assert/strict");
const { ALPHABET } = require("../research/ckt61-template.js");
const { pathCost, searchParameters } = require("../research/ckt61-core.js");
const contract = require("../data/ckt61-contract.json");
const root = path.resolve(__dirname, "../.."),
	benchmark =
		process.argv[2] ||
		"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
const out = path.resolve(
	process.env.CKT61_BENCH_OUTPUT || path.join(root, "output/ckt61-speed"),
);
const base99 = process.env.CKT61_BASE99 === "1";
const nativeRoot = path.join(root, "output/ckt61-speed");
function launch(command, args) {
	const child = cp.spawn(command, args, {
		cwd: root,
		windowsHide: true,
		stdio: ["pipe", "pipe", "inherit"],
	});
	let pending, readyResolve, readyReject;
	const ready = new Promise((resolve, reject) => {
		readyResolve = resolve;
		readyReject = reject;
	});
	rl.createInterface({ input: child.stdout }).on("line", (line) => {
		try {
			const data = JSON.parse(line);
			if (data.ready) readyResolve(data);
			else if (pending) {
				const p = pending;
				pending = null;
				data.error ? p.reject(Error(data.error)) : p.resolve(data);
			} else throw Error("unexpected response");
		} catch (error) {
			readyReject(error);
			pending?.reject(error);
		}
	});
	child.on("error", (error) => {
		readyReject(error);
		pending?.reject(error);
	});
	child.on("exit", (code, signal) => {
		if (code || pending) {
			const error = Error(
				`worker exit ${code}, signal ${signal}, pending ${Boolean(pending)}`,
			);
			readyReject(error);
			pending?.reject(error);
		}
	});
	return {
		child,
		ready,
		request: (data) =>
			new Promise((resolve, reject) => {
				assert.ok(!pending);
				pending = { resolve, reject };
				child.stdin.write(JSON.stringify(data) + "\n");
			}),
	};
}
function swap(text, a, b) {
	return [...text].map((c) => (c === a ? b : c === b ? a : c)).join("");
}
function stats(values) {
	const s = [...values].sort((a, b) => a - b);
	return {
		samples: values,
		median: s[Math.floor(s.length / 2)],
		mean: values.reduce((a, b) => a + b, 0) / values.length,
		min: s[0],
		max: s.at(-1),
	};
}
async function main() {
	const referenceCosts = {};
	for (const id of ["classic-shape", "classic-tone"]) {
		if (base99) {
			const worker = launch("bun", [
				"scripts/experiments/ckt61-stream.ts",
				path.join(out, "templates", id + ".compact.bin"),
				benchmark,
			]);
			await worker.ready;
			const r = await worker.request({
				id: "reference",
				layout: { initial: ALPHABET, final: ALPHABET },
			});
			referenceCosts[id] = r.tracks.map(
				(t) => (t.motor + t.cognitive) / t.mass,
			);
			worker.child.stdin.end();
			await new Promise((resolve) => worker.child.once("exit", resolve));
		} else {
			const tracks = Array.from({ length: 5 }, () => ({ mass: 0, cost: 0 }));
			for await (const line of rl.createInterface({
				input: fs.createReadStream(
					path.join(root, "output/ckt61-static-v4-block", id + "-paths.jsonl"),
				),
				crlfDelay: Infinity,
			})) {
				const p = JSON.parse(line),
					c = pathCost(p, searchParameters()),
					t = tracks[Math.min(p.length, 5) - 1];
				t.mass += p.weight;
				t.cost += p.weight * (c.motor + c.cognitive);
			}
			referenceCosts[id] = tracks.map((t) => t.cost / t.mass);
		}
	}
	const references = {
		costs: referenceCosts,
		q: contract.profiles["21x26-untoned"].q,
	};
	const identity = { initial: ALPHABET, final: ALPHABET };
	const layouts = [
		identity,
		{ initial: swap(ALPHABET, "b", "p"), final: ALPHABET },
		{ initial: ALPHABET, final: swap(ALPHABET, "j", "k") },
		{ initial: swap(ALPHABET, "f", "h"), final: ALPHABET },
		{ initial: ALPHABET, final: swap(ALPHABET, "n", "l") },
	];
	const result = {
		version: 1,
		layouts,
		v61: {},
		v52: {},
		interpretation:
			"resident full evaluation; different task universes; frozen physical sound groups; no score cache; sequential workers",
	};
	for (const id of ["rc26-shape", "rc26-tone"]) {
		const worker = launch("bun", [
			"scripts/experiments/ckt61-stream.ts",
			path.join(out, "templates", id + ".compact.bin"),
			benchmark,
		]);
		try {
			const ready = await worker.ready;
			console.log(JSON.stringify({ version: "6.1", id, ready }));
			const legacy = await worker.request({
				id: "legacy-parity",
				layout: identity,
				options: { legacyEngineering: !base99 },
			});
			const prior = JSON.parse(
				fs.readFileSync(
					path.join(
						root,
						base99
							? "output/ckt61-base99/static"
							: "output/ckt61-static-v4-block",
						id + ".json",
					),
				),
			);
			assert.equal(legacy.taskHash, prior.taskHash);
			for (let i = 0; i < 5; i++)
				for (const [field, value] of Object.entries(
					prior.scenarios.central.tracks[i],
				))
					assert.ok(
						Math.abs(value - legacy.tracks[i][field]) <=
							Math.max(1e-6, Math.abs(value) * 1e-12),
						`${id}/${i}/${field}`,
					);
			const changedFull = await worker.request({
				id: "changed-full",
				layout: layouts[1],
				options: { references, forceRebuildLong: true },
			});
			const changedFast = await worker.request({
				id: "changed-fast",
				layout: layouts[1],
				options: { references },
			});
			assert.deepEqual(
				changedFast.tracks,
				changedFull.tracks,
				`${id}: invariant long-bucket reuse parity`,
			);
			await worker.request({
				id: "warmup",
				layout: identity,
				options: { references },
			});
			const samples = [];
			for (let i = 0; i < layouts.length; i++) {
				const start = performance.now();
				const response = await worker.request({
					id: i,
					layout: layouts[i],
					options: { references },
				});
				samples.push({
					...response,
					wallSeconds: (performance.now() - start) / 1000,
				});
				console.log(
					JSON.stringify({
						version: "6.1",
						id,
						sample: i,
						seconds: response.seconds,
					}),
				);
			}
			result.v61[id] = {
				ready,
				legacyParity: true,
				changedLayoutLongReuseParity: true,
				samples,
				compute: stats(samples.map((s) => s.seconds)),
				wall: stats(samples.map((s) => s.wallSeconds)),
			};
		} finally {
			worker.child.stdin.end();
			if (worker.child.exitCode === null && worker.child.signalCode === null)
				await new Promise((resolve) => worker.child.once("exit", resolve));
		}
		fs.writeFileSync(
			path.join(out, "timing.json"),
			JSON.stringify(result, null, 2),
		);
	}
	const native = launch(
		path.join(
			nativeRoot,
			"rust-target/release/score-untoned-r2-v52-stream.exe",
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
		const ready = await native.ready;
		const data = require(
			path.join(benchmark, "tools/score_completion_ckt_v4.js"),
		).loadPayload(path.join(benchmark, "a7_CKT_R11.html"));
		const { HEADS, FINALS } = require(
			path.join(benchmark, "tools/ckt_v4_scheme_fixture.js"),
		);
		const entry = data.entries.find((e) => e.id === "RC26-39a5bfdc045342cd");
		const state = (layout) =>
			[
				...HEADS.map(
					(h) => layout.initial[entry.initialMap[h].charCodeAt(0) - 65],
				),
				...FINALS.map(
					(f) => layout.final[entry.finalMap[f].charCodeAt(0) - 65],
				),
			].map((c) => c.charCodeAt(0) - 97);
		await native.request({ id: "warmup", state: state(identity) });
		const samples = [];
		for (let i = 0; i < layouts.length; i++) {
			const start = performance.now();
			const response = await native.request({
				id: String(i),
				state: state(layouts[i]),
			});
			samples.push({
				...response,
				wallSeconds: (performance.now() - start) / 1000,
			});
		}
		result.v52 = {
			ready,
			samples,
			compute: stats(samples.map((s) => s.seconds)),
			wall: stats(samples.map((s) => s.wallSeconds)),
		};
	} finally {
		native.child.stdin.end();
		if (native.child.exitCode === null && native.child.signalCode === null)
			await new Promise((resolve) => native.child.once("exit", resolve));
	}
	result.pairedComputeRatios = layouts.map(
		(_, i) =>
			(result.v61["rc26-shape"].samples[i].seconds +
				result.v61["rc26-tone"].samples[i].seconds) /
			result.v52.samples[i].seconds,
	);
	result.ratioOfMedians =
		(result.v61["rc26-shape"].compute.median +
			result.v61["rc26-tone"].compute.median) /
		result.v52.compute.median;
	fs.writeFileSync(
		path.join(out, "timing.json"),
		JSON.stringify(result, null, 2) + "\n",
	);
	console.log(
		JSON.stringify({
			done: true,
			ratioOfMedians: result.ratioOfMedians,
			pairedRatios: result.pairedComputeRatios,
		}),
	);
}
module.exports = { launch };
if (require.main === module)
	main().catch((error) => {
		console.error(error);
		process.exitCode = 1;
	});
