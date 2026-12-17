/** 仅在 GitHub Actions 运行 Mira；本地 --prepare-only 只生成隔离输入。 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	cpSync,
	closeSync,
	existsSync,
	mkdirSync,
	openSync,
	readFileSync,
	readdirSync,
	writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { dump, load } from "js-yaml";
import defaultCases from "./data/character-first-choice-probes.json";
import { makeMiraDefaultCustomization } from "./lib/mira-default-custom";
import { ROOT } from "./lib/paths";
import { copyRimeDependencies } from "./lib/rime-dependencies";
import { probeRequestCodes } from "./lib/probe-requests";

const argument = (name: string) => {
	const index = process.argv.indexOf(name);
	return index < 0 ? undefined : process.argv[index + 1];
};
const casesPath = argument("--cases");
const cases: {
	schemas: Record<
		string,
		{
			codes: string[];
			rankTargets?: string[];
			patches?: Record<string, Record<string, unknown>>;
		}
	>;
} = casesPath
	? JSON.parse(readFileSync(resolve(casesPath), "utf8"))
	: defaultCases;
const defaultOnly = process.argv.includes("--default-only");
const source = resolve(argument("--source") ?? ROOT);
const output = resolve(
	argument("--output") ?? join(ROOT, "output/character-first-choice-probes"),
);
const label = argument("--label") ?? "fork";
const onlySchema = argument("--schema");
const prepareOnly = process.argv.includes("--prepare-only");
const traceEnabled = !process.argv.includes("--no-trace");
const detailsEnabled = process.argv.includes("--details");
const exactCodes = process.argv.includes("--exact-codes");
assert.ok(
	prepareOnly || process.env.GITHUB_ACTIONS === "true",
	"真实候选采集仅允许 GitHub Actions，本地请用 --prepare-only",
);
mkdirSync(output, { recursive: true });
const hash = (file: string) =>
	createHash("sha256")
		.update(readFileSync(file, "utf8").replaceAll("\r\n", "\n"))
		.digest("hex");
const revision = spawnSync("git", ["rev-parse", "HEAD"], {
	cwd: source,
	encoding: "utf8",
});
assert.equal(revision.status, 0, revision.stderr);
const observation = join(output, "observations.jsonl");
const traces = join(output, "per-key-traces.tsv");
const details = join(output, "candidate-details.jsonl");
const manifest: {
	label: string;
	revision: string;
	runtime: string;
	requestSha256: string | null;
	exactCodes: boolean;
	sourceHashFormat: string;
	sources: Record<string, string>;
	probes: Array<{ schema: string; variant: string; codes: string[] }>;
} = {
	label,
	revision: revision.stdout.trim(),
	runtime: argument("--runtime") ?? "prepare-only",
	requestSha256: casesPath ? hash(resolve(casesPath)) : null,
	exactCodes,
	sourceHashFormat: "utf8-lf-sha256",
	sources: {},
	probes: [],
};
// 输出数据不用 assert:error 强迫失败；记录事实，与用户本机观察分开保存。
const observer = String.raw`
function quote(s)
  local escaped = tostring(s):gsub('[%z\1-\31\\"]', function(c)
    if c == '\\' then return '\\\\' end
    if c == '"' then return '\\"' end
    return string.format('\\u%04x', string.byte(c))
  end)
  return '"' .. escaped .. '"'
end
function record(code, schema, variant, label, targets)
  local rows = {}
  for i = 1, math.min(6, #cand) do
    rows[#rows+1] = '{"text":' .. quote(cand[i].text) .. ',"comment":' .. quote(cand[i].comment or '') .. '}'
  end
  local ranks = {}
  for _, target in ipairs(targets) do
    local rank = 'null'
    for i, item in ipairs(cand) do
      if item.text == target then rank = tostring(i); break end
    end
    ranks[#ranks+1] = quote(target) .. ':' .. rank
  end
  local f = assert(io.open(os.getenv('FIRST_CHOICE_OBSERVATIONS'), 'a'))
  f:write('{"label":' .. quote(label) .. ',"schema":' .. quote(schema) .. ',"variant":' .. quote(variant) .. ',"code":' .. quote(code) .. ',"preedit":' .. (preedit and quote(preedit) or 'null') .. ',"commit":' .. (commit and quote(commit) or 'null') .. ',"ranks":{' .. table.concat(ranks, ',') .. '},"candidates":[' .. table.concat(rows, ',') .. ']}\n')
  f:close()
  return true
end
`;
// 在候选迭代到首项时记录输入、形辅、类型和固顶标记，不修改候选。
const traceFilter = String.raw`
local filter = {}
function filter.func(translation, env)
  local first = true
  for candidate in translation:iter() do
    if first then
      first = false
      local ctx = env.engine.context
      local f = assert(io.open(os.getenv('FIRST_CHOICE_TRACES'), 'a'))
      f:write(string.format('%q\t%q\t%q\t%q\t%q\n', ctx.input, ctx:get_property('shape_input') or '', candidate.text, candidate.comment, candidate.type))
      f:close()
    end
    yield(candidate)
  end
end
function filter.tags_match(segment, env) return segment:has_tag('abc') end
return filter
`;
// 仅诊断副本：在过滤链两端记录候选来源与质量分，不改候选或提前取尽流。
function detailFilter(phase: string) {
	return String.raw`
local filter = {}
function filter.func(translation, env)
  local count = 0
  for candidate in translation:iter() do
    count = count + 1
    if count <= 12 then
      local ctx = env.engine.context
      local genuine = candidate:get_genuine()
      local phrase = genuine:to_phrase()
      local function quote(s)
        return '"' .. tostring(s or ''):gsub('[%z\1-\31\\"]', function(c)
          if c == '\\' then return '\\\\' end
          if c == '"' then return '\\"' end
          return string.format('\\u%04x', string.byte(c))
        end) .. '"'
      end
      local file = assert(io.open(os.getenv('FIRST_CHOICE_DETAILS'), 'a'))
      file:write('{"phase":"PHASE","input":', quote(ctx.input), ',"shape":', quote(ctx:get_property('shape_input')),
        ',"text":', quote(candidate.text), ',"type":', quote(candidate.type), ',"genuine":', quote(genuine.type),
        ',"language":', quote(phrase and phrase.lang_name), ',"quality":', tostring(candidate.quality),
        ',"weight":', phrase and tostring(phrase.weight) or 'null', ',"preedit":', quote(candidate.preedit), '}\n')
      file:close()
    end
    yield(candidate)
  end
end
function filter.tags_match(segment, env) return segment:has_tag('abc') or segment:has_tag('pinyin') end
return filter
`.replace("PHASE", phase);
}
interface ProbeSchema {
	__include?: string;
	engine?: { filters: string[]; translators: string[] };
}
function schemaEngine(file: string): NonNullable<ProbeSchema["engine"]> {
	const document = load(
		readFileSync(join(source, file), "utf8"),
	) as ProbeSchema;
	if (document.engine) return document.engine;
	const include = document.__include;
	assert.ok(include && include.endsWith(":/"), `无法展开 ${file} 的 engine`);
	return schemaEngine(include.slice(0, -2));
}
for (const [schema, entry] of Object.entries(cases.schemas)) {
	if (onlySchema && schema !== onlySchema) continue;
	// 原版仅对照同合同的四拼和清韵；其他布局不能照抄物理输入。
	if (
		!casesPath &&
		label === "upstream" &&
		!["snow_sipin", "snow_qingyun"].includes(schema)
	)
		continue;
	const engine = schemaEngine(`${schema}.schema.yaml`);
	const variants = entry.patches
		? Object.keys(entry.patches)
		: defaultOnly
			? ["default"]
			: schema === "snow_qingyun"
				? ["default", "no-postpone", "shape-only", "pinyin-only"]
				: ["default", "no-postpone", "no-fix"];
	for (const variant of variants) {
		const directory = join(output, schema, variant);
		const staging = join(directory, "source");
		mkdirSync(staging, { recursive: true });
		for (const item of readdirSync(source)) {
			if (
				!/^snow_.*(?:\.schema\.yaml|\.dict\.yaml|\.fixed\.txt|_common\.yaml)$/u.test(
					item,
				)
			)
				continue;
			cpSync(join(source, item), join(staging, item));
			manifest.sources[item] = hash(join(source, item));
		}
		cpSync(join(source, "lua"), join(staging, "lua"), { recursive: true });
		for (const name of readdirSync(join(source, "lua"), { recursive: true })) {
			if (typeof name === "string" && /\.(?:lua|txt)$/u.test(name)) {
				manifest.sources[`lua/${name.replaceAll("\\", "/")}`] = hash(
					join(source, "lua", name),
				);
			}
		}
		// 仅修改诊断副本：观察后置表何时更新，不改动生产模块。
		const postponePath = join(staging, "lua/snow/postpone.lua");
		const postponeSource = readFileSync(postponePath, "utf8");
		const instrumented = postponeSource.replace(
			"return filter",
			String.raw`
local original_func = filter.func
function filter.func(translation, env)
  local ctx = env.engine.context
  local function probe_state(phase)
    local rows = {}
    for text, length in pairs(env.known_candidates) do rows[#rows+1] = text .. ':' .. length end
    table.sort(rows)
    local f = assert(io.open(os.getenv('FIRST_CHOICE_TRACES'), 'a'))
    f:write('STATE\t', phase, '\t', ctx.input, '\t', ctx:get_property('shape_input') or '', '\t', table.concat(rows, ','), '\n')
    f:close()
  end
  probe_state('before')
  original_func(translation, env)
  probe_state('after')
end
return filter
`,
		);
		if (traceEnabled) writeFileSync(postponePath, instrumented);
		if (existsSync(join(source, "opencc")))
			cpSync(join(source, "opencc"), join(staging, "opencc"), {
				recursive: true,
			});
		copyRimeDependencies(source, staging);
		cpSync(
			join(ROOT, "spec/fixtures/default.yaml"),
			join(staging, "default.yaml"),
		);
		writeFileSync(
			join(staging, "default.custom.yaml"),
			makeMiraDefaultCustomization(schema),
		);
		writeFileSync(join(staging, "lua/first_choice_probe.lua"), traceFilter);
		if (detailsEnabled) {
			for (const phase of ["before", "after"])
				writeFileSync(
					join(staging, `lua/candidate_details_${phase}.lua`),
					detailFilter(phase),
				);
		}
		const patch: Record<string, unknown> = {};
		for (const namespace of [
			"translator",
			"qingyun",
			"jianpin",
			"initial_pair",
			"shenyun",
			"pinyin",
		]) {
			patch[`${namespace}/enable_user_dict`] = false;
			patch[`${namespace}/enable_schema_user_dict`] = false;
		}
		patch["engine/filters"] = [
			...(detailsEnabled ? ["lua_filter@*candidate_details_before"] : []),
			...engine.filters.filter(
				(filter) =>
					!(
						variant === "no-postpone" && filter === "lua_filter@*snow.postpone"
					) && !(variant === "no-fix" && filter === "lua_filter@*snow.fix"),
			),
			...(traceEnabled ? ["lua_filter@*first_choice_probe"] : []),
			...(detailsEnabled ? ["lua_filter@*candidate_details_after"] : []),
		];
		Object.assign(patch, entry.patches?.[variant] ?? {});
		if (variant === "shape-only")
			patch["engine/translators"] = ["script_translator@qingyun"];
		if (variant === "pinyin-only")
			patch["engine/translators"] = ["script_translator"];
		const codes = probeRequestCodes(entry.codes, exactCodes);
		manifest.probes.push({ schema, variant, codes });
		const spec = {
			schema,
			source_dir: staging,
			script: observer,
			deploy: {
				probe: {
					patch,
					options: {
						popping: true,
						buffered: false,
						character: false,
						ascii_mode: false,
						full_shape: false,
						traditionalization: false,
					},
					tests: codes.map((code) => ({
						send: code,
						assert: `record(${JSON.stringify(code)}, ${JSON.stringify(schema)}, ${JSON.stringify(variant)}, ${JSON.stringify(label)}, {${(entry.rankTargets ?? []).map((t) => JSON.stringify(t)).join(",")}})`,
					})),
				},
			},
		};
		const specPath = join(directory, "probe.test.yaml");
		writeFileSync(specPath, dump(spec, { lineWidth: -1, noRefs: true }));
		// 运行超时也保留请求及来源，便于核对已落盘事实后仅补采缺口。
		writeFileSync(
			join(output, "manifest.json"),
			JSON.stringify(manifest, null, 2) + "\n",
		);
		if (prepareOnly) continue;
		const temporary = join(directory, "tmp");
		mkdirSync(temporary, { recursive: true });
		const logPath = join(directory, "mira.log");
		const logDescriptor = openSync(logPath, "w");
		const result = spawnSync(
			resolve(argument("--mira") ?? "./mira"),
			["-C", join(directory, "cache"), specPath],
			{
				cwd: source,
				encoding: "utf8",
				stdio: ["ignore", logDescriptor, logDescriptor],
				env: {
					...process.env,
					TMPDIR: temporary,
					FIRST_CHOICE_OBSERVATIONS: observation,
					FIRST_CHOICE_TRACES: traces,
					FIRST_CHOICE_DETAILS: details,
				},
			},
		);
		closeSync(logDescriptor);
		assert.equal(
			result.status,
			0,
			`${schema}/${variant}: ${result.error?.message ?? "采集失败"}，完整日志 ${logPath}`,
		);
		console.log(`${label}/${schema}/${variant}: ${codes.length} 个独立会话`);
	}
}
writeFileSync(
	join(output, "manifest.json"),
	JSON.stringify(manifest, null, 2) + "\n",
);
if (!prepareOnly && manifest.probes.length > 0) {
	assert.ok(existsSync(observation));
	const records = readFileSync(observation, "utf8")
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line));
	assert.equal(
		records.length,
		manifest.probes.reduce((sum, probe) => sum + probe.codes.length, 0),
	);
	if (label === "fork" && !casesPath) {
		const required: Record<string, string> = {
			mjv: "摩",
			mjvo: "魔",
			mjvov: "磨",
		};
		for (const row of records)
			if (
				row.schema === "snow_lanpin" &&
				row.variant === "default" &&
				required[row.code]
			)
				assert.equal(
					row.candidates[0]?.text,
					required[row.code],
					`展示首选回归：${row.code}`,
				);
	}
	if (!casesPath)
		console.log(
			JSON.stringify(
				records.filter((row) =>
					cases.schemas[
						row.schema as keyof typeof cases.schemas
					].codes.includes(row.code),
				),
				null,
				2,
			),
		);
}
