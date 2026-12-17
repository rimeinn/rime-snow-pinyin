/** Diagnostic only: allow ABA terminals in 6.1 for like-for-like examples. */
import { deserialize, serialize } from "bun:jsc";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
const { launch } = require("./benchmark-ckt61-resident.js");
const { abaCode } = require("../research/ckt61-aba.js");
const root =
	process.argv[2] ||
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
const normal = "output/ckt61-aba/templates/rc26-shape.compact.bin",
	out = "output/ckt52-aba";
mkdirSync(out, { recursive: true });
const d = deserialize(readFileSync(normal));
const wanted = ["模式", "实施", "实时", "事实", "时尚", "北京", "试试"];
const source = deserialize(
	readFileSync("output/ckt61-base99/templates/rc26-shape.bin"),
);
const targetNames = new Map<number, string>(
	wanted.map((name) => [source.names.indexOf(name), name]),
);
const lookup =
	"abcdefghijklmnopqrstuvwxyz".repeat(3) +
	"ABCDEFGHIJKLMNOPQRSTUVWXYZ".repeat(3);
const key = (s: number, n?: number) =>
	[
		...d.tokens.slice(
			d.signatureOffsets[s],
			n ? d.signatureOffsets[s] + n : d.signatureOffsets[s + 1],
		),
	].join(",");
const prefix = new Map(d.abaPrefixIds.map((s: number) => [key(s), s]));
const routes: number[] = [],
	aux: number[] = [],
	offsets = [0];
let added = 0;
for (let ti = 0; ti < d.targets.length; ti++) {
	const extra = new Set<number>();
	for (let ri = d.taskOffsets[ti]; ri < d.taskOffsets[ti + 1]; ri++) {
		const s = d.routeIds[ri];
		routes.push(s);
		aux.push(d.routeAux[ri]);
		if (
			d.taskLengths[ti] !== 2 ||
			d.routeAux[ri] !== 0 ||
			d.signatureOffsets[s + 1] - d.signatureOffsets[s] !== 4
		)
			continue;
		const p = prefix.get(key(s, 3)) as number | undefined;
		if (p !== undefined) {
			const code = [
				...d.tokens.slice(d.signatureOffsets[p], d.signatureOffsets[p + 1]),
			]
				.map((t) => lookup[t])
				.join("");
			if (abaCode(code)) extra.add(p);
		}
	}
	for (const p of extra) {
		routes.push(p);
		aux.push(0);
		added++;
	}
	offsets.push(routes.length);
}
d.routeIds = Uint32Array.from(routes);
d.routeAux = Uint8Array.from(aux);
d.taskOffsets = Uint32Array.from(offsets);
d.taskHash = createHash("sha256")
	.update(d.taskHash + "experimental-selectable-ABA-v1")
	.digest("hex");
const variant =
	"output/ckt61-aba/templates/rc26-shape.selectable-aba.compact.bin";
writeFileSync(variant, serialize(d));
const alpha = "abcdefghijklmnopqrstuvwxyz",
	layout = { initial: alpha, final: alpha };
const results: any = {
	added,
	warning:
		"diagnostic ABA-selectable variant; production 6.1 standard-only contract unchanged",
};
for (const [label, file] of [
	["standardOnly", normal],
	["abaSelectable", variant],
]) {
	const w = launch("bun", ["scripts/experiments/ckt61-stream.ts", file, root]);
	try {
		await w.ready;
		const r = await w.request({
			id: label,
			layout,
			options: { audit: true, auditTargets: [...targetNames.keys()] },
		});
		results[label] = r.audit.targets
			.filter((t: any) => targetNames.has(t.target))
			.map((t: any) => ({ ...t, text: targetNames.get(t.target) }));
	} finally {
		w.child.stdin.end();
		if (w.child.exitCode === null)
			await new Promise((r) => w.child.once("exit", r));
	}
}
writeFileSync(`${out}/ckt61-comparison.json`, JSON.stringify(results, null, 2));
console.log(
	JSON.stringify(
		{
			added,
			standardOnly: results.standardOnly.map((r: any) => [
				r.text,
				r.bestCode,
				r.bestRank,
			]),
			abaSelectable: results.abaSelectable.map((r: any) => [
				r.text,
				r.bestCode,
				r.bestRank,
			]),
		},
		null,
		2,
	),
);
