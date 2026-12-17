/** Actually commit corrected first-choice paths and independent held-out samples. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
	appendFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";

const id = process.argv[2] || "rc26-shape",
	out = resolve("output/ckt61-prediction-audit/v7");
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const hash = (p: string) =>
	createHash("sha256").update(readFileSync(p)).digest("hex");
const plan = read(join(out, `${id}.plan.json`));
const priorFile = resolve(
	`output/ckt61-prediction-audit/v6-expanded/${id}.commits.json`,
);
const cases = read(join(out, `${id}.word.json`)).cases;
const selected = new Set(plan.heldoutGroups.flatMap((g: any) => g.uniform));
const wanted = cases.filter(
	(x: any) =>
		x.rank === 1 &&
		(selected.has(x.task) ||
			x.previous?.code !== x.predicted.code ||
			x.previous?.rank !== x.predicted.rank),
);
const oracle = new RimeCandidateOracle([plan.schema], {
	sourceDirectory: resolve("output/ckt61-prediction-audit/v6/words/source"),
	cacheRoot: join(out, "commit-cache", id),
	compiledCacheRoot: resolve(
		"output/ckt61-prediction-audit/v6/words/compiled/aligned",
	),
	disabledFilters: ["snow.fix"],
});
const fingerprint = oracle.cacheDirectory().split(/[\\/]/).at(-1);
const log = join(out, `${id}.commits.${fingerprint}.jsonl`),
	observations = new Map<string, any>();
const prior = read(priorFile);
assert.equal(prior.fingerprint, fingerprint);
for (const [code, o] of Object.entries(prior.observations))
	observations.set(code, o);
if (existsSync(log))
	for (const l of readFileSync(log, "utf8").split(/\r?\n/))
		if (l) {
			const x = JSON.parse(l);
			observations.set(x.code, x);
		}
let queried = 0;
try {
	oracle.selectSchema(plan.schema);
	oracle.setOptions({
		popping: true,
		buffered: false,
		character: false,
		ascii_mode: false,
		traditionalization: false,
	});
	for (const x of wanted) {
		const code = x.predicted.code;
		if (observations.has(code)) continue;
		const o = { code, ...oracle.observeFirstCommit(code) };
		observations.set(code, o);
		appendFileSync(log, JSON.stringify(o) + "\n");
		queried++;
	}
} finally {
	oracle.close();
}
const results: any[] = wanted.map((x: any) => {
	const o = observations.get(x.predicted.code);
	return {
		task: x.task,
		text: x.text,
		code: x.predicted.code,
		heldout: x.heldout || false,
		valid:
			o.observation.completed &&
			o.commit === x.text &&
			o.remainingLength === 0 &&
			o.remainingPreedit === "",
		observation: o,
	};
});
writeFileSync(
	join(out, `${id}.commits.json`),
	JSON.stringify(
		{
			id,
			fingerprint,
			planHash: hash(join(out, `${id}.plan.json`)),
			cases: results,
		},
		null,
		2,
	),
);
console.log(
	JSON.stringify({
		id,
		checked: results.length,
		queried,
		failures: results.filter((x) => !x.valid).length,
	}),
);
assert(
	results.every((x) => x.valid),
	"a corrected first choice did not commit the complete target",
);
