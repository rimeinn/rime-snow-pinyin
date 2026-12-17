/** 比较已通过完整回放的同覆盖片段，领域退步必须显式失败。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
const [directoryArg, schema, runtime = "1.17.0"] = process.argv.slice(2);
const directory = resolve(directoryArg);
const reports = ["before", "after"].map((label) => {
	const file = join(directory, `${schema}-${label}-${runtime}.json`);
	const bytes = readFileSync(file);
	const document = JSON.parse(bytes.toString("utf8"));
	const proof = JSON.parse(
		readFileSync(
			join(directory, `${schema}-${label}-${runtime}-replay-verification.json`),
			"utf8",
		),
	);
	assert.equal(
		proof.reportSha256,
		createHash("sha256").update(bytes).digest("hex"),
		"完整回放证明与报告不匹配",
	);
	assert.equal(document.reports.length, 1);
	const report = document.reports[0];
	assert.equal(report.schema, schema);
	assert.equal(report.runtime, runtime);
	assert.equal(
		report.sessionPolicy,
		"isolated-per-request",
		"旧复用会话连续输入评分已撤回",
	);
	assert.equal(report.label, label);
	assert.equal(proof.corpusSha256, document.corpusSha256);
	assert.equal(proof.results.length, 1);
	const verified = proof.results[0];
	assert.equal(verified.schema, schema);
	assert.equal(verified.runtime, runtime);
	assert.equal(verified.label, label);
	assert.equal(verified.errors, 0, "整段回放仍有失败");
	assert.equal(verified.segments, report.replays.length);
	assert.equal(verified.keys, report.keys);
	return { document, report, file, sha256: proof.reportSha256 };
});
const [before, after] = reports;
assert.equal(before.document.corpusSha256, after.document.corpusSha256);
assert.equal(before.report.contract, after.report.contract);
const old = new Map<string, any>();
for (const row of before.report.replays) {
	assert(!old.has(row.id), `重复片段：${row.id}`);
	old.set(row.id, row);
}
const domains = new Map<string, any>(),
	losses: any[] = [];
for (const row of after.report.replays) {
	const baseline = old.get(row.id);
	assert(baseline, `缺少同覆盖原片段：${row.id}`);
	assert.equal(row.text, baseline.text);
	old.delete(row.id);
	const id = row.id.split("/")[0];
	const domain = domains.get(id) ?? {
		id,
		segments: 0,
		before: 0,
		after: 0,
		gain: 0,
		losingSegments: 0,
	};
	domain.segments++;
	domain.before += baseline.keys;
	domain.after += row.keys;
	domain.gain += baseline.keys - row.keys;
	if (row.keys > baseline.keys) {
		domain.losingSegments++;
		losses.push({
			id: row.id,
			text: row.text,
			before: baseline.keys,
			after: row.keys,
		});
	}
	domains.set(id, domain);
}
assert.equal(old.size, 0, "前后片段覆盖不同");
const rows = [...domains.values()];
assert.equal(
	rows.reduce((n, d) => n + d.before, 0),
	before.report.keys,
);
assert.equal(
	rows.reduce((n, d) => n + d.after, 0),
	after.report.keys,
);
const report = {
	schema,
	runtime,
	corpusSha256: before.document.corpusSha256,
	before: before.report.keys,
	after: after.report.keys,
	gain: before.report.keys - after.report.keys,
	segments: after.report.replays.length,
	domains: rows,
	losses,
	proofs: reports.map((r) => ({ file: r.file, sha256: r.sha256 })),
	productionReady: false,
	contract:
		"同覆盖、固定显式分词、真实后继边界、完整片段回放；不是连续路径全局最短或未见语料成绩",
};
const output = join(directory, `${schema}-comparison-${runtime}.json`);
writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
console.log(
	JSON.stringify({
		schema,
		runtime,
		before: report.before,
		after: report.after,
		gain: report.gain,
		domains: rows,
		losingSegments: losses.length,
	}),
);
assert(
	rows.every((d) => d.gain >= 0),
	`连续输入出现领域退步，见 ${output}`,
);
