/** 消费真实后继事实，固定分词比较，并输出需要独立整段回放的完整按键。 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { assertConnectorObservationProof } from "../lib/connector-observation-proof";
const [planArg, samplesArg, label, runtime = "1.17.0", ordinaryBaseline] =
	process.argv.slice(2);
assert(label === "before" || label === "after");
const plan = JSON.parse(readFileSync(resolve(planArg), "utf8"));
assert.equal(plan.runtime, runtime, "连续路径必须使用生成分词时的同一内核");
const contexts = new Map<string, Map<string, any>>();
const manifests = new Map<string, any>();
const reusedOrdinary = new Map<string, number>();
for (const samples of samplesArg.split("|").map((p) => resolve(p))) {
	for (const name of readdirSync(samples, { recursive: true })) {
		if (typeof name !== "string" || !name.endsWith("observations.jsonl"))
			continue;
		const file = join(samples, name),
			mp = join(dirname(file), "manifest.json");
		if (!existsSync(mp)) continue;
		const m = JSON.parse(readFileSync(mp, "utf8"));
		if (m.runtime !== runtime || m.collectionContract !== "per-key-menu-v1")
			continue;
		assertConnectorObservationProof(m);
		const allowedTrialChanges = new Set([
			"lua/snow/bracket.lua",
			"lua/snow/bracket_query.lua",
			"lua/snow/brackets/words.txt",
		]);
		for (const [path, hash] of Object.entries(plan.sourceFingerprint))
			if (label === "before" || !allowedTrialChanges.has(path))
				assert.equal(m.sources[path], hash, `输入资源变化：${path}`);
		for (const probe of m.probes) {
			const previous = manifests.get(probe.schema);
			if (previous)
				assert.deepEqual(
					previous.sources,
					m.sources,
					"同方案不能混用不同源码的边界事实",
				);
			else manifests.set(probe.schema, m);
		}
		for (const l of readFileSync(file, "utf8").trim().split(/\r?\n/u)) {
			const row = JSON.parse(l);
			if (!plan.schemas[row.schema]) continue;
			const rows = contexts.get(row.schema) ?? new Map();
			if (rows.has(row.code))
				assert.deepEqual(
					rows.get(row.code),
					row,
					`来源或重复候选不一致：${row.code}`,
				);
			rows.set(row.code, row);
			contexts.set(row.schema, rows);
		}
	}
}
if (ordinaryBaseline) {
	assert.equal(label, "after", "普通路径复用仅用于只改连接模块的试验");
	for (const ordinaryRoot of ordinaryBaseline
		.split("|")
		.map((p) => resolve(p))) {
		for (const name of readdirSync(ordinaryRoot, {
			recursive: true,
		})) {
			if (typeof name !== "string" || !name.endsWith("observations.jsonl"))
				continue;
			const file = join(ordinaryRoot, name),
				mp = join(dirname(file), "manifest.json");
			if (!existsSync(mp)) continue;
			const m = JSON.parse(readFileSync(mp, "utf8"));
			if (m.runtime !== runtime || m.collectionContract !== "per-key-menu-v1")
				continue;
			assertConnectorObservationProof(m);
			for (const [path, hash] of Object.entries(plan.sourceFingerprint))
				assert.equal(m.sources[path], hash, `普通路径原配置变化：${path}`);
			for (const line of readFileSync(file, "utf8")
				.split(/\r?\n/u)
				.filter(Boolean)) {
				const row = JSON.parse(line);
				if (
					!plan.schemas[row.schema] ||
					!manifests.has(row.schema) ||
					!/^[a-z;/ ]+$/u.test(row.code)
				)
					continue;
				const rows = contexts.get(row.schema) ?? new Map();
				if (rows.has(row.code))
					assert.deepEqual(
						rows.get(row.code),
						row,
						`普通路径复用不等价：${row.code}`,
					);
				else {
					rows.set(row.code, row);
					reusedOrdinary.set(
						row.schema,
						(reusedOrdinary.get(row.schema) ?? 0) + 1,
					);
				}
				contexts.set(row.schema, rows);
			}
		}
	}
}
const requests: any = { schemas: {} },
	reports: any[] = [];
for (const [schema, value] of Object.entries(plan.schemas) as Array<
	[string, any]
>) {
	const rows = contexts.get(schema);
	if (!rows) continue;
	const replays: any[] = [];
	let explicit = 0,
		keys = 0,
		boundaries = 0,
		saved = 0;
	const failures: any[] = [];
	for (const c of value.cases) {
		let input = "",
			cost = 0;
		for (const token of c[label].tokens) {
			const raw = rows.get(token.raw),
				confirmed = rows.get(token.raw + " ");
			assert(raw && confirmed, `缺确认事实：${schema}/${token.raw}`);
			assert.equal(
				confirmed.commit,
				token.word,
				`${schema}/${c.id}/${token.raw}确认输出不符`,
			);
			assert.equal(confirmed.candidates.length, 0);
			if (token.instant)
				assert.equal(
					raw.commit,
					token.word,
					`${schema}/${token.raw}直选输出不符`,
				);
			let pops = false;
			if (token.next) {
				boundaries++;
				const next = rows.get(token.raw + token.next),
					base = rows.get(token.next);
				assert(
					next && base,
					`缺后继事实：${schema}/${token.raw}+${token.next}`,
				);
				pops =
					next.commit === token.word + (base.commit ?? "") &&
					JSON.stringify(next.candidates) === JSON.stringify(base.candidates) &&
					next.preedit === base.preedit;
			}
			const omit = !token.instant && !!token.next && pops;
			input += token.raw + (!token.instant && !omit ? " " : "");
			cost += token.cost - Number(omit);
			saved += Number(omit);
		}
		explicit += c[label].cost;
		keys += cost;
		replays.push({
			id: c.id,
			text: c.text,
			input,
			keys: cost,
			explicit: c[label].cost,
		});
	}
	assert.equal(keys, explicit - saved);
	requests.schemas[schema] = {
		codes: [...new Set(replays.map((r) => r.input))],
	};
	reports.push({
		schema,
		label,
		runtime,
		sessionPolicy: "isolated-per-request",
		explicit,
		keys,
		boundaries,
		saved,
		replays,
		failures,
		contract: plan.contract,
		productionReady: false,
		ordinaryReuseProof: reusedOrdinary.has(schema)
			? {
					count: reusedOrdinary.get(schema),
					sourceFingerprint: plan.sourceFingerprint,
					guard:
						"只允许不含连接键的 a-z;/空格 输入；仅 bracket.lua、bracket_query.lua、brackets/words.txt 可变化，其他既有资源必须相同",
				}
			: null,
		sourceFingerprint: manifests.get(schema).sources,
		revision: manifests.get(schema).revision,
	});
}
assert(reports.length);
const out = dirname(resolve(planArg));
for (const row of reports) {
	writeFileSync(
		join(out, `${row.schema}-${label}-${runtime}.json`),
		JSON.stringify(
			{ corpusSha256: plan.corpusSha256, reports: [row] },
			null,
			2,
		) + "\n",
	);
	writeFileSync(
		join(out, `${row.schema}-${label}-${runtime}-replay-requests.json`),
		JSON.stringify({
			schemas: { [row.schema]: requests.schemas[row.schema] },
		}) + "\n",
	);
}
writeFileSync(
	join(out, `${label}-${runtime}.json`),
	JSON.stringify({ corpusSha256: plan.corpusSha256, reports }, null, 2) + "\n",
);
writeFileSync(
	join(out, `${label}-${runtime}-replay-requests.json`),
	JSON.stringify(requests) + "\n",
);
console.log(
	JSON.stringify(
		reports.map((row) => ({
			schema: row.schema,
			label: row.label,
			runtime: row.runtime,
			explicit: row.explicit,
			keys: row.keys,
			boundaries: row.boundaries,
			saved: row.saved,
			reusedOrdinary: row.ordinaryReuseProof?.count ?? 0,
			failures: row.failures.length,
			productionReady: row.productionReady,
		})),
	),
);
