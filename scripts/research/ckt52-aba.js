"use strict";
const fs = require("node:fs"),
	Module = require("node:module");
const { abaCode, protectAba } = require("./ckt61-aba");
// Keep the upstream progressive resolver intact; inject only intermediate
// bucket priority. Never modify the external repository's source file.
function withAbaPriority(file) {
	let source = fs.readFileSync(file, "utf8");
	const anchor = "rows.sort(compareRows);";
	if (source.split(anchor).length !== 2)
		throw Error("upstream ranking anchor must occur exactly once");
	source = source.replace(
		anchor,
		anchor +
			"\n    if(options.transformBucket) { const next=options.transformBucket(key,rows); rows.splice(0,rows.length,...next); }",
	);
	const mod = new Module(file, module);
	mod.filename = file;
	mod._compile(source, file);
	return mod.exports;
}
function prependAba(rows) {
	return rows.map((row) => {
		if (row.kind !== "word2") return row;
		const codes = [
			...new Set(
				row.stages
					.filter((s) => s.length === 4)
					.flatMap((s) => s.codes.map((c) => c.slice(0, 3)))
					.filter((c) => abaCode(c.toLowerCase())),
			),
		];
		return codes.length
			? {
					...row,
					stages: [
						{ order: 3, length: 3, pool: "word2:aba", codes },
						...row.stages,
					],
				}
			: row;
	});
}
function priority(ownerText) {
	const owners = new Map(),
		selected = new Map();
	for (const line of ownerText.split(/\r?\n/)) {
		const [code, text, cost] = line.split("\t");
		if (!code || Number(cost) > 4) continue;
		owners.set(text, code);
		selected.set(code, text);
	}
	return (key, rows) => {
		const [pool, code] = key.split("\0");
		if (pool !== "word2:aba") return rows;
		const texts = protectAba(
			rows.map((r) => r.text),
			code.toLowerCase(),
			owners,
			selected,
		);
		// protect rotates one winner to the front, retaining stable row identity
		// even when separate pronunciation rows share the same text.
		if (texts[0] === rows[0]?.text) return rows;
		const i = rows.findIndex((r) => r.text === texts[0]);
		return [rows[i], ...rows.slice(0, i), ...rows.slice(i + 1)];
	};
}
module.exports = { withAbaPriority, prependAba, priority };
