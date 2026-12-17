"use strict";
// Paired full-path regression: a motor-only change must preserve the first two
// lexicographic objectives, target identities and weights.
const fs = require("node:fs"),
	path = require("node:path");
const readline = require("node:readline");
const assert = require("node:assert/strict");
const { SCHEMES } = require("./ckt_v6_production.js");
async function audit(before, after) {
	const result = [];
	for (const id of SCHEMES) {
		const lines = (dir) =>
			readline.createInterface({
				input: fs.createReadStream(path.join(dir, id + "-paths.jsonl")),
				crlfDelay: Infinity,
			});
		const old = lines(before),
			next = lines(after),
			iterator = next[Symbol.asyncIterator]();
		const row = {
			id,
			tasks: 0,
			changedPaths: 0,
			overSixTasks: 0,
			overSixWeight: 0,
			longWeight: 0,
			maxCodeLength: 0,
		};
		for await (const line of old) {
			const b = await iterator.next();
			assert.equal(b.done, false, `${id}: missing new task`);
			const a = JSON.parse(line),
				n = JSON.parse(b.value);
			for (const field of ["text", "weight", "length", "keys", "selections"])
				assert.equal(n[field], a[field], `${id}/${a.text}/${field}`);
			assert.ok(Number.isFinite(n.motor) && n.motor > 0);
			if (a.code === n.code && a.code.length <= 4)
				assert.equal(n.motor, a.motor);
			if (a.code !== n.code || a.aux !== n.aux) row.changedPaths++;
			if (n.code.length > 6) {
				row.overSixTasks++;
				row.overSixWeight += n.weight;
			}
			if (n.length >= 5) row.longWeight += n.weight;
			row.maxCodeLength = Math.max(row.maxCodeLength, n.code.length);
			row.tasks++;
		}
		assert.equal(
			(await iterator.next()).done,
			true,
			`${id}: unexpected extra task`,
		);
		result.push(row);
	}
	fs.writeFileSync(
		path.join(after, "motor-audit.json"),
		JSON.stringify(result, null, 2) + "\n",
	);
	console.log(JSON.stringify(result));
}
if (require.main === module)
	audit(process.argv[2], process.argv[3]).catch((error) => {
		console.error(error);
		process.exitCode = 1;
	});
module.exports = { audit };
