/** 只读核对提前提交前缀；不写观测缓存，不调用 Rime，不将推导项数当成提速率。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ALL_BENCHMARK_SCHEMES } from "../lib/benchmark-schemes";

const base = resolve(process.argv[2] ?? "output/current-5500");
const results = ALL_BENCHMARK_SCHEMES.filter((scheme) =>
	readdirSync(base).includes(`${scheme.id}-summary.json`),
).map((scheme) => {
	const summary = JSON.parse(
		readFileSync(join(base, `${scheme.id}-summary.json`), "utf8"),
	);
	const files = readdirSync(summary.evidence.cache).filter(
		(file) => file.startsWith(`${scheme.schemaId}-`) && file.endsWith(".jsonl"),
	);
	const caches = files.map((file) => {
		const path = join(summary.evidence.cache, file);
		const bytes = readFileSync(path);
		const text = bytes.toString("utf8");
		const rows = text
			.slice(0, text.lastIndexOf("\n") + 1)
			.split("\n")
			.filter(Boolean)
			.map((line) => JSON.parse(line));
		const seen = new Map<
			string,
			{ candidates: string[]; commit: string; completed: boolean }
		>();
		let inferable = 0,
			rejected = 0;
		for (const { code, ...observation } of rows) {
			const prior = seen.get(code);
			if (prior)
				assert.deepEqual(observation, prior, `同码观测冲突：${path}/${code}`);
			if (observation.commit && !observation.completed) {
				rejected++;
				for (let length = 1; length < code.length; length++) {
					const prefix = seen.get(code.slice(0, length));
					if (!prefix?.commit) continue;
					assert.deepEqual(
						observation,
						{ candidates: [], commit: prefix.commit, completed: false },
						`前缀推导冲突：${path}/${code}`,
					);
					inferable++;
					break;
				}
			}
			seen.set(code, observation);
		}
		return {
			path,
			sha256: createHash("sha256").update(bytes).digest("hex"),
			records: rows.length,
			rejected,
			inferable,
			conflicts: 0,
		};
	});
	return { id: scheme.id, schema: scheme.schemaId, caches };
});
const result = {
	definition:
		"按文件原记录顺序核对所有已完成方案；仅审计可由先前观测推导的拒绝项，不等于实际可省调用或耗时比例",
	results,
};
writeFileSync(
	join(base, "prefix-inference-audit.json"),
	JSON.stringify(result, null, 2) + "\n",
);
console.log(
	JSON.stringify(
		results.map((row) => ({
			id: row.id,
			inferable: row.caches.reduce((n, cache) => n + cache.inferable, 0),
			conflicts: 0,
		})),
		null,
		2,
	),
);
