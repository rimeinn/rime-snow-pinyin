/** 隔离 DLL 回归：真实选重、确认后，候选不受之前的上屏影响。 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import { withReadOnlySbxhSource } from "../lib/sbxh-benchmark-source";

const source = join(process.env.APPDATA!, "Rime");
const fixed = !process.argv.includes("--original");
const create = (directory: string) =>
	new RimeCandidateOracle(["sbxh"], { externalSbxhDirectory: directory });
const oracle = fixed ? withReadOnlySbxhSource(source, create) : create(source);
try {
	oracle.selectSchema("sbxh");
	const before = oracle.observeUncached("jioe");
	const selections = oracle.observePageSelections("jioe", 0);
	for (const selection of selections)
		oracle.replayCommittedText("jioe" + selection.key);
	const after = oracle.observeUncached("jioe");
	console.log(
		JSON.stringify(
			{ fixed, before, after, selections, cache: oracle.cacheDirectory() },
			null,
			2,
		),
	);
	if (fixed)
		assert.deepEqual(after, before, "实际选重后候选改变：仍有学习或会话泄漏");
	else assert.notDeepEqual(after, before, "原版未复现，需要进一步还原采集顺序");
} finally {
	oracle.close();
}
