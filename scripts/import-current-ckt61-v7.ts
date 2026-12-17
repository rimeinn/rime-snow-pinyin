// 显式冻结本地已核验的 v7 原始统计；生成文档和 CI 不依赖 output 或外部仓库。
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { currentLayoutIds } from "./lib/current-layout-benchmark";
import {
	scoreV7,
	validateCurrentV7,
	type V7Data,
	type V7Member,
} from "./lib/current-ckt61-v7";
import { rootPath } from "./lib/paths";

const [benchmark, scoreDirectory] = process.argv.slice(2);
if (!benchmark || !scoreDirectory)
	throw new Error(
		"用法：bun scripts/import-current-ckt61-v7.ts <benchmark 目录> <ckt61-pair-merge-v7 目录>",
	);
const sources: Record<string, string> = {};
function read(path: string, label: string) {
	const bytes = readFileSync(path);
	sources[label] = createHash("sha256").update(bytes).digest("hex");
	return JSON.parse(bytes.toString());
}
const html = readFileSync(resolve(benchmark, "a7_CKT_R11.html"));
sources["benchmark/a7_CKT_R11.html"] = createHash("sha256")
	.update(html)
	.digest("hex");
const htmlText = html.toString();
const startTag = htmlText.indexOf('<script id="payload"');
assert.ok(startTag >= 0);
const contentStart = htmlText.indexOf(">", startTag) + 1;
const contentEnd = htmlText.indexOf("</script>", contentStart);
assert.ok(contentStart > 0 && contentEnd >= contentStart);
const payload = JSON.parse(
	gunzipSync(
		Buffer.from(htmlText.slice(contentStart, contentEnd).trim(), "base64"),
	).toString(),
);
const original = read(
	resolve(scoreDirectory, "scores.json"),
	"ckt61-pair-merge-v7/scores.json",
);
const frontier = read(
	rootPath("scripts/data/ckt61-toned-frontier-20261208.json"),
	"scripts/data/ckt61-toned-frontier-20261208.json",
);
const contract = read(
	rootPath("scripts/data/ckt61-contract.json"),
	"scripts/data/ckt61-contract.json",
);
assert.equal(original.correction, "pair-reading-merge");
assert.equal(
	original.exeHash,
	"7e7fc872bafa9a7efa92459acd617e002016e47c9776260c6573f69f6dcd3695",
);
const data: V7Data = {
	version: "ckt61-progressive-annealing-v7",
	correction: "pair-reading-merge",
	exeHash: original.exeHash,
	sources,
	references: frontier.references,
	members: {},
	layoutMembers: {
		RC26: ["rc26-shape", "rc26-tone"],
		OC21: ["oc21-shape", "oc21-tone"],
		S005: ["classic-shape", "classic-tone"],
		Liandao: ["liandao"],
		Huandao: ["huandao"],
	},
	missing: { B04: "来源未发布同口径 v7 五轨统计" },
};
const names: Record<string, [string, string, string]> = {
	"oc21-shape": ["snow_landao", "冰雪兰道", "12/231/23"],
	"oc21-tone": ["snow_lanpin", "冰雪兰拼", "12/213/21"],
	"classic-shape": ["snow_jiandao", "冰雪键道（经典参考）", "12/231/24"],
	"classic-tone": ["snow_sanpin", "冰雪三拼（经典参考）", "12/213/23"],
	"rc26-shape": ["snow_hedao", "冰雪鹤道", "12/12/24"],
	"rc26-tone": ["snow_hepin", "冰雪鹤拼", "21/12/21"],
	liandao: ["snow_liandao", "冰雪莲道", "21/231/14"],
	huandao: ["snow_huandao", "冰雪鹮道", "21/12/42"],
};
for (const [layout, ids] of Object.entries(data.layoutMembers))
	for (const id of ids) {
		const [schema, name, policy] = names[id];
		let row;
		if (layout === "S005") {
			const published = original.rows.find((row: any) => row.id === id);
			assert.equal(
				published.score,
				frontier.productionScores.find((row: any) => row.id === id).score,
			);
			row = {
				...published.sample,
				score: published.score,
				q: contract.profiles[published.profile].q,
				profile: published.profile,
			};
			const native = read(
				resolve(scoreDirectory, `${id}.native.json`),
				`ckt61-pair-merge-v7/${id}.native.json`,
			);
			assert.equal(native.mismatches.length, 0);
		} else {
			const published =
				payload.cktV61.schemes[
					currentLayoutIds[layout as keyof typeof currentLayoutIds]
				];
			assert.equal(published.version, data.version);
			assert.equal(published.correction, data.correction);
			assert.equal(published.exeHash, data.exeHash);
			row = published.members
				? {
						...published.members[id.endsWith("shape") ? "keytao" : "sanpin"],
						q: published.q,
						profile: published.profile,
					}
				: published;
			assert.equal(Object.values(row.policy).join("/"), policy);
		}
		const member: V7Member = {
			schema,
			name,
			layout: currentLayoutIds[layout as keyof typeof currentLayoutIds],
			profile: row.profile,
			policy,
			q: row.q,
			tracks: row.tracks,
			feeComponents: row.feeComponents,
			score: row.score,
			scenarios: {},
		};
		for (const factor of [1, 2, 3, 5]) {
			member.scenarios[factor] = scoreV7(member, data.references, factor);
			if (row.scenarios)
				assert.ok(
					Math.abs(member.scenarios[factor] - row.scenarios[factor]) < 1e-10,
				);
		}
		assert.ok(Math.abs(member.score - member.scenarios[1]) < 1e-10);
		member.score = member.scenarios[1];
		data.members[id] = member;
	}
validateCurrentV7(data, currentLayoutIds);
writeFileSync(
	rootPath("scripts/data/current-ckt61-v7.json"),
	JSON.stringify(data, null, "\t") + "\n",
);
console.log(
	`冻结 ${Object.keys(data.members).length} 套现行方案，8×5 轨、4 个费用倍率；保留原 CKT 5.2 统计。`,
);
