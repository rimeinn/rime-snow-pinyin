/** 正式混合文本逐行实回放；额外500字与第十篇同源，不冒充独立样本。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { exact500Articles } from "../exact_500_articles";
import { ALL_BENCHMARK_SCHEMES } from "../lib/benchmark-schemes";
import { readBenchmarkReplayCache } from "../lib/benchmark-replay";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import { rootPath } from "../lib/paths";

const [id, directory] = process.argv.slice(2);
assert.ok(directory, "必须指定验证输出目录");
const base = resolve(directory);
const scheme = ALL_BENCHMARK_SCHEMES.find((s) => s.id === id);
assert.ok(scheme || id === "sbxh", "小鹤为静态码表，不冒充 Rime 回放");
const source = rootPath(
	"output/benchmark-replays",
	id === "sbxh" ? "sbxh.json" : "internal.json",
);
const replay = readBenchmarkReplayCache(source).schemes[id];
assert.equal(replay.length, exact500Articles.length);
const oracle = new RimeCandidateOracle([scheme?.schemaId ?? "sbxh"], {
	externalSbxhDirectory:
		id === "sbxh" ? join(process.env.APPDATA!, "Rime") : undefined,
	cacheRoot: join(base, "mixed-replay-cache", id),
	compiledCacheRoot: join(base, "compiled", id),
});
const failures: unknown[] = [];
let tested = 0;
try {
	oracle.selectSchema(scheme?.schemaId ?? "sbxh");
	if (scheme)
		oracle.setOptions({
			popping: true,
			buffered: false,
			character: false,
			ascii_mode: false,
			full_shape: false,
			traditionalization: false,
		});
	for (const [articleIndex, article] of exact500Articles.entries()) {
		assert.equal(replay[articleIndex].length, article.lines.length);
		for (const [lineIndex, text] of article.lines.entries()) {
			const tokens = replay[articleIndex][lineIndex];
			const keys = tokens
				.map(([, code]) =>
					code
						.replace(/[⇧?]/gu, "")
						.replace(/\{PageDown\}/gu, "\uff56")
						.replace(/\{PageUp\}/gu, "\uff55")
						.replace(/\[Space\]/gu, " ")
						.replace(/\[([0-9])\]/gu, "$1")
						.replaceAll("_", " "),
				)
				.join("");
			const actual = oracle.replayCommittedText(keys);
			if (actual !== text)
				failures.push({
					article: article.id,
					lineIndex,
					text,
					actual,
					keys,
					tokens,
				});
			tested++;
		}
	}
	writeFileSync(
		join(base, `${id}-mixed-replay-validation.json`),
		JSON.stringify(
			{
				id,
				tested,
				sourceSha256: createHash("sha256")
					.update(readFileSync(source))
					.digest("hex"),
				failures,
			},
			null,
			2,
		) + "\n",
	);
} finally {
	oracle.close();
}
assert.equal(
	failures.length,
	0,
	`${id}: ${failures.length} 个混合文本行实际输出不符`,
);
console.log(`${id}: ${tested} 行混合文本回放通过；额外500字同源于第十篇`);
