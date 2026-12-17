import { assertSingleBenchmarkGate } from "./lib/single-benchmark-gate";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
	closeSync,
	existsSync,
	mkdirSync,
	openSync,
	readFileSync,
	readdirSync,
	writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { ROOT, rootPath } from "./lib/paths";
import { ALL_BENCHMARK_SCHEMES } from "./lib/benchmark-schemes";
import {
	singleArgument,
	singleBenchmarkCharacters,
} from "./lib/single-benchmark-input";

const base = resolve(
	singleArgument("--output-dir") ?? rootPath("output/single-current"),
);
const mode = singleArgument("--mode") ?? "trial";
assert.ok(["trial", "formal"].includes(mode));
const schemas = [
	...ALL_BENCHMARK_SCHEMES.map((s) => s.schemaId),
	"sbxh",
	"flypy",
];
const sbxh = resolve(
	singleArgument("--sbxh-dir") ?? join(process.env.APPDATA ?? "", "Rime"),
);
const flypy = resolve(
	singleArgument("--flypy-dir") ?? "C:/Program Files/WindInput/data_custom",
);
mkdirSync(base, { recursive: true });
const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const save = (path: string, value: unknown) =>
	writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
const hash = (path: string) =>
	createHash("sha256").update(readFileSync(path)).digest("hex");

function runtimeSnapshot(dll: string) {
	const files: Record<string, string> = {};
	const add = (path: string) => {
		for (const item of readdirSync(path, { withFileTypes: true })) {
			const file = join(path, item.name);
			if (item.isDirectory()) add(file);
			else files[file] = hash(file);
		}
	};
	for (const name of readdirSync(dirname(dll)).filter((name) =>
		name.endsWith(".dll"),
	))
		files[join(dirname(dll), name)] = hash(join(dirname(dll), name));
	const shared = resolve(
		process.env.RIME_SHARED_DATA ?? join(dirname(dll), "data"),
	);
	files[join(shared, "essay.txt")] = hash(join(shared, "essay.txt"));
	if (existsSync(join(shared, "opencc"))) add(join(shared, "opencc"));
	return files;
}

function snapshot() {
	const files: Record<string, string> = {};
	const tree = (directory: string) => {
		for (const item of readdirSync(directory, { withFileTypes: true })) {
			const path = join(directory, item.name);
			if (
				item.isDirectory() &&
				!["node_modules", ".git", "output", "bin"].includes(item.name)
			)
				tree(path);
			else if (
				item.isFile() &&
				/\.(ts|js|json|yaml|txt|tsv|dll|wdat|bin|lua)$/u.test(item.name)
			)
				files[relative(ROOT, path).replaceAll("\\", "/")] = hash(path);
		}
	};
	for (const directory of [
		"scripts",
		"lua",
		"config",
		"deps/rime-radical-pinyin",
	])
		tree(rootPath(directory));
	for (const name of readdirSync(ROOT))
		if (/^snow_.*\.(yaml|txt)$/u.test(name) && !name.endsWith(".custom.yaml"))
			files[name] = hash(rootPath(name));
	for (const directory of [
		join(sbxh, "lua"),
		join(sbxh, "build"),
		...(existsSync(join(sbxh, "opencc")) ? [join(sbxh, "opencc")] : []),
		join(flypy, "schemas/flypy"),
	])
		tree(directory);
	for (const path of [
		rootPath("spec/fixtures/default.yaml"),
		...[
			"default.yaml",
			"sbfh.yaml",
			"sbpy.dict.yaml",
			"sbpy.schema.yaml",
			"sbpy.unihan.dict.yaml",
			"sbyp.schema.yaml",
			"sbxlm.ico",
		]
			.map((name) => join(sbxh, name))
			.filter(existsSync),
		join(sbxh, "sbxh.schema.yaml"),
		join(sbxh, "sbxh.dict.yaml"),
		join(sbxh, "sbxlm.yaml"),
		join(flypy, "config.toml"),
		join(flypy, "schemas/flypy.schema.toml"),
	])
		files[path] = hash(path);
	return files;
}
const files = snapshot();
const fingerprint = createHash("sha256")
	.update(JSON.stringify(files))
	.digest("hex");
