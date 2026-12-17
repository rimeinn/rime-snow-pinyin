/** 四个实际按键以内的连接入口复筛；只生成请求，不在本机运行 Rime。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { resolve, join } from "node:path";
import {
	ALL_BENCHMARK_SCHEMES,
	pronunciationCodes,
} from "../lib/benchmark-schemes";
import { bracketSchemas } from "../generate-brackets";
import { connectionCodes, legalCore } from "../generate-connectors";
import { exact500Articles } from "../exact_500_articles";
import { rootPath } from "../lib/paths";

const arg = (key: string) => process.argv[process.argv.indexOf(key) + 1];
assert(process.argv.includes("--corpus"), "必须显式指定冻结的多领域语料");
const out = resolve(
	process.argv.includes("--out") ? arg("--out") : "output/connector-review",
);
mkdirSync(out, { recursive: true });
const sha = (text: string | Buffer) =>
	createHash("sha256").update(text).digest("hex");
const corpusBytes = readFileSync(resolve(arg("--corpus")));
const lock = JSON.parse(
	readFileSync(rootPath("scripts/data/multidomain-lock.json"), "utf8"),
);
assert.equal(sha(corpusBytes), lock.corpusSha256);
const corpus = JSON.parse(corpusBytes.toString("utf8"));
const domains = corpus.corpora.map((c: any) => ({
	id: c.id,
	segments: c.sample.segments,
}));
assert.deepEqual(
	domains.map((c: any) => c.id),
	lock.domainIds,
);
domains.push({
	id: "control5500",
	segments: [...exact500Articles, exact500Articles[9]].flatMap((a) =>
		a.lines.flatMap((s) => s.match(/\p{Script=Han}{1,80}/gu) ?? []),
	),
});
const targets = new Set<string>();
for (const d of domains)
	for (const segment of d.segments) {
		const chars = [...segment];
		for (let i = 0; i < chars.length; i++)
			for (let n = 1; n <= 5 && i + n <= chars.length; n++)
				targets.add(chars.slice(i, i + n).join(""));
	}
const settings = JSON.parse(
	readFileSync(rootPath("config/connector-trial.json"), "utf8"),
);
const reviewed = JSON.parse(
	readFileSync(rootPath("scripts/data/connector-review-roles.json"), "utf8"),
);
const allowed = new Map<string, Set<string>>(
	reviewed.roles.map((r: any) => [r.char, new Set<string>(r.readings)]),
);
const schemas = [
	...Object.keys(settings.schemas),
	...Object.keys(bracketSchemas),
];
const selected = process.argv.includes("--schemas")
	? arg("--schemas").split(",")
	: schemas;
assert(selected.every((s: string) => schemas.includes(s)));
const states: any = {};
const requests: any = { schemas: {} };
for (const schema of selected) {
	const id = ALL_BENCHMARK_SCHEMES.find((s) => s.schemaId === schema)!.id;
	const fixed = new Map<string, string>();
	for (const line of readFileSync(
		rootPath(`${schema}.fixed.txt`),
		"utf8",
	).split(/\r?\n/u)) {
		if (line.startsWith("#") || !line.includes("\t")) continue;
		const [code, text] = line.split("\t");
		fixed.set(code, text.split(" ")[0]);
	}
	states[schema] = {
		id,
		fixed,
		short: new Map<string, string[]>(),
		menus: {},
		baselineCodes: new Set<string>(),
		coreCodes: new Set<string>(),
	};
}
// 读音及形辅执行当前生成器。只筛核心一／二码，对应大写三／四实际键、[ 两／三实际键。
for (const line of readFileSync(
	rootPath("snow_pinyin.dict.yaml"),
	"utf8",
).split(/\r?\n/u)) {
	const [char, reading] = line.split("\t");
	if (
		!/^\p{Script=Han}$/u.test(char ?? "") ||
		!/^[a-zê]+[1-5]$/u.test(reading ?? "")
	)
		continue;
	for (const schema of selected) {
		const state = states[schema];
		const codes = pronunciationCodes(state.id, char, [reading], {
			singleAuxiliaryLimit: 4,
		}).map((r) => r.code);
		const short = codes.filter((c) => c.length <= 2 && /^[a-z]+$/u.test(c));
		state.short.set(`${char}\t${reading}`, short);
		for (const c of short) state.coreCodes.add(c);
		if (targets.has(char))
			for (const c of codes)
				if (/^[a-z]+$/u.test(c) && c.length <= 6) state.baselineCodes.add(c);
	}
}
// 候选竞争来自完整词库，不仅取赛文中出现的词；同词同读音权重按最大值合并。
for (const file of ["base", "ext", "tencent", "user"]) {
	for (const line of readFileSync(
		rootPath(`snow_pinyin.${file}.dict.yaml`),
		"utf8",
	).split(/\r?\n/u)) {
		const [word, reading, raw] = line.split("\t");
		if (!word || !reading || !/^\p{Script=Han}{2,5}$/u.test(word)) continue;
		const chars = [...word],
			rs = reading.split(" ");
		if (rs.length !== chars.length) continue;
		const weight = Number(raw) || 0;
		for (const schema of selected) {
			const state = states[schema];
			if (targets.has(word))
				for (const row of pronunciationCodes(state.id, word, rs)) {
					if (row.code.length <= 5 && /^[a-z]+$/u.test(row.code))
						state.baselineCodes.add(row.code);
				}
			const last = chars.length - 1;
			if (!allowed.get(chars[last])?.has(rs[last])) continue;
			if (chars.length > 3 || (!settings.schemas[schema] && chars.length !== 2))
				continue;
			const main = pronunciationCodes(state.id, chars[last], [rs[last]]).find(
				(r) => r.mainLength === 2 && r.auxiliaryLength === 0,
			)?.code;
			if (!main) continue;
			const cores =
				chars.length === 2
					? (state.short.get(`${chars[0]}\t${rs[0]}`) ?? [])
					: connectionCodes(
							state.id,
							chars.slice(0, -1).join(""),
							rs.slice(0, -1),
						).filter((c) => c.length <= 2);
			for (const core of cores) {
				// 二字核心的 SS 空桶不一定对应任何单字读音，也必须单独采集。
				if (settings.schemas[schema] && legalCore(core))
					state.coreCodes.add(core);
				const key = `${main[0]}\t${chars[last]}\t${core}`;
				const words = (state.menus[key] ??= {});
				words[word] = Math.max(words[word] ?? 0, weight);
			}
		}
	}
	console.log(`词库 ${file} 已读取`);
}
const model: any = {
	contract: "connector-bucket-review-v1",
	corpusSha256: sha(corpusBytes),
	domains,
	roles: reviewed,
	schemas: {},
	sources: {},
	limits: [
		"只评估核心一／二码的短连接，长核心不纳入重排",
		"空白学习库，首选路径优先；非首选只报告遮挡，不虚构首选收益",
		"不使用旧候选缓存；无完整普通路径的语料片段单独列为未覆盖",
		"新桶暂冻结当前简词归属，正式迁移前须联合重分配并重新验证",
		"不等同于全路径全局最短或真人输入速度，结构略码不在普通基线中",
	],
};
for (const name of readdirSync(rootPath())) {
	if (
		/^snow_.*(?:\.schema\.yaml|\.dict\.yaml|\.fixed\.txt|_common\.yaml)$/u.test(
			name,
		)
	)
		model.sources[name] = sha(
			readFileSync(rootPath(name), "utf8").replaceAll("\r\n", "\n"),
		);
}
for (const name of readdirSync(rootPath("lua"), { recursive: true })) {
	if (typeof name === "string" && /\.(?:lua|txt)$/u.test(name))
		model.sources[`lua/${name.replaceAll("\\", "/")}`] = sha(
			readFileSync(rootPath("lua", name), "utf8").replaceAll("\r\n", "\n"),
		);
}
for (const schema of selected) {
	const state = states[schema];
	for (const [code, word] of state.fixed)
		if (targets.has(word) && /^[a-z]{1,4}$/u.test(code))
			state.baselineCodes.add(code);
	for (const code of state.coreCodes) state.baselineCodes.add(code);
	const codes: string[] = [...state.baselineCodes].sort();
	const all = [...new Set(codes.flatMap((c) => [c, c + " "]))];
	if (settings.schemas[schema]) {
		for (const core of state.coreCodes)
			if (legalCore(core)) {
				for (const key of Object.keys(settings.schemas[schema].keys))
					all.push(core + key.toUpperCase(), core + key.toUpperCase() + " ");
			}
	} else {
		for (const core of state.coreCodes) all.push(core + "[", core + "[ ");
	}
	// ; / 是直接尾字键；纳入基线但不能擅自改变它们的分工。
	all.push(";", "/");
	requests.schemas[schema] = { codes: all };
	const owners: any = {};
	const ownerFile = rootPath(`lua/snow/shortcut_owners/${schema}.txt`);
	if (Object.hasOwn(settings.schemas, schema))
		for (const line of readFileSync(ownerFile, "utf8").split(/\r?\n/u)) {
			const [code, word, cost] = line.split("\t");
			if (!code || !word || !/^\d+$/u.test(cost ?? "")) continue;
			owners[code] = { word, cost: Number(cost) };
		}
	const keys = settings.schemas[schema]?.keys ?? {
		"[": {
			default: "是",
			ordered: true,
			roles: [{ char: "是" }, { char: "上" }],
		},
	};
	const easy: Record<string, string> = {};
	if (settings.schemas[schema])
		for (const line of readFileSync(
			rootPath(`lua/snow/easy_shortcuts/${schema}.txt`),
			"utf8",
		).split(/\r?\n/u)) {
			const [code, word] = line.split("\t");
			if (!line.startsWith("#") && code && word) easy[word] = code;
		}
	model.schemas[schema] = {
		id: state.id,
		menus: state.menus,
		codes,
		keys,
		owners,
		easy,
		coreCodes: [...state.coreCodes].sort(),
	};
	console.log(
		`${schema}: ${all.length} 原始／确认请求，${Object.keys(state.menus).length} 单字桶`,
	);
}
if (process.argv.includes("--exclude-requests")) {
	const prior = JSON.parse(
		readFileSync(resolve(arg("--exclude-requests")), "utf8"),
	);
	for (const [schema, entry] of Object.entries(requests.schemas)) {
		const seen = new Set(prior.schemas[schema]?.codes ?? []);
		(entry as { codes: string[] }).codes = (
			entry as { codes: string[] }
		).codes.filter((c) => !seen.has(c));
	}
}
writeFileSync(join(out, "model.json"), JSON.stringify(model) + "\n");
writeFileSync(join(out, "requests.json"), JSON.stringify(requests) + "\n");
console.log(
	`模型：${out}；请求 SHA-256：${sha(JSON.stringify(requests) + "\n")}`,
);
