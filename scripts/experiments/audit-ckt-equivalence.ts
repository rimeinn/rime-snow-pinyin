import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { deserialize, serialize } from "bun:jsc";
import { prepare } from "./ckt61-stream";
import { selectableAba, progressive } from "./ckt-common-audit";
const id = process.argv[2] || "rc26-shape",
	benchmark =
		process.argv[3] ||
		"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
const out = `output/ckt-equivalence/${id}`;
mkdirSync(out, { recursive: true });
const file = ["rc26-shape", "rc26-tone", "huandao"].includes(id)
	? `output/ckt61-aba/templates/${id}.compact.bin`
	: `output/ckt61-base99/templates/${id}.compact.bin`;
let compact = selectableAba(deserialize(readFileSync(file)));
const common = join(out, "common.compact.bin");
writeFileSync(common, serialize(compact));
compact = null;
Bun.gc(true);
copyFileSync(
	join(dirname(file), "motor-calibration.json"),
	join(out, "motor-calibration.json"),
);
const worker = prepare(common, benchmark),
	d = worker.data,
	alpha = "abcdefghijklmnopqrstuvwxyz";
const before = performance.now();
const reference = worker.score(
	{ initial: alpha, final: alpha },
	{ allOutcomes: true },
);
Bun.gc(true);
console.log(
	JSON.stringify({
		id,
		phase: "reference",
		seconds: (performance.now() - before) / 1000,
		rss: process.memoryUsage().rss / 1048576,
	}),
);
writeFileSync(
	join(out, "reference.bin"),
	serialize({
		outcomes: reference.allOutcomes,
		ranks: reference.routeRanks,
		tracks: reference.tracks,
	}),
);
const count = new Uint32Array(d.order.length);
for (const target of d.targets) count[target]++;
const lookup = alpha.repeat(3) + alpha.toUpperCase().repeat(3),
	codeAt = (s: number) =>
		[...d.tokens.slice(d.signatureOffsets[s], d.signatureOffsets[s + 1])]
			.map((t) => lookup[t])
			.join("");
