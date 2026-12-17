/** 只生成逐键采集输入，不加载 Rime。 */
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import conflicts from "./data/character-first-choice-conflicts.json";
import {
	ALL_BENCHMARK_SCHEMES,
	productionCharacterCodes,
	qingyunReadingCodes,
	directOutputCodes,
	passesUnknownShape,
} from "./lib/benchmark-schemes";
import { rootPath, writeOutput } from "./lib/paths";
import { benchmarkCharacters } from "./lib/benchmark-characters";

const normative = process.argv.includes("--normative-8105");
const allCharacters = normative || process.argv.includes("--all-characters");
const currentLayout = process.argv.includes("--current-layout");
assert.ok(!currentLayout || allCharacters, "--current-layout 需要指定完整字集");
const extraIndex = process.argv.indexOf("--extra-characters");
const extraCharacters = extraIndex < 0 ? [] : [...process.argv[extraIndex + 1]];
const includeGb2312 = process.argv.includes("--gb2312");
if (includeGb2312)
	extraCharacters.push(
		...readFileSync(rootPath("scripts/data/gb2312-hanzi.tsv"), "utf8")
			.split(/\r?\n/u)
			.filter((line) => line && !line.startsWith("#"))
			.map((line) => line.split("\t")[0]),
	);
const expandUnknownShapes = process.argv.includes("--expand-unknown-shapes");
const schemaIndex = process.argv.indexOf("--schema");
const onlySchema = schemaIndex < 0 ? undefined : process.argv[schemaIndex + 1];
const characters = benchmarkCharacters(
	readFileSync(
		rootPath("scripts/data/benchmark-character-frequency.tsv"),
		"utf8",
	),
	normative ? 8105 : 8000,
	normative,
).map(({ text }) => text);
if (normative) {
	assert.equal(characters.length, 8105);
	const standard = new Set(
		readFileSync(rootPath("scripts/data/tygf-pinyin.tsv"), "utf8")
			.trim()
			.split(/\r?\n/u)
			.map((line) => line.split("\t")[0]),
	);
	assert.equal(new Set(characters).size, 8105);
	assert.deepEqual(new Set(characters), standard);
}

const readings = readFileSync(rootPath("snow_pinyin.dict.yaml"), "utf8")
	.split(/\r?\n/u)
	.filter((line) => line.includes("\t") && !line.startsWith("#"))
	.map((line) => line.split("\t"));
const shapes = readFileSync(rootPath("snow_qingyun.dict.yaml"), "utf8")
	.split(/\r?\n/u)
	.filter((line) => line.includes("\t") && !line.startsWith("#"))
	.map((line) => line.split("\t"));
const schemas: Record<
	string,
	{
		codes: string[];
		options?: { character: boolean };
		targets: Record<
			string,
			{ routes: string[]; previousMinimum: string; userCode?: string }
		>;
	}
> = {};
for (const scheme of ALL_BENCHMARK_SCHEMES) {
	if (onlySchema && scheme.schemaId !== onlySchema) continue;
	const entry =
		conflicts.schemas[scheme.schemaId as keyof typeof conflicts.schemas];
	const targets = new Map(
		(currentLayout ? [] : Object.entries(entry.targets)).map(
			([text, value]) => [text, { ...value, routes: new Set<string>() }],
		),
	);
	if (allCharacters) {
		const selected = new Set(characters);
		for (const text of targets.keys())
			if (!selected.has(text)) targets.delete(text);
		for (const [index, text] of characters.entries()) {
			if (!targets.has(text))
				targets.set(text, {
					previousMinimum: "NA",
					rank: index + 1,
					routes: new Set<string>(),
				});
			targets.get(text)!.rank = index + 1;
		}
	}
	for (const text of extraCharacters)
		if (!targets.has(text))
			targets.set(text, {
				previousMinimum: "NA",
				rank: 0,
				routes: new Set<string>(),
			});
	for (const [text, reading] of readings) {
		const target = targets.get(text);
		if (!target) continue;
		for (const { code } of productionCharacterCodes(scheme.id, text, reading)) {
			target.routes.add(code);
			// 无部件记录时过滤器放行任意形辅，不能只查询裸音码。
			// 穷举一至四辅；最终是否可输入仍由真实引擎逐键验证。
			if (
				expandUnknownShapes &&
				code.length === 2 &&
				passesUnknownShape(scheme.id, text)
			) {
				let frontier = [code];
				for (let depth = 0; depth < 4; depth++) {
					frontier = frontier.flatMap((prefix) =>
						[..."aviuo"].map((key) => prefix + key),
					);
					for (const route of frontier) target.routes.add(route);
				}
			}
		}
	}
	if (scheme.id === "qingyun")
		for (const [text, reading] of shapes) {
			const target = targets.get(text);
			if (!target) continue;
			for (const { code } of qingyunReadingCodes(reading.split(" ")))
				target.routes.add(code);
		}
	for (const line of readFileSync(rootPath(scheme.fixedFile), "utf8").split(
		/\r?\n/u,
	)) {
		const [code, texts] = line.split("\t");
		if (!code || !texts) continue;
		for (const text of texts.split(" ")) targets.get(text)?.routes.add(code);
	}
	for (const [text, code] of directOutputCodes(scheme.id))
		targets.get(text)?.routes.add(code);
	const codes = new Set(currentLayout ? [] : entry.conflictCodes);
	for (const target of targets.values()) {
		if (target.previousMinimum !== "NA")
			target.routes.add(target.previousMinimum);
		if ("userCode" in target) target.routes.add(String(target.userCode));
		for (const code of target.routes)
			for (let length = 1; length <= code.length; length++)
				codes.add(code.slice(0, length));
	}
	schemas[scheme.schemaId] = {
		...(scheme.id === "qingyun" &&
		process.argv.includes("--qingyun-character-mode")
			? { options: { character: true } }
			: {}),
		codes: [...codes].sort(),
		targets: Object.fromEntries(
			[...targets].map(([text, value]) => [
				text,
				{ ...value, routes: [...value.routes].sort() },
			]),
		),
	};
	console.log(`${scheme.schemaId}: ${targets.size} 字，${codes.size} 编码`);
}
writeOutput(
	process.argv[2] ?? rootPath("output/character-conflict-probes/input.json"),
	JSON.stringify(
		{
			contract: "character-conflict-probes-v1",
			characterSet: normative ? "normative-8105" : "legacy-8000",
			currentLayout,
			includeGb2312,
			schemas,
		},
		null,
		2,
	) + "\n",
);