const manifestPath = join(base, "sources.json");
if (existsSync(manifestPath))
	assert.equal(
		json(manifestPath).fingerprint,
		fingerprint,
		"批次源码变化，必须使用新输出目录",
	);
else save(manifestPath, { fingerprint, files });
const input = join(base, "input.json");
const sample = join(base, "sample.json");

function run(script: string, args: string[], log: string) {
	const began = performance.now();
	console.log(`${new Date().toISOString()} ${script} ${args.join(" ")}`);
	const fd = openSync(log, "w");
	let result;
	try {
		result = spawnSync(
			process.execPath,
			[rootPath("scripts", script), ...args],
			{ cwd: ROOT, stdio: ["ignore", fd, fd] },
		);
	} finally {
		closeSync(fd);
	}
	assert.equal(
		result.status,
		0,
		`${script} 失败：${log}\n${readFileSync(log, "utf8").slice(-3000)}`,
	);
	const errors = readFileSync(log, "utf8")
		.split(/\r?\n/u)
		.filter((line) =>
			/Lua\w*::\w+ error\(|Error opening (?:reversedb|db)|attempt to index a nil value/u.test(
				line,
			),
		);
	assert.equal(errors.length, 0, `运行错误：${errors.slice(0, 5).join("\n")}`);
	return performance.now() - began;
}
if (!existsSync(input))
	run(
		"prepare-character-conflict-probes.ts",
		[
			input,
			"--normative-8105",
			"--current-layout",
			"--expand-unknown-shapes",
			"--qingyun-character-mode",
		],
		join(base, "input.log"),
	);
const inputSha256 = hash(input);
const rows = singleBenchmarkCharacters();
if (!existsSync(sample))
	save(sample, [
		...new Set(
			[...rows.slice(0, 700), ...rows.filter((_, i) => i % 53 === 0)].map(
				(r) => r.text,
			),
		),
	]);

function worker(
	schema: string,
	directory: string,
	reference = false,
	trial = false,
) {
	mkdirSync(directory, { recursive: true });
	const args = trial ? ["--sample", sample] : [];
	if (reference) args.push("--reference-cache");
	let wallMs: number;
	if (schema === "sbxh")
		wallMs = run(
			"experiments/bench-single-sbxh-static.ts",
			[
				"--compiled-cache-root",
				join(base, "compiled", schema),
				"--source-dir",
				sbxh,
				"--output-dir",
				join(directory, schema),
				...args,
			],
			join(directory, `${schema}.log`),
		);
	else if (schema === "flypy")
		wallMs = run(
			"experiments/bench-single-flypy-static.ts",
			["--source-dir", flypy, "--output-dir", join(directory, schema), ...args],
			join(directory, `${schema}.log`),
		);
	else
		wallMs = run(
			"experiments/bench-single-static.ts",
			[
				schema,
				"-",
				directory,
				"--input",
				input,
				"--compiled-cache-root",
				join(base, "compiled", schema),
				...args,
			],
			join(directory, `${schema}.log`),
		);
	return {
		...json(join(directory, schema, "bench.json")),
		workerWallMs: wallMs,
	};
}
const deployment = (result: any) => ({
	fingerprint: result.fingerprint,
	options: result.options,
	variant: result.variant,
	inputSha256: result.inputSha256 ?? null,
	runtimeDll: result.runtimeDll,
	runtimeDllSha256: result.runtimeDllSha256,
});
const gatePath = join(base, "trial-gate.json");
const statePath = join(base, "state.json");
const state: any = {
	mode,
	fingerprint,
	startedAt: new Date().toISOString(),
	completed: [],
};
save(statePath, state);
try {
	if (mode === "trial") {
		save(gatePath, { status: "running", passed: false, fingerprint });
		const deployments: Record<string, any> = {};
		const runtimes: Record<string, any> = {};
		const measurements: any[] = [];
		const selection =
			singleArgument("--schemas")?.split(",") ??
			schemas.filter((s) => s !== "flypy");
		for (const schema of selection) {
			assert.ok(schemas.includes(schema));
			let expected: any;
			for (const [round, reference] of [true, false, false, true].entries()) {
				state.current = { schema, round, reference };
				save(statePath, state);
				const result = worker(
					schema,
					join(base, "trial", `${schema}-${round}`),
					reference,
					true,
				);
				const actualRuntime = runtimeSnapshot(result.runtimeDll);
				if (runtimes[result.runtimeDll])
					assert.deepEqual(
						actualRuntime,
						runtimes[result.runtimeDll],
						"DLL 或共享数据变化",
					);
				else runtimes[result.runtimeDll] = actualRuntime;
				const contract = {
					...deployment(result),
					rows: result.rows,
					sets: result.sets,
					options: result.options,
					fingerprint: result.fingerprint,
					variant: result.variant,
					inputSha256: result.inputSha256 ?? null,
				};
				if (expected)
					assert.deepEqual(
						contract,
						expected,
						`新旧结果不同：${schema}/${round}`,
					);
				else expected = contract;
				deployments[schema] = deployment(result);
				measurements.push({
					schema,
					round,
					reference,
					queryMs: result.queryMs,
					workerWallMs: result.workerWallMs,
					executions: result.executions,
					observedCodes: result.observedCodes,
					rows: result.rows.length,
				});
				save(join(base, "measurements.json"), measurements);
			}
			state.completed.push(schema);
			save(statePath, state);
		}
		const means = selection.map((schema) => {
			const track = (reference: boolean) =>
				measurements.filter(
					(r) => r.schema === schema && r.reference === reference,
				);
			const mean = (a: any[], key: string) =>
				a.reduce((s, r) => s + r[key], 0) / a.length;
			const referenceMs = mean(track(true), "queryMs"),
				optimizedMs = mean(track(false), "queryMs");
			return {
				schema,
				referenceMs,
				optimizedMs,
				speedup: referenceMs / optimizedMs,
				referenceExecutions: mean(track(true), "executions"),
				optimizedExecutions: mean(track(false), "executions"),
			};
		});
		const passed =
			means.every((r) => r.optimizedExecutions <= r.referenceExecutions) &&
			means.reduce((s, r) => s + r.optimizedMs, 0) <
				means.reduce((s, r) => s + r.referenceMs, 0);
		assert.deepEqual(snapshot(), files, "运行期间来源变化，禁止放行");
		for (const [dll, frozen] of Object.entries(runtimes))
			assert.deepEqual(runtimeSnapshot(dll), frozen, "运行期间共享依赖变化");
		for (const d of Object.values(deployments))
			assert.equal(hash(d.runtimeDll), d.runtimeDllSha256, "DLL 运行期间变化");
		const gate = {
			status: "complete",
			deployments,
			runtimes,
			passed,
			fingerprint,
			inputSha256,
			sampleSha256: hash(sample),
			schemas: selection,
			means,
			completedAt: new Date().toISOString(),
			differences: 0,
		};
		save(gatePath, gate);
		assert.ok(passed, "未证实性能提升，正式采集不放行");
	} else {
		const gate = json(gatePath);
		assertSingleBenchmarkGate(gate, {
			fingerprint,
			inputSha256,
			sampleSha256: hash(sample),
			schemas: schemas.filter((s) => s !== "flypy"),
		});
		for (const [dll, frozen] of Object.entries(gate.runtimes))
			assert.deepEqual(runtimeSnapshot(dll), frozen, "试跑后运行时依赖变化");
		for (const d of Object.values(gate.deployments) as any[])
			assert.equal(hash(d.runtimeDll), d.runtimeDllSha256, "试跑后 DLL 已变化");
		for (const schema of schemas) {
			state.current = { schema };
			save(statePath, state);
			const report = worker(schema, join(base, "formal"));
			if (schema !== "flypy")
				assert.deepEqual(
					deployment(report),
					gate.deployments[schema],
					"正式部署必须与试跑相同",
				);
			assert.equal(report.rows.length, 8105);
			assert.match(report.variant, /^production/);
			state.completed.push(schema);
			save(statePath, state);
		}
		run(
			"experiments/summarize-single-static.ts",
			[join(base, "formal")],
			join(base, "summary.log"),
		);
	}
	assert.deepEqual(snapshot(), files, "运行期间来源变化，本轮作废");
	state.status = "complete";
} catch (error) {
	if (mode === "trial")
		save(gatePath, {
			status: "failed",
			passed: false,
			fingerprint,
			error: String(error),
		});
	state.status = "failed";
	state.error = String(error);
	throw error;
} finally {
	state.updatedAt = new Date().toISOString();
	save(statePath, state);
}
