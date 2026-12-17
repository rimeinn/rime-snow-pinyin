/** 单键核心的隔离实测校准与阶段重分配；不输出不完整普通基线上的省键率。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { load } from "js-yaml";
import { BASELINE_SCHEMAS } from "../lib/connector-baseline-overlay";
import {
	invariantObservations,
	observedStageInputs,
} from "../lib/connector-stage-observations";
import { allocateConnectorStages } from "../lib/connector-stage-review";
import type { ReviewSchema } from "../lib/connector-review";
import { rootPath } from "../lib/paths";
import {
	assertPrivateObservation,
	assertUserDictionariesDisabled,
} from "../lib/connector-isolation";

const [modelArg, auditArg, overlayArg, outputArg] = process.argv.slice(2);
assert(
	modelArg && auditArg && overlayArg && outputArg,
	"用法：analyze-connector-stage-one.ts <model.json> <本地审计目录> <覆盖层目录> <输出.json>",
);
const audit = resolve(auditArg),
	overlay = resolve(overlayArg),
	output = resolve(outputArg);
assert(!existsSync(output), "输出已存在，禁止覆盖先前研究");
const sha = (bytes: string | Buffer) =>
	createHash("sha256").update(bytes).digest("hex");
const evidence: Record<string, string> = {};
const read = (file: string) => {
	const bytes = readFileSync(file);
	evidence[resolve(file)] = sha(bytes);
	return bytes.toString("utf8");
};
const model = JSON.parse(read(resolve(modelArg)));
for (const [file, hash] of Object.entries(model.sources))
	assert.equal(
		sha(readFileSync(rootPath(file), "utf8").replaceAll("\r\n", "\n")),
		hash,
		`源模型已过期：${file}`,
	);
const overlayManifest = JSON.parse(read(join(overlay, "manifest.json")));
assert.equal(overlayManifest.contract, "connector-neutral-overlay-v1");
read(join(audit, "stage-batch.py"));
read(join(audit, "rime_api.h"));
const reports = [];
for (const schema of BASELINE_SCHEMAS) {
	const original: ReviewSchema = model.schemas[schema];
	const config: ReviewSchema = {
		...original,
		codes: original.codes.filter((code) => code.length === 1),
		coreCodes: original.coreCodes.filter((code) => code.length === 1),
		owners: {},
		easy: {},
	};
	const requests = [
		...new Set([
			...config.coreCodes.flatMap((core) =>
				[
					"",
					...Object.keys(config.keys).map((key) => key.toUpperCase()),
				].flatMap((suffix) => [core + suffix, core + suffix + " "]),
			),
			";",
			"; ",
			"/",
			"/ ",
		]),
	].sort();
	const samples = [];
	for (const order of ["forward", "reverse"]) {
		const directory = join(audit, `stage-one-${schema}-${order}`);
		const actualRequests: string[] = JSON.parse(
			read(join(directory, "requests.json")),
		);
		const pairedRequests = requests.filter((code) => code.endsWith(" "));
		assert.deepEqual(
			actualRequests,
			order === "forward" ? pairedRequests : pairedRequests.toReversed(),
		);
		for (const entry of overlayManifest.files) {
			assert.equal(sha(readFileSync(rootPath(entry.path))), entry.sourceSha256);
			assert.equal(
				sha(read(join(directory, "data", entry.path))),
				entry.overlaySha256,
				`覆盖层不符：${entry.path}`,
			);
		}
		// 记录实际运行时 Lua；固定资源之外的源码必须与冻结源模型一致。
		for (const [file, hash] of Object.entries(model.sources))
			if (file.startsWith("lua/") && file.endsWith(".lua"))
				assert.equal(
					sha(read(join(directory, "data", file)).replaceAll("\r\n", "\n")),
					hash,
					file,
				);
		const sample = JSON.parse(read(join(directory, "observations.json")));
		assertPrivateObservation(sample, join(directory, "data"));
		assert.equal(read(join(directory, "stderr.log")), "", "采集原生错误");
		assert.equal(sample.version, "1.17.0");
		assert.equal(
			sha(readFileSync(sample.dll)),
			sample.dllSha256,
			"采集 DLL 已变化",
		);
		samples.push(sample);
	}
	assert.equal(samples[0].dllSha256, samples[1].dllSha256);
	const built = load(
		read(join(audit, `${schema}-forward/data/build/${schema}.schema.yaml`)),
	) as any;
	assert.equal(built.word_length.layout, "21x26");
	assertUserDictionariesDisabled(built);
	for (const name of ["translator", "initial_pair", "jianpin", "shenyun"])
		assert.equal(
			built[name].enable_user_dict,
			false,
			`用户词典未禁用：${schema}/${name}`,
		);
	const easyText = read(join(overlay, `lua/snow/easy_shortcuts/${schema}.txt`));
	for (const line of easyText.split(/\r?\n/)) {
		const [code, word] = line.split("\t");
		if (code && word && !code.startsWith("#")) config.easy[word] = code;
	}
	const observed = invariantObservations(
		samples[0].rows,
		samples[1].rows,
		requests,
	);
	const inputs = observedStageInputs(config, observed);
	const plan = inputs.mismatches.length
		? undefined
		: allocateConnectorStages(inputs.slots);
	const changes = plan?.selected
		.filter((entry) => entry.stage === "uppercase")
		.flatMap((entry) => {
			const before = observed.get(entry.code)!.candidates[0].text;
			return before === entry.word
				? []
				: [{ code: entry.code, before, after: entry.word }];
		});
	// 仅比较曾在当前生产隔离环境实测过的交集，不把旧归属表本身当观测。
	const production = new Map<string, string>();
	for (const name of [
		`${schema}-forward.json`,
		`${schema}-matched-forward.json`,
	]) {
		const file = join(audit, name);
		if (!existsSync(file)) continue;
		const sample = JSON.parse(read(file));
		assert.equal(sample.dllSha256, samples[0].dllSha256);
		for (const row of sample.rows) {
			const end = row.steps.at(-1);
			if (end && !end.commit && end.candidates[0])
				production.set(row.code, end.candidates[0].text);
		}
	}
	const productionChanges = plan?.selected
		.filter(
			(entry) => entry.stage === "uppercase" && production.has(entry.code),
		)
		.flatMap((entry) => {
			const before = production.get(entry.code)!;
			return before === entry.word
				? []
				: [{ code: entry.code, before, after: entry.word }];
		});
	reports.push({
		schema,
		requests: requests.length,
		orderInvariant: true,
		mismatches: inputs.mismatches,
		unavailable: inputs.unavailable,
		selected: plan?.selected,
		blocked: plan?.blocked,
		changes,
		productionCompared: plan?.selected.filter(
			(entry) => entry.stage === "uppercase" && production.has(entry.code),
		).length,
		productionChanges,
	});
}
writeFileSync(
	output,
	JSON.stringify(
		{
			contract: "connector-stage-one-native-calibration-v1",
			status: "partial-core-calibration-not-corpus-benefit",
			limits: [
				"仅单键核心，未完成两键核心与完整普通路径",
				"重分配是模型提案，尚需回写隔离归属后实测",
				"不报告全语料省键率",
			],
			corpusSha256: model.corpusSha256,
			reports,
			evidence,
		},
		null,
		2,
	) + "\n",
);
console.log(
	JSON.stringify(
		reports.map(({ schema, requests, mismatches, changes, blocked }) => ({
			schema,
			requests,
			mismatches: mismatches.length,
			changed: changes?.length,
			blocked: blocked?.length,
		})),
		null,
		2,
	),
);
assert(
	reports.every((report) => report.mismatches.length === 0),
	"模型校准失败，禁止据此选桶；详见输出报告",
);
