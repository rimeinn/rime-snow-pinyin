/** 仅迁移本次 shenyun_sbs 只读补丁未影响的四套已完成结果；不放行受影响缓存。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
	cpSync,
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import { load } from "js-yaml";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import { ALL_BENCHMARK_SCHEMES } from "../lib/benchmark-schemes";
import { rootPath } from "../lib/paths";

const [fromArg, toArg, baselineArg, id] = process.argv.slice(2);
assert.ok(
	["sipin", "oc21-shape", "oc21-tone", "qingyun"].includes(id),
	"受影响方案禁止迁移",
);
const from = resolve(fromArg),
	to = resolve(toArg);
mkdirSync(to, { recursive: true });
const baseline = readFileSync(resolve(baselineArg), "utf8");
const current = readFileSync(
	rootPath("scripts/lib/rime-candidate-oracle.ts"),
	"utf8",
);
const withoutPatch = (text: string) =>
	text.slice(0, text.indexOf("function writeReadOnlyPatch(")) +
	text.slice(text.indexOf("const SBXH_SOURCE_FILES"));
assert.equal(
	withoutPatch(current),
	withoutPatch(baseline),
	"查询实现发生其他变化，禁止迁移",
);
const oldInputs = JSON.parse(
	readFileSync(join(from, "production-inputs.json"), "utf8"),
);
for (const [path, hash] of Object.entries(oldInputs.files)) {
	const expected = path.endsWith("rime-candidate-oracle.ts")
		? baseline
		: readFileSync(path);
	assert.equal(
		createHash("sha256").update(expected).digest("hex"),
		hash,
		`源输入发生其他变化：${path}`,
	);
}
const scheme = ALL_BENCHMARK_SCHEMES.find((s) => s.id === id)!;
const summary = JSON.parse(
	readFileSync(join(from, `${id}-summary.json`), "utf8"),
);
const oldFingerprint = basename(summary.evidence.cache);
const oldBuild = rootPath(
	"output/ckt-v6-long-production/compiled",
	id,
	oldFingerprint,
	"build",
);
const oracle = new RimeCandidateOracle([scheme.schemaId], {
	cacheRoot: join(to, "cache", id),
	compiledCacheRoot: join(to, "compiled", id),
});
try {
	const build = join(
		(oracle as unknown as { dataDirectory: string }).dataDirectory,
		"build",
	);
	const compared: string[] = [];
	for (const name of readdirSync(oldBuild)) {
		if (!name.endsWith(".schema.yaml")) continue;
		const before = load(readFileSync(join(oldBuild, name), "utf8")) as Record<
			string,
			unknown
		>;
		const after = load(readFileSync(join(build, name), "utf8")) as Record<
			string,
			unknown
		>;
		delete before.__build_info;
		delete after.__build_info;
		assert.deepEqual(after, before, `部署行为不一致：${name}`);
		compared.push(name);
	}
	assert.ok(compared.includes(scheme.schemaId + ".schema.yaml"));
	const destination = oracle.cacheDirectory();
	assert.ok(existsSync(summary.evidence.cache));
	for (const name of readdirSync(summary.evidence.cache))
		if (name.endsWith(".jsonl"))
			cpSync(join(summary.evidence.cache, name), join(destination, name));
	oracle.selectSchema(scheme.schemaId);
	oracle.setOptions({
		popping: true,
		buffered: false,
		character: false,
		ascii_mode: false,
		full_shape: false,
		traditionalization: false,
	});
	oracle.auditCachedQueries();
	summary.evidence.migration = {
		reason:
			"Only unused schemas' shenyun_sbs read-only patch changed; identical selected/dependency compiled configs excluding build metadata; unchanged query implementation",
		from: summary.evidence.cache,
		to: destination,
		compared,
		originalSummarySha256: createHash("sha256")
			.update(readFileSync(join(from, `${id}-summary.json`)))
			.digest("hex"),
	};
	summary.evidence.cache = destination;
	for (const suffix of ["paths.jsonl", "paths.tsv"])
		cpSync(join(from, `${id}-${suffix}`), join(to, `${id}-${suffix}`));
	writeFileSync(
		join(to, `${id}-summary.json`),
		JSON.stringify(summary, null, 2) + "\n",
	);
	console.log(JSON.stringify({ id, migrated: true, compared, destination }));
} finally {
	oracle.close();
}
