/** 全量规范字候选只在 Actions 采集；先查六码，再补未获首选字的长码。 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
	observedMinimum,
	type CharacterObservation,
} from "./lib/character-observed-choice";
import { physicalKeys } from "./lib/character-first-choice";
import { rootPath, writeOutput } from "./lib/paths";

type Target = { routes: string[]; previousMinimum: string; rank: number };
type Entry = { codes: string[]; targets: Record<string, Target> };
type Observation = CharacterObservation & { schema: string; variant: string };

export function boundedRoutes(routes: readonly string[], maximumKeys: number) {
	return [
		...new Set(
			routes
				.map((route) => {
					let length = route.length;
					while (length && physicalKeys(route.slice(0, length)) > maximumKeys)
						length--;
					return route.slice(0, length);
				})
				.filter(Boolean),
		),
	];
}

export function completePlan(
	entry: Entry,
	records: ReadonlyMap<string, CharacterObservation>,
) {
	const targets: Record<string, Target> = {};
	const additional = new Set<string>();
	let unresolved = 0;
	for (const [text, target] of Object.entries(entry.targets)) {
		const choice = observedMinimum(
			text,
			boundedRoutes(target.routes, 6),
			records,
		);
		const routes = choice
			? boundedRoutes(target.routes, choice.keys)
			: target.routes;
		if (!choice) unresolved++;
		targets[text] = { ...target, routes };
		for (const route of routes)
			for (let length = 1; length <= route.length; length++) {
				const code = route.slice(0, length);
				if (!records.has(code)) additional.add(code);
			}
	}
	return { targets, additional: [...additional].sort(), unresolved };
}

function main() {
	assert.equal(
		process.env.GITHUB_ACTIONS,
		"true",
		"真实候选采集仅允许 GitHub Actions",
	);
	const [schema, outputArg, miraArg, runtime] = process.argv.slice(2);
	assert.ok(
		["snow_hedao", "snow_hepin", "snow_liandao", "snow_huandao"].includes(
			schema,
		),
	);
	assert.ok(outputArg && miraArg && runtime);
	const output = resolve(outputArg),
		mira = resolve(miraArg);
	const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
	const write = (path: string, value: unknown) =>
		writeOutput(path, JSON.stringify(value, null, 2) + "\n");
	const run = (script: string, args: string[]) => {
		const result = spawnSync(
			process.execPath,
			[rootPath("scripts", script), ...args],
			{ stdio: "inherit" },
		);
		assert.equal(
			result.status,
			0,
			`${script}: ${result.error?.message ?? "采集失败"}`,
		);
	};
	const fullPath = join(output, "full-input.json");
	run("prepare-character-conflict-probes.ts", [
		fullPath,
		"--normative-8105",
		"--current-layout",
		"--expand-unknown-shapes",
		"--schema",
		schema,
	]);
	const input = json(fullPath);
	const entry: Entry = input.schemas[schema];
	assert.equal(Object.keys(entry.targets).length, 8105);
	const shortPath = join(output, "short-input.json");
	const shortCodes = entry.codes.filter((code) => physicalKeys(code) <= 6);
	write(shortPath, { schemas: { [schema]: { codes: shortCodes } } });
	const manifests: any[] = [];
	const records = new Map<string, Observation>();
	const collect = (cases: string, directory: string) => {
		run("probe-character-first-choice.ts", [
			"--cases",
			cases,
			"--default-only",
			"--no-trace",
			"--runtime",
			runtime,
			"--mira",
			mira,
			"--schema",
			schema,
			"--output",
			directory,
		]);
		const manifest = json(join(directory, "manifest.json"));
		if (manifests.length)
			for (const field of ["revision", "runtime", "sources"])
				assert.deepEqual(
					manifest[field],
					manifests[0][field],
					`采集来源变化：${field}`,
				);
		manifests.push(manifest);
		const rows: Observation[] = readFileSync(
			join(directory, "observations.jsonl"),
			"utf8",
		)
			.trim()
			.split(/\r?\n/u)
			.map((line) => JSON.parse(line));
		assert.equal(rows.length, manifest.probes[0].codes.length);
		const observed = new Set<string>();
		for (const row of rows) {
			assert.equal(row.schema, schema);
			assert.equal(row.variant, "default");
			assert.ok(!observed.has(row.code), `重复采集：${row.code}`);
			observed.add(row.code);
			const prior = records.get(row.code);
			if (prior)
				assert.deepEqual(row, prior, `两阶段共享前缀不一致：${row.code}`);
			else records.set(row.code, row);
		}
		assert.deepEqual(observed, new Set(manifest.probes[0].codes));
	};
	collect(shortPath, join(output, "short"));
	const plan = completePlan(entry, records);
	console.log(
		`${schema}: 六码内未获首选 ${plan.unresolved} 字，待补 ${plan.additional.length} 个长码`,
	);
	if (plan.additional.length) {
		const longPath = join(output, "long-input.json");
		write(longPath, { schemas: { [schema]: { codes: plan.additional } } });
		collect(longPath, join(output, "long"));
	}
	const codes = [...records.keys()].sort();
	write(join(output, "input.json"), {
		...input,
		search: {
			firstStageMaximumKeys: 6,
			shortCodes: shortCodes.length,
			longCodes: plan.additional.length,
			unresolvedAfterSix: plan.unresolved,
		},
		schemas: { [schema]: { ...entry, codes, targets: plan.targets } },
	});
	const manifest = {
		...manifests[0],
		probes: [{ schema, variant: "default", codes }],
		collection: {
			phases: manifests.map((m) => ({
				probes: m.probes,
				revision: m.revision,
			})),
			prunedLongRoutes: "已获首选字只保留不超过该首选物理键数的路径前缀",
		},
	};
	write(join(output, "results/manifest.json"), manifest);
	writeOutput(
		join(output, "results/observations.jsonl"),
		codes.map((code) => JSON.stringify(records.get(code))).join("\n") + "\n",
	);
	run("audit-character-conflict-probes.ts", [output]);
}

if (import.meta.main) main();
