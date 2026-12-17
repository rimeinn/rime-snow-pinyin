/** 保留原始构件，仅合并同生产资源、同内核的逐键事实，partial bulk 也须已通过独立会话审计。 */
import assert from "node:assert/strict";
import {
	readFileSync,
	readdirSync,
	existsSync,
	mkdirSync,
	writeFileSync,
} from "node:fs";
import { join, resolve, dirname } from "node:path";
import { assertConnectorObservationProof } from "../lib/connector-observation-proof";
const directory = resolve(
	process.argv[2] ?? "output/connector-review-complete",
);
const model = JSON.parse(readFileSync(join(directory, "model.json"), "utf8"));
const states = new Map<string, any>();
for (const area of [
	"samples",
	"seed-samples",
	"normal-samples",
	"partial-native",
	"partial-seed",
]) {
	const parent = join(directory, area);
	if (!existsSync(parent)) continue;
	for (const name of readdirSync(parent, { recursive: true })) {
		if (
			typeof name !== "string" ||
			!name.endsWith("observations.jsonl") ||
			name.includes("audit-")
		)
			continue;
		const file = join(parent, name);
		let mp = join(dirname(file), "manifest.json");
		if (!existsSync(mp) && dirname(file).endsWith("bulk"))
			mp = join(dirname(dirname(file)), "manifest.json");
		if (!existsSync(mp)) continue;
		const m = JSON.parse(readFileSync(mp, "utf8"));
		if (m.collectionContract !== "per-key-menu-v1") continue;
		assertConnectorObservationProof(m);
		for (const [path, hash] of Object.entries(model.sources))
			assert.equal(m.sources[path], hash, `输入资源变化：${path}`);
		for (const line of readFileSync(file, "utf8")
			.split(/\r?\n/u)
			.filter(Boolean)) {
			const row = JSON.parse(line),
				key = `${row.schema}/${m.runtime}`,
				state = states.get(key) ?? {
					manifest: m,
					rows: new Map(),
					origins: new Set(),
				};
			if (state.rows.has(row.code))
				assert.deepEqual(
					row,
					state.rows.get(row.code),
					`重复采集不一致：${key}/${row.code}`,
				);
			state.rows.set(row.code, row);
			state.origins.add(file);
			states.set(key, state);
		}
	}
}
for (const [key, state] of states) {
	const [schema, runtime] = key.split("/"),
		out = join(directory, "merged-samples", `${schema}-${runtime}`);
	mkdirSync(out, { recursive: true });
	const rows = [...state.rows.values()] as any[];
	const manifest = {
		...state.manifest,
		revision: "multiple-identical-production-sources",
		probes: [
			{ schema, variant: "default", codes: rows.map((row) => row.code) },
		],
		collectionOrigins: [...state.origins],
	};
	writeFileSync(
		join(out, "observations.jsonl"),
		rows.map((row) => JSON.stringify(row)).join("\n") + "\n",
	);
	writeFileSync(
		join(out, "manifest.json"),
		JSON.stringify(manifest, null, 2) + "\n",
	);
	console.log(`${key}: ${rows.length} 条事实，${state.origins.size} 份原件`);
}
