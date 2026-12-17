/** 逐条验证连续按键的完整上屏，不接受分段局部成功替代整段回放。 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { createHash } from "node:crypto";
import { assertConnectorObservationProof } from "../lib/connector-observation-proof";
const [reportArg, samplesArg] = process.argv.slice(2);
const report = JSON.parse(readFileSync(resolve(reportArg), "utf8"));
const samples = resolve(samplesArg);
const facts = new Map<string, Map<string, any>>();
for (const name of readdirSync(samples, { recursive: true })) {
	if (typeof name !== "string" || !name.endsWith("observations.jsonl"))
		continue;
	const file = join(samples, name),
		mp = join(dirname(file), "manifest.json");
	if (!existsSync(mp)) continue;
	const m = JSON.parse(readFileSync(mp, "utf8"));
	if (m.collectionContract !== "per-key-menu-v1") continue;
	assertConnectorObservationProof(m);
	const expected = report.reports.filter(
		(r: any) =>
			r.runtime === m.runtime &&
			m.probes.some((p: any) => p.schema === r.schema),
	);
	if (!expected.length) continue;
	for (const r of expected)
		assert.deepEqual(
			m.sources,
			r.sourceFingerprint,
			`整段回放源码变化：${r.schema}`,
		);
	for (const row of readFileSync(file, "utf8")
		.trim()
		.split(/\r?\n/u)
		.map((s) => JSON.parse(s))) {
		const byCode = facts.get(row.schema) ?? new Map();
		if (byCode.has(row.code)) assert.deepEqual(byCode.get(row.code), row);
		byCode.set(row.code, row);
		facts.set(row.schema, byCode);
	}
}
const results: any[] = [];
for (const r of report.reports) {
	const rows = facts.get(r.schema);
	if (!rows) continue;
	const errors: any[] = [];
	for (const replay of r.replays) {
		const observed = rows.get(replay.input);
		assert(observed, `缺完整回放：${r.schema}/${replay.id}`);
		if (
			observed.commit !== replay.text ||
			observed.candidates.length ||
			observed.preedit
		)
			errors.push({
				id: replay.id,
				input: replay.input,
				expected: replay.text,
				observed,
			});
	}
	results.push({
		schema: r.schema,
		runtime: r.runtime,
		label: r.label,
		segments: r.replays.length,
		keys: r.keys,
		explicit: r.explicit,
		errors: errors.length,
		failures: errors,
		productionReady: false,
	});
}
assert(results.length, "没有同源码、同内核的完整回放");
const output = join(
	dirname(resolve(reportArg)),
	`${report.reports[0].schema}-${report.reports[0].label}-${report.reports[0].runtime}-replay-verification.json`,
);
writeFileSync(
	output,
	JSON.stringify(
		{
			reportSha256: createHash("sha256")
				.update(readFileSync(resolve(reportArg)))
				.digest("hex"),
			corpusSha256: report.corpusSha256,
			results,
		},
		null,
		2,
	) + "\n",
);
console.log(JSON.stringify(results.map(({ failures, ...r }) => r)));
assert(
	results.every((r) => r.errors === 0),
	`完整回放失败，见 ${output}`,
);
