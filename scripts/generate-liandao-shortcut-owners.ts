import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { rootPath } from "./lib/paths";

const auditAll = JSON.parse(
	readFileSync(rootPath("config/shengbi-shortcuts.json"), "utf8"),
).schemas;

const names: Record<string, string> = {
	snow_liandao: "冰雪莲道",
	snow_landao: "冰雪兰道",
	snow_lanpin: "冰雪兰拼",
};

function save(relative: string, output: string) {
	const path = rootPath(relative);
	if (process.argv.includes("--check"))
		assert.equal(
			readFileSync(path, "utf8").replace(/\r\n/gu, "\n"),
			output,
			relative,
		);
	else writeFileSync(path, output);
}

for (const schema of ["snow_liandao", "snow_landao", "snow_lanpin"] as const) {
	const audit = auditAll[schema];
	const pairs: Record<string, string> | undefined = audit?.initialPairs;
	assert.ok(
		pairs,
		`先运行 bun scripts/align-fixed-with-sipin.ts 更新 ${schema}`,
	);
	const entries = [
		...Object.entries(pairs),
		...Object.entries(audit.words as Record<string, string>),
	].sort();
	assert.equal(
		new Set(entries.map(([, word]) => word)).size,
		entries.length,
		`${schema} 简词归属必须唯一`,
	);
	const output =
		entries
			.map(([code, word]) => `${code}\t${word}\t${Math.max(3, code.length)}`)
			.join("\n") + "\n";
	save(`lua/snow/shortcut_owners/${schema}.txt`, output);
	console.log(
		`${names[schema]}简词唯一归属：SS/SSB ${Object.keys(pairs).length}，SBB ${Object.keys(audit.words).length}。`,
	);
}

// 把本轮唯一归属与空槽同步到方案说明，不保留已过期的「全部填满」结论。
const counts = (schema: string) => {
	const data = auditAll[schema];
	const pairs = Object.keys(data.initialPairs);
	return {
		ss: pairs.filter((code) => code.length === 2).length,
		ssb: pairs.filter((code) => code.length === 3).length,
		sbb: Object.keys(data.words).length,
		vacant: data.vacantWordCodes.length,
	};
};
let landaoDoc = readFileSync(rootPath("docs/landao.md"), "utf8").replace(
	/\r\n/gu,
	"\n",
);
for (const schema of ["snow_landao", "snow_lanpin"]) {
	const { ss, ssb, sbb, vacant } = counts(schema);
	landaoDoc = landaoDoc.replace(
		new RegExp(`^\\| ${names[schema]} \\|[^\\n]*$`, "mu"),
		`| ${names[schema]} | 105 | ${ss} | ${ssb} | ${sbb} | ${ss + ssb + sbb} | ${vacant} |`,
	);
}
landaoDoc = landaoDoc.replace(
	/^全部显式汉字单字及(?:二字词|简词)均无重复固定归属[^\n]*$/mu,
	`全部显式汉字单字及简词均无重复固定归属，26个字母和0～10数字入口完整；SS／SSB／SBB的归属表与固顶逐项对应。当前冰雪兰道、冰雪兰拼分别分配${counts("snow_landao").ss}、${counts("snow_lanpin").ss}个SS，不能把运行时声声空桶总数当作已分配SS。未分配入口受通用资格、频次和唯一归属约束，不代表自然查询无候选，完整SBB空槽名单保存在机器审计中。数量模板不自动授权，功能表达按[选词准则](fixed-vocabulary.md)审阅。`,
);
save("docs/landao.md", landaoDoc);
const c = counts("snow_liandao");
const liandaoDoc = readFileSync(rootPath("docs/liandao.md"), "utf8")
	.replace(/\r\n/gu, "\n")
	.replace(
		/当前 SS 为 \d+ 个、SSB 为 \d+ 个、SBB 为 \d+ 个，声辅辅[^。]*。/u,
		`当前 SS 为 ${c.ss} 个、SSB 为 ${c.ssb} 个、SBB 为 ${c.sbb} 个，声辅辅采用通用二字词，未分配 ${c.vacant} 槽。`,
	);
save("docs/liandao.md", liandaoDoc);
