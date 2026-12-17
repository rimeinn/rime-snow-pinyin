/** User-authorized local DLL diagnosis; never uses the live Rime user directory. */
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
const variant = process.argv[2] || "default",
	out = resolve("output/ckt61-progressive/dll");
mkdirSync(out, { recursive: true });
const allowed: any = {
	default: [],
	"no-length-balance": ["snow.length_balance"],
	"no-fix": ["snow.fix"],
};
if (!Object.hasOwn(allowed, variant)) throw Error("unknown diagnostic variant");
const cases = JSON.parse(
	readFileSync("scripts/data/ckt61-candidate-probes.json", "utf8"),
).schemas.snow_hedao;
const oracle = new RimeCandidateOracle(["snow_hedao"], {
	cacheRoot: resolve(out, variant, "query-cache"),
	disabledFilters: allowed[variant],
});
const result: any = {
	variant,
	dll: oracle.runtimeDll,
	dllSha256: createHash("sha256")
		.update(readFileSync(oracle.runtimeDll))
		.digest("hex"),
	definition:
		"local librime.dll; isolated empty user directory and all dictionaries read-only; production vocabulary; each code retyped",
	rows: [],
};
try {
	oracle.selectSchema("snow_hedao");
	oracle.setOptions({
		popping: true,
		buffered: false,
		character: false,
		ascii_mode: false,
		traditionalization: false,
	});
	for (const code of cases.codes) {
		const observation = oracle.observeUncached(code);
		result.rows.push({ code, ...observation });
	}
} finally {
	oracle.close();
}
writeFileSync(resolve(out, `${variant}.json`), JSON.stringify(result, null, 2));
console.log(
	JSON.stringify({
		variant,
		rows: result.rows.map((r: any) => ({
			code: r.code,
			candidates: r.candidates,
			commit: r.commit,
			completed: r.completed,
		})),
	}),
);
