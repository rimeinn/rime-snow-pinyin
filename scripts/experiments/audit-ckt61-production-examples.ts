import { deserialize } from "bun:jsc";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const { balanceIds } = require("../research/ckt61-balance.js");
const { postponed } = require("../research/ckt61-core.js");
const { protectAba } = require("../research/ckt61-aba.js");
const d = deserialize(
	readFileSync("output/ckt61-aba/templates/rc26-shape.compact.bin"),
);
const source = deserialize(
	readFileSync("output/ckt61-base99/templates/rc26-shape.bin"),
);
const { names } = source;
const lookup =
		"abcdefghijklmnopqrstuvwxyz".repeat(3) +
		"ABCDEFGHIJKLMNOPQRSTUVWXYZ".repeat(3),
	wanted = new Set([
		"v",
		"vi",
		"vif",
		"vifp",
		"vifpo",
		"vifpoe",
		"b",
		"bi",
		"bie",
		"p",
		"pi",
		"pie",
	]);
const buckets = new Map([...wanted].map((c) => [c, []]));
const owners = new Map(
		d.abaOwners.map(([id, t]) => [
			id,
			t === null ? null : t.map((k) => lookup[k]).join(""),
		]),
	),
	selected = new Map(
		[...owners].filter(([, c]) => c !== null).map(([id, c]) => [c, id]),
	);
for (let s = 0; s < d.signatureOffsets.length - 1; s++) {
	let code = "";
	for (let j = d.signatureOffsets[s]; j < d.signatureOffsets[s + 1]; j++)
		code += lookup[d.tokens[j]];
	if (buckets.has(code))
		for (let j = d.competitorOffsets[s]; j < d.competitorOffsets[s + 1]; j++)
			buckets.get(code).push(d.competitorIds[j]);
}
const fixed = new Map(d.fixed),
	menus = new Map(),
	output = [];
for (const code of wanted) {
	let raw = [...new Set(buckets.get(code))].sort(
		(a, b) => d.order[a] - d.order[b],
	);
	const sorted = raw.slice();
	if (code.length >= 4) raw = balanceIds(raw, d.lengths);
	if (code === "vif") raw = protectAba(raw, code, owners, selected);
	const balanced = raw.slice();
	const owner = fixed.get(code);
	if (owner !== undefined) raw = [owner, ...raw.filter((id) => id !== owner)];
	const known = new Map();
	for (let n = 1; n < code.length; n++) {
		const f = menus.get(code.slice(0, n))?.[0];
		if (f !== undefined) known.set(f, n);
	}
	let result =
		raw.length <= 1 && owner === undefined ? raw : postponed(raw, known, owner);
	if (code === "vif") result = protectAba(result, code, owners, selected);
	menus.set(code, result);
	const show = (ids) =>
		ids.slice(0, 12).map((id) => ({
			text: names[id],
			length: d.lengths[id],
			frequency: source.weights[id],
		}));
	output.push({
		code,
		raw: show(sorted),
		balanced: show(balanced),
		known: [...known].map(([id, n]) => [names[id], n]),
		final: show(result),
		shiquRank: result.indexOf(names.indexOf("时区")) + 1,
		biRank: result.indexOf(names.indexOf("比")) + 1,
	});
}
mkdirSync("output/ckt-approximation", { recursive: true });
writeFileSync(
	"output/ckt-approximation/menus.json",
	JSON.stringify(output, null, 2),
);
console.log(
	JSON.stringify(
		output.filter((x) => ["vifp", "vifpo", "bi"].includes(x.code)),
		null,
		2,
	),
);
