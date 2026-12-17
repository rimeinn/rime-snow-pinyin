import { deserialize } from "bun:jsc";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const [source, target] = process.argv.slice(2);
const data = deserialize(readFileSync(source));
if (data.version !== 2) throw Error("compact version 2 required");
for (const [file, hash] of Object.entries(data.motorHashes)) {
	if (createHash("sha256").update(readFileSync(file)).digest("hex") !== hash)
		throw Error(`changed motor input ${file}`);
}
// Export once, outside scoring. Typed arrays become portable JSON arrays.
writeFileSync(
	target,
	JSON.stringify(data, (_key, value) =>
		ArrayBuffer.isView(value) ? Array.from(value as any) : value,
	),
);
console.log(JSON.stringify({ exported: target, taskHash: data.taskHash }));
