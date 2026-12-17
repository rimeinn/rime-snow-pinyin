/** Upgrade the frozen v6 task pool with production mechanisms and per-reading priorities. */
import { createHash } from "node:crypto";
import {
	closeSync,
	mkdirSync,
	openSync,
	readFileSync,
	writeSync,
} from "node:fs";
import {
	type BenchmarkSchemeId,
	ckt61StandardCodes,
	sbsCodes,
} from "../lib/benchmark-schemes";
import { buildSingleLexicon } from "./ckt61-single-lexicon";
import { applySingleMain } from "./ckt61-single-main";

const { symbolic } = require("../research/ckt61-template.js");
const id = (process.argv[2] || "rc26-shape") as BenchmarkSchemeId;
const hash = (p: string) =>
	createHash("sha256").update(readFileSync(p)).digest("hex");
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
// All frozen templates use the same text interning order; validate against every audited task.
const namesFile = "output/ckt61-fix-v7/names-rc26-shape.json";
const names: string[] = read(namesFile);
const d = read(`output/ckt61-progressive/inputs/${id}.sbs.json`);
const oldPlan = read(
	`output/ckt61-prediction-audit/v6-expanded/${id}.plan.json`,
);
for (const x of oldPlan.cases)
	if (names[d.targets[x.task]] !== x.text)
		throw Error(`different namespace: ${id}/${x.task}`);
