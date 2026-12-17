import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { strFromU8, unzipSync, zipSync } from "fflate";
import { load } from "js-yaml";
import { schemes } from "./ci-scope";
import { collectChaoyueFiles, validateChaoyueFiles } from "./package-chaoyue";
import { ROOT } from "./lib/paths";
import { VERSION } from "./version";

const files = collectChaoyueFiles(ROOT);

test("超越包根目录有注册文件、十一套生产方案及完整依赖，源码原样保留", () => {
	const result = validateChaoyueFiles(files);
	expect(result.schemas).toEqual(schemes.map(({ schema }) => schema));
	const config = load(strFromU8(files["default.yaml"])) as any;
	const info = load(strFromU8(files["info.yaml"])) as any;
	expect(info.version).toBe(VERSION);
	expect(info.use_theme.default).toBe("themes/default");
	expect(config.config_version).toBe("2026-12-11-3");
	expect(config.switcher.hotkeys).toEqual([
		"Control+Shift+grave",
		"Control+Shift+asciitilde",
	]);
	expect(config.menu.page_size).toBe(6);
	expect(files["default.custom.yaml"]).toBeUndefined();
	expect(
		Object.keys(files).some((name) => name.startsWith("lua/snow/bin/")),
	).toBe(false);
	expect(strFromU8(files["lua/snow/shape_filter.lua"])).toBe(
		readFileSync(`${ROOT}/lua/snow/shape_filter.lua`, "utf8"),
	);
	// 小体积地验证 ZIP 也保留顶层注册文件和 lua 子目录，无包装目录。
	const archive = unzipSync(
		zipSync(
			Object.fromEntries(
				["info.yaml", "default.yaml", "lua/snow/shape_filter.lua"].map(
					(name) => [name, files[name]],
				),
			),
		),
	);
	expect(Object.keys(archive).sort()).toEqual([
		"default.yaml",
		"info.yaml",
		"lua/snow/shape_filter.lua",
	]);
});

test("缺部件方案、词典或公共配置时拒绝打包", () => {
	for (const name of [
		"radical_pinyin.schema.yaml",
		"radical_pinyin.dict.yaml",
		"snow_shenyun_common.yaml",
		"snow_pinyin.base.dict.yaml",
	]) {
		const broken = { ...files };
		delete broken[name];
		expect(() => validateChaoyueFiles(broken)).toThrow(name);
	}
});

test("拒绝外层目录和误列的内部方案", () => {
	expect(() =>
		validateChaoyueFiles(
			Object.fromEntries(
				Object.entries(files).map(([name, data]) => [`wrapper/${name}`, data]),
			),
		),
	).toThrow("info.yaml");
	const broken = {
		...files,
		"default.yaml": new TextEncoder().encode(
			strFromU8(files["default.yaml"]).replace("snow_sipin", "snow_pinyin"),
		),
	};
	expect(() => validateChaoyueFiles(broken)).toThrow("schema_list");
});
