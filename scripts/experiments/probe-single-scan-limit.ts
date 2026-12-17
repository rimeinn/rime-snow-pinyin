/** 隔离副本中提高形辅扫描上限，诊断罕见读音；不改生产数据、不运行前台助手。 */
import {
	cpSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import { copyRimeDependencies } from "../lib/rime-dependencies";
import { rootPath } from "../lib/paths";
const [schema, limitArg = "1000"] = process.argv.slice(2);
const limit = Number(limitArg);
if (
	!["snow_landao", "snow_jiandao"].includes(schema) ||
	![100, 1000].includes(limit)
)
	throw Error("schema and limit required");
const output = resolve(`output/single-scan-limit/${schema}-${limit}`),
	source = join(output, "source");
mkdirSync(join(source, "spec/fixtures"), { recursive: true });
for (const name of readdirSync(rootPath()))
	if (/^snow_.*\.(yaml|txt)$/.test(name) && !name.endsWith(".custom.yaml"))
		cpSync(rootPath(name), join(source, name));
cpSync(rootPath("lua"), join(source, "lua"), {
	recursive: true,
	filter: (path) => !path.replaceAll("\\", "/").includes("/lua/snow/bin"),
});
cpSync(
	rootPath("spec/fixtures/default.yaml"),
	join(source, "spec/fixtures/default.yaml"),
);
copyRimeDependencies(rootPath(), source);
const module = join(source, "lua/snow/single_auxiliary_priority.lua");
writeFileSync(
	module,
	readFileSync(module, "utf8").replace(
		"env.shape_mode and 100 or 10",
		`env.shape_mode and ${limit} or 10`,
	),
);
const audit = JSON.parse(
	readFileSync(
		rootPath("output/single-repair-v4/missing-route-audit.json"),
		"utf8",
	),
);
const probes = audit.results
	.find((s: any) => s.scheme === schema)
	.characters.flatMap((c: any) =>
		c.terminal
			.filter((t: any) => !t.sameCodeCharacters.length)
			.map((t: any) => ({ text: c.text, code: t.code })),
	);
const oracle = new RimeCandidateOracle([schema], {
	sourceDirectory: source,
	cacheRoot: join(output, "cache"),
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
	const rows = [];
	for (const p of probes) {
		const start = performance.now();
		const prefixes: any[] = [];
		const observation = oracle.observeUncached(p.code, true, (code, result) =>
			prefixes.push({ code, ...result }),
		);
		rows.push({
			...p,
			...observation,
			prefixes,
			firstRoute:
				prefixes.find(
					(r) => r.completed && (r.commit || r.candidates[0]) === p.text,
				)?.code ?? null,
			elapsedMs: performance.now() - start,
		});
	}
	const result = {
		schema,
		limit,
		fingerprint: oracle.cacheDirectory().split(/[\\/]/).at(-1),
		rows,
	};
	writeFileSync(
		join(output, "report.json"),
		JSON.stringify(result, null, 2) + "\n",
	);
	console.log(JSON.stringify(result));
} finally {
	oracle.close();
}
