/** Serial local DLL audit on every differing character; empty read-only user DB. */
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import {
	readFileSync,
	writeFileSync,
	mkdirSync,
	appendFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
const id = process.argv[2] || "rc26-shape",
	out = resolve("output/ckt61-single-methods");
const input = JSON.parse(readFileSync(`${out}/${id}.json`, "utf8"));
const plan = new Map<string, number>();
for (const row of input.differences)
	for (const p of [...row.legacy, row.current])
		plan.set(p.code, Math.max(plan.get(p.code) || 0, p.rank));
const queries = [...plan.keys()].sort(
	(a, b) => a.length - b.length || a.localeCompare(b),
);
const file = `${out}/${id}.observations.jsonl`;
mkdirSync(out, { recursive: true });
writeFileSync(file, "");
console.log(
	JSON.stringify({
		id,
		characters: input.differences.length,
		queries: queries.length,
		status: "deploying isolated schema without fixed filter",
	}),
);
const oracle = new RimeCandidateOracle([input.schema], {
	cacheRoot: `${out}/query-cache/${id}`,
	compiledCacheRoot: `${out}/compiled`,
	disabledFilters: ["snow.fix"],
});
const observations: any = {};
let count = 0;
const start = Date.now();
const metadata = {
	id,
	schema: input.schema,
	definition:
		"All differing shared characters; production dictionary/routes; snow.fix disabled, user learning disabled, no live user files; endpoints freshly retyped, prefix traces independently retained",
	dll: oracle.runtimeDll,
	dllHash: createHash("sha256")
		.update(readFileSync(oracle.runtimeDll))
		.digest("hex"),
	plannedQueries: queries.length,
	inputHash: createHash("sha256")
		.update(readFileSync(`${out}/${id}.json`))
		.digest("hex"),
};
writeFileSync(
	`${out}/${id}.oracle-meta.json`,
	JSON.stringify(metadata, null, 2),
);
try {
	oracle.selectSchema(input.schema);
	oracle.setOptions({
		popping: true,
		buffered: false,
		character: false,
		ascii_mode: false,
		traditionalization: false,
	});
	for (const code of queries) {
		const prefixes: any[] = [];
		const observation = oracle.observeUncached(
			code,
			false,
			(prefix, observation) => {
				if (prefix.length >= 2) prefixes.push({ code: prefix, ...observation });
			},
		);
		let pages: any[] = [];
		if (plan.get(code)! > 6 && observation.completed && !observation.commit)
			pages = oracle.observePages(
				code,
				Math.ceil(plan.get(code)! / 6) - 1,
			).pages;
		const record = { code, ...observation, prefixes, pages };
		observations[code] = record;
		appendFileSync(file, JSON.stringify(record) + "\n");
		count++;
		if (count % 250 === 0)
			console.log(
				JSON.stringify({
					id,
					completed: count,
					total: queries.length,
					seconds: (Date.now() - start) / 1000,
				}),
			);
	}
} finally {
	oracle.close();
}
writeFileSync(
	`${out}/${id}.observations.json`,
	JSON.stringify({
		metadata,
		count,
		seconds: (Date.now() - start) / 1000,
		observations,
	}),
);
console.log(
	JSON.stringify({
		id,
		completed: count,
		seconds: (Date.now() - start) / 1000,
		status: "complete",
	}),
);
