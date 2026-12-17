import { readFileSync } from "node:fs";
import { dataPath } from "./paths";

const marker =
	"# 常用词轻声兼读（由 scripts/data/neutral-word-readings.tsv 生成）";

export function neutralWordReadings(): Array<[string, string]> {
	const seen = new Set<string>();
	return readFileSync(dataPath("neutral-word-readings.tsv"), "utf8")
		.split(/\r?\n/u)
		.filter((line) => line && !line.startsWith("#"))
		.map((line) => {
			const [word, reading, source] = line.split("\t");
			if (
				!/^\p{Script=Han}{2}$/u.test(word) ||
				!/^[a-zv]+[1-4] [a-zv]+5$/u.test(reading) ||
				!source ||
				seen.has(word)
			)
				throw new Error(`非法或重复的轻声兼读：${line}`);
			seen.add(word);
			return [word, reading];
		});
}

// 单字低权重读音只为词典包提供音节；词语兼读沿用既有同词词频，不改本调行。
export function withNeutralReadings(
	source: string,
	kind: "characters" | "words",
): string {
	const base = source.split(marker)[0].trimEnd();
	const variants = neutralWordReadings();
	const wanted = new Set(
		variants.flatMap(([word]) => (kind === "words" ? [word] : [...word])),
	);
	const keys = new Set<string>();
	const weights = new Map<string, number>();
	const sounds = new Map<string, Set<string>>();
	for (const line of base.split(/\r?\n/u)) {
		if (!line.includes("\t") || line.startsWith("#")) continue;
		const [word, reading, weight] = line.split("\t");
		if (!wanted.has(word)) continue;
		keys.add(`${word}\t${reading}`);
		weights.set(word, Math.max(weights.get(word) ?? 0, Number(weight) || 0));
		const readings = sounds.get(word) ?? new Set<string>();
		readings.add(reading.replace(/\d/gu, ""));
		sounds.set(word, readings);
	}
	const extra: string[] = [];
	for (const [word, reading] of variants) {
		const rows: Array<[string, string]> =
			kind === "words"
				? [[word, reading]]
				: [...word].map((character, i) => [character, reading.split(" ")[i]]);
		for (const [text, code] of rows) {
			const key = `${text}\t${code}`;
			if (keys.has(key)) continue;
			if (!sounds.get(text)?.has(code.replace(/\d/gu, "")))
				throw new Error(`轻声兼读没有对应本调词条：${key}`);
			const weight = kind === "characters" ? 1 : weights.get(text)!;
			extra.push(`${key}\t${weight}`);
			keys.add(key);
		}
	}
	return `${base}\n\n${marker}\n${extra.join("\n")}\n`;
}
