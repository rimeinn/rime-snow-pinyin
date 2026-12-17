/** Read the requested historical commit without changing its checkout. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { readShapeCodes } from "../固顶编译器";
import { loadAuxiliarySemantics } from "../lib/auxiliary-semantics";
import { ckt61StandardCodes } from "../lib/benchmark-schemes";
import { samecolContract } from "./ckt61-samecol-contract";
const benchmark =
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
const c21 = process.argv.includes("--2121");
const id = c21 ? "liandao" : "huandao";
const capacity = c21 ? "21x21" : "21x26";
const routing = samecolContract(capacity);
const revision = c21
	? "b0609675e688728338fb1304dbe7a909f5563f33"
	: "94bde17652b08bb38319f7c312a792716e72c68b";
const out = resolve(
	c21 ? "output/ckt61-samecol-2121-v7" : "output/ckt61-samecol-v7",
);
mkdirSync(join(out, "source"), { recursive: true });
const files = {
	portfolio: c21
		? "research/notes/2026-12-01-samecol-2121-frontier.json"
		: "research/notes/2026-12-01-samecol-2126-curated-portfolio.json",
	onsets: "research/config/toned-2126-v52-onset-atoms.json",
	inventory: "research/config/ckt-v51-toned-2121-seeds.json",
	tokens: "research/notes/2026-11-19-toned-2126-v52-r2-refine-finalists.json",
	report: c21
		? "research/notes/2026-12-01-samecol-2121-report.md"
		: "research/notes/2026-12-01-samecol-2126-report.md",
};
const source: any = {},
	sourceHashes: any = {};
for (const [name, file] of Object.entries(files)) {
	const bytes = execFileSync("git", ["show", `${revision}:${file}`], {
		cwd: benchmark,
		maxBuffer: 40 * 1024 * 1024,
	});
	writeFileSync(
		join(
			out,
			"source",
			`${c21 && name === "portfolio" ? "frontier-original" : name}.${name === "report" ? "md" : "json"}`,
		),
		bytes,
	);
	sourceHashes[file] = createHash("sha256").update(bytes).digest("hex");
	if (name !== "report") source[name] = JSON.parse(bytes.toString("utf8"));
}
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
let d: any = read(`output/ckt61-progressive/inputs-v7/${id}.sbs.json`);
for (const [file, expected] of Object.entries({
	...d.motorHashes,
	...d.progressiveInput.hashes,
})) {
	const pinnedHtml =
		process.env.CKT61_FROZEN_R11_HTML ||
		join(benchmark, "research/.cache/qaz7-er-r11/before.html");
	const liveHash = createHash("sha256")
		.update(readFileSync(file))
		.digest("hex");
	const used =
		file.endsWith("a7_CKT_R11.html") && liveHash !== expected
			? pinnedHtml
			: file;
	assert.equal(
		createHash("sha256").update(readFileSync(used)).digest("hex"),
		expected,
		`changed v7 source: ${file} (verified ${used})`,
	);
}
const names: string[] = read("output/ckt61-fix-v7/names-rc26-shape.json");
const words = readFileSync(
	"output/ckt61-prediction-audit/v6-expanded/word-catalog.jsonl",
	"utf8",
)
	.split("\n")
	.filter(Boolean)
	.map((l) => JSON.parse(l));
words.sort(
	(a, b) =>
		a.length - b.length ||
		b.weight - a.weight ||
		(a.text < b.text ? -1 : a.text > b.text ? 1 : 0),
);
const rejected = new Set(d.progressiveInput.runtimeRejected.texts);
const filtered = words.filter((w) => !rejected.has(w.text));
const singleCount = d.taskLengths.filter((n: number) => n === 1).length;
assert.equal(singleCount + filtered.length, d.targets.length);
for (let i = 0; i < filtered.length; i++) {
	const t = i + singleCount;
	assert.equal(filtered[i].text, names[d.targets[t]], `task text ${t}`);
	assert.equal(filtered[i].weight, d.weights[t]);
}
const lines = readFileSync("snow_pinyin.dict.yaml", "utf8").split(/\r?\n/);
for (const e of d.singleLexicon.entries) {
	const [text, reading] = lines[e.order - 1].split("\t");
	assert.equal(text, d.singleLexicon.texts[e.text]);
	e.readingText = reading;
}
const primary = read("scripts/data/ckt61-single-main-readings.json").readings;
const elementKeys = Object.fromEntries(
	readFileSync("lua/snow/radical_jiandao.txt", "utf8")
		.split(/\r?\n/)
		.filter(Boolean)
		.map((l) => l.split("\t")),
);
const shapes = readShapeCodes("snow_landao_chaifen.dict.yaml", elementKeys);
const from = loadAuxiliarySemantics("21x21"),
	to = loadAuxiliarySemantics(capacity);
assert.equal(to.shapeKeysByMeaning, routing.shapeKeysByMeaning);
assert.equal(to.toneKeysByTone, routing.toneKeysByTone);
assert.equal(to.toneDigitsByShapeMeaning, "42310");
const shapeCodes = Object.fromEntries(
	[...shapes].map(([c, s]) => [
		c,
		[...s]
			.map(
				(k) => to.shapeKeysByMeaning[from.shapeKeysByMeaning.indexOf(k)] || "",
			)
			.join(""),
	]),
);
const tokenKeys: string[] = source.tokens.tokenKeys;
const decomp = new Map(
	source.inventory.decomposition.map((r: any) => [r.pinyin, r]),
);
const roots = [
	...new Set<string>(
		source.inventory.decomposition.map((r: any) =>
			r.rhymeBody === "_" ? r.fullFinal : r.rhymeBody,
		),
	),
].sort();
const tokenRoots = tokenKeys.map((p) => {
	const r: any = decomp.get(p.slice(0, -1));
	return roots.indexOf(r.rhymeBody === "_" ? r.fullFinal : r.rhymeBody);
});
const tokenRows = tokenKeys.map((p) => routing.toneRows[p.at(-1)!]);
assert(tokenRoots.every((r) => r >= 0));
assert.equal(tokenKeys.length, source.onsets.tokenAtoms.length);
const currentCodes = Object.fromEntries(
	[
		...new Set<string>([
			...d.singleLexicon.entries.map((e: any) => e.readingText),
			...tokenKeys,
			...filtered.flatMap((w) =>
				w.readings.flatMap((p: string) => p.split(" ")),
			),
		]),
	].map((p) => [
		p,
		ckt61StandardCodes(id, "字", [p]).find((r) => r.auxiliaryLength === 0)
			?.code || null,
	]),
);
const dataset: any = {
	revision,
	routing,
	sourceHashes,
	names,
	singleCount,
	wordTasks: filtered,
	primaryReadings: primary,
	singleLexicon: d.singleLexicon,
	shapeCodes,
	roots,
	atomNames: source.onsets.atomNames,
	tokenKeys,
	tokenAtoms: source.onsets.tokenAtoms,
	tokenRoots,
	tokenRows,
	currentCodes,
	contract: source.portfolio.contract,
	sourceHashesV7: d.progressiveInput.hashes,
	runtimeRejected: d.progressiveInput.runtimeRejected.texts,
};
writeFileSync(
	join(out, "task-masses.json"),
	JSON.stringify({
		names,
		targets: d.targets,
		weights: d.weights,
		taskLengths: d.taskLengths,
	}),
);
for (const key of [
	"version",
	"id",
	"capacity",
	"taskHash",
	"order",
	"priorityWeights",
	"lengths",
	"targets",
	"weights",
	"taskLengths",
	"taskFixed",
	"fixed",
	"singlePolicy",
	"singleReadingPolicy",
])
	dataset[key] = d[key];
d = null;
Bun.gc(true);
if (c21) {
	const candidates: any[] = [];
	const visit = (v: any, p: string) => {
		if (!v || typeof v !== "object") return;
		if (v.state?.firstKeys) {
			candidates.push({ ...v, sourcePath: p });
			return;
		}
		for (const [k, x] of Object.entries(v)) visit(x, `${p}/${k}`);
	};
	visit(source.portfolio, "");
	assert.equal(candidates.length, 66);
	assert.equal(candidates[0].id, "CR-REF-7e650f7a4c");
	assert.equal(
		new Set(candidates.map((c) => JSON.stringify(c.state))).size,
		66,
	);
	writeFileSync(
		join(out, "source/portfolio.json"),
		JSON.stringify({
			revision,
			contract: source.portfolio.contract,
			candidates,
		}),
	);
}
writeFileSync(join(out, "dataset.json"), JSON.stringify(dataset));
console.log(
	JSON.stringify({
		out,
		revision,
		wordTasks: filtered.length,
		singleCount,
		roots,
		atoms: dataset.atomNames.length,
		peakMiB: process.resourceUsage().maxRSS / 1024,
	}),
);
