/** Actions-only, per-key menus, a fresh engine/session for every complete request. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, cpSync } from "node:fs";
import { join, resolve } from "node:path";
import { load, dump } from "js-yaml";
import { rootPath } from "../lib/paths";

assert.equal(
	process.env.GITHUB_ACTIONS,
	"true",
	"候选采集只允许 GitHub Actions",
);
const [schema, runtime, runnerArg, libraryArg, outputArg] =
	process.argv.slice(2);
assert(/^snow_[a-z]+$/u.test(schema));
const runner = resolve(runnerArg),
	library = resolve(libraryArg),
	output = resolve(outputArg);
mkdirSync(output, { recursive: true });
const sha = (bytes: string | Buffer) =>
	createHash("sha256").update(bytes).digest("hex");
const requests = new Set<string>();
for (const name of [
	"connector-review-probes.json",
	"connector-review-supplement-probes.json",
]) {
	const data = JSON.parse(readFileSync(rootPath("scripts/data", name), "utf8"));
	for (const code of data.schemas[schema]?.codes ?? []) requests.add(code);
}
assert(requests.size > 0);
if (process.env.CONNECTOR_CASES_FILE) {
	assert(
		/^scripts\/data\/[a-z0-9-]+\.json$/u.test(process.env.CONNECTOR_CASES_FILE),
		"只能使用仓库中的诊断请求",
	);
	const data = JSON.parse(
		readFileSync(rootPath(process.env.CONNECTOR_CASES_FILE), "utf8"),
	);
	const custom: unknown =
		data.schemas[schema]?.runtimeCodes?.[runtime] ??
		data.schemas[schema]?.codes;
	assert(
		Array.isArray(custom) &&
			custom.length > 0 &&
			custom.every(
				(code) =>
					typeof code === "string" &&
					/^[\x20-\x7e]{1,1024}$/u.test(code) &&
					!/[{}]/u.test(code),
			),
		"无效诊断请求",
	);
	requests.clear();
	for (const code of custom) requests.add(code);
}
if (process.env.CONNECTOR_CODES_JSON) {
	const custom: unknown = JSON.parse(process.env.CONNECTOR_CODES_JSON);
	assert(
		Array.isArray(custom) && custom.length > 0 && custom.length <= 50,
		"定向探查最多 50 条输入",
	);
	assert(
		custom.every(
			(code) =>
				typeof code === "string" &&
				/^[\x20-\x7e]{1,30}$/u.test(code) &&
				!/[{}]/u.test(code),
		),
	);
	requests.clear();
	for (const code of custom) requests.add(code);
}
const queryGroup = (code: string) => {
	const raw = code.replace(/ $/u, ""),
		tail = raw.at(-1)!;
	return /[A-Z]/u.test(tail) ? `2${tail}` : tail === "[" ? "1[" : "0";
};
const codes = [...requests].sort(
	(a, b) =>
		queryGroup(a).localeCompare(queryGroup(b)) ||
		a.replace(/ $/u, "").localeCompare(b.replace(/ $/u, "")) ||
		Number(a.endsWith(" ")) - Number(b.endsWith(" ")),
);
// Whole-segment replays finish with an empty menu; keep explicit preview controls for the audit.
if (process.env.CONNECTOR_CASES_FILE) {
	for (const code of [
		"b",
		"b ",
		"b[",
		"b[ ",
		...(["snow_hedao", "snow_hepin", "snow_huandao"].includes(schema)
			? ["bC", "bC "]
			: []),
	])
		if (!codes.includes(code)) codes.push(code);
}
const input = join(output, "input.json");
writeFileSync(
	input,
	JSON.stringify({ schemas: { [schema]: { codes } } }) + "\n",
);
const prepared = join(output, "prepared");
const prepare = spawnSync(
	process.execPath,
	[
		rootPath("scripts/probe-character-first-choice.ts"),
		"--cases",
		input,
		"--schema",
		schema,
		"--default-only",
		"--no-trace",
		"--exact-codes",
		"--prepare-only",
		"--runtime",
		runtime,
		"--output",
		prepared,
	],
	{ stdio: "inherit" },
);
assert.equal(prepare.status, 0, "准备隔离数据失败");
const manifest = JSON.parse(
	readFileSync(join(prepared, "manifest.json"), "utf8"),
);
const spec = load(
	readFileSync(join(prepared, schema, "default/probe.test.yaml"), "utf8"),
) as any;
const source = join(prepared, schema, "default/source");
writeFileSync(
	join(source, `${schema}.custom.yaml`),
	dump({ patch: spec.deploy.probe.patch }, { lineWidth: -1 }),
);
const identity = (file: string) => {
	const actual = JSON.parse(readFileSync(file, "utf8"));
	assert.equal(actual.version, runtime);
	assert.equal(
		sha(readFileSync(actual.library)),
		sha(readFileSync(library)),
		"采集器加载了不同内核",
	);
	return actual;
};
const run = (name: string, selected: string[], mode: string) => {
	const directory = join(output, name);
	mkdirSync(directory, { recursive: true });
	const data = join(directory, "data");
	cpSync(source, data, { recursive: true });
	const input = join(directory, "codes.txt"),
		result = join(directory, "observations.jsonl"),
		proof = join(directory, "identity.json");
	writeFileSync(input, selected.join("\n") + "\n");
	const collected = spawnSync(
		runner,
		[data, schema, runtime, input, result, mode, proof],
		{ stdio: "inherit" },
	);
	assert.equal(
		collected.status,
		0,
		`采集器失败：${name}/${collected.signal ?? collected.error?.message ?? collected.status}`,
	);
	assert.equal(identity(proof).sessionMode, "isolated", "禁止会话复用采集");
	const rows = readFileSync(result, "utf8")
		.trim()
		.split(/\r?\n/u)
		.map((s) => JSON.parse(s));
	assert.equal(rows.length, selected.length);
	rows.forEach((row: any, i: number) => assert.equal(row.code, selected[i]));
	return { rows, result, proof };
};
// Across the entire input order, including short/long, raw/confirm and connector/fallback.
const auditCodes = [
	...new Set(
		codes.filter(
			(_, i) => i % Math.max(1, Math.floor(codes.length / 192)) === 0,
		),
	),
];
for (const kind of [
	(c: string) => c.includes("["),
	(c: string) => /[A-Z]/u.test(c),
	(c: string) => c.length === 1,
]) {
	const group = codes.filter(kind);
	for (let i = 0; i < Math.min(64, group.length); i++)
		auditCodes.push(
			group[Math.floor((i * group.length) / Math.min(64, group.length))],
		);
}
// Reverse and repeat boundaries to catch state inherited from different preceding codes.
const audit = [...auditCodes, ...auditCodes.toReversed()];
for (const code of ["b", "b ", "b[", "b[ ", "bC", "bC "])
	if (codes.includes(code)) audit.push(code);
const isolated = run("audit-isolated", audit, "isolated");
const reversed = run("audit-isolated-reverse", audit.toReversed(), "isolated");
reversed.rows
	.toReversed()
	.forEach((row: any, i: number) =>
		assert.deepEqual(
			row,
			isolated.rows[i],
			`独立会话顺序改变请求：${row.code}`,
		),
	);
assert(
	isolated.rows.some(
		(row: any) =>
			row.code.includes("[") && row.candidates[0]?.comment.startsWith("__"),
	),
	"审计未进入单字连接面板",
);
if (["snow_hedao", "snow_hepin", "snow_huandao"].includes(schema))
	assert(
		isolated.rows.some(
			(row: any) =>
				/[A-Z]/u.test(row.code) && row.candidates[0]?.comment.startsWith("__"),
		),
		"审计未进入大写连接面板",
	);
writeFileSync(
	join(output, "audit.json"),
	JSON.stringify(
		{
			contract: "per-key-menu-v1",
			requests: audit.length,
			isolatedOrderInvariant: true,
			sessionPolicy: "isolated-per-request",
			requestSha256: sha(audit.join("\n")),
			librarySha256: sha(readFileSync(library)),
		},
		null,
		2,
	) + "\n",
);
manifest.collectionContract = "per-key-menu-v1";
manifest.samplingOptions = {
	popping: true,
	connector_mode: true,
	buffered: false,
	character: false,
	ascii_mode: false,
	full_shape: false,
	traditionalization: false,
};
manifest.sessionPolicy = "isolated-per-request";
manifest.sessionAudit = {
	requests: audit.length,
	isolatedOrderInvariant: true,
};
manifest.collectorSha256 = sha(
	readFileSync(rootPath("scripts/ci/connector-query.cpp")),
);
manifest.librarySha256 = sha(readFileSync(library));
writeFileSync(
	join(output, "manifest.json"),
	JSON.stringify(manifest, null, 2) + "\n",
);
const collected = run("bulk", codes, "isolated");
// Compare bulk observations of audit inputs, as well as the separate reverse-order audit.
const expected = new Map(isolated.rows.map((row: any) => [row.code, row]));
for (const row of collected.rows)
	if (expected.has(row.code))
		assert.deepEqual(row, expected.get(row.code), `批量会话漂移：${row.code}`);
cpSync(collected.result, join(output, "observations.jsonl"));
console.log(
	`${schema}/${runtime}: ${codes.length} 条逐键独立会话事实，${audit.length} 条正反序交叉核验通过`,
);
