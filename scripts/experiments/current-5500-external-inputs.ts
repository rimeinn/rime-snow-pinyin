import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { rootPath } from "../lib/paths";

/** 仅冻结发布配置、词典和 Lua，排除外部用户词典与自定义补丁。 */
export function checkExternalInputs(output: string) {
	const sources = {
		sbxh: join(process.env.APPDATA ?? "", "Rime"),
		flypy: "C:/Program Files/WindInput/data_custom",
	};
	const files: Record<string, string> = {};
	const add = (path: string) => {
		assert.ok(existsSync(path), `外部来源缺失：${path}`);
		files[path.replaceAll("\\", "/")] = createHash("sha256")
			.update(readFileSync(path))
			.digest("hex");
	};
	const tree = (path: string, accept: RegExp) => {
		for (const item of readdirSync(path, { withFileTypes: true }).sort((a, b) =>
			a.name.localeCompare(b.name),
		)) {
			if (item.isDirectory()) tree(join(path, item.name), accept);
			else if (item.isFile() && accept.test(item.name))
				add(join(path, item.name));
		}
	};
	for (const name of [
		"default.yaml",
		"sbfh.yaml",
		"sbpy.dict.yaml",
		"sbpy.schema.yaml",
		"sbpy.unihan.dict.yaml",
		"sbxh.dict.yaml",
		"sbxh.schema.yaml",
		"sbxlm.yaml",
		"sbyp.schema.yaml",
	]) {
		const path = join(sources.sbxh, name);
		if (existsSync(path)) add(path);
	}
	add(rootPath("spec/fixtures/default.yaml"));
	add(join(sources.sbxh, "sbxh.schema.yaml"));
	tree(join(sources.sbxh, "lua"), /\.lua$/u);
	tree(
		join(sources.sbxh, "build"),
		/^(?:bihua|sbpy(?:\.(?:base|ext|tencent))?|sbxh(?:\.extended)?|sbxh2|sbyp|zhlf)\.(?:prism\.bin|reverse\.bin|schema\.yaml|table\.bin)$/u,
	);
	add(join(sources.flypy, "schemas/flypy.schema.toml"));
	tree(join(sources.flypy, "schemas/flypy"), /\.(?:wdat|yaml)$/u);
	const target = join(resolve(output), "external-inputs.json");
	const snapshot = { sources, files };
	if (existsSync(target))
		assert.deepEqual(
			JSON.parse(readFileSync(target, "utf8")),
			snapshot,
			"外部方案来源在本批次发生变化",
		);
	else {
		mkdirSync(resolve(output), { recursive: true });
		writeFileSync(target, JSON.stringify(snapshot, null, 2) + "\n");
	}
	const execution: Record<string, string> = {};
	for (const name of [
		"scripts/benchmark-flypy-5000.ts",
		"scripts/benchmark-sbxh-5000.ts",
		"scripts/固顶编译器.ts",
		"scripts/固顶替代.ts",
		"scripts/experiments/current-5500-external-inputs.ts",
		"scripts/experiments/run-current-5500.ps1",
		"scripts/experiments/summarize-current-5500.ts",
		"scripts/experiments/verify-long-replay.ts",
		"scripts/lib/sbxh-benchmark-source.ts",
		"docs/shenyun-10aaf1dda23f-mapping.json",
		"scripts/data/legacy-schemes/3658e22/schemas/snow_sanpin.schema.yaml",
	])
		execution[name] = createHash("sha256")
			.update(readFileSync(rootPath(name)))
			.digest("hex");
	const executionPath = join(resolve(output), "execution-inputs.json");
	if (existsSync(executionPath))
		assert.deepEqual(
			JSON.parse(readFileSync(executionPath, "utf8")),
			execution,
			"评测执行源码变化，请另选批次目录",
		);
	else writeFileSync(executionPath, JSON.stringify(execution, null, 2) + "\n");
	console.log(`外部来源 ${Object.keys(files).length} 项摘要一致`);
	return snapshot;
}
if (import.meta.main)
	checkExternalInputs(process.argv[2] ?? "output/current-5500");
