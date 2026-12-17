/** 本机隔离 DLL 回归：继承翻译器也必须禁学习；不操作桌面方案。 */
import assert from "node:assert/strict";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { load } from "js-yaml";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
const output = resolve(
	process.argv[2] ?? "output/benchmark-readonly-regression",
);
mkdirSync(output, { recursive: true });
const ids = ["snow_hedao", "snow_hepin", "snow_huandao"];
const oracle = new RimeCandidateOracle(ids, {
	cacheRoot: join(output, "cache"),
	compiledCacheRoot: join(output, "compiled"),
});
const evidence: unknown[] = [];
try {
	const data = (oracle as unknown as { dataDirectory: string }).dataDirectory;
	for (const schema of ids) {
		const config = load(
			readFileSync(join(data, "build", schema + ".schema.yaml"), "utf8"),
		) as Record<string, any>;
		for (const namespace of ["shenyun", "shenyun_sbs", "pinyin", "vacancy"])
			assert.equal(
				config[namespace].enable_user_dict,
				false,
				schema + "/" + namespace,
			);
		assert.equal(config.translator.enable_schema_user_dict, false);
		evidence.push({
			schema,
			readOnlyNamespaces: [
				"shenyun",
				"shenyun_sbs",
				"pinyin",
				"vacancy",
				"translator",
			],
		});
	}
	oracle.selectSchema("snow_hedao");
	oracle.setOptions({
		popping: true,
		buffered: false,
		character: false,
		ascii_mode: false,
		full_shape: false,
		traditionalization: false,
	});
	const before = oracle.observeUncached("yidq");
	assert.equal(before.candidates[0], "西丁");
	for (let i = 0; i < 3; i++) {
		assert.equal(oracle.observeUncached("yidqa ").commit, "阿迪达斯");
		assert.deepEqual(
			oracle.observeUncached("yidq"),
			before,
			"查询期间学习改变候选",
		);
	}
	assert.deepEqual(
		oracle.observeUncached("yidq", true),
		before,
		"新会话仍受到学习污染",
	);
	evidence.push({
		schema: "snow_hedao",
		before,
		repeatedCommit: "阿迪达斯",
		repetitions: 3,
		freshSessionUnchanged: true,
	});
	writeFileSync(
		join(output, "validation.json"),
		JSON.stringify({ passed: true, evidence }, null, 2) + "\n",
	);
	console.log("三套21×26翻译器只读配置及跨提交排序稳定性通过");
} finally {
	oracle.close();
}
