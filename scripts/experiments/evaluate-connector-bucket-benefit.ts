/** 消费完整私有普通基线，比较冻结默认字的匹配桶邻域。只输出研究提案。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { load } from "js-yaml";
import { rootPath } from "../lib/paths";
import {
	assertPrivateObservation,
	assertUserDictionariesDisabled,
} from "../lib/connector-isolation";
import {
	invariantObservations,
	confirmedHan,
	observedStageInputs,
	type StageObservation,
} from "../lib/connector-stage-observations";
import {
	jointMatchedSlots,
	jointOwnershipText,
	observedFallbackSlots,
} from "../lib/connector-stage-index";
import {
	bucketProjector,
	corpusEvaluator,
	corpusReplayRoutes,
} from "../lib/connector-stage-benefit";
import {
	reviewNeighbours,
	reviewBuckets,
	type ReviewSchema,
	type ReviewKey,
} from "../lib/connector-review";
import type { BaselineRoute, StageSlot } from "../lib/connector-stage-review";

const [modelArg, auditArg, schema, outputArg] = process.argv.slice(2);
assert(
	modelArg && auditArg && schema && outputArg,
	"需要 model、私有审计目录、方案、输出.json",
);
const audit = resolve(auditArg),
	output = resolve(outputArg);
assert(!existsSync(output), "禁止覆盖旧报告");
const hash = (bytes: string | Buffer) =>
	createHash("sha256").update(bytes).digest("hex");
const evidence: Record<string, string> = {};
const read = (file: string) => {
	const bytes = readFileSync(file);
	evidence[resolve(file)] = hash(bytes);
	return bytes.toString("utf8");
};
const model = JSON.parse(read(resolve(modelArg)));
for (const [file, expected] of Object.entries(model.sources))
	assert.equal(
		hash(readFileSync(rootPath(file), "utf8").replaceAll("\r\n", "\n")),
		expected,
		`源模型变化：${file}`,
	);
const config: ReviewSchema = { ...model.schemas[schema], owners: {}, easy: {} };
assert(
	config.coreCodes &&
		["snow_hedao", "snow_hepin", "snow_huandao"].includes(schema),
);
const overlay = JSON.parse(
	read(join(audit, "../..", "connector-stage-baseline-overlay/manifest.json")),
);
const binary = JSON.parse(read(join(audit, "binary-cache-manifest.json")));
for (const [file, expected] of Object.entries(binary.files))
	assert.equal(hash(readFileSync(file)), expected, `二进制词典变化：${file}`);
const verifiedDirs = new Set<string>();
function sample(file: string, data: string, stderr: string) {
	const result = JSON.parse(read(file));
	assertPrivateObservation(result, data);
	assert.equal(result.version, "1.17.0");
	assert(typeof result.prebuiltDataDir === "string", "缺实际预编译目录");
	for (const name of readdirSync(result.prebuiltDataDir).filter((name) =>
		name.endsWith(".bin"),
	))
		assert(
			binary.files[resolve(result.prebuiltDataDir, name)],
			`未记录实际二进制词典：${name}`,
		);
	assert.equal(read(stderr), "");
	assert.equal(hash(readFileSync(result.dll)), result.dllSha256);
	if (!verifiedDirs.has(data)) {
		assert(!readdirSync(data).some((n) => n.endsWith(".userdb")));
		const deployed = load(read(join(data, "build", `${schema}.schema.yaml`)));
		assertUserDictionariesDisabled(deployed);
		assert.deepEqual(
			deployed,
			load(
				read(join(audit, `${schema}-forward/data/build/${schema}.schema.yaml`)),
			),
			"普通基线私有编译配置不一致",
		);
		for (const entry of overlay.files)
			assert.equal(
				hash(read(join(data, entry.path))),
				entry.overlaySha256,
				entry.path,
			);
		for (const [file, expected] of Object.entries(model.sources))
			if (
				file.startsWith("lua/") &&
				!overlay.files.some((x: any) => x.path === file)
			)
				assert.equal(
					hash(read(join(data, file)).replaceAll("\r\n", "\n")),
					expected,
					file,
				);
		verifiedDirs.add(data);
	}
	return result.rows as StageObservation[];
}
const chunksDir = join(audit, "normal-chunks"),
	chunks = JSON.parse(read(join(chunksDir, "manifest.json")));
assert.equal(chunks.contract, "private-normal-chunks-v1");
const observations: {
	forward: StageObservation[];
	reverse: StageObservation[];
} = { forward: [], reverse: [] };
for (const batch of chunks.schemas[schema].batches) {
	const dir = join(chunksDir, "batches", batch.name),
		requests: string[] = JSON.parse(read(join(dir, "requests.json")));
	const rows = sample(
		join(dir, "observations.json"),
		chunks.workers[batch.worker],
		join(dir, "stderr.log"),
	);
	assert.deepEqual(
		rows.map((r) => r.code),
		requests.flatMap((c) => [c.slice(0, -1), c]),
	);
	assert(batch.order === "forward" || batch.order === "reverse");
	observations[batch.order as "forward" | "reverse"].push(...rows);
}
const codes = [...new Set([...config.codes, ";", "/"])];
const ordinary = invariantObservations(
	observations.forward,
	observations.reverse,
	codes.flatMap((c) => [c, c + " "]),
);
const baseline: Array<BaselineRoute & { input: string }> = [];
for (const [input, row] of ordinary) {
	const word = confirmedHan(row);
	if (word) baseline.push({ word, cost: input.length, kind: "natural", input });
}
console.log(
	schema,
	"普通编码",
	codes.length,
	"已确认完整路径",
	baseline.length,
);
const collect = (prefix: string) => {
	const orders = ["forward", "reverse"].map((order) => {
		const dir = join(audit, `${prefix}-${schema}-${order}`);
		return sample(
			join(dir, "observations.json"),
			join(dir, "data"),
			join(dir, "stderr.log"),
		);
	});
	return invariantObservations(
		orders[0],
		orders[1],
		orders[0].map((r) => r.code),
	);
};
const extra = collect("coverage-extra");
for (const [input, row] of extra) {
	const word = confirmedHan(row);
	if (word) baseline.push({ word, cost: input.length, kind: "natural", input });
}
const one = collect("stage-one"),
	bracket = collect("stage-two-bracket"),
	fallback = collect("stage-two-fallback");
const all = new Map([...one, ...bracket, ...fallback]);
for (const line of read(
	join(
		audit,
		`stage-one-${schema}-forward/data/lua/snow/easy_shortcuts/${schema}.txt`,
	),
).split(/\r?\n/)) {
	const [code, word] = line.split("\t");
	if (code && word && !code.startsWith("#")) config.easy[word] = code;
}
const first = observedStageInputs(
	{
		...config,
		codes: config.codes.filter((c) => c.length === 1),
		coreCodes: config.coreCodes.filter((c) => c.length === 1),
	},
	one,
);
assert.equal(first.mismatches.length, 0);
const indexes = new Map(
	Object.keys(config.keys).map((key) => [
		key,
		read(rootPath(`lua/snow/connectors/${schema}_${key}.txt`)),
	]),
);
const second = jointMatchedSlots(config, indexes, bracket),
	defaults = observedFallbackSlots(config, second.missingFallbacks, fallback);
const currentSlots = [...first.slots, ...second.slots, ...defaults.slots];
const fixed = currentSlots.filter((slot) => slot.stage !== "uppercase");
const keySlots = new Map<string, StageSlot[]>(
	Object.keys(config.keys)
		.filter((k) => k !== "[")
		.map((key) => [
			key,
			currentSlots.filter(
				(s) => s.stage === "uppercase" && s.code.endsWith(key.toUpperCase()),
			),
		]),
);
const projector = bucketProjector(config, all),
	evaluator = corpusEvaluator(model.domains, baseline);
const current = evaluator.evaluate(currentSlots),
	plain = evaluator.evaluate(fixed);
const calibrated: StageSlot[] = [...fixed];
for (const key of keySlots.keys()) {
	const projected = projector.project(key, config.keys[key]);
	assert(projected, `当前桶缺少默认投影证据：${key}`);
	calibrated.push(...projected);
}
const projectedCurrent = evaluator.evaluate(calibrated);
assert.deepEqual(
	projectedCurrent.values,
	current.values,
	"当前桶投影与实测阶段计分不一致",
);
assert.deepEqual(
	projectedCurrent.plan.selected.toSorted((a, b) =>
		a.code.localeCompare(b.code),
	),
	current.plan.selected.toSorted((a, b) => a.code.localeCompare(b.code)),
	"当前桶投影分配未能复现实测输入，禁止搜索",
);
const selected = structuredClone(config.keys),
	trials: any[] = [];
const compose = () => [...fixed, ...[...keySlots.values()].flat()];
let latest = current;
// 一轮确定性坐标搜索；各域均不得退步，不把这些样本称为未见测试集。
for (const key of [...keySlots.keys()].sort()) {
	const original = selected[key],
		variants = reviewNeighbours(
			original,
			[...projector.pools.get(key)!.keys()].sort(),
			false,
		);
	let best = 0,
		winner: ReviewKey | undefined,
		winnerSlots: StageSlot[] | undefined,
		winnerResult: typeof latest | undefined,
		unsupported = 0;
	const originalSlots = keySlots.get(key)!;
	let evaluated = 0;
	for (const variant of variants) {
		if (
			JSON.stringify(reviewBuckets(variant)) ===
			JSON.stringify(reviewBuckets(original))
		)
			continue;
		const projected = projector.project(key, variant);
		if (!projected) {
			unsupported++;
			continue;
		}
		keySlots.set(key, projected);
		const result = evaluator.evaluate(compose());
		evaluated++;
		const gains = latest.values.map((n, i) => n - result.values[i]),
			gain = gains.reduce((a, b) => a + b, 0);
		if (gain > best && gains.every((n) => n >= 0)) {
			best = gain;
			winner = variant;
			winnerSlots = projected;
			winnerResult = result;
		}
	}
	keySlots.set(key, winnerSlots ?? originalSlots);
	if (winner && winnerResult) {
		selected[key] = winner;
		latest = winnerResult;
	}
	trials.push({
		key,
		evaluated,
		unsupported,
		gain: best,
		before: reviewBuckets(original),
		after: reviewBuckets(selected[key]),
	});
	console.log(
		schema,
		key,
		"提案",
		evaluated,
		"缺默认证据",
		unsupported,
		"预测省键",
		best,
	);
}
const finalSlots = compose();
const excluded = new Set(
	evaluator.missing.map((entry) => `${entry.domain}/${entry.index}`),
);
const replayDomains = model.domains.map(
	(domain: { id: string; segments: string[] }) => ({
		...domain,
		segments: domain.segments.filter(
			(_, index) => !excluded.has(`${domain.id}/${index}`),
		),
	}),
);
writeFileSync(
	output,
	JSON.stringify(
		{
			status: "model-projection-requires-runtime-validation",
			schema,
			contract:
				"neutral-baseline-explicit-confirmation-fixed-default-bucket-search-v1",
			baselineCodes: codes.length,
			replay: {
				current: corpusReplayRoutes(replayDomains, baseline, currentSlots),
				proposed: corpusReplayRoutes(replayDomains, baseline, finalSlots),
			},
			baselineRoutes: baseline,
			missing: evaluator.missing,
			coverage: evaluator.coverage,
			domains: model.domains.map((d: any, i: number) => ({
				id: d.id,
				ordinaryAndBracket: plain.values[i],
				currentBuckets: current.values[i],
				proposedBuckets: latest.values[i],
				gain: current.values[i] - latest.values[i],
			})),
			trials,
			proposal: selected,
			selected: latest.plan.selected,
			blocked: latest.plan.blocked,
			ownershipText: jointOwnershipText(finalSlots, latest.plan.selected),
			currentOwnershipText: jointOwnershipText(
				currentSlots,
				current.plan.selected,
			),
			limits: [
				"仅冻结语料编码集合中的首选完整上屏路径，不是所有输入法路径的全局最短",
				"默认字和[不变；只做一轮邻域搜索",
				"普通基线保持中性配置；新归属对普通路径的影响须另验",
				"新桶候选与默认分配须回写隔离环境验证",
				"所有样本参与选优，不是未见泛化结果",
			],
			evidence,
		},
		null,
		2,
	) + "\n",
);
console.log(
	schema,
	"总预测省键",
	current.values.reduce((n, x, i) => n + x - latest.values[i], 0),
	"缺测片段",
	evaluator.missing.length,
);
