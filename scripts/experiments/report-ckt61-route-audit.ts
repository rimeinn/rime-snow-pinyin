import { deserialize } from "bun:jsc";
import { readFileSync, writeFileSync } from "node:fs";
const root = "output/ckt61-rust";
const audit = JSON.parse(readFileSync(`${root}/audit.json`, "utf8")).audit;
const { names } = deserialize(
	readFileSync("output/ckt61-base99/templates/rc26-shape.bin"),
);
const report = {
	targets: audit.targets.map((t: any) => ({ ...t, text: names[t.target] })),
	menus: audit.menus.map((m: any) => ({
		...m,
		before: m.before.map((id: number) => names[id]),
		after: m.after.map((id: number) => names[id]),
		known: m.known.map(([id, n]: number[]) => [names[id], n]),
	})),
};
writeFileSync(`${root}/route-examples.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
