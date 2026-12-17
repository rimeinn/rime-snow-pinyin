import { expect, test } from "bun:test";
import { strFromU8, unzipSync, zipSync } from "fflate";
import { readFileSync } from "node:fs";
import { ROOT } from "./lib/paths";
import {
	collectRimeFiles,
	EXTRA_SCHEMAS,
	MAIN_SCHEMAS,
	splitReleaseFiles,
	validateInstallation,
} from "./lib/release-package";
import { runtimeAssetFiles } from "./lib/runtime-assets";

const source = collectRimeFiles(ROOT);
const { main, extra, full } = splitReleaseFiles(source);

test("分组快捷键表按主包五套、extra 六套分发，完整版包含十一套", () => {
	for (const [schemas, files] of [
		[MAIN_SCHEMAS, main],
		[EXTRA_SCHEMAS, extra],
	] as const) {
		for (const schema of schemas) {
			const path = `lua/snow/shortcuts/${schema}.svg`;
			expect(files[path]).toBeDefined();
			expect(strFromU8(full[path])).toContain("快捷键");
		}
	}
	expect(
		Object.keys(full).filter((path) => path.startsWith("lua/snow/shortcuts/")),
	).toHaveLength(11);
});

test("完整版可独立安装十一套方案，内容等于主包叠加 extra", () => {
	validateInstallation(full, [...MAIN_SCHEMAS, ...EXTRA_SCHEMAS]);
	expect(Object.keys(full).sort()).toEqual(
		Object.keys({ ...main, ...extra }).sort(),
	);
	for (const [name, data] of Object.entries({ ...main, ...extra }))
		expect(full[name]).toBe(data);
	expect(full["snow_pinyin.tencent.dict.yaml"]).toBeDefined();
	expect(full["lua/snow/snow.lua"]).toBeDefined();
	expect(full["radical_pinyin.schema.yaml"]).toBeDefined();
});

test("主包可独立安装五套方案，extra 只补充六套番外且不覆盖主包", () => {
	validateInstallation(main, MAIN_SCHEMAS);
	validateInstallation({ ...main, ...extra }, [
		...MAIN_SCHEMAS,
		...EXTRA_SCHEMAS,
	]);
	for (const schema of MAIN_SCHEMAS)
		expect(main[`${schema}.schema.yaml`]).toBeDefined();
	for (const schema of EXTRA_SCHEMAS) {
		expect(main[`${schema}.schema.yaml`]).toBeUndefined();
		expect(extra[`${schema}.schema.yaml`]).toBeDefined();
	}
	expect(Object.keys(extra).filter((name) => name in main)).toEqual([]);
	expect(Object.keys({ ...main, ...extra }).sort()).toEqual(
		Object.keys(source).sort(),
	);
	expect(extra["snow_pinyin.tencent.dict.yaml"]).toBeUndefined();
	expect(extra["lua/snow/snow.lua"]).toBeUndefined();
	expect(main["lua/snow/brackets/words.txt"]).toBeDefined();
	// 原有两套经典方案也使用这两份名称带番外前缀的笔画依赖。
	expect(main["snow_landao_bihua.schema.yaml"]).toBeDefined();
	expect(main["snow_lanpin_bihua.schema.yaml"]).toBeDefined();
});

test("ZIP 根目录可直接叠加解压，全部索引保留原始内容", () => {
	const assets = runtimeAssetFiles(ROOT);
	const roundtrip = {
		...unzipSync(
			zipSync(
				Object.fromEntries(
					assets
						.filter((name) => name in main)
						.map((name) => [name, main[name]]),
				),
			),
		),
		...unzipSync(
			zipSync(
				Object.fromEntries(
					assets
						.filter((name) => name in extra)
						.map((name) => [name, extra[name]]),
				),
			),
		),
	};
	for (const name of assets)
		expect(strFromU8(roundtrip[name])).toBe(
			readFileSync(`${ROOT}/${name}`, "utf8"),
		);
});

test("缺主包依赖或只安装 extra 会被拒绝", () => {
	expect(() => validateInstallation(extra, EXTRA_SCHEMAS)).toThrow();
	const broken = { ...main };
	delete broken["snow_lanpin_bihua.schema.yaml"];
	expect(() => validateInstallation(broken, MAIN_SCHEMAS)).toThrow(
		"snow_lanpin_bihua.schema.yaml",
	);
});
