/** Check that a claimed first choice commits the whole target and leaves no input. */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	appendFileSync,
	existsSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";

const out = resolve("output/ckt61-prediction-audit/v6-expanded");
if (!process.argv.includes("--word") && !process.argv.includes("--single")) {
	for (const mode of ["--word", "--single"])
		execFileSync(
			process.execPath,
			[import.meta.path, process.argv[2] || "oc21-shape", mode],
			{ stdio: "inherit", windowsHide: true },
		);
	process.exit(0);
}
const single = process.argv.includes("--single");
const id = process.argv[2] || "oc21-shape",
	plan = JSON.parse(readFileSync(join(out, `${id}.plan.json`), "utf8"));
const planHash = createHash("sha256")
	.update(readFileSync(join(out, `${id}.plan.json`)))
	.digest("hex");
const words = JSON.parse(
	readFileSync(join(out, `${id}.${single ? "single" : "word"}.json`), "utf8"),
);
const selected = new Set<number>();
if (single) {
	for (const x of words.cases.slice(0, 200)) selected.add(x.task);
	const pool = [...words.cases];
	let state = 0x61c0ffee;
	for (let i = 0; i < Math.min(256, pool.length); i++) {
		state ^= state << 13;
		state ^= state >>> 17;
		state ^= state << 5;
		const j = i + Math.floor(((state >>> 0) / 4294967296) * (pool.length - i));
		[pool[i], pool[j]] = [pool[j], pool[i]];
		selected.add(pool[i].task);
	}
} else
	for (const g of plan.groups.filter((g: any) => g.length < 5))
		for (const ti of [...g.head.slice(0, 100), ...g.uniform.slice(0, 128)])
			selected.add(ti);
const cases = words.cases.filter(
	(x: any) =>
		selected.has(x.task) ||
		(!single && x.length >= 5) ||
		x.endpointMatch === false ||
		x.missedAnyFirst ||
		x.missedShorterFirst,
);
const wanted = new Map<string, Set<string>>();
for (const x of cases)
	for (const code of new Set(
		[x.bestFirst, ...(x.actualRank === 1 ? [x.predicted.code] : [])].filter(
			Boolean,
		) as string[],
	)) {
		const texts = wanted.get(code) || new Set<string>();
		texts.add(x.text);
		wanted.set(code, texts);
	}
const oracle = new RimeCandidateOracle([plan.schema], {
	sourceDirectory: resolve(
		single
			? "output/ckt61-prediction-audit/v5/single-source"
			: "output/ckt61-prediction-audit/v6/words/source",
	),
	cacheRoot: join(out, "commit-cache", id),
	compiledCacheRoot: resolve(
		single
			? "output/ckt61-single-main/compiled"
			: "output/ckt61-prediction-audit/v6/words/compiled/aligned",
	),
	disabledFilters: ["snow.fix"],
});
const fingerprint = oracle.cacheDirectory().split(/[\\/]/).at(-1);
const dllHash = createHash("sha256")
	.update(readFileSync(oracle.runtimeDll))
	.digest("hex");
if (dllHash !== words.dllHash) throw new Error("提交复核与名次核查的 DLL 不同");
const log = join(
		out,
		`${id}.${single ? "single-commits" : "commits"}.${fingerprint}.jsonl`,
	),
	observations = new Map<string, any>();
if (existsSync(log))
	for (const line of readFileSync(log, "utf8").split(/\r?\n/))
		if (line) {
			const x = JSON.parse(line);
			observations.set(x.code, x);
		}
try {
	oracle.selectSchema(plan.schema);
	oracle.setOptions({
		popping: true,
		buffered: false,
		character: false,
		ascii_mode: false,
		traditionalization: false,
	});
	let queried = 0;
	for (const code of wanted.keys()) {
		if (observations.has(code)) continue;
		const row = { code, ...oracle.observeFirstCommit(code) };
		observations.set(code, row);
		appendFileSync(log, JSON.stringify(row) + "\n");
		if (++queried % 500 === 0)
			console.log(
				JSON.stringify({ id, stage: "commit", queried, planned: wanted.size }),
			);
	}
} finally {
	oracle.close();
}
const results = cases.map((x: any) => {
	const valid = (code: string | null) => {
		if (!code) return null;
		const o = observations.get(code);
		if (!o) return null;
		return (
			o.observation.completed &&
			o.commit === x.text &&
			o.remainingLength === 0 &&
			o.remainingPreedit === ""
		);
	};
	return {
		task: x.task,
		text: x.text,
		length: x.length,
		predicted: x.predicted,
		actualRank: x.actualRank,
		bestFirst: x.bestFirst,
		predictedCommitValid: valid(x.predicted.code),
		bestCommitValid: valid(x.bestFirst),
		bestObservation: x.bestFirst ? observations.get(x.bestFirst) : null,
	};
});
writeFileSync(
	join(out, `${id}.${single ? "single-commits" : "commits"}.json`),
	JSON.stringify(
		{
			id,
			planHash,
			dllHash,
			fingerprint,
			cases: results,
			observations: Object.fromEntries(observations),
			peakMiB: process.resourceUsage().maxRSS / 1024,
		},
		null,
		2,
	),
);
console.log(
	JSON.stringify({
		id,
		cases: results.length,
		invalidBest: results.filter((x: any) => x.bestCommitValid === false).length,
		invalidPredictedFirst: results.filter(
			(x: any) => x.actualRank === 1 && x.predictedCommitValid === false,
		).length,
	}),
);
