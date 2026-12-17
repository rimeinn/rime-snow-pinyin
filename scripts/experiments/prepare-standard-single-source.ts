/** A declared standard-code counterfactual, never a production Rime deployment. */
import {
	readFileSync,
	writeFileSync,
	mkdirSync,
	readdirSync,
	cpSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { copyRimeDependencies } from "../lib/rime-dependencies";
import { createHash } from "node:crypto";
const root = resolve("."),
	out = resolve(
		process.argv.includes("--no-alphanumeric")
			? "output/ckt61-prediction-audit/v5/single-source"
			: "output/ckt61-single-main/standard-source",
	);
const noAlphanumeric = process.argv.includes("--no-alphanumeric");
mkdirSync(out, { recursive: true });
for (const name of readdirSync(root))
	if (/^snow_.*\.(yaml|txt)$/.test(name) && !name.endsWith(".custom.yaml"))
		cpSync(join(root, name), join(out, name));
cpSync(join(root, "lua"), join(out, "lua"), {
	recursive: true,
	filter: (p) => resolve(p) !== join(root, "lua", "snow", "bin"),
});
mkdirSync(join(out, "spec", "fixtures"), { recursive: true });
cpSync(
	join(root, "spec", "fixtures", "default.yaml"),
	join(out, "spec", "fixtures", "default.yaml"),
);
copyRimeDependencies(root, out);
// No fixed table, nor a postponement policy derived from its memorized codes.
for (const name of readdirSync(out))
	if (/^snow_.*\.fixed\.txt$/.test(name))
		writeFileSync(
			join(out, name),
			"# Empty in the declared standard-code-only audit.\n",
		);
const excluded = new Set([
	...require("../data/ckt61-single-policy.json").excludedCharacters,
	...require("../data/ckt61-single-main-readings.json").excludedNonSyllabic,
]);
const dictionary = readFileSync(join(out, "snow_pinyin.dict.yaml"), "utf8");
const filtered = dictionary
	.split(/\r?\n/)
	.filter((line) => {
		const text = line.split("\t")[0];
		return (
			!excluded.has(text) && !(noAlphanumeric && /^[A-Za-z0-9]+$/.test(text))
		);
	})
	.join("\n");
writeFileSync(join(out, "snow_pinyin.dict.yaml"), filtered);
const file = join(out, "lua", "snow", "postpone.lua");
let lua = readFileSync(file, "utf8");
const anchor =
	'env.disable = env.engine.schema.config:get_string("translator/disable_postpone_pattern") or ""';
if (lua.split(anchor).length !== 2)
	throw Error("postpone standard-audit anchor changed");
lua = lua.replace(
	anchor,
	'env.disable = "^[a-z]$" -- standard-code audit: one-key paths are outside the objective',
);
writeFileSync(file, lua);
writeFileSync(
	join(out, "audit-contract.json"),
	JSON.stringify(
		{
			definition:
				"Counterfactual matching the scoring objective: empty fixed tables, no derived shortcut protection, one-key prefixes do not seed postponement, excluded single texts absent from character dictionary. Word dictionaries and all other readings retain their real original weights. This is not a production accuracy rate.",
			excluded: [...excluded],
			...(noAlphanumeric ? { excludeAlphanumeric: true } : {}),
			originalDictionaryHash: createHash("sha256")
				.update(dictionary)
				.digest("hex"),
			dictionaryHash: createHash("sha256").update(filtered).digest("hex"),
		},
		null,
		2,
	),
);
console.log(out);
