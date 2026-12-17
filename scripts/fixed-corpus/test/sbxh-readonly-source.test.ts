import assert from "node:assert/strict";
import { test } from "node:test";
import {
	mkdtempSync,
	mkdirSync,
	writeFileSync,
	readFileSync,
	existsSync,
	rmSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { load } from "js-yaml";
import { withReadOnlySbxhSource } from "../../lib/sbxh-benchmark-source";

test("声笔学习隔离覆盖 Lua Memory，同时不复制用户库或改变来源", () => {
	const source = mkdtempSync(join(tmpdir(), "snow-sbxh-test-"));
	let staged = "";
	try {
		mkdirSync(join(source, "build"));
		mkdirSync(join(source, "sbxh.userdb"));
		const original =
			"schema: { schema_id: sbxh }\ntranslator: { stop_change: false, forced_selection: true }\nextended: { dictionary: sbxh.extended, enable_user_dict: true }\n";
		writeFileSync(join(source, "sbxh.schema.yaml"), original);
		writeFileSync(join(source, "build", "sbxh.extended.table.bin"), "frozen");
		writeFileSync(join(source, "sbxh.custom.yaml"), "private");
		withReadOnlySbxhSource(source, (directory) => {
			staged = directory;
			const schema = load(
				readFileSync(join(directory, "sbxh.schema.yaml"), "utf8"),
			) as any;
			assert.equal(schema.translator.stop_change, true);
			assert.equal(schema.translator.forced_selection, true);
			assert.equal(schema.extended.enable_user_dict, false);
			assert.equal(schema.extended.dictionary, "sbxh.extended");
			assert.equal(
				readFileSync(
					join(directory, "build", "sbxh.extended.table.bin"),
					"utf8",
				),
				"frozen",
			);
			assert.equal(existsSync(join(directory, "sbxh.userdb")), false);
			assert.equal(existsSync(join(directory, "sbxh.custom.yaml")), false);
		});
		assert.equal(existsSync(staged), false);
		assert.equal(
			readFileSync(join(source, "sbxh.schema.yaml"), "utf8"),
			original,
		);
	} finally {
		rmSync(source, { recursive: true, force: true });
	}
});
