/** 对隔离分配中的原路径退化逐字穷举已有合法路线，区分改道、变长与失去首选。 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import { rootPath } from "../lib/paths";
import { physicalKeys } from "../lib/character-first-choice";
const schema = process.argv[2];
const output = rootPath(`output/single-allocation-verified/${schema}`);
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const report = read(join(output, "report.json"));
const input = read(rootPath("output/single-repair-v4/input.json")).schemas[
	schema
];
const oracle = new RimeCandidateOracle([schema], {
	sourceDirectory: join(output, "source"),
	cacheRoot: join(output, "alternative-cache"),
	compiledCacheRoot: rootPath("output/oracle-comparison/compiled"),
});
try {
	oracle.selectSchema(schema);
	oracle.setOptions({
		popping: true,
		buffered: false,
		character: false,
		ascii_mode: false,
		full_shape: false,
		traditionalization: false,
	});
	const cases = [];
	for (const row of report.regressions) {
		const observations = new Map<string, any>();
		let best: any = null;
		for (const route of input.targets[row.text].routes) {
			oracle.observeUncached(route, false, (code, result) => {
				observations.set(code, result);
				if (
					result.completed &&
					(result.commit || result.candidates[0]) === row.text
				) {
					const keys = physicalKeys(code);
					if (!best || keys < best.keys) best = { code, keys };
				}
			});
		}
		cases.push({
			text: row.text,
			before: row.before,
			after: best,
			status: !best
				? "lost"
				: best.keys > row.before.keys
					? "longer"
					: "rerouted",
			observations: [...observations].map(([code, result]) => ({
				code,
				...result,
			})),
		});
	}
	writeFileSync(
		join(output, "alternatives.json"),
		JSON.stringify(
			{
				schema,
				fingerprint: oracle.cacheDirectory().split(/[\\/]/).at(-1),
				cases,
			},
			null,
			2,
		) + "\n",
	);
	console.log(
		JSON.stringify({ schema, cases: cases.map(({ observations, ...r }) => r) }),
	);
} finally {
	oracle.close();
}
