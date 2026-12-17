"use strict";
const fs = require("node:fs"),
	path = require("node:path"),
	crypto = require("node:crypto");
const root =
	process.argv[2] ||
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
const file = path.join(root, "a7_CKT_R11.html");
const data = require(
	path.join(root, "tools/score_completion_ckt_v4"),
).loadPayload(file);
const readings = {};
for (const [text, py, tone] of data.characters) {
	const reading = data.pinyin[py] + tone;
	if (readings[text] && readings[text] !== reading)
		throw Error(`multiple frozen main readings: ${text}`);
	readings[text] = reading;
}
const sources = [file, "scripts/data/tygf-pinyin.tsv"].map((p) => [
	p,
	crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex"),
]);
const competitionWeights = {};
for (const line of fs
	.readFileSync("scripts/data/tygf-pinyin.tsv", "utf8")
	.split(/\r?\n/)) {
	const [text, , frequency] = line.split("\t");
	if (text in readings)
		competitionWeights[text] = Math.max(
			competitionWeights[text] || 0,
			Number(frequency) || 0,
		);
}
fs.writeFileSync(
	"scripts/data/ckt61-single-main-readings.json",
	JSON.stringify(
		{
			version: "ckt52-frozen-main-reading-v1",
			definition:
				"One frozen 5.2 main pronunciation per character; weights continue to come from the repository. No optional zero-frequency reading may carry whole-character mass.",
			competitionWeightRule:
				"maximum original reading-row frequency; scoring mass remains the original sum of reading rows",
			excludedNonSyllabic: ["嗯", "呒", "呣"],
			exclusionReason:
				"Their frozen ng/m main readings are outside the 5.2 standard syllable contract. Do not silently substitute a cheap dictionary fallback and charge it whole-character mass.",
			sourceHashes: Object.fromEntries(sources),
			readings,
			competitionWeights,
		},
		null,
		2,
	) + "\n",
);
console.log(JSON.stringify({ characters: Object.keys(readings).length }));
