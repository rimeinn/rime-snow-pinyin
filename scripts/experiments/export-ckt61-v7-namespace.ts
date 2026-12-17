/** Export the shared text namespace in a standalone process before native queries. */
import { deserialize } from "bun:jsc";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const source = deserialize(
	readFileSync("output/ckt61-base99/templates/rc26-shape.bin"),
);
mkdirSync("output/ckt61-fix-v7", { recursive: true });
writeFileSync(
	"output/ckt61-fix-v7/names-rc26-shape.json",
	JSON.stringify(source.names),
);
console.log(
	JSON.stringify({
		texts: source.names.length,
		peakMiB: process.resourceUsage().maxRSS / 1024,
	}),
);
