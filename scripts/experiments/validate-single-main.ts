/** Current single predictions vs old production observations and standard-code oracle. */
import { deserialize } from "bun:jsc";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
const { launch } = require("./benchmark-ckt61-resident.js");
const id = process.argv[2] || "rc26-shape",
	root = "D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark",
	out = resolve("output/ckt61-single-main");
mkdirSync(out, { recursive: true });
const old = JSON.parse(
	readFileSync(`output/ckt61-single-methods/${id}.json`, "utf8"),
);
const names: string[] = deserialize(
	readFileSync(`output/ckt61-base99/templates/${id}.bin`),
).names;
let d = JSON.parse(
	readFileSync(`output/ckt61-progressive/inputs/${id}.sbs.json`, "utf8"),
);
const tasks = [],
	labels: any = {};
for (let ti = 0; ti < d.targets.length; ti++)
	if (d.taskLengths[ti] === 1) {
		tasks.push(ti);
		labels[ti] = { text: names[d.targets[ti]], weight: d.weights[ti] };
	}
d = null;
Bun.gc(true);
const w = launch(
	resolve("output/ckt61-speed/rust-target/release/ckt61-stream.exe"),
	[
		`output/ckt61-progressive/inputs/${id}.sbs.json`,
		join(root, "tools/ckt_v4_upstream_role_tables.json"),
		join(
			root,
			"research/.cache/ckt-long-code-audit-20261118/error-profile-all-roles.json",
		),
		"scripts/data/ckt61-search-approximation.json",
	],
);
let result: any;
try {
	await w.ready;
	const a = "abcdefghijklmnopqrstuvwxyz";
	result = await w.request({
		id: "main-single-audit",
		layout: { initial: a, final: a },
		options: { auditTasks: tasks },
	});
} finally {
	w.child.stdin.end();
	if (w.child.exitCode === null)
		await new Promise((r) => w.child.once("exit", r));
}
const predictions = result.audit.map((x: any) => ({
	...labels[x.task],
	code: x.outcome[0],
	rank: x.outcome[1],
}));
const oldByName = new Map(old.common.map((x: any) => [x.text, x]));
const differing = new Set(old.differences.map((x: any) => x.text));
const cases = predictions.map((main: any) => ({
	...oldByName.get(main.text),
	text: main.text,
	weight: main.weight,
	main,
	inOriginalDifference: differing.has(main.text),
}));
writeFileSync(
	`${out}/${id}.predictions.json`,
	JSON.stringify(
		{
			id,
			schema: old.schema,
			policy: require("../data/ckt61-search-approximation.json"),
			predictions,
			cases,
		},
		null,
		2,
	),
);
const variant = process.argv.includes("--production")
	? "production"
	: "standard";
const saved = JSON.parse(
	readFileSync(`output/ckt61-single-methods/${id}.observations.json`, "utf8"),
);
const observations: any =
	variant === "production"
		? {
				...saved.observations,
				...(existsSync(`${out}/${id}.${variant}.json`)
					? JSON.parse(readFileSync(`${out}/${id}.${variant}.json`, "utf8"))
							.observations
					: {}),
			}
		: existsSync(`${out}/${id}.${variant}.json`)
			? JSON.parse(readFileSync(`${out}/${id}.${variant}.json`, "utf8"))
					.observations
			: {};
const plan = new Map<string, number>();
for (const row of cases)
	for (const p of [row.legacy?.[0], row.current, row.main].filter(Boolean))
		plan.set(p.code, Math.max(plan.get(p.code) || 0, p.rank));
const queries = [...plan.keys()]
	.filter((c) => {
		const o = observations[c];
		if (!o) return true;
		const needed = Math.ceil(plan.get(c)! / 6);
		return (
			needed > 1 &&
			o.completed &&
			!o.commit &&
			(!o.pages?.length || (!o.pages.at(-1).last && o.pages.length < needed))
		);
	})
	.sort((a, b) => a.length - b.length || a.localeCompare(b));
console.log(
	JSON.stringify({
		id,
		variant,
		cases: cases.length,
		queries: queries.length,
		status: "deploy",
	}),
);
if (queries.length === 0) {
	console.log(
		JSON.stringify({
			id,
			variant,
			status: "complete; all required endpoint pages already observed",
		}),
	);
	process.exit(0);
}
const oracle = new RimeCandidateOracle([old.schema], {
	sourceDirectory:
		variant === "standard" ? resolve(`${out}/standard-source`) : undefined,
	compiledCacheRoot:
		variant === "standard"
			? `${out}/compiled`
			: resolve("output/ckt61-single-methods/compiled"),
	cacheRoot: `${out}/query-cache/${id}/${variant}`,
	disabledFilters: ["snow.fix"],
});
let count = 0;
try {
	oracle.selectSchema(old.schema);
	oracle.setOptions({
		popping: true,
		buffered: false,
		character: false,
		ascii_mode: false,
		traditionalization: false,
	});
	for (const code of queries) {
		const observation = oracle.observeUncached(code);
		let pages: any[] = [];
		if (plan.get(code)! > 6 && observation.completed && !observation.commit)
			pages = oracle.observePages(
				code,
				Math.ceil(plan.get(code)! / 6) - 1,
			).pages;
		observations[code] = { code, ...observation, pages };
		if (++count % 1000 === 0)
			console.log(
				JSON.stringify({
					id,
					variant,
					completed: count,
					total: queries.length,
				}),
			);
	}
} finally {
	oracle.close();
}
writeFileSync(
	`${out}/${id}.${variant}.json`,
	JSON.stringify({
		id,
		variant,
		definition:
			variant === "standard"
				? JSON.parse(
						readFileSync(`${out}/standard-source/audit-contract.json`, "utf8"),
					)
				: saved.metadata,
		dll: oracle.runtimeDll,
		queried: count,
		observations,
	}),
);
console.log(
	JSON.stringify({ id, variant, queried: count, status: "complete" }),
);
