// 为现有词典增补经过审阅的轻声兼读，不重注整份词库。
import { readFileSync, writeFileSync } from "node:fs";
import { rootPath } from "./lib/paths";
import { withNeutralReadings } from "./lib/neutral-readings";
import { checkPinyinReadings } from "./lib/pinyin-validation";

const outputs = (
	[
		["snow_pinyin.dict.yaml", "characters"],
		["snow_pinyin.base.dict.yaml", "words"],
	] as const
).map(([name, kind]) => {
	const current = readFileSync(rootPath(name), "utf8");
	return { name, current, generated: withNeutralReadings(current, kind) };
});
checkPinyinReadings(
	outputs[0].generated
		.split(/\r?\n/u)
		.filter((line) => line.includes("\t") && !line.startsWith("#"))
		.map((line) => line.split("\t")[1]),
);
for (const { name, current, generated } of outputs) {
	if (current.replace(/\r\n/gu, "\n") === generated.replace(/\r\n/gu, "\n"))
		continue;
	if (process.argv.includes("--check"))
		throw new Error(`${name} 的轻声兼读尚未同步`);
	writeFileSync(rootPath(name), generated);
	console.log(`已更新 ${name} 的轻声兼读`);
}
