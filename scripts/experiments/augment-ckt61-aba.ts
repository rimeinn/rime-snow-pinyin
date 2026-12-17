/** Add intermediate AUA menus, never scoreable routes. Frozen production ownership. */
import { deserialize, serialize } from "bun:jsc";
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { ALL_BENCHMARK_SCHEMES } from "../lib/benchmark-schemes";
const { symbolic } = require("../research/ckt61-template.js");
const { abaCode } = require("../research/ckt61-aba.js");
export function augment(data: any, ownerText: string) {
	if (data.abaPrefixIds) throw Error("already augmented");
	const bySignature = new Map<string, Set<number>>();
	if (data.capacity === "21x26")
		for (let s = 0; s < data.signatures.length; s++) {
			const tokens = [...data.signatures[s]].map(
				(c: any) => c.charCodeAt(0) - 256,
			);
			if (
				tokens.length !== 4 ||
				tokens.some((t: number, i: number) => Math.floor(t / 26) !== i % 2)
			)
				continue;
			const prefix = data.signatures[s].slice(0, 3);
			let ids = bySignature.get(prefix);
			if (!ids) {
				ids = new Set();
				bySignature.set(prefix, ids);
			}
			for (const id of data.competitors[s])
				if ([...data.names[id]].length === 2) ids.add(id);
		}
	data.abaPrefixIds = [];
	data.abaOwners = [];
	const existing = new Set(data.signatures);
	for (const [signature, ids] of bySignature) {
		if (!ids.size) continue;
		if (existing.has(signature))
			throw Error("ABA signature overlaps score route");
		data.abaPrefixIds.push(data.signatures.length);
		data.signatures.push(signature);
		data.competitors.push(Uint32Array.from(ids));
	}
	const nameIds = new Map(data.names.map((n: string, i: number) => [n, i]));
	for (const line of ownerText.split(/\r?\n/)) {
		const [code, word, cost] = line.split("\t");
		if (!nameIds.has(word) || Number(cost) > 4 || !code) continue;
		data.abaOwners.push([
			nameIds.get(word),
			abaCode(code) ? symbolic(code, 3, 2) : null,
		]);
	}
	data.prefixContract = "AUA-intermediate-only-v1";
	return data;
}
if (import.meta.main) {
	const [source, target] = process.argv.slice(2);
	const d = deserialize(readFileSync(source));
	const scheme = ALL_BENCHMARK_SCHEMES.find((s) => s.id === d.id)!;
	const file = `lua/snow/shortcut_owners/${scheme.schemaId}.txt`;
	const owners = d.capacity === "21x26" ? readFileSync(file, "utf8") : "";
	augment(d, owners);
	if (owners)
		d.sourceHashes[file] = createHash("sha256").update(owners).digest("hex");
	d.sourceHashes["scripts/experiments/augment-ckt61-aba.ts"] = createHash(
		"sha256",
	)
		.update(readFileSync(import.meta.path))
		.digest("hex");
	mkdirSync(dirname(target), { recursive: true });
	writeFileSync(target, serialize(d));
	copyFileSync(
		join(dirname(source), "motor-calibration.json"),
		join(dirname(target), "motor-calibration.json"),
	);
	console.log(
		JSON.stringify({
			id: d.id,
			prefixes: d.abaPrefixIds.length,
			owners: d.abaOwners.length,
			taskHash: d.taskHash,
		}),
	);
}
