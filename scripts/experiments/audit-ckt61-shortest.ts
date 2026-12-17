/** Independent DLL enumeration of standard single paths, including fifth/sixth keys. */
import {
	readFileSync,
	writeFileSync,
	mkdirSync,
	appendFileSync,
	existsSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { ckt61StandardCodes } from "../lib/benchmark-schemes";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
const id = process.argv[2] || "rc26-shape",
	out = resolve("output/ckt61-prediction-audit/v6/shortest");
mkdirSync(out, { recursive: true });
if (process.argv.includes("--compare")) {
	const old = JSON.parse(readFileSync(join(out, `${id}.json`), "utf8"));
	const current = JSON.parse(
		readFileSync(join(out, "..", `${id}.predictions.json`), "utf8"),
	);
	const byText = new Map(current.cases.map((x: any) => [x.text, x.main]));
	const cases = old.cases.map((x: any) => {
		const predicted: any = byText.get(x.text);
		const observed = x.paths.find((p: any) => p.code === predicted.code);
		// An unseen menu tail cannot beat a known first choice. If all paths
		// require selection, its 21-page lower bound must also lose on keys.
		const bounded = x.paths.every(
			(p: any) =>
				!p.unobservedBeyondLimit ||
				x.best?.selection === 0 ||
				p.code.length + 21 + 1 > x.best?.keys,
		);
		return {
			...x,
			previousPrediction: x.predicted,
			predicted,
			matches: Boolean(
				bounded &&
					observed &&
					x.best &&
					observed.rank === predicted.rank &&
					observed.selection === x.best.selection &&
					observed.keys === x.best.keys,
			),
			bounded,
		};
	});
	const result = {
		id,
		definition: old.definition,
		cases,
		previousMatches: old.cases.filter((x: any) => x.matches).length,
		matches: cases.filter((x: any) => x.matches).length,
	};
	writeFileSync(
		join(out, `${id}.comparison.json`),
		JSON.stringify(result, null, 2),
	);
	console.log(
		JSON.stringify({
			id,
			cases: cases.length,
			previousMatches: result.previousMatches,
			matches: result.matches,
			errors: cases.filter((x: any) => !x.matches),
		}),
	);
	process.exit(0);
}
const baseline = JSON.parse(
	readFileSync(
		`output/ckt61-prediction-audit/v5/${id}.predictions.json`,
		"utf8",
	),
);
const candidates = baseline.cases.filter((x: any) => x.main.rank > 1);
let state = 0x654321;
const random = () => {
	state ^= state << 13;
	state ^= state >>> 17;
	state ^= state << 5;
	return (state >>> 0) / 4294967296;
};
const selected = new Map<string, any>();
for (const x of baseline.cases.filter((x: any) =>
	["主", "几", "扒", "酱", "环", "量", "且", "比", "即", "奇"].includes(x.text),
))
	selected.set(x.text, x);
for (const x of candidates.slice(0, 12)) selected.set(x.text, x);
const pool = [...candidates];
for (let i = 0; i < 32 && i < pool.length; i++) {
	const j = i + Math.floor(random() * (pool.length - i));
	[pool[i], pool[j]] = [pool[j], pool[i]];
	selected.set(pool[i].text, pool[i]);
}
for (const x of baseline.cases
	.filter((x: any) => x.main.rank === 1)
	.slice(0, 12))
	selected.set(x.text, x);
const readings = new Map<string, string[]>();
for (const line of readFileSync("snow_pinyin.dict.yaml", "utf8").split(
	/\r?\n/,
)) {
	const [text, py] = line.split("\t");
	if (selected.has(text) && py) {
		const ps = readings.get(text) || [];
		ps.push(py);
		readings.set(text, ps);
	}
}
const plan = [...selected.values()].map((x: any) => ({
	...x,
	paths: [
		...new Set(
			(readings.get(x.text) || []).flatMap((py) =>
				ckt61StandardCodes(id as any, x.text, [py])
					.filter(
						(r) =>
							r.code.startsWith(x.main.code.slice(0, 2)) && r.code.length <= 6,
					)
					.map((r) => r.code),
			),
		),
	],
}));
const oracle = new RimeCandidateOracle([baseline.schema], {
	sourceDirectory: resolve("output/ckt61-prediction-audit/v5/single-source"),
	cacheRoot: join(out, "cache", id),
	compiledCacheRoot: resolve("output/ckt61-single-main/compiled"),
	disabledFilters: ["snow.fix"],
});
const observations: any = {},
	log = join(
		out,
		`${id}.${oracle.cacheDirectory().split(/[\\/]/).at(-1)}.jsonl`,
	);
if (existsSync(log))
	for (const l of readFileSync(log, "utf8").split(/\r?\n/))
		if (l) {
			const x = JSON.parse(l);
			observations[x.code] = x;
		}
try {
	oracle.selectSchema(baseline.schema);
	oracle.setOptions({
		popping: true,
		buffered: false,
		character: false,
		ascii_mode: false,
		traditionalization: false,
	});
	const codes = new Set<string>(plan.flatMap((x) => x.paths));
	let count = 0;
	for (const code of codes) {
		if (observations[code]) continue;
		const o = oracle.observeUncached(code);
		const targets = plan
			.filter((x) => x.paths.includes(code))
			.map((x) => x.text);
		const pages =
			o.completed && !o.commit && targets.some((t) => !o.candidates.includes(t))
				? oracle.observePages(code, 20).pages
				: [];
		const row = { code, ...o, pages };
		observations[code] = row;
		appendFileSync(log, JSON.stringify(row) + "\n");
		if (++count % 100 === 0)
			console.log(JSON.stringify({ id, queried: count, codes: codes.size }));
	}
} finally {
	oracle.close();
}
const cases = plan.map((x) => {
	const paths = x.paths.map((code: string) => {
		const o = observations[code];
		let rank = 0;
		if (o.completed) {
			if (o.commit) rank = o.commit === x.text ? 1 : 0;
			else {
				for (const p of o.pages) {
					const i = p.candidates.indexOf(x.text);
					if (i >= 0) {
						rank = p.page * 6 + i + 1;
						break;
					}
				}
				if (!rank) rank = o.candidates.indexOf(x.text) + 1;
			}
		}
		return {
			code,
			rank,
			complete: o.completed,
			commit: o.commit,
			pages: o.pages.length,
			selection: rank ? Number(rank > 1) : null,
			keys: rank ? code.length + Math.floor((rank - 1) / 6) + 1 : null,
			unobservedBeyondLimit:
				rank === 0 && o.pages.length === 21 && !o.pages.at(-1).last,
		};
	});
	const valid = paths
		.filter((p: any) => p.rank > 0)
		.sort(
			(a: any, b: any) =>
				a.selection - b.selection ||
				a.keys - b.keys ||
				a.code.localeCompare(b.code),
		);
	const best = valid[0],
		pred = paths.find((p: any) => p.code === x.main.code),
		matches = Boolean(
			best &&
				pred &&
				best.selection === pred.selection &&
				best.keys === pred.keys,
		);
	return {
		text: x.text,
		weight: x.weight,
		predicted: x.main,
		paths,
		best: best || null,
		matches,
		noSelectionFirst: best?.rank === 1,
	};
});
writeFileSync(
	join(out, `${id}.json`),
	JSON.stringify(
		{
			id,
			schema: baseline.schema,
			definition:
				"All schema-generated standard routes within the frozen primary two-key sound entrance, through six keys; no memorized shortcuts, no alphanumerics/fixed/users. Rank 0 means unobserved, deep menus capped at 20 PageDown events.",
			cases,
			observations,
		},
		null,
		2,
	),
);
console.log(
	JSON.stringify({
		id,
		cases: cases.length,
		matches: cases.filter((x) => x.matches).length,
		counterexamples: cases
			.filter((x) => !x.matches)
			.map((x) => ({ text: x.text, pred: x.predicted, best: x.best })),
	}),
);
