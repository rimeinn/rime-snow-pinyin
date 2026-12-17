// 仅在 Actions 中运行真实 Mira；比较原始源码、实际 ZIP 与缺少分包源文件时的预编译兜底。
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { dump } from "js-yaml";
import { unzipSync, zipSync } from "fflate";
import { ROOT } from "./lib/paths";
import { collectChaoyueFiles, validateChaoyueFiles } from "./package-chaoyue";

if (process.env.GITHUB_ACTIONS !== "true")
	throw new Error("真实 Mira 仅允许在 GitHub Actions 中运行");
const base = resolve("output/chaoyue");
mkdirSync(base, { recursive: true });
const original = collectChaoyueFiles(ROOT);
const spec = {
	schema: "snow_liandao",
	script: `function probe() local r = {tostring(preedit), tostring(commit)} for i = 1, math.min(12, #cand) do r[#r + 1] = cand[i].text .. "/" .. cand[i].comment end return table.concat(r, " | ") end\nfunction has(text) for _, c in ipairs(cand) do if c.text == text then return true end end return false end`,
	deploy: {
		words: {
			tests: [
				{
					send: "lrxg",
					assert:
						'(cand[1].text == "练习" and commit == nil) or error(probe())',
				},
				{
					send: "pwm",
					assert: '(has("崇文门") and commit == nil) or error(probe())',
				},
			],
		},
	},
};

function prepare(
	name: string,
	files: Record<string, Uint8Array>,
	omitPackSources = false,
) {
	const dir = join(base, name);
	const source = join(dir, "source");
	mkdirSync(source, { recursive: true });
	for (const [file, bytes] of Object.entries(files)) {
		if (
			omitPackSources &&
			/^snow_pinyin\.(base|ext|tencent|user)\.dict\.yaml$/.test(file)
		)
			continue;
		mkdirSync(join(source, file, ".."), { recursive: true });
		writeFileSync(join(source, file), bytes);
	}
	// 只缩小此轮测试的部署范围；不把这份测试配置写进交付 ZIP。
	writeFileSync(
		join(source, "default.custom.yaml"),
		dump({ patch: { schema_list: [{ schema: "snow_liandao" }] } }),
	);
	writeFileSync(
		join(dir, "smoke.test.yaml"),
		dump({ ...spec, source_dir: source }, { lineWidth: -1 }),
	);
	return dir;
}

function run(
	name: string,
	files: Record<string, Uint8Array>,
	omitPackSources = false,
) {
	const dir = prepare(name, files, omitPackSources);
	const temp = join(dir, "tmp");
	mkdirSync(temp, { recursive: true });
	const result = spawnSync(join(ROOT, "mira"), [join(dir, "smoke.test.yaml")], {
		cwd: dir,
		env: { ...process.env, TMPDIR: temp },
		encoding: "utf8",
		maxBuffer: 32 * 1024 * 1024,
	});
	const log = `${result.stdout || ""}\n${result.stderr || ""}`;
	writeFileSync(join(dir, "mira.log"), log);
	console.log(log);
	if (result.error) throw result.error;
	if (result.status !== 0)
		throw new Error(`${name} 的候选验证失败，见 ${dir}/mira.log`);
	return join(temp, "mira", "data", "build");
}

const suppliedArchive =
	process.argv[2] === "--archive" ? process.argv[3] : undefined;
if (suppliedArchive) {
	const restored = unzipSync(readFileSync(resolve(suppliedArchive)));
	validateChaoyueFiles(restored);
	for (const [name, bytes] of Object.entries(original)) {
		if (!Buffer.from(bytes).equals(Buffer.from(restored[name])))
			throw new Error(`ZIP 改写了 ${name}`);
	}
	run("cross-version-archive", restored);
	run("cross-version-without-pack-sources", restored, true);
	console.log("✓ 另一内核构建的同一压缩包及其分包源文件缺失对照通过");
	process.exit(0);
}

const compiled = run("source", original);
const prebuilt = { ...original };
const hashes: Record<string, string> = {};
for (const name of [
	"snow_pinyin",
	"snow_pinyin.base",
	"snow_pinyin.ext",
	"snow_pinyin.tencent",
	"snow_pinyin.user",
]) {
	const file = `${name}.table.bin`;
	const bytes = readFileSync(join(compiled, file));
	prebuilt[`build/${file}`] = bytes;
	hashes[file] = createHash("sha256").update(bytes).digest("hex");
}
const archive = zipSync(prebuilt, { level: 6 });
const restored = unzipSync(archive);
validateChaoyueFiles(restored);
for (const [name, bytes] of Object.entries(original)) {
	if (!Buffer.from(bytes).equals(Buffer.from(restored[name])))
		throw new Error(`ZIP 改写了 ${name}`);
}
run("archive", restored);
run("archive-without-pack-sources", restored, true);
writeFileSync(join(base, "snow-pinyin-chaoyue-prebuilt.zip"), archive);
writeFileSync(
	join(base, "verification.json"),
	`${JSON.stringify({ commit: process.env.GITHUB_SHA, runtime: process.env.MIRA_VERSION, schemasUnchanged: true, tables: hashes, cases: ["lrxg → 练习", "pwm 含崇文门"], deviceVerified: false }, null, 2)}\n`,
);
console.log(`✓ 源码、压缩包回读及分包源文件缺失对照全部通过：${base}`);
