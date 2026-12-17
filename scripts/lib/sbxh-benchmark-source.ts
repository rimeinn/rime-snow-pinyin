import assert from "node:assert/strict";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { load, dump } from "js-yaml";

/** 声笔 Lua 直接更新 extended Memory；原生 translator 的只读开关不足以冻结它。 */
export function withReadOnlySbxhSource<T>(
	source: string,
	use: (directory: string) => T,
): T {
	const directory = mkdtempSync(join(tmpdir(), "snow-sbxh-readonly-"));
	try {
		for (const name of [
			"default.yaml",
			"sbfh.yaml",
			"sbpy.dict.yaml",
			"sbpy.schema.yaml",
			"sbpy.unihan.dict.yaml",
			"sbxh.dict.yaml",
			"sbxh.schema.yaml",
			"sbxlm.ico",
			"sbxlm.yaml",
			"sbyp.schema.yaml",
			"lua",
			"opencc",
		])
			if (existsSync(join(source, name)))
				cpSync(join(source, name), join(directory, name), { recursive: true });
		mkdirSync(join(directory, "build"));
		for (const name of readdirSync(join(source, "build")))
			if (
				/^(?:bihua|sbpy(?:\.(?:base|ext|tencent))?|sbxh(?:\.extended)?|sbxh2|sbyp|zhlf)\.(?:prism\.bin|reverse\.bin|schema\.yaml|table\.bin)$/u.test(
					name,
				)
			)
				cpSync(join(source, "build", name), join(directory, "build", name));
		const schema = load(
			readFileSync(join(directory, "sbxh.schema.yaml"), "utf8"),
		) as Record<string, any>;
		assert.ok(
			schema.translator && schema.extended,
			"需要审阅新的声笔学习命名空间",
		);
		schema.translator.stop_change = true;
		schema.extended.enable_user_dict = false;
		writeFileSync(
			join(directory, "sbxh.schema.yaml"),
			dump(schema, { lineWidth: -1, noRefs: true }),
		);
		return use(directory);
	} finally {
		assert.ok(
			resolve(directory).startsWith(resolve(tmpdir()) + sep) &&
				directory.includes("snow-sbxh-readonly-"),
		);
		rmSync(directory, { recursive: true, force: true });
	}
}
