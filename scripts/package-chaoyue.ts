import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { dump, load } from "js-yaml";
import { schemes } from "./ci-scope";
import { ROOT } from "./lib/paths";
import { collectRimeFiles } from "./lib/release-package";
import { prepareRuntimeAssets } from "./lib/runtime-assets";
import { VERSION } from "./version";

type PackageFiles = Record<string, Uint8Array>;

export function collectChaoyueFiles(source: string): PackageFiles {
	prepareRuntimeAssets(source);
	const files: PackageFiles = collectRimeFiles(source);
	const config = load(
		readFileSync(join(source, "config/chaoyue/default.yaml"), "utf8"),
	) as Record<string, any>;
	const customization = load(
		readFileSync(join(source, "snow_schema_menu_default_patch.yaml"), "utf8"),
	) as { patch: Record<string, unknown> };
	config.schema_list = schemes.map(({ schema }) => ({ schema }));
	config.switcher.hotkeys = customization.patch["switcher/hotkeys"];
	files["default.yaml"] = strToU8(
		dump(config, { lineWidth: -1, noRefs: true }),
	);
	files["info.yaml"] = strToU8(
		dump(
			{
				name: "冰雪拼音",
				author: "谭淞宸；ChenZhu-Xie（fork 维护）",
				version: VERSION,
				description: "冰雪拼音十一套正式方案，超越输入法鸿蒙版专用包",
				url: "https://github.com/ChenZhu-Xie/rime-snow-pinyin",
				use_theme: { default: "themes/default" },
			},
			{ lineWidth: -1 },
		),
	);
	return files;
}

export function validateChaoyueFiles(files: PackageFiles) {
	const requireFile = (name: string) => {
		if (!files[name]) throw new Error(`超越包缺少 ${name}`);
	};
	requireFile("info.yaml");
	requireFile("default.yaml");
	const config = load(strFromU8(files["default.yaml"])) as {
		schema_list: { schema: string }[];
	};
	const schemas = config.schema_list?.map(({ schema }) => schema);
	if (
		JSON.stringify(schemas) !==
		JSON.stringify(schemes.map(({ schema }) => schema))
	)
		throw new Error("schema_list 必须只包含当前十一套正式方案");
	for (const id of schemas) requireFile(`${id}.schema.yaml`);

	function references(node: unknown) {
		if (!node || typeof node !== "object") return;
		for (const [key, value] of Object.entries(node)) {
			if (key === "dictionary" && typeof value === "string" && value)
				requireFile(`${value}.dict.yaml`);
			if (key === "dependencies" && Array.isArray(value))
				for (const id of value) requireFile(`${id}.schema.yaml`);
			if ((key === "import_tables" || key === "packs") && Array.isArray(value))
				for (const id of value) requireFile(`${id}.dict.yaml`);
			if (key === "__include" || key === "__patch") {
				for (const ref of Array.isArray(value) ? value : [value]) {
					if (
						typeof ref !== "string" ||
						ref.endsWith("?") ||
						!ref.includes(":")
					)
						continue;
					const external = ref.split(":")[0];
					if (external && !external.startsWith("/"))
						requireFile(
							external.endsWith(".yaml") ? external : `${external}.yaml`,
						);
				}
			}
			references(value);
		}
	}
	for (const [name, data] of Object.entries(files)) {
		if (!name.endsWith(".yaml")) continue;
		// Rime 词典只把 ... 之前的头部作为 YAML 解析，避免把百万词条当配置。
		const content = strFromU8(data).split(/^\.\.\.\s*$/m)[0];
		references(load(content));
	}
	return { schemas, entries: Object.keys(files).length };
}

if (import.meta.main) {
	const output = resolve(process.argv[2] || "output/snow-pinyin-chaoyue.zip");
	const files = collectChaoyueFiles(ROOT);
	validateChaoyueFiles(files);
	const archive = zipSync(files, { level: 6 });
	const result = validateChaoyueFiles(unzipSync(archive));
	mkdirSync(dirname(output), { recursive: true });
	writeFileSync(output, archive);
	console.log(
		`✓ ${output}：${result.schemas.length} 套方案，${result.entries} 个文件，${archive.length} 字节`,
	);
}
