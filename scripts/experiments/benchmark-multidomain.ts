/** Frozen multi-domain input; reuse the existing physical-path evaluator. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { plugin } from "bun";
import { rootPath } from "../lib/paths";

const ids = [
	"sipin",
	"oc21-shape",
	"oc21-tone",
	"qingyun",
	"rc26-shape",
	"rc26-tone",
	"liandao",
	"huandao",
	"classic-shape",
	"classic-tone",
	"sbxh",
	"flypy",
];
const [id, outputArg = "output/ckt-v6-multidomain-v2"] = process.argv.slice(2);
assert.ok(
	id === "--check" || ids.includes(id),
	"Only the twelve supported benchmark schemes are allowed",
);
const base = resolve(outputArg);
const hash = (bytes: string | Buffer) =>
	createHash("sha256").update(bytes).digest("hex");
const corpusFile = rootPath("output/multidomain-v1/corpora.json");
const lock = JSON.parse(
	readFileSync(rootPath("scripts/data/multidomain-lock.json"), "utf8"),
);
assert.equal(
	hash(readFileSync(corpusFile)),
	lock.corpusSha256,
	"Frozen corpus changed",
);
const prepared = JSON.parse(readFileSync(corpusFile, "utf8"));
assert.deepEqual(
	prepared.corpora.map((c: any) => c.id),
	lock.domainIds,
);
const requestedDomains = process.env.BENCHMARK_DOMAINS
	? process.env.BENCHMARK_DOMAINS.split(",")
			.map((s) => s.trim())
			.filter(Boolean)
	: undefined;
if (requestedDomains) {
	assert.ok(requestedDomains.length > 0, "BENCHMARK_DOMAINS cannot be empty");
	for (const domain of requestedDomains)
		assert.ok(lock.domainIds.includes(domain), `Unknown domain: ${domain}`);
}
const selectedCorpora = requestedDomains
	? prepared.corpora.filter((c: any) => requestedDomains.includes(c.id))
	: prepared.corpora;
for (const c of selectedCorpora) {
	assert.equal(
		c.sample.hanCharacters,
		c.sample.segments.reduce((n: number, t: string) => n + [...t].length, 0),
	);
	assert.ok(
		c.sample.segments.every((s: string) => /^\p{Script=Han}{1,80}$/u.test(s)),
	);
}
const sampleSha256 = hash(
	JSON.stringify(selectedCorpora.map((c: any) => ({ id: c.id, ...c.sample }))),
);
const scope: Record<string, unknown> = {
	corpusSha256: lock.corpusSha256,
	sampleSha256,
	wrapperSha256: hash(readFileSync(import.meta.path)),
	physical: "1",
	shortest: "0",
	...(requestedDomains
		? { domains: selectedCorpora.map((c: any) => c.id) }
		: {}),
	...(process.env.BENCHMARK_LEGACY_NO_OPT === "1" ? { legacyNoOpt: true } : {}),
};
mkdirSync(base, { recursive: true });
const scopeFile = join(base, "corpus-scope.json");
if (existsSync(scopeFile))
	assert.deepEqual(JSON.parse(readFileSync(scopeFile, "utf8")), scope);
else {
	assert.ok(
		!readdirSync(base).some((n) =>
			/-(summary|validated-alternatives)\.json$/.test(n),
		),
		"Cannot adopt an existing batch without a matching scope",
	);
	writeFileSync(scopeFile, JSON.stringify(scope, null, 2) + "\n");
}
process.env.BENCHMARK_PHYSICAL = "1";
process.env.BENCHMARK_SHORTEST = "0";
if (id === "--check")
	console.log(
		JSON.stringify({
			scope,
			domains: selectedCorpora.length,
			hanCharacters: selectedCorpora.reduce(
				(n: number, c: any) => n + c.sample.hanCharacters,
				0,
			),
		}),
	);
else {
	const selectedDomainIds = requestedDomains
		? selectedCorpora.map((c: any) => c.id)
		: undefined;
	plugin({
		name: "frozen-multidomain",
		setup(builder) {
			builder.onLoad({ filter: /benchmark-long-corpus\.ts$/ }, (args) => {
				let source = readFileSync(args.path, "utf8");
				const old = 'rootPath("output/append-generalization/corpora.json")';
				assert.equal(source.split(old).length, 2);
				source = source.replace(
					old,
					'rootPath("output/multidomain-v1/corpora.json")',
				);
				const marker = "for (const group of groups)";
				assert.ok(source.includes(marker));
				const domainFilter = selectedDomainIds
					? `const __selectedDomains = new Set(${JSON.stringify(selectedDomainIds)});\ngroups.splice(0, groups.length, ...groups.filter((g) => __selectedDomains.has(g.id)));\n`
					: "";
				source = source.replace(
					marker,
					`groups.splice(0, 1);\n${domainFilter}${marker}`,
				);
				const contract =
					'.update(readFileSync(join(output, "production-inputs.json")))';
				assert.equal(source.split(contract).length, 2);
				source = source.replace(
					contract,
					contract + '.update(readFileSync(join(output, "corpus-scope.json")))',
				);
				return { contents: source, loader: "ts" };
			});
		},
	});
	await import("./benchmark-long-corpus");
}
