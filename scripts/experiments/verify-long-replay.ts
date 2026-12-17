/** 独立重放完整汉字段，校验切分拼接后的实际输出，而非只核对候选。 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, join, basename } from "node:path";
import { ALL_BENCHMARK_SCHEMES } from "../lib/benchmark-schemes";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import { withReadOnlySbxhSource } from "../lib/sbxh-benchmark-source";

const [id, directory = "output/ckt-v6-long-production"] = process.argv.slice(2);
const base = resolve(directory);
const summary = JSON.parse(
	readFileSync(join(base, `${id}-summary.json`), "utf8"),
);
const rows = readFileSync(join(base, `${id}-paths.jsonl`), "utf8")
	.trim()
	.split("\n")
	.map((line) => JSON.parse(line));
const scheme = ALL_BENCHMARK_SCHEMES.find((s) => s.id === id);
assert.ok(scheme || id === "sbxh", "小鹤为静态码表，不冒充 Rime 重放");
const options = {
	cacheRoot: join(base, "replay-cache", id),
	compiledCacheRoot: join(base, "compiled", id),
};
const oracle =
	id === "sbxh"
		? withReadOnlySbxhSource(
				process.env.SBXH_SOURCE_DIR ?? join(process.env.APPDATA!, "Rime"),
				(directory) =>
					new RimeCandidateOracle(["sbxh"], {
						...options,
						externalSbxhDirectory: directory,
					}),
			)
		: new RimeCandidateOracle([scheme!.schemaId], options);
const failures: any[] = [];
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
	assert.equal(
		basename(oracle.cacheDirectory()),
		basename(summary.evidence.cache),
		"部署指纹变化，不能验证旧结果",
	);
	for (const row of rows) {
		const keys = row.tokens
			.map(
				(token: any) =>
					token.displayCode
						.replace(/[⇧?]/gu, "")
						.replace(/\{PageDown\}/gu, "\uff56")
						.replace(/\{PageUp\}/gu, "\uff55")
						.replace(/\[Space\]/gu, " ")
						.replace(/\[([0-9])\]/gu, "$1") + (token.separator ? " " : ""),
			)
			.join("");
		const actual = oracle.replayCommittedText(keys);
		if (actual !== row.text)
			failures.push({
				group: row.group,
				index: row.index,
				text: row.text,
				actual,
				keys,
				tokens: row.tokens,
			});
		tested++;
		if (tested % 500 === 0)
			console.log(
				JSON.stringify({
					id,
					tested,
					total: rows.length,
					failures: failures.length,
				}),
			);
	}
	writeFileSync(
		join(base, `${id}-replay-validation.json`),
		JSON.stringify(
			{ id, tested, sourceSampleSha256: summary.sampleSha256, failures },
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
	`${id}: ${failures.length} 个汉字段实际输出不符`,
);
console.log(`${id}: ${tested} 个完整汉字段重放通过`);