const nameIds = new Map(names.map((s, i) => [s, i]));
applySingleMain(d, names, read("scripts/data/ckt61-single-main-readings.json"));
d.singleLexicon = buildSingleLexicon(d, names);
const rejectedSource = readFileSync("lua/snow/placeholder.lua", "utf8");
const table = rejectedSource.match(
	/local rejected_text = \{([\s\S]*?)\n\}/,
)?.[1];
if (!table) throw Error("Missing runtime rejected-text table");
const rejected = new Set(
	[...table.matchAll(/\["([^"]+)"\]\s*=\s*true/g)].map((m) => m[1]),
);
const oldNs = d.signatureOffsets.length - 1;
const signatureIds = new Map<string, number>();
for (let s = 0; s < oldNs; s++)
	signatureIds.set(
		String.fromCharCode(
			...d.tokens.slice(d.signatureOffsets[s], d.signatureOffsets[s + 1]),
		),
		s,
	);
const intern = (tokens: number[]) => {
	const key = String.fromCharCode(...tokens);
	const existing = signatureIds.get(key);
	if (existing !== undefined) return existing;
	const s = d.signatureOffsets.length - 1;
	signatureIds.set(key, s);
	d.tokens.push(...tokens);
	d.signatureOffsets.push(d.tokens.length);
	return s;
};
const encode = (code: string, main: number, length: number): number[] =>
	[...symbolic(code, main, length)].map((c: string) => c.charCodeAt(0) - 256);
const decode = (s: number) =>
	d.tokens
		.slice(d.signatureOffsets[s], d.signatureOffsets[s + 1])
		.map((t: number) => "abcdefghijklmnopqrstuvwxyz"[t % 26])
		.join("");
type Row = {
	text: string;
	reading: string;
	weight: number;
	order: number;
	id: number;
};
const rows: Row[] = [];
const sourceFile =
	"output/ckt61-prediction-audit/v6/words/source/snow_pinyin.base.dict.yaml";
let lineOrder = 0;
for (const line of readFileSync(sourceFile, "utf8").split(/\r?\n/)) {
	const [text, reading, raw] = line.split("\t");
	lineOrder++;
	if (
		!reading ||
		!(Number(raw) > 0) ||
		!/^\p{Script=Han}{2,}$/u.test(text) ||
		rejected.has(text)
	)
		continue;
	const target = nameIds.get(text);
	if (target === undefined) throw Error(`missing text ${text}`);
	rows.push({
		text,
		reading,
		weight: Number(raw),
		order: lineOrder,
		id: target,
	});
}
const readingNames = [
	...new Set(rows.map((x) => x.reading.split(" ").slice(0, 3).join(" "))),
].sort();
const readingIds = new Map(readingNames.map((r, i) => [r, i]));
const weights = new Float64Array(d.competitorIds.length);
const readings = new Uint32Array(d.competitorIds.length);
const orders = new Uint32Array(d.competitorIds.length);
type Priority = { weight: number; reading: number; order: number };
const extras = new Map<number, Map<number, Priority>>();
const large = new Map<number, Map<number, number>>();
const edgeIndex = (s: number, target: number) => {
	if (s >= oldNs) return -1;
	const a = d.competitorOffsets[s],
		b = d.competitorOffsets[s + 1];
	if (b - a > 16) {
		let m = large.get(s);
		if (!m) {
			m = new Map();
			for (let j = a; j < b; j++) m.set(d.competitorIds[j], j);
			large.set(s, m);
		}
		return m.get(target) ?? -1;
	}
	for (let j = a; j < b; j++) if (d.competitorIds[j] === target) return j;
	return -1;
};
const setEdge = (tokens: number[], row: Row) => {
	const s = intern(tokens),
		j = edgeIndex(s, row.id);
	const reading = readingIds.get(row.reading.split(" ").slice(0, 3).join(" "))!;
	if (j >= 0) {
		if (
			row.weight > weights[j] ||
			(row.weight === weights[j] && reading < readings[j])
		) {
			weights[j] = row.weight;
			readings[j] = reading;
			orders[j] = row.order;
		}
	} else {
		let m = extras.get(s);
		if (!m) {
			m = new Map();
			extras.set(s, m);
		}
		const old = m.get(row.id);
		if (
			!old ||
			row.weight > old.weight ||
			(row.weight === old.weight && reading < old.reading)
		)
			m.set(row.id, { weight: row.weight, reading, order: row.order });
	}
	return s;
};
const abaIds = new Set<number>(d.abaPrefixIds);
let count = 0;
for (const row of rows) {
	const syllables = row.reading.split(" "),
		length = syllables.length;
	for (const route of ckt61StandardCodes(id, row.text, syllables)) {
		setEdge(encode(route.code, route.mainLength, length), row);
		if (length >= 5 && route.auxiliaryLength === 0)
			for (let n = 4; n < route.code.length; n++)
				setEdge(encode(route.code.slice(0, n), n, length), row);
		if (d.capacity === "21x26" && length === 2 && route.auxiliaryLength === 0) {
			abaIds.add(setEdge(encode(route.code.slice(0, 3), 3, 2), row));
		}
	}
	if (d.capacity === "21x26" && (length === 3 || length === 4))
		for (const route of sbsCodes(id, row.text, syllables)) {
			const tokens = [...route.code].map(
				(c, i) =>
					c.charCodeAt(0) -
					97 +
					(i === 0 || i === 2 || (length === 4 && i === 3) ? 0 : 52),
			);
			setEdge(tokens, row);
		}
	if (++count % 100000 === 0)
		console.log(
			JSON.stringify({
				id,
				rows: count,
				extraSignatures: extras.size,
				peakMiB: process.resourceUsage().maxRSS / 1024,
			}),
		);
	if (count % 25000 === 0) Bun.gc(true);
}
const catalog = readFileSync(
	"output/ckt61-prediction-audit/v6-expanded/word-catalog.jsonl",
	"utf8",
);
const taskReadings = new Map<string, any[]>();
for (const line of catalog.split("\n"))
	if (line) {
		const row = JSON.parse(line);
		if (row.length !== 3) continue;
		const key = `${row.text}\t${row.weight}`;
		const a = taskReadings.get(key) || [];
		a.push(row);
		taskReadings.set(key, a);
	}
const routeIds: number[] = [],
	routeAux: number[] = [],
	taskOffsets = [0],
	kept: number[] = [];
let addedRoutes = 0,
	removedMass = 0;
const oldTaskCount = d.targets.length;
for (let ti = 0; ti < d.targets.length; ti++) {
	const text = names[d.targets[ti]];
	if (rejected.has(text)) {
		removedMass += d.weights[ti];
		continue;
	}
	kept.push(ti);
	const seen = new Set<string>();
	for (let ri = d.taskOffsets[ti]; ri < d.taskOffsets[ti + 1]; ri++) {
		routeIds.push(d.routeIds[ri]);
		routeAux.push(d.routeAux[ri]);
		seen.add(`${d.routeIds[ri]}:${d.routeAux[ri]}`);
	}
	if (d.capacity === "21x26" && d.taskLengths[ti] === 3) {
		const matches = taskReadings.get(`${text}\t${d.weights[ti]}`) || [];
		if (!matches.length) throw Error(`missing reading identity: ${text}`);
		const candidates = matches.map((m) => ({
			row: m,
			overlap: m.readings.reduce(
				(n: number, p: string) =>
					n +
					ckt61StandardCodes(id, text, p.split(" ")).filter((r) => {
						const s = signatureIds.get(
							String.fromCharCode(...encode(r.code, r.mainLength, 3)),
						);
						return s !== undefined && seen.has(`${s}:${r.auxiliaryLength}`);
					}).length,
				0,
			),
		}));
		const maximum = Math.max(...candidates.map((c) => c.overlap));
		const best = candidates.filter((c) => c.overlap === maximum);
		if (best.length > 1) {
			const families = best.map((c) =>
				[
					...new Set(
						c.row.readings.flatMap((p: string) =>
							ckt61StandardCodes(id, text, p.split(" ")).map((r) => r.code),
						),
					),
				]
					.sort()
					.join("|"),
			);
			if (new Set(families).size !== 1)
				throw Error(`ambiguous reading identity: ${text}`);
		}
		for (const reading of new Set<string>(best.flatMap((c) => c.row.readings)))
			for (const r of ckt61StandardCodes(id, text, reading.split(" ")))
				if (r.mainLength === 3 && r.auxiliaryLength > 0) {
					const s = intern(encode(r.code, 3, 3)),
						key = `${s}:${r.auxiliaryLength}`;
					if (!seen.has(key)) {
						seen.add(key);
						routeIds.push(s);
						routeAux.push(r.auxiliaryLength);
						addedRoutes++;
					}
				}
	}
	taskOffsets.push(routeIds.length);
}
d.originalTaskIds = kept;
for (const field of ["targets", "weights", "taskLengths", "taskFixed"])
	d[field] = kept.map((t) => d[field][t]);
d.routeIds = routeIds;
d.routeAux = routeAux;
d.taskOffsets = taskOffsets;
// Lexical target task indices must follow the same task migration.
const taskMigration = new Map(kept.map((old, i) => [old, i]));
for (const t of d.singleLexicon.targets) t[0] = taskMigration.get(t[0]);
const ids: number[] = [],
	offsets = [0],
	edgeWeights: number[] = [],
	edgeReadings: number[] = [],
	edgeOrders: number[] = [];
let missing = 0;
const missingExamples: string[] = [];
for (let s = 0; s < d.signatureOffsets.length - 1; s++) {
	if (s < oldNs)
		for (let j = d.competitorOffsets[s]; j < d.competitorOffsets[s + 1]; j++) {
			const target = d.competitorIds[j];
			if (rejected.has(names[target])) continue;
			if (d.lengths[target] > 1 && !weights[j]) {
				missing++;
				if (missingExamples.length < 10)
					missingExamples.push(`${names[target]}:${decode(s)}`);
			}
			ids.push(target);
			edgeWeights.push(
				d.lengths[target] === 1 ? d.priorityWeights[target] : weights[j],
			);
			edgeReadings.push(readings[j]);
			edgeOrders.push(orders[j]);
		}
	for (const [target, p] of extras.get(s) || []) {
		ids.push(target);
		edgeWeights.push(p.weight);
		edgeReadings.push(p.reading);
		edgeOrders.push(p.order);
	}
	offsets.push(ids.length);
}
if (missing)
	throw Error(
		`Missing per-reading priorities: ${missing} ${missingExamples.join("、")}`,
	);
d.competitorIds = ids;
d.competitorOffsets = offsets;
d.competitionWeights = edgeWeights;
d.competitionReadings = edgeReadings;
d.competitionOrders = edgeOrders;
d.abaPrefixIds = [...abaIds];
d.progressiveInput.version = "progressive-input-v7";
for (const p of [
	"scripts/experiments/prepare-ckt61-v7.ts",
	"scripts/lib/benchmark-schemes.ts",
	"scripts/experiments/ckt61-single-main.ts",
	"lua/snow/placeholder.lua",
	sourceFile,
	namesFile,
])
	d.progressiveInput.hashes[p] = hash(p);
Object.assign(d.progressiveInput.hashes, d.singleLexicon.sourceHashes);
d.progressiveInput.runtimeRejected = {
	texts: [...rejected],
	removedTasks: oldTaskCount - kept.length,
	removedMass,
};
d.taskHash = createHash("sha256")
	.update(d.taskHash + "\nv7-runtime-filter")
	.digest("hex");
const out = "output/ckt61-progressive/inputs-v7";
mkdirSync(out, { recursive: true });
const extraSignatures = extras.size;
signatureIds.clear();
large.clear();
extras.clear();
taskReadings.clear();
rows.length = 0;
Bun.gc(true);
// Serialize large numeric arrays in bounded chunks instead of allocating one
// several-hundred-megabyte JSON string on top of the prepared input.
const fd = openSync(`${out}/${id}.sbs.json`, "w");
try {
	writeSync(fd, "{");
	let fieldCount = 0;
	for (const [field, value] of Object.entries(d)) {
		if (fieldCount++) writeSync(fd, ",");
		writeSync(fd, JSON.stringify(field) + ":");
		if (Array.isArray(value) && value.length > 16384) {
			writeSync(fd, "[");
			for (let i = 0; i < value.length; i += 16384) {
				if (i) writeSync(fd, ",");
				writeSync(fd, JSON.stringify(value.slice(i, i + 16384)).slice(1, -1));
			}
			writeSync(fd, "]");
		} else writeSync(fd, JSON.stringify(value));
	}
	writeSync(fd, "}");
} finally {
	closeSync(fd);
}
console.log(
	JSON.stringify({
		id,
		addedRoutes,
		extraSignatures,
		edges: ids.length,
		removedMass,
		peakMiB: process.resourceUsage().maxRSS / 1024,
	}),
);
