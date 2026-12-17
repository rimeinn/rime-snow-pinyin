import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { strFromU8 } from "fflate";
import { load } from "js-yaml";
import { RADICAL_SUBMODULE, RIME_DEPENDENCIES } from "./rime-dependencies";
import { runtimeAssetFiles } from "./runtime-assets";

export type PackageFiles = Record<string, Uint8Array>;
export const MAIN_SCHEMAS = [
	"snow_sipin",
	"snow_sanpin",
	"snow_yipin",
	"snow_jiandao",
	"snow_qingyun",
];
export const EXTRA_SCHEMAS = [
	"snow_lanpin",
	"snow_landao",
	"snow_hepin",
	"snow_hedao",
	"snow_liandao",
	"snow_huandao",
];
export const HELPER_FILES = [
	"snow-keymap-windows.exe",
	"snow_keymap_launcher.dll",
	"snow-keymap-macos",
	"snow-keymap-linux",
];

export function collectRimeFiles(
	source: string,
	helpers = false,
): PackageFiles {
	const files: PackageFiles = {};
	const tracked = execFileSync("git", ["ls-files", "-z"], {
		cwd: source,
		encoding: "utf8",
		windowsHide: true,
	}).split("\0");
	for (const name of new Set([...tracked, ...runtimeAssetFiles(source)])) {
		if (
			!(
				/^snow_[^/]+\.(?:yaml|txt)$/.test(name) ||
				(name.startsWith("lua/") && !name.startsWith("lua/snow/bin/"))
			)
		)
			continue;
		if (existsSync(join(source, name)))
			files[name] = readFileSync(join(source, name));
	}
	for (const name of runtimeAssetFiles(source))
		if (!files[name])
			throw new Error(
				`缺少运行时索引 ${name}，请运行 bun scripts/prepare-runtime-assets.ts`,
			);
	for (const name of RIME_DEPENDENCIES) {
		const nested = join(source, RADICAL_SUBMODULE, name);
		files[name] = readFileSync(
			existsSync(nested) ? nested : join(source, name),
		);
	}
	if (helpers)
		for (const name of HELPER_FILES)
			files[`lua/snow/bin/${name}`] = readFileSync(
				join(source, "lua/snow/bin", name),
			);
	return files;
}

function references(data: Uint8Array): string[] {
	const result = new Set<string>();
	function visit(node: unknown) {
		if (!node || typeof node !== "object") return;
		for (const [key, value] of Object.entries(node)) {
			if (key === "dictionary" && typeof value === "string" && value)
				result.add(`${value}.dict.yaml`);
			if (
				["dependencies", "import_tables", "packs"].includes(key) &&
				Array.isArray(value)
			)
				for (const id of value)
					result.add(
						`${id}.${key === "dependencies" ? "schema" : "dict"}.yaml`,
					);
			if (key === "__include" || key === "__patch")
				for (const ref of Array.isArray(value) ? value : [value]) {
					if (
						typeof ref !== "string" ||
						ref.endsWith("?") ||
						!ref.includes(":")
					)
						continue;
					const name = ref.split(":")[0];
					if (name && !name.startsWith("/"))
						result.add(name.endsWith(".yaml") ? name : `${name}.yaml`);
				}
			visit(value);
		}
	}
	visit(load(strFromU8(data).split(/^\.\.\.\s*$/m)[0]));
	return [...result];
}

export function validateInstallation(files: PackageFiles, schemas: string[]) {
	for (const id of schemas)
		if (!files[`${id}.schema.yaml`])
			throw new Error(`安装包缺少 ${id}.schema.yaml`);
	for (const [name, data] of Object.entries(files))
		if (name.endsWith(".yaml"))
			for (const ref of references(data))
				if (!files[ref]) throw new Error(`${name} 缺少依赖 ${ref}`);
}

export function splitReleaseFiles(files: PackageFiles) {
	const required = new Set(MAIN_SCHEMAS.map((id) => `${id}.schema.yaml`));
	const queue = [...required];
	for (const name of queue)
		for (const ref of references(files[name]))
			if (!required.has(ref)) {
				if (!files[ref]) throw new Error(`${name} 缺少依赖 ${ref}`);
				required.add(ref);
				queue.push(ref);
			}
	const main: PackageFiles = {},
		extra: PackageFiles = {};
	for (const [name, data] of Object.entries(files)) {
		const optional =
			!required.has(name) &&
			(name === "snow_shenyun_common.yaml" ||
				EXTRA_SCHEMAS.some((id) =>
					new RegExp(`(?:^|/)${id}(?:[._]|$)`).test(name),
				));
		(optional ? extra : main)[name] = data;
	}
	validateInstallation(main, MAIN_SCHEMAS);
	validateInstallation({ ...main, ...extra }, [
		...MAIN_SCHEMAS,
		...EXTRA_SCHEMAS,
	]);
	return { main, extra, full: files };
}
