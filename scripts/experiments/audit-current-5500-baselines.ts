/** 比较旧批次记录的实际文件摘要；不读取用户词典，不凭方案名推断可复用。 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { ROOT } from "../lib/paths";

const [
	previousArg,
	outputArg = "output/current-5500/baseline-audit.json",
	previousRootArg = "D:/C2D/Documents/rime-snow-pinyin",
] = process.argv.slice(2);
if (!previousArg)
	throw new Error("请指定包含 production-inputs.json 的旧批次目录");
const previous = resolve(previousArg);
const previousRoot = resolve(previousRootArg);
const sha = (path: string) =>
	createHash("sha256").update(readFileSync(path)).digest("hex");
const compare = (manifest: string) => {
	if (!existsSync(join(previous, manifest))) return undefined;
	const source = join(previous, manifest);
	const data = JSON.parse(readFileSync(source, "utf8"));
	const rows = Object.entries(data.files as Record<string, string>).map(
		([original, expected]) => {
			const path = original.replaceAll("\\", "/");
			const rel =
				isAbsolute(path) &&
				path
					.toLowerCase()
					.startsWith(previousRoot.replaceAll("\\", "/").toLowerCase() + "/")
					? relative(previousRoot, path)
					: path;
			const current = !isAbsolute(rel) ? join(ROOT, rel) : rel;
			const actual = existsSync(current) ? sha(current) : null;
			const matchesAfterLFNormalization =
				actual !== null &&
				/\.(?:yaml|txt|lua|ts|json)$/u.test(current) &&
				createHash("sha256")
					.update(readFileSync(current, "utf8").replaceAll("\r\n", "\n"))
					.digest("hex") === expected;
			return {
				path: rel.replaceAll("\\", "/"),
				expected,
				actual,
				unchanged: actual === expected,
				matchesAfterLFNormalization,
			};
		},
	);
	return {
		source,
		manifestSha256: sha(source),
		createdAt: data.createdAt,
		matching: rows.filter((row) => row.unchanged).length,
		total: rows.length,
		changed: rows.filter((row) => !row.unchanged),
		rows,
	};
};
const result = {
	production: compare("production-inputs.json"),
	external: compare("external-inputs.json"),
};
writeFileSync(resolve(outputArg), JSON.stringify(result, null, 2) + "\n");
console.log(
	JSON.stringify(
		{
			production: result.production && {
				matching: result.production.matching,
				total: result.production.total,
				changed: result.production.changed.map((row) => row.path),
			},
			external: result.external && {
				matching: result.external.matching,
				total: result.external.total,
				changed: result.external.changed.map((row) => row.path),
			},
		},
		null,
		2,
	),
);
