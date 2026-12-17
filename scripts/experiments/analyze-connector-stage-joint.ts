/** 联合分配诊断；未观测的默认追加显式列缺，不输出收益结论。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { BASELINE_SCHEMAS } from "../lib/connector-baseline-overlay";
import {
	invariantObservations,
	observedStageInputs,
} from "../lib/connector-stage-observations";
import {
	jointMatchedSlots,
	jointOwnershipText,
	observedFallbackSlots,
} from "../lib/connector-stage-index";
import { allocateConnectorStages } from "../lib/connector-stage-review";
import {
	reviewFirst,
	reviewMenu,
	reviewPools,
	type ReviewSchema,
} from "../lib/connector-review";
import { rootPath } from "../lib/paths";
import { load } from "js-yaml";
import {
	assertPrivateObservation,
	assertUserDictionariesDisabled,
} from "../lib/connector-isolation";

const [modelArg, auditArg, overlayArg, outputArg] = process.argv.slice(2);
const withFallbacks = process.argv.includes("--with-fallbacks");
assert(
	modelArg && auditArg && overlayArg && outputArg,
	"需要 model、审计目录、覆盖层目录、输出文件",
);
const audit = resolve(auditArg),
	output = resolve(outputArg);
assert(!existsSync(output), "禁止覆盖旧报告");
const sha = (text: string | Buffer) =>
	createHash("sha256").update(text).digest("hex");
const evidence: Record<string, string> = {};
const read = (file: string) => {
	const bytes = readFileSync(file);
	evidence[resolve(file)] = sha(bytes);
	return bytes.toString("utf8");
};
const model = JSON.parse(read(resolve(modelArg)));
const overlay = JSON.parse(read(join(resolve(overlayArg), "manifest.json")));
assert.equal(overlay.contract, "connector-neutral-overlay-v1");
for (const [file, hash] of Object.entries(model.sources))
	assert.equal(
		sha(readFileSync(rootPath(file), "utf8").replaceAll("\r\n", "\n")),
		hash,
		`源模型变化：${file}`,
	);
read(join(audit, "stage-paired.py"));
read(join(audit, "stage-batch.py"));
if (withFallbacks) read(join(audit, "stage-fallback.py"));
const binaryManifest = JSON.parse(
	read(join(audit, "binary-cache-manifest.json")),
);
assert.equal(binaryManifest.contract, "read-only-prebuilt-binary-cache-v1");
for (const [file, hash] of Object.entries(binaryManifest.files))
	assert.equal(sha(readFileSync(file)), hash, `二进制词典缓存已变化：${file}`);
const reports = [];
for (const schema of BASELINE_SCHEMAS) {
	const config: ReviewSchema = {
		...model.schemas[schema],
		owners: {},
		easy: {},
	};
	const deployed = load(
		read(join(audit, `${schema}-forward/data/build/${schema}.schema.yaml`)),
	) as any;
	assert.equal(deployed.word_length.layout, "21x26");
	assertUserDictionariesDisabled(deployed);
	for (const namespace of ["translator", "initial_pair", "jianpin", "shenyun"])
		assert.equal(
			deployed[namespace].enable_user_dict,
			false,
			`核心路径用户词典未禁用：${schema}/${namespace}`,
		);
	for (const line of read(
		join(resolve(overlayArg), `lua/snow/easy_shortcuts/${schema}.txt`),
	).split(/\r?\n/)) {
		const [code, word] = line.split("\t");
		if (code && word && !code.startsWith("#")) config.easy[word] = code;
	}
	const collect = (prefix: string, requested: string[]) => {
		const samples = ["forward", "reverse"].map((order) => {
			const dir = join(audit, `${prefix}-${schema}-${order}`);
			const sample = JSON.parse(read(join(dir, "observations.json")));
			assertPrivateObservation(sample, join(dir, "data"));
			assert(typeof sample.prebuiltDataDir === "string", "缺实际预编译目录");
			for (const name of readdirSync(sample.prebuiltDataDir).filter((name) =>
				name.endsWith(".bin"),
			))
				assert(
					binaryManifest.files[resolve(sample.prebuiltDataDir, name)],
					`未记录实际二进制词典：${name}`,
				);
			assert.equal(
				read(join(dir, "stderr.log")),
				"",
				"采集期间有原生错误，禁止消费",
			);
			assert(
				!readdirSync(join(dir, "data")).some((name) =>
					name.endsWith(".userdb"),
				),
				"私有目录产生了用户词典",
			);
			const privateSchema = load(
				read(join(dir, "data/build", `${schema}.schema.yaml`)),
			);
			assertUserDictionariesDisabled(privateSchema);
			assert.deepEqual(privateSchema, deployed, "实际私有配置与参考配置不一致");
			const encodedRequests: string[] = JSON.parse(
				read(join(dir, "requests.json")),
			);
			const expanded =
				sample.requestEncoding !== "paired-confirmation-v1"
					? encodedRequests
					: encodedRequests.flatMap((code) => {
							assert(code.endsWith(" "), "成对观测必须以空格确认");
							return [code.slice(0, -1), code];
						});
			assert.equal(new Set(expanded).size, expanded.length, "请求重复");
			assert.deepEqual(
				[...expanded].sort(),
				[...requested].sort(),
				`采集请求不完整：${prefix}/${schema}`,
			);
			for (const entry of overlay.files)
				assert.equal(
					sha(read(join(dir, "data", entry.path))),
					entry.overlaySha256,
					entry.path,
				);
			for (const [file, hash] of Object.entries(model.sources))
				if (
					file.startsWith("lua/") &&
					!overlay.files.some((entry: { path: string }) => entry.path === file)
				)
					assert.equal(
						sha(read(join(dir, "data", file)).replaceAll("\r\n", "\n")),
						hash,
						file,
					);
			assert.equal(sample.version, "1.17.0");
			assert.equal(sha(readFileSync(sample.dll)), sample.dllSha256);
			return sample;
		});
		return invariantObservations(samples[0].rows, samples[1].rows, requested);
	};
	const one = {
		...config,
		codes: config.codes.filter((c) => c.length === 1),
		coreCodes: config.coreCodes.filter((c) => c.length === 1),
	};
	const oneRequests = [
		...new Set([
			...one.coreCodes.flatMap((core) =>
				["", ...Object.keys(config.keys).map((k) => k.toUpperCase())].flatMap(
					(suffix) => [core + suffix, core + suffix + " "],
				),
			),
			";",
			"; ",
			"/",
			"/ ",
		]),
	];
	const oneObserved = collect("stage-one", oneRequests);
	const first = observedStageInputs(one, oneObserved);
	assert.equal(first.mismatches.length, 0);
	const bracketRequests = config.coreCodes
		.filter((c) => c.length === 2)
		.flatMap((c) => [c + "[", c + "[ "]);
	const bracket = collect("stage-two-bracket", bracketRequests);
	const indexes = new Map(
		Object.keys(config.keys).map((key) => {
			const file = `lua/snow/connectors/${schema}_${key}.txt`;
			const text = read(rootPath(file));
			// 运行时确实读取隔离副本中的相同索引。
			for (const order of ["forward", "reverse"])
				assert.equal(
					read(join(audit, `stage-two-bracket-${schema}-${order}/data`, file)),
					text,
				);
			return [key, text];
		}),
	);
	const second = jointMatchedSlots(config, indexes, bracket);
	const fallbackObserved = withFallbacks
		? collect(
				"stage-two-fallback",
				second.missingFallbacks.flatMap((code) => [code, code + " "]),
			)
		: undefined;
	const fallback = fallbackObserved
		? observedFallbackSlots(config, second.missingFallbacks, fallbackObserved)
		: undefined;
	const slots = [...first.slots, ...second.slots, ...(fallback?.slots ?? [])];
	const plan = allocateConnectorStages(slots);
	const ownershipText = jointOwnershipText(slots, plan.selected);
	const pools = new Map(
		Object.keys(config.keys).map((key) => [key, reviewPools(config, key)]),
	);
	const changes = plan.selected
		.filter((entry) => entry.stage === "uppercase")
		.flatMap((entry) => {
			const core = entry.code.slice(0, -1),
				key = entry.code.slice(-1).toLowerCase();
			const before =
				core.length === 1
					? oneObserved.get(entry.code)!.candidates[0].text
					: (fallbackObserved?.get(entry.code)?.candidates[0]?.text ??
						reviewFirst(
							reviewMenu(pools.get(key)!, config.keys[key], core),
							core,
							key,
							config,
						)?.word);
			return before === entry.word
				? []
				: [
						{
							code: entry.code,
							before,
							after: entry.word,
							beforeSource:
								core.length === 1 || fallbackObserved?.has(entry.code)
									? "native"
									: "index-model",
						},
					];
		});
	reports.push({
		schema,
		...second,
		fallbackInputs: second.missingFallbacks,
		missingFallbacks: withFallbacks ? [] : second.missingFallbacks,
		slots: undefined,
		...plan,
		changes,
		ownershipText,
		fixedRoutes: slots
			.filter((slot) => slot.fixed)
			.map((slot) => ({
				stage: slot.stage,
				code: slot.code,
				cost: slot.cost,
				word: slot.candidates[0].word,
			})),
		fallbackSlots: fallback?.slots.length ?? 0,
		unavailableFallbacks: fallback?.unavailable ?? [],
		remainingUnobservedFallbacks: withFallbacks ? [] : second.missingFallbacks,
		fixedConflicts: plan.blocked.filter(
			(blocked) => slots.find((slot) => slot.code === blocked.code)?.fixed,
		),
	});
}
writeFileSync(
	output,
	JSON.stringify(
		{
			status: withFallbacks
				? "joint-short-core-plan-requires-full-runtime-and-benefit-validation"
				: "partial-joint-plan-missing-two-core-fallbacks",
			reports,
			evidence,
			limits: [
				withFallbacks
					? "短核心默认追加已观测，长核心与普通基线仍未评估"
					: "二键默认追加未测，不是完整联合方案",
				"二键匹配候选已对照运行时索引，归属重排仍需原生验证",
				"不安排二三简固顶，不计算省键率",
			],
		},
		null,
		2,
	) + "\n",
);
console.log(
	JSON.stringify(
		reports.map((r) => ({
			schema: r.schema,
			verifiedMenus: r.verifiedMenus,
			missingFallbacks: r.missingFallbacks.length,
			blocked: r.blocked.length,
			changes: r.changes.length,
			fallbackSlots: r.fallbackSlots,
			unavailableFallbacks: r.unavailableFallbacks.length,
			oneCoreChanges: r.changes.filter((c) => c.code.length === 2),
		})),
		null,
		2,
	),
);
