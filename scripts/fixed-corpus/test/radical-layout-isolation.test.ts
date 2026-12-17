import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SpellingAlgebra } from "../../lib/algebra";
import { rootPath } from "../../lib/paths";

const read = (file: string) => readFileSync(rootPath(file), "utf8");
const radicals = read("scripts/data/radicals.tsv")
	.trim()
	.split(/\r?\n/u)
	.map((line) => line.split("\t"));

test("兰拼与经典三拼的全部部首码分别遵循各自的声韵布局", () => {
	for (const [schema, mapping] of [
		["snow_lanpin", "radical_sanpin.txt"],
		["snow_sanpin", "radical_sanpin_classic.txt"],
	]) {
		assert.ok(
			read(`${schema}.schema.yaml`).includes(
				`translator/shape_mapping: "${mapping}"`,
			),
		);
		const actual = new Map(
			read(`lua/snow/${mapping}`)
				.trim()
				.split(/\r?\n/u)
				.map((line) => line.split("\t") as [string, string]),
		);
		assert.equal(actual.size, radicals.length);
		const algebra = new SpellingAlgebra(
			rootPath(`${schema}.schema.yaml`),
			"sanpin_algebra",
			{ derive: false },
		);
		for (const [radical, reading] of radicals)
			assert.equal(
				actual.get(radical),
				algebra.apply(reading),
				`${schema}: ${radical}`,
			);
	}
});

test("口、竹在兰拼和经典三拼保留不同声母入口", () => {
	const table = (file: string) =>
		new Map(
			read(`lua/snow/${file}`)
				.trim()
				.split(/\r?\n/u)
				.map((line) => line.split("\t") as [string, string]),
		);
	const active = table("radical_sanpin.txt");
	const classic = table("radical_sanpin_classic.txt");
	assert.equal(active.get("口")?.[0], "s");
	assert.equal(classic.get("口")?.[0], "k");
	assert.equal(active.get("竹")?.[0], "k");
	assert.equal(classic.get("竹")?.[0], "q");
});