let source = deserialize(
	readFileSync(`output/ckt61-base99/templates/${id}.bin`),
);
const names = source.names;
source = null;
Bun.gc(true);
const abaSet = new Set(d.abaPrefixIds || []);
const flags = Array.from({ length: d.targets.length }, (_, ti) => {
	const lengths = new Map<number, Set<string>>(),
		main = new Set<string>();
	for (let ri = d.taskOffsets[ti]; ri < d.taskOffsets[ti + 1]; ri++) {
		const c = codeAt(d.routeIds[ri]);
		let codes = lengths.get(c.length);
		if (!codes) {
			codes = new Set();
			lengths.set(c.length, codes);
		}
		codes.add(c);
		if (d.routeAux[ri] === 0 && !abaSet.has(d.routeIds[ri])) main.add(c);
	}
	return {
		multiGroup: count[d.targets[ti]] > 1,
		multipleMainCodes: main.size > 1,
		sameLengthAlternatives: [...lengths.values()].some((s) => s.size > 1),
	};
});
const summaries: any = {
	id,
	taskHash: d.taskHash,
	tasks: d.targets.length,
	definition:
		"same current task groups, text-deduplicated competitors, paths including ABA, motor and fees; remove text after all reading groups finish; competitor-only texts participate without contributing weight",
	comparisons: {},
};
for (const mode of ["stop-only", "progressive"]) {
	const began = performance.now();
	const outcomes = progressive(
		d,
		worker.intervalCost,
		mode === "stop-only" ? reference.routeRanks : undefined,
	);
	Bun.gc(true);
	const summary: any = {
		different: 0,
		code: 0,
		rank: 0,
		selection: 0,
		keys: 0,
		cost: 0,
		tracks: Array.from({ length: 5 }, () => ({
			tasks: 0,
			mass: 0,
			different: 0,
			differentMass: 0,
			referenceCost: 0,
			alternativeCost: 0,
		})),
		subsets: {},
		examples: {},
	};
	const lines = [
		"task\ttext\tlength\tweight\tmultiGroup\tmultipleMainCodes\tsameLengthAlternatives\trefCode\trefRank\trefKeys\taltCode\taltRank\taltKeys\trefMotor\taltMotor\trefCognitive\taltCognitive",
	];
	const addExample = (key: string, ti: number) => {
		let list = summary.examples[key];
		if (!list) list = summary.examples[key] = [];
		list.push(ti);
		list.sort((a: number, b: number) => d.weights[b] - d.weights[a]);
		if (list.length > 8) list.pop();
	};
	for (let ti = 0; ti < outcomes.length; ti++) {
		const a = reference.allOutcomes[ti],
			b = outcomes[ti],
			weight = d.weights[ti],
			track = summary.tracks[Math.min(d.taskLengths[ti], 5) - 1];
		const code = a[0] !== b[0],
			rank = a[1] !== b[1],
			selection = a[1] > 1 !== b[1] > 1,
			keys = a[3] !== b[3],
			cost = Math.abs(a[4] + a[5] - b[4] - b[5]) > 1e-8,
			different = code || rank || keys || cost;
		track.tasks++;
		track.mass += weight;
		track.referenceCost += weight * (a[4] + a[5]);
		track.alternativeCost += weight * (b[4] + b[5]);
		for (const [key, yes] of Object.entries({
			...flags[ti],
			nonFirst: a[1] > 1 || b[1] > 1,
		})) {
			if (!yes) continue;
			const sub =
				summary.subsets[key] ||
				(summary.subsets[key] = { tasks: 0, different: 0 });
			sub.tasks++;
			if (different) {
				sub.different++;
				addExample(key, ti);
			}
		}
		if (!different) continue;
		summary.different++;
		track.different++;
		track.differentMass += weight;
		for (const [key, yes] of Object.entries({
			code,
			rank,
			selection,
			keys,
			cost,
		}))
			if (yes) {
				summary[key]++;
				addExample(key, ti);
			}
		if (!flags[ti].multiGroup && !flags[ti].multipleMainCodes)
			addExample("singleReadingCode", ti);
		lines.push(
			[
				ti,
				names[d.targets[ti]],
				d.taskLengths[ti],
				weight,
				Number(flags[ti].multiGroup),
				Number(flags[ti].multipleMainCodes),
				Number(flags[ti].sameLengthAlternatives),
				a[0],
				a[1],
				a[3],
				b[0],
				b[1],
				b[3],
				a[4],
				b[4],
				a[5],
				b[5],
			].join("\t"),
		);
	}
	for (const [key, list] of Object.entries(summary.examples))
		summary.examples[key] = (list as number[]).map((ti) => ({
			task: ti,
			text: names[d.targets[ti]],
			length: d.taskLengths[ti],
			weight: d.weights[ti],
			...flags[ti],
			reference: reference.allOutcomes[ti],
			alternative: outcomes[ti],
			routes: Array.from(
				{ length: d.taskOffsets[ti + 1] - d.taskOffsets[ti] },
				(_, i) => {
					const ri = d.taskOffsets[ti] + i;
					return {
						code: codeAt(d.routeIds[ri]),
						rank: reference.routeRanks[ri],
						aux: d.routeAux[ri],
					};
				},
			),
		}));
	summary.seconds = (performance.now() - began) / 1000;
	summary.peakMiB = process.resourceUsage().maxRSS / 1024;
	writeFileSync(join(out, `${mode}.tsv`), lines.join("\n") + "\n");
	writeFileSync(join(out, `${mode}.bin`), serialize(outcomes));
	summaries.comparisons[mode] = summary;
	console.log(
		JSON.stringify({
			id,
			mode,
			different: summary.different,
			tasks: d.targets.length,
			seconds: summary.seconds,
			peakMiB: summary.peakMiB,
		}),
	);
}
writeFileSync(join(out, "summary.json"), JSON.stringify(summaries, null, 2));
