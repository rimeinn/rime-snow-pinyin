"use strict";
const fs = require("node:fs"),
	path = require("node:path"),
	crypto = require("node:crypto");
const benchmark =
	process.argv[2] ||
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
const output = path.resolve(process.argv[3] || "output/ckt61-base99/templates");
fs.mkdirSync(output, { recursive: true });
const html = path.join(benchmark, "a7_CKT_R11.html");
const data = require(
	path.join(benchmark, "tools/score_completion_ckt_v4.js"),
).loadPayload(html);
const htmlHash = crypto
	.createHash("sha256")
	.update(fs.readFileSync(html))
	.digest("hex");
fs.writeFileSync(
	path.join(output, "eligibility.json"),
	JSON.stringify({
		htmlHash,
		commonPinyin: [...new Set(data.base.map((row) => data.pinyin[row[0]]))],
		shapeCharacters: Object.keys(data.shapes.snowshape),
	}),
);
fs.writeFileSync(
	path.join(output, "motor-calibration.json"),
	JSON.stringify({
		htmlHash,
		extensionMaps: data.ckt.calibration.extension_maps,
	}),
);
console.log(
	JSON.stringify({
		output,
		common: data.base.length,
		shapeCharacters: Object.keys(data.shapes.snowshape).length,
	}),
);
