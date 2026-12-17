/** 仅生成私有短核心提案和实际语料分段回放请求，禁止覆盖生产文件。 */
import assert from "node:assert/strict";
import {
	cpSync,
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { resolve, join, relative, isAbsolute } from "node:path";
import { createHash } from "node:crypto";
import { rootPath } from "../lib/paths";
import {
	reviewPools,
	reviewMenu,
	reviewBuckets,
	type ReviewSchema,
} from "../lib/connector-review";

const [modelArg, reportArg, templateArg, outputArg] = process.argv.slice(2);
assert(
	modelArg && reportArg && templateArg && outputArg,
	"需要 model、收益报告、私有模板 data、输出目录",
);
const model = JSON.parse(readFileSync(resolve(modelArg), "utf8")),
	report = JSON.parse(readFileSync(resolve(reportArg), "utf8"));
assert.equal(report.status, "model-projection-requires-runtime-validation");
const schema = report.schema,
	config: ReviewSchema = model.schemas[schema],
	output = resolve(outputArg),
	within = relative(rootPath("output"), output);
assert(
	within &&
		!within.startsWith("..") &&
		!isAbsolute(within) &&
		!existsSync(output),
	"必须使用工作树 output 内的新目录",
);
mkdirSync(output, { recursive: true });
const sourceHashes: Record<string, string> = {};
for (const variant of ["current", "proposed"] as const) {
	const data = join(output, variant, "data");
	cpSync(resolve(templateArg), data, {
		recursive: true,
		filter: (source) =>
			!/[\\/](?:[^\\/]+\.userdb|user\.yaml|installation\.yaml|snow_connector_preferences\.yaml)(?:[\\/]|$)/.test(
				source,
			),
	});
	const owners =
		variant === "current" ? report.currentOwnershipText : report.ownershipText;
	writeFileSync(join(data, `lua/snow/shortcut_owners/${schema}.txt`), owners);
	if (variant === "proposed")
		for (const [key, setting] of Object.entries(report.proposal) as Array<
			[string, (typeof config.keys)[string]]
		>) {
			assert.equal(setting.default, config.keys[key].default, "本轮默认字不改");
			if (key === "[") {
				assert.deepEqual(setting, config.keys[key]);
				continue;
			}
			if (
				JSON.stringify(reviewBuckets(setting)) ===
				JSON.stringify(reviewBuckets(config.keys[key]))
			)
				continue;
			const file = join(data, `lua/snow/connectors/${schema}_${key}.txt`),
				original = readFileSync(file, "utf8"),
				cores = new Set(config.coreCodes);
			sourceHashes[file] = createHash("sha256").update(original).digest("hex");
			const rows = original
				.split(/\r?\n/)
				.filter(
					(line) =>
						line && !line.startsWith("#") && !cores.has(line.split("\t")[0]),
				);
			const pool = reviewPools(config, key);
			for (const core of config.coreCodes)
				for (const entry of reviewMenu(pool, setting, core))
					rows.push(
						`${core}\t${entry.tier}\t${entry.word}\t${entry.weight}\tpost\t-`,
					);
			// 只用于短核心、显式确认；长核心保持来源，续辅提示不作本轮结论。
			writeFileSync(
				file,
				"# Research short-core candidate projection; continuation hints unverified\n" +
					rows
						.sort((a, b) => a.split("\t")[0].localeCompare(b.split("\t")[0]))
						.join("\n") +
					"\n",
			);
		}
	const requests = [
		...new Set(
			report.replay[variant].routes.map((r: { input: string }) =>
				r.input.endsWith(" ") ? r.input : r.input + " ",
			),
		),
	].sort();
	writeFileSync(
		join(output, variant, "requests.json"),
		JSON.stringify(requests) + "\n",
	);
	writeFileSync(
		join(output, variant, "expected.json"),
		JSON.stringify(report.replay[variant].routes, null, 2) + "\n",
	);
}
writeFileSync(
	join(output, "manifest.json"),
	JSON.stringify(
		{
			schema,
			reportSha256: createHash("sha256")
				.update(readFileSync(resolve(reportArg)))
				.digest("hex"),
			sourceHashes,
			limits: ["仅短核心显式确认回放", "长核心、续辅及连续顶屏另验"],
		},
		null,
		2,
	) + "\n",
);
console.log(output);
