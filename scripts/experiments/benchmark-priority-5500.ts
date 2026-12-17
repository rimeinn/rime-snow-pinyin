/** 同一真实路径算法，只先跑 original5500；不改变长文批次输入。 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import { plugin } from "bun";
const base = resolve(process.argv[3]);
mkdirSync(base, { recursive: true });
const scope = {
	group: "original5500",
	wrapperSha256: createHash("sha256")
		.update(readFileSync(import.meta.path))
		.digest("hex"),
};
const manifest = join(base, "corpus-scope.json");
if (existsSync(manifest))
	assert.deepEqual(JSON.parse(readFileSync(manifest, "utf8")), scope);
else writeFileSync(manifest, JSON.stringify(scope, null, 2) + "\n");
plugin({
	name: "priority-original5500",
	setup(builder) {
		builder.onLoad({ filter: /benchmark-long-corpus\.ts$/ }, (args) => {
			const source = readFileSync(args.path, "utf8");
			const marker = "for (const group of groups)";
			assert.ok(source.includes(marker));
			return {
				contents: source.replace(
					marker,
					'groups.splice(1);\nassert.equal(groups[0].id, "original5500");\n' +
						marker,
				),
				loader: "ts",
			};
		});
	},
});
await import("./benchmark-long-corpus");
